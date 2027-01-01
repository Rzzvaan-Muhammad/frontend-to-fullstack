---
id: L8
title: "Isolation levels and anomalies"
tier: 2
tierName: Transactions and concurrency
minutes: 150
practice: practice-nest/src/isolation
check: npm run l8:check
remember: "READ COMMITTED takes a new snapshot per statement, REPEATABLE READ one per transaction and fails concurrent updates with 40001, SERIALIZABLE also catches write skew. Higher levels mean you must retry on 40001."
---


## The picture first

You count the cash in two drawers for the daily report. You count drawer 1: 1,000. While you write it down, a colleague moves 500 from drawer 1 to drawer 2. You count drawer 2: 1,500.
Your report says 2,500, but there was only ever 2,000. You counted the moved 500 twice.
That's what **READ COMMITTED** does: every statement sees the latest committed data, so two reads in one report can see two different moments. **REPEATABLE READ** gives the whole transaction one photo (**snapshot**) taken at the start.

Click through it:

:::timeline

## Definition (for interviews)

The isolation level decides what a transaction can see of other transactions' committed changes while it runs. READ COMMITTED (the Postgres default) gives every *statement* a fresh snapshot; REPEATABLE READ gives the whole *transaction* one snapshot; SERIALIZABLE also aborts transactions whose combined result couldn't have happened one after the other.

**Picture:** READ COMMITTED = a live CCTV screen, every glance shows the latest. REPEATABLE READ = a photo taken when your transaction starts; you keep looking at the same photo. SERIALIZABLE = the photo plus a referee who cancels you if your decision relied on something another transaction changed.

## Measured (two real sessions, timed against each other)

| Experiment | READ COMMITTED (default) | REPEATABLE READ | SERIALIZABLE |
| --- | --- | --- | --- |
| Report reads Ali, a transfer Ali→Sara 500 commits, report reads Sara | 1,000 + 1,500 = 2,500 (500 counted twice) | 1,000 + 1,000 = 2,000 | 2,000 |
| Same SELECT twice, another session changes the row in between (**non-repeatable read**) | 1,000 then 500 | 1,000 then 1,000 | same |
| COUNT twice, another session inserts a matching row (**phantom**) | 1 then 2 | 1 then 1 (Postgres RR stops phantoms) | same |
| Read an uncommitted change (**dirty read**) | never in Postgres: even READ UNCOMMITTED showed 1,000 (it behaves as READ COMMITTED) | | |
| Two transactions read balance 1,000, both write balance − 100 (L1 lost update) | one update lost (L1) | second fails: 40001 `could not serialize access due to concurrent update`, Ali 900 | same |
| Two doctors on call; each checks "2 on call" and goes off (**write skew**) | 0 on call | 0 on call | one fails 40001 `read/write dependencies among transactions`; 1 on call |

Note on the first row: a single statement always sees one snapshot, even at READ COMMITTED. The bug happens across *two statements*.

## The SQL

```
BEGIN ISOLATION LEVEL REPEATABLE READ;   -- or SERIALIZABLE
SELECT … ;
SELECT … ;     -- same snapshot as the first SELECT
COMMIT;
SHOW default_transaction_isolation;      -- read committed
```

NestJS (tested)

```
await this.ds.transaction('REPEATABLE READ', async (m) => {
  const w = await m.findOneByOrFail(Wallet, { id });
  await m.update(Wallet, { id }, { balance: w.balance - 100 });
});
// log: START TRANSACTION
//      SET TRANSACTION ISOLATION LEVEL REPEATABLE READ

// the loser gets e.driverError.code === '40001' → retry
```

FastAPI (optional)

```
async with engine.connect() as conn:
    conn = await conn.execution_options(
        isolation_level="REPEATABLE READ")
    async with conn.begin():
        ...
# DBAPIError with SQLSTATE 40001 → retry
```

## Gotchas

- **Higher levels don't wait for you, they fail you.** REPEATABLE READ and SERIALIZABLE throw `40001` instead of silently doing the wrong thing. Your code must **retry the whole transaction** (a few times, with a small delay).
- **Retry the whole function, not the failed statement:** after 40001 the transaction is dead; start again and re-read.
- **REPEATABLE READ doesn't stop write skew** (two transactions each check a rule, then change different rows). Use SERIALIZABLE, or lock the rows you check (`SELECT … FOR UPDATE`), or a constraint.
- **Postgres differs from the SQL standard:** no dirty reads at any level; REPEATABLE READ also stops phantoms. MySQL's defaults behave differently. Say "in Postgres" in interviews.
- **Don't raise the level globally.** Use the default, and choose a higher level for the transactions that need it (reports, check-then-act rules).
- **An atomic UPDATE (L1) doesn't need a higher level:** `balance = balance - 100` re-reads the current value under a row lock, even at READ COMMITTED.

