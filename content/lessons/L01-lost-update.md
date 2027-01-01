---
id: L1
title: "Lost update"
tier: 2
tierName: Transactions and concurrency
minutes: 120
practice: practice-nest/src/wallets
check: npm run race -- atomic
remember: "Read-modify-write in app code loses updates under concurrency. Do the check and the write in one atomic UPDATE, or lock the row (FOR UPDATE), or use a version in the WHERE clause; a CHECK constraint is the safety net."
---


## The picture first

Two cashiers share one cash box that holds 150. Two customers each ask for 100, at the same moment, at different counters.
Both cashiers glance at the box's label: "150, enough". Both hand out 100. Both write the new total on the label: "50".
200 left the box, but the label only went down by 100. Each cashier worked from the number **they read**, not from the box as it was when they wrote.

That's a **lost update**: read, decide in your head, write, while someone else does the same.

Click through it:

:::timeline

## Definition (for interviews)

A lost update happens when two transactions read the same row, each calculates a new value from what it read, and both write it back. The second write silently overwrites the first.

## Mechanism

Balance = 150. Two withdrawals of 100 arrive together:

```
Time  Request A                      Request B
t1    SELECT balance → 150
t2                                   SELECT balance → 150
t3    150 >= 100 ✓ → new = 50
t4                                   150 >= 100 ✓ → new = 50   (stale read!)
t5    UPDATE SET balance = 50
t6                                   UPDATE SET balance = 50
Final balance 50, but 200 was paid out.
```

**Root cause:** the check and the write use a value that was already stale when the write happened.

**Why a transaction alone doesn't fix it:** at READ COMMITTED (Postgres's default), a plain `SELECT` takes no lock. B's read runs before A commits, so B legitimately sees 150. B then writes an *absolute* value (50) that it calculated in app memory, and Postgres can't know it came from a stale read. At REPEATABLE READ, Postgres would catch it: B fails with `could not serialize access due to concurrent update` and has to retry.

## Three fixes in plain SQL

#### Fix A · Atomic conditional update

```
UPDATE wallets
SET balance = balance - 100
WHERE id = 1 AND balance >= 100
RETURNING balance;            -- 0 rows → wallet missing or insufficient funds
```

#### Fix B · Pessimistic lock

```
BEGIN;
SELECT * FROM wallets WHERE id = 1 FOR UPDATE;   -- B blocks here until A commits
-- check in app code, then:
UPDATE wallets SET balance = 50 WHERE id = 1;
COMMIT;
```

#### Fix C · Optimistic lock (version column)

```
UPDATE wallets SET balance = 50, version = version + 1
WHERE id = 1 AND version = 7;     -- 0 rows → someone else changed it → retry or 409
```

**Safety net for all three:** `CHECK (balance >= 0)`. Note that it doesn't stop the lost update itself: the buggy code writes 50, which is a valid value. It only stops a balance going negative.

## The fixes in both stacks

NestJS · Fix A

```
const result = await this.repo
  .createQueryBuilder()
  .update(Wallet)
  .set({ balance: () => 'balance - :amount' })
  .where('id = :id', { id })
  .andWhere('balance >= :amount', { amount })
  .returning('*')
  .execute();
if (result.affected === 0) { /* 404 or 400 */ }
```

NestJS · Fix B

```
await this.dataSource.transaction(async (manager) => {
  const w = await manager.findOne(Wallet, {
    where: { id },
    lock: { mode: 'pessimistic_write' },
  });
  if (w.balance < amount) throw new BadRequestException();
  w.balance -= amount;
  await manager.save(w);   // manager, never this.repo
});
```

FastAPI · Fix A (optional)

```
stmt = (
    update(Wallet)
    .where(Wallet.id == wallet_id,
           Wallet.balance >= amount)
    .values(balance=Wallet.balance - amount)
    .returning(Wallet.balance)
)
new = (await session.execute(stmt)).scalar_one_or_none()
if new is None: ...  # 404 or 400
await session.commit()
```

FastAPI · Fix B (optional)

```
async with session.begin():
    w = (await session.execute(
        select(Wallet)
        .where(Wallet.id == wallet_id)
        .with_for_update()
    )).scalar_one()
    if w.balance < amount:
        raise HTTPException(400)
    w.balance -= amount
```

## Gotchas

