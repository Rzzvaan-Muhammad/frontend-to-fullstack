---
id: L7
title: "ACID"
tier: 2
tierName: Transactions and concurrency
minutes: 120
practice: practice-nest/src/transfers
check: npm run l7:check
remember: "A transaction is all or nothing only for queries sent through its own connection (m in TypeORM); COMMIT returning means the change is in the flushed WAL and survives a crash."
---


## The picture first

You move 500 from jar A to jar B: take 500 out of A, then put it in B. Between the two steps you trip, and the 500 rolls under the sofa.
A **transaction** makes the two steps one: either both happen, or neither does. If anything fails in the middle, Postgres puts everything back (**rollback**).
And once it says "done" (**COMMIT**), the change is written to its log on disk, so even a power cut can't lose it.

## Definition (for interviews)

A transaction groups several statements into one unit that is **A**tomic (all or nothing), keeps the database **C**onsistent (every rule holds after it), runs **I**solated (others don't see it half-done), and is **D**urable (once COMMIT returns, it survives a crash).

**Picture:** Ali sends Sara 500 at a bank counter. The cashier writes both lines (Ali −500, Sara +500) on a draft slip, and only stamps it when both are written. A torn-up slip changes nothing; a stamped slip is in the vault.

## Measured (Ali 1,000, Sara 1,000, total 2,000)

| Letter | Experiment | Result |
| --- | --- | --- |
| **A** | step 2 fails, *no* transaction | Ali 500, Sara 1,000, total 1,500: 500 vanished |
| **A** | step 2 fails, inside BEGIN … COMMIT | Ali 1,000, Sara 1,000: rolled back |
| **A** | connection killed between the two steps | both 1,000: nothing half-saved |
| **C** | send 1,500 (Ali has 1,000) | `violates check constraint "ck_wallets_balance_non_negative"`, whole transfer rolled back |
| **I** | another session reads during the transfer | sees Ali 1,000, Sara 1,000 (old values); after COMMIT sees 500 / 1,500 |
| **D** | COMMIT, then crash the server (`pg_ctl stop -m immediate`) | after restart: 500 / 1,500 kept ("automatic recovery… redo done"); the uncommitted transfer was undone |

## How each letter works inside Postgres

- **A:** changes are written as new row versions marked "not committed yet". COMMIT flips the transaction's status to committed, all at once; ROLLBACK (or a crash) leaves them invisible forever.
- **C:** constraints (CHECK, FK, UNIQUE) are checked on every statement; one failure aborts the whole transaction. Business rules the database doesn't know (e.g. "total money stays the same") are your code's job: put the related steps in one transaction.
- **I:** other sessions only see committed data (MVCC, L10). How much isolation exactly is set by the isolation level (L8).
- **D:** before COMMIT returns, Postgres writes the change to the WAL (write-ahead log) and flushes it to disk (`synchronous_commit = on`, `fsync = on`). After a crash, it replays the WAL.

NestJS (tested)

```
await this.ds.transaction(async (m) => {
  await m.decrement(Wallet, { id: from }, 'balance', amount);
  await m.increment(Wallet, { id: to }, 'balance', amount);
});
// throw inside → everything rolled back

// TRAP (measured: total 2,500, money created):
await this.ds.transaction(async (m) => {
  await m.decrement(Wallet, { id: from }, 'balance', amount);
  await this.repo.increment({ id: to }, 'balance', amount); ← outside!
  throw new Error();
});
```

FastAPI (optional)

```
async with session.begin():
    await session.execute(
        update(Wallet).where(Wallet.id == src)
        .values(balance=Wallet.balance - amount))
    await session.execute(
        update(Wallet).where(Wallet.id == dst)
        .values(balance=Wallet.balance + amount))
# exception inside → rollback
```

## Gotchas

- **Every statement inside the transaction must use the transaction's manager** (`m`). An injected repository (`this.repo`) or `this.ds` runs on another connection and commits on its own (measured: money created).
- **Without BEGIN, each statement is its own transaction** (autocommit). Two awaits = two separate commits.
- **Don't call slow external APIs inside a transaction** (payment provider, email): locks are held the whole time. Do the DB work, commit, then call out (L11, L22 cover how to make that safe).
- **An error aborts the whole transaction:** after one failed statement, Postgres ignores the rest until ROLLBACK (`current transaction is aborted`).
- **Consistency is shared:** the database enforces its constraints; invariants it doesn't know about are your code's job.

**Say it in an interview:** "A transfer is two updates, so I wrap them in one transaction. Atomicity: if the second fails, the first is rolled back, so money can't vanish. Consistency: constraints like balance ≥ 0 are checked and abort the whole thing. Isolation: other requests don't see the half-done transfer. Durability: COMMIT only returns after the change is flushed to the WAL, so it survives a crash. In TypeORM, every query has to go through the transaction's manager, or it silently runs outside it."

## Practice

All your code goes in `practice-nest/src/transfers/transfers.service.ts`:
- `transfer()`: the `TODO` (steps 2 and 4)
- `transferTrap()`: a ready, **buggy** method that you fix (step 3)

No migration this time. The check script creates 4 test wallets (9001–9004, 1,000 each)
and removes them at the end. **The rule it checks everywhere: the total must stay 4,000.**

Type the code yourself, and be able to say what each line does.

### Run it

```bash
cd practice-nest
npm run start:dev        # terminal 1
npm run l7:check         # terminal 2: after every change
```

---

### Step 1: see money vanish (no code)
```bash
npm run l7:check
```
The 🐞 DEMO line: A→B 300, crash after the debit → **total 3,700**. Read `transferBuggy`:
two `await`s, no transaction.

**Write down:** why was the debit already permanent when the crash happened?

### Step 2: `POST /transfers`, one transaction
Fill in `transfer()`. The hints are in the comment above it.
- both steps inside `this.ds.transaction(async (m) => { ... })`, using **only `m`**
- call `this.maybeFail('afterDebit', input)` and `this.maybeFail('afterCredit', input)` at the two points
- the check runs 50 transfers **at the same time**, some crashing and some overspending, and the total must stay 4,000

### Step 3: fix the trap → `POST /transfers/trap`
`transferTrap()` is inside a transaction, but one line escapes it. The check shows **300 created**.
Find the line, fix it, and **write one sentence: why did it escape?** (Which connection did it use?)

### Step 4: errors, and nothing changes
- A→B 5,000 (A has 1,000) → **400** "Insufficient funds" (your L1 CHECK raises `23514`)
- a wallet that doesn't exist → **404** "Wallet not found"

**The trap in step 4:** a missing wallet is **not an error** for Postgres. The UPDATE just changes
**0 rows**, and the transaction commits happily. Check `result.affected`, and **throw inside** the transaction.

Done = `3/3 steps passing. L7 practice done 🎉`

---

### What a FAIL usually means

| Message | Mechanism |
|---|---|
| `crash after debit → … total 3700` | the debit ran outside a transaction (or on another connection) and had already committed |
| `crash after credit → … total 4300` | the credit ran on another connection (`this.walletRepo` / `this.ds`), not on `m` |
| `A→wallet 99999 → HTTP 201 … lost 300` | the credit changed 0 rows, nothing threw, so the debit committed |
| `wallet 99999→B → HTTP 201 … created 300` | the debit changed 0 rows, nothing threw, so the credit committed |
| `A→B 5,000 → HTTP 500 (want 400)` | 23514 isn't mapped: catch it around `ds.transaction(...)` |
| `→ HTTP 400 (want 404)` | your catch turned every error into 400, including your own 404. Rethrow the rest |
| `a NEGATIVE balance!` | the L1 CHECK is missing on your database (`\d wallets`) |

### Bonus: you may see `deadlock detected` in the app log
When two transfers run at the same moment in opposite directions (A→B and B→A), each one
locks its first wallet and then waits for the other's. Postgres notices, kills one of them
(500), and **rolls it back**, so the total still stays 4,000. That's lesson **L9**.

## Check questions

**Q1.** A transfer runs two UPDATEs without a transaction. The second fails. What's in the database, and which ACID letter was missing? How does a transaction fix it?

**Q2.** Inside `ds.transaction(async (m) => …)` a developer debits with `m`, credits with `this.walletRepo`, then an error is thrown. Measured: total money went from 2,000 to 2,500. Why?

**Q3.** COMMIT returns OK, and one second later the server loses power. After restart, is the transfer there? What makes that true?

Answers and marking guide: [answers/L7](../answers/L07-acid.md).