| Level | Snapshot | Stops | Costs | Use for |
| --- | --- | --- | --- | --- |
| READ COMMITTED | new per statement | dirty reads | nothing | most requests; single atomic UPDATEs |
| REPEATABLE READ | one per transaction | + non-repeatable reads, phantoms, lost updates (as 40001) | retries | reports, multi-read consistency, read-then-write |
| SERIALIZABLE | one + conflict tracking | + write skew | more retries, some overhead | check-then-act rules across rows |

**Say it in an interview:** "Postgres defaults to READ COMMITTED: each statement sees the latest committed data, so two reads in one transaction can disagree. A balance report read Ali before a transfer and Sara after it and counted the money twice. REPEATABLE READ gives the transaction one snapshot, so the report is consistent and a concurrent update fails with 40001 instead of being lost. SERIALIZABLE additionally catches write skew, where two transactions each check a rule and change different rows. Higher levels fail instead of block, so the code needs a retry loop."

Answer each one in your own words first, then open the model answer.

## Practice

Your code goes in two files:
- `practice-nest/src/isolation/with-retry.ts`: `withRetry()` (step 4)
- `practice-nest/src/isolation/isolation.service.ts`: `totalMoney()`, `withdrawSafe()`, `offCallSafe()`

A **ready migration** creates a small `doctors` table for step 6 (the table isn't the exercise).
The check script uses test wallets 9101–9104 and doctors 9201–9202, and removes them at the end.

Type the code yourself, and be able to say what each line does.

### Run it

```bash
cd practice-nest
npm run migration:run    # once: creates the doctors table (CreateDoctors)
npm run start:dev        # terminal 1
npm run l8:check         # terminal 2: after every change
```

---

### Step 1: the report that counts money twice (no code)
`npm run l8:check` → the 🐞 line shows 6 reports while money moves from wallet 9101 to 9104.
Every total comes out **above 4,000**.

**Write down:** the report reads 9101 first and 9104 last. Which moment does each read see, and why?

### Step 2: fix the report → `totalMoney()`
One change: run the same report at **REPEATABLE READ**. Done = 6 reports, all exactly 4,000.

### Step 3: 40001 (no code)
The 🐞 line: 4 withdrawals of 100 at once at REPEATABLE READ → one 201 and three **500**s.
Nothing was lost (balance 900), but 3 users got an error. The app log shows `could not serialize access`.

### Step 4: `withRetry()`, then `withdrawSafe()`
The rules are in the comment in `with-retry.ts`. The check calls your function **directly**:

| Test | Want |
|---|---|
| fails with 40001, 40001, then succeeds | 3 calls, returns the value |
| fails with **23514** (or any other error) | **1 call**, the **same** error thrown |
| fails with 40001 every time, attempts = 3 | 3 calls, then throws |

Then `withdrawSafe()` = `withdrawRR` wrapped in `withRetry(...)` → 4 at once: **all 201**, balance **600**.

### Step 5: write skew (no code)
10 rounds of "Ali and Sara both ask to go off call at the same time", at REPEATABLE READ
→ **every round ends with nobody on call**.

**Write down:** why doesn't REPEATABLE READ notice? (Which rows did each one change?)

### Step 6: `offCallSafe()`: SERIALIZABLE + withRetry
Done = in every round one doctor gets **201**, the other **409** "Last doctor on call", and 1 stays on call.
Watch the order: the loser gets 40001 → `withRetry` runs it again with a **new snapshot** →
it now sees only 1 on call → 409. Your `withRetry` must **not** retry that 409.

Done = `3/3 steps passing. L8 practice done 🎉`

---

### What a FAIL usually means

| Message | Mechanism |
|---|---|
| report totals ≠ 4,000 | still READ COMMITTED: each SELECT takes a new snapshot |
| `error 23514 → 5 call(s)` | `withRetry` retries every error. Only 40001 means "try again" |
| `a DIFFERENT error thrown` | you wrapped the error (`new Error(...)`). `throw e` unchanged |
| `always 40001 → 1 call` | you check the code wrong. Read `e.driverError?.code ?? e.code` |
| `withdraw/safe → 201, 500, 500…` | `withRetry` isn't wrapping the **whole** `ds.transaction(...)`, or attempts are too few |
| doctors `HTTP 201 + 500` | SERIALIZABLE works, but the 40001 isn't retried |
| doctors `0 left on call` | still REPEATABLE READ (write skew) |
| `no doctors table yet` | run `npm run migration:run` |

## Check questions

**Q1.** A month-end report reads all wallet balances with two SELECTs at READ COMMITTED while transfers run. The total is too high. Why, and what fixes it?

**Q2.** Two requests read Ali's balance (1,000) and both save balance − 100. At READ COMMITTED one update is lost (L1). At REPEATABLE READ, what happens instead, and what must your code do?

**Q3.** Two doctors are on call. Each runs: "if at least 2 are on call, set me off call". At REPEATABLE READ both succeed and nobody is on call. Why doesn't REPEATABLE READ stop it, and what does?

Answers and marking guide: [answers/L8](../answers/L08-isolation.md).