- **TypeORM's `@VersionColumn` doesn't protect `save()`.** It increments the number but doesn't add `WHERE version = ?` to the UPDATE. SQLAlchemy's `version_id_col` does, and raises `StaleDataError`.
- **Using `this.repo` inside a transaction callback** runs on a different pooled connection, outside the transaction and outside the lock. It can even wait on your own lock.
- **`.returning()` rows are raw:** the entity transformer doesn't run, so a `bigint` balance comes back as the string `"50"`.
- **0 rows affected has two meanings** (wallet missing, or balance too low). Read once *after* the failed update to choose between 404 and 400.
- **Store money as integer minor units** (`bigint` paisa or cents), never float.

## Atomic vs pessimistic

Both rely on the same row-level write lock. The difference is *where the check runs* and *how long the lock is held*.

Atomic: one statement

```
A: UPDATE … WHERE balance >= 100
   → lock, 150 ✓, write 50, commit
B: same UPDATE → blocks on A's lock
   → A commits → B re-checks WHERE
     against the NEW row (50)
   → 50 >= 100 ✗ → 0 rows → 400
```

Pessimistic: a transaction

```
A: BEGIN; SELECT … FOR UPDATE → 150
B: BEGIN; SELECT … FOR UPDATE → BLOCKS
A: 150 ✓ → UPDATE 50 → COMMIT
B: SELECT returns 50 (fresh)
B: 50 >= 100 ✗ → ROLLBACK → 400
```

|  | Atomic UPDATE | Pessimistic `FOR UPDATE` |
| --- | --- | --- |
| Where the check happens | In SQL (`WHERE`) | In app code |
| Lock held for | One statement | The whole transaction, including every `await` inside it |
| Round trips | 1 | 4 or more |
| Pooled connection held | Briefly | `BEGIN` to `COMMIT` |
| Throughput under contention | High | Lower: requests queue behind the lock |
| Complex rules | Only what fits in a WHERE clause | Anything: several rows, several statements |
| Deadlock risk | Very low | Real, if rows are locked in different orders |
| Knowing why it failed | 0 rows: missing or too low? | You read the row, so you know |

**Use atomic** when the rule fits in one row's WHERE clause: balances, stock counts, counters, job claiming. It's the default. **Use pessimistic** when the decision spans several rows or statements, like a transfer between two wallets. In that case, lock both rows *in ascending id order* to avoid deadlocks.

**Never make slow I/O while holding a lock.** If you call an HTTP API or a payment gateway between `FOR UPDATE` and `COMMIT`, every other request for that row waits, and each one holds a pooled connection while it waits. Once the pool runs out, the whole API stops, not just that wallet.

**Say it in an interview:** "Both rely on a row-level write lock. An atomic conditional UPDATE puts the check inside the statement, so Postgres re-evaluates the WHERE clause against the committed row after it gets the lock. That's one round trip with a very short lock, and it's my default. SELECT FOR UPDATE takes the lock first so I can run any logic in app code. I use it when the rule spans several rows or statements, and the cost is a longer lock, held connections and deadlock risk. I manage that with consistent lock ordering and by keeping slow I/O out of the transaction."

## Safety net: the CHECK constraint

**Definition.** A CHECK constraint is a condition Postgres evaluates on every row being inserted or updated. If it's false, the statement fails with error `23514` and nothing is written.

**Purpose:** app-level checks only protect the code paths that contain them. Other endpoints, scripts, someone in `psql`, another service or a future bug can all write to the table. A constraint lives in the database, so it protects **every writer**, including ones that don't exist yet.

**Mechanism:** the new row is computed (`50 - 100 = -50`), then Postgres tests `balance >= 0` against the **new** value before storing it. It fails, so the statement aborts and the transaction rolls back. The test runs on the row being written, in the same statement, so it can't be stale. An `if (wallet.balance <= 0)` in app code tests a value read earlier.

| Situation | Value written | Caught? |
| --- | --- | --- |
| Atomic UPDATE missing `AND balance >= :amount`; balance 50, withdraw 100 | −50 | Rejected |
| `UPDATE wallets SET balance = -1` in psql | −1 | Rejected |
| Lost update: three requests read 250, each writes 150 (measured: paid out 300 from 250) | 150 | Passes: a valid value |

**Key idea: a constraint validates values, not history.** It can't tell that 150 came from a stale read. It's a safety net against invalid states, not a concurrency fix.

| Layer | Example | Protects against |
| --- | --- | --- |
| 1 · DTO validation | `@Min(1)` on `amount` | Bad client input |
| 2 · Concurrency-safe write | `WHERE balance >= :amount`, `FOR UPDATE` | Races between requests |
| 3 · Database constraint | `CHECK (balance >= 0)` | Every other writer and every future bug |

The migration (new file, never edit an applied one)

```
npm run migration:create -- src/migrations/WalletsBalanceNonNegative

// up()
ALTER TABLE "wallets" ADD CONSTRAINT "ck_wallets_balance_non_negative" CHECK ("balance" >= 0)
// down()
ALTER TABLE "wallets" DROP CONSTRAINT "ck_wallets_balance_non_negative"
```

#### The constraint name

`ck_wallets_balance_non_negative` is **not predefined**: it's a label you choose, and Postgres attaches no meaning to it. Behaviour comes only from `CHECK (...)`. The name follows a team convention (`kind_table_column_rule`; other kinds are `pk_`, `fk_`, `uq_`, `ix_`). Rules: unique on the table (keep it unique across the database), at most 63 characters, lowercased unless quoted. Without a name, Postgres generates one (`wallets_balance_check`).

**Why name it:** it appears in error messages; `down()` needs it to drop the constraint reliably; and the app can map this exact violation to an API error:

```
if (err instanceof QueryFailedError) {
  const pg = err.driverError as { code?: string; constraint?: string };
  if (pg.code === '23514' && pg.constraint === 'ck_wallets_balance_non_negative') {
    throw new BadRequestException('Insufficient funds');
  }
}
```

- **Adding a constraint scans the whole table** under a lock that blocks reads and writes, and fails if any existing row breaks the rule. On a big table: `ADD CONSTRAINT … NOT VALID`, then `VALIDATE CONSTRAINT` separately (L16).
- **Unhandled, a violation surfaces as a 500** in NestJS: map code `23514` in your exception filter.

**Say it in an interview:** "I put invariants in the database as constraints, because app-level checks only protect the code paths that have them. A CHECK constraint validates the value being written, in the same statement, for every writer. It's a safety net, not a concurrency fix: a lost update writes a valid value, so the constraint can't see it."

## Common mistakes (seen in real solutions)

#### NestJS Fix C: `syntax error at or near ":"`

**Mechanism:** `.set({ balance: () => 'balance - :amount' })` is raw SQL. TypeORM only replaces `:amount` if a parameter with that name was registered somewhere in the query. In Fix A, `.andWhere('balance >= :amount', { amount })` registered it. In Fix C, nothing does, so the literal text `:amount` reaches Postgres and fails to parse. Both requests got a 500, so no money moved, but nothing worked either.

```
.andWhere('version = :version', { version: wallet.version })
.setParameter('amount', amount)
```

#### NestJS Fix C: conflict returns 501

`NotImplementedException` means "this endpoint isn't built", so the race script reads it as "not done yet". A version mismatch is a **409 Conflict**: use `ConflictException`. Status codes are part of the API contract; clients retry on 409 and give up on 501.

#### FastAPI Fix A *(optional)*: `NameError: name 'update' is not defined`

The logic is correct; only the import is missing: `from sqlalchemy import select, update`. Python resolves names when the line runs, not at startup, so the app booted fine and only failed on the first request. TypeScript would have caught this at compile time.

#### FastAPI Fix C *(optional)*: the lost update still happens

**Mechanism:** without `version_id_col`, setting `wallet.version += 1` just writes a new value. The SQL is `UPDATE wallets SET balance=50, version=2 WHERE id=1`, with no `AND version = 1`. Both requests match the row, both commit, and 200 is paid out of 150. This is check question Q3 happening in Python.

**Two working fixes** (both verified):

- **By hand (recommended here):** `update(Wallet).where(Wallet.id == wallet_id, Wallet.version == wallet.version).values(balance=Wallet.balance - body.amount, version=Wallet.version + 1).returning(Wallet)`. No row back means 409.
- **Built in:** enable `__mapper_args__ = {"version_id_col": version}`, delete the manual `version += 1`, and catch `StaleDataError` specifically.

**Side effect of `version_id_col`:** it applies to every UPDATE of that model, so your `buggy` endpoint stops showing the bug. Its second request dies with a 500 `StaleDataError` instead. That's why the by-hand version is the better choice in this repo. In a real app, model-wide protection is often what you want.

**Also:** `except Exception` turns every error into a 409, including a dropped connection or a bug. Catch only the error that means "conflict".

#### What the optimistic fix teaches: it rejects valid work under contention

With 5 parallel withdrawals of 20 from 150, the balance could cover 7, but only **1 succeeded**. The other 4 got 409. All five read `version = 1`, the first UPDATE moved it to 2, and every other UPDATE's `WHERE version = 1` matched no row. No money was lost, but 4 legitimate withdrawals were refused.

**Mechanism:** optimistic locking detects conflicts; it doesn't queue them. Under contention, the client must **retry**: read again, check again, update again. Usually that means a small loop with a limit and a short jitter delay. That's why optimistic locking suits rows that rarely conflict (editing a profile, a document), and the atomic UPDATE suits hot rows like balances and stock counts.

**Say it in an interview:** "Optimistic locking costs nothing when there's no conflict, but under contention it turns concurrent writes into retries, so a hot row with optimistic locking becomes a retry storm. For hot rows, I push the rule into an atomic UPDATE instead."

#### App-level `balance <= 0` check is not the CHECK constraint

A common addition to the pre-checks in Fix A and Fix C: `if (wallet.balance <= 0 || wallet.balance < amount)`. All fixes still pass, but this changes nothing. `amount` is at least 1 (the DTO's `@Min(1)`), so `balance < amount` already covers `balance <= 0`. More importantly, it runs in **app code on a value read earlier**, which is exactly the kind of stale check Lesson 1 is about. A `CHECK` constraint is enforced **by Postgres, on the row being written**, inside the same statement, whichever code path or tool writes it. It's added with a new migration, not an `if`.

#### NestJS Fix A: works, with one extra query

The `this.get(id)` + balance check before the UPDATE is a stale read, the same kind the fix exists to avoid. It isn't a correctness bug, because the UPDATE's WHERE clause still guards the write, but it costs an extra round trip on every request. Do the UPDATE first; read only when `affected === 0`, to choose between 404 and 400.

## Practice

Code: `practice-nest/src/wallets/wallets.service.ts`. The buggy withdraw is ready; Fix A (atomic), Fix B (pessimistic) and Fix C (optimistic) are yours.

### Run it

```bash
cd practice-nest
npm run start:dev          # terminal 1
npm run race -- buggy      # terminal 2: resets the wallet to 150, fires 2 × withdraw 100 at once
```

1. **See it.** `npm run race -- buggy`: both withdrawals succeed, 200 is paid out of 150. `RACE_DELAY_MS` in `.env` (default 200) is the pause between read and write that makes the race easy to hit.
2. **Fix A, atomic.** One `UPDATE … SET balance = balance - $1 WHERE id = $2 AND balance >= $1 RETURNING balance`; 0 rows → 409. Then `npm run race -- atomic`: one 200, one 409, balance 50.
3. **Fix B, pessimistic.** In a transaction: `SELECT … FOR UPDATE` (TypeORM: `lock: { mode: 'pessimistic_write' }`), check, save. `npm run race -- pessimistic`.
4. **Fix C, optimistic.** Add a version column (new migration), then `UPDATE … WHERE id = $1 AND version = $2`; 0 rows → 409. `npm run race -- optimistic`. Try `@VersionColumn()` with the old read → save code too, and read the SQL it sends (check question 3).
5. **Safety net.** A new migration adding `CHECK (balance >= 0)`. Then try a negative balance directly in psql: it must fail.

Done = every fix ends with the balance at 50 and exactly one withdrawal paid.

| When the race says | It means |
|---|---|
| `LOST UPDATE`, both 200 | the read and the write are separate steps with no lock |
| `501` | the fix isn't implemented yet |
| both 409 with Fix C | the version check is fine; under contention only one wins: retry or use Fix A for hot rows |

## Check questions

**Q1.** Fix A has no explicit `BEGIN`/`COMMIT`. Why is it still safe when two requests hit it at the same moment?

**Q2.** In Fix B, request B is blocked at `SELECT … FOR UPDATE`. When A commits, what balance does B see, and why is that different from the buggy version?

**Q3.** You add `@VersionColumn()` to the TypeORM entity and keep the original `findOneBy` → `save` code. Is the bug fixed? Describe the SQL that actually runs.

Answers and marking guide: [answers/L1](../answers/L01-lost-update.md).
