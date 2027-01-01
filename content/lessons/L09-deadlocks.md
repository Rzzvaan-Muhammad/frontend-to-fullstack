---
id: L9
title: "Deadlocks"
tier: 2
tierName: Transactions and concurrency
minutes: 120
practice: practice-nest/src/deadlocks
check: npm run l9:check
remember: "A deadlock is a cycle of transactions each holding a lock the other wants; Postgres aborts one after deadlock_timeout with 40P01. Lock rows in one global order (e.g. by id) and retry the victim."
---


## The picture first

Two people in a narrow corridor with two doors. Ali holds door 1 and needs door 2. Sara holds door 2 and needs door 1. Each waits for the other to let go. Forever.
That's a **deadlock**: each transaction holds a lock the other one needs. Postgres notices the cycle (after `deadlock_timeout`, 1 s) and sends one of them back (**aborts** it, error 40P01), so the other can pass.
The fix is a rule for the corridor: **everyone takes door 1 before door 2** (lock rows in one order, e.g. smallest id first). Then a cycle can't form.

Click through it:

:::timeline

## Definition (for interviews)

A deadlock is when two (or more) transactions each hold a lock the other one needs, so both wait forever; Postgres detects the cycle after `deadlock_timeout` (1 s), aborts one with `40P01 deadlock detected`, and lets the other continue. The standard prevention is to always lock rows in the same order.

**Picture:** a narrow bridge. Two cars drive on from opposite ends and meet in the middle; neither can move forward, and neither will back up. A traffic officer (Postgres) arrives after a minute and makes one car reverse. Rule that prevents it: everyone enters the bridge from the same side.

## Measured

```
A: Ali→Sara  locks 101, (pause), wants 102
B: Sara→Ali  locks 102, (pause), wants 101
while stuck:  both sessions wait_event = Lock/transactionid
after 1 s:    A: ERROR: deadlock detected
              DETAIL: Process 169 waits for ShareLock on transaction 2716; blocked by process 176.
                      Process 176 waits for ShareLock on transaction 2715; blocked by process 169.
              B continued and committed; total still 2,000 (A rolled back)

same transfers, both lock the LOWER id first:
              B waited ~1 s for A, then finished. No error.
```

| 40 transfers at once, 4 wallets, random directions (TypeORM) | OK | Deadlocks (40P01) | Time |
| --- | --- | --- | --- |
| debit `from`, then credit `to` (order depends on direction) | 17 | 23 | 10.3 s |
| update the smaller id first | 40 | 0 | 0.7 s |
| `SELECT … WHERE id IN (…) ORDER BY id FOR UPDATE`, then update | 40 | 0 | 0.8 s |

The total stayed 400,000 in every run: atomicity (L7) rolls the victim back. Deadlocks are slow (each one waits for the 1 s detector) and fail requests, but they don't corrupt data.

## The SQL

```
-- lock both rows in a fixed order, then update in any order
BEGIN;
SELECT id FROM wallets WHERE id IN ($1, $2) ORDER BY id FOR UPDATE;
UPDATE wallets SET balance = balance - $3 WHERE id = $1;
UPDATE wallets SET balance = balance + $3 WHERE id = $2;
COMMIT;
SHOW deadlock_timeout;   -- 1s
```

NestJS (tested)

```
await this.ds.transaction(async (m) => {
  await m.createQueryBuilder(Wallet, 'w')
    .setLock('pessimistic_write')         // FOR UPDATE
    .where('w.id IN (:...ids)', { ids: [from, to] })
    .orderBy('w.id')                       // fixed order
    .getMany();
  await m.decrement(Wallet, { id: from }, 'balance', amount);
  await m.increment(Wallet, { id: to }, 'balance', amount);
});
// still catch 40P01 and retry (withRetry) as a safety net
```

FastAPI (optional)

```
async with session.begin():
    await session.execute(
        select(Wallet.id)
        .where(Wallet.id.in_([src, dst]))
        .order_by(Wallet.id)
        .with_for_update())
    ...  # the two UPDATEs
```

## Gotchas

- **A deadlock isn't a bug in Postgres;** it's two transactions locking in opposite orders. Fix the order in your code.
- **A plain UPDATE takes a row lock** held until COMMIT, so "debit then credit" locks rows in whatever order the request gives.
- **The order must be global:** every code path that touches several rows must use the same order (e.g. ascending id), or two different endpoints can still deadlock each other.
- **Keep transactions short** (no external API calls inside): the longer locks are held, the more collisions.
- **Treat 40P01 like 40001:** the whole transaction was rolled back and can be retried. Add `'40P01'` to `withRetry`.
- **Deadlock vs. waiting:** waiting for a lock is normal (the second transfer waited 1 s and succeeded). It's only a deadlock when the waiting forms a cycle.

**Say it in an interview:** "A deadlock happens when two transactions lock the same rows in opposite orders: a transfer Ali→Sara locks Ali then waits for Sara, while Sara→Ali holds Sara and waits for Ali. Postgres detects the cycle after deadlock_timeout, aborts one with 40P01, and rolls it back. I prevent it by locking in a consistent order, for example SELECT … ORDER BY id FOR UPDATE on both rows first. In my test that took 40 concurrent transfers from 23 deadlocks and 10 seconds to zero and under one second. I still retry 40P01 as a safety net."

Answer each one in your own words first, then open the model answer.

## Practice

Your code goes in two files:
- `practice-nest/src/deadlocks/deadlocks.service.ts`: `lockInOrder()`, `transferOrdered()`, `chargeFee()`
- `practice-nest/src/isolation/with-retry.ts`: your L8 `withRetry`, extended with one more code

No migration. The check script creates the bank wallet (9300) and 4 customers (9301–9304),
100,000 each, and removes them at the end. It counts deadlocks from **Postgres's own counter**
(`pg_stat_database.deadlocks`), so the numbers are exact.

Type the code yourself, and be able to say what each line does.

### Run it

```bash
cd practice-nest
npm run start:dev        # terminal 1
npm run l9:check         # terminal 2: after every change
```

---

### Step 1: see the deadlocks (no code)
The 🐞 line: 40 random transfers at once → about **18 deadlocks**, about **7–9 seconds**.
Read `transferDeadlockProne`: debit `from`, pause, credit `to`. The lock order follows the money direction.

**Write down:** for Ali→Sara and Sara→Ali at the same time, which row does each lock first?

### Step 2: `lockInOrder()` + `transferOrdered()`
1. `lockInOrder(m, ids)`: one query: `SELECT … WHERE id IN (…) ORDER BY id FOR UPDATE` (hints in the comment).
2. `transferOrdered`: **first** `await this.lockInOrder(m, [from, to])`, **then** debit, pause, credit.
   Wrap the whole `ds.transaction(...)` in `withRetry(...)`.

Done = `40 ok, 0 failed, 0 deadlock(s)`, about 1 second.

### Step 3: `withRetry` also retries `40P01`
`40P01` = deadlock_detected. Like 40001, the whole transaction was rolled back, so it's safe to run again.
Change the one condition in `with-retry.ts` so **both** codes are retried. Everything else must still
be thrown at once (the check tests 23514).

### Step 4: `chargeFee()`: one rule, everywhere
`chargeFeeBuggy` debits the customer first, then credits the bank. The bank has the **smallest** id (9300),
so it locks in the **opposite** order to your transfers. The 🐞 line shows ordered transfers + buggy fees
→ **about 25 deadlocks**. Your transfers are fixed, but the **other endpoint** breaks the rule.

Write `chargeFee` with the same three moves: `withRetry`, then `lockInOrder(m, [walletId, BANK_WALLET])`, then debit and credit.

Done = `3/3 steps passing. L9 practice done 🎉`

---

### ⚠️ The tempting shortcut: "just retry"
I tested `withRetry` **without** `lockInOrder`:
```
40 at once → 34 ok, 6 failed, 75 deadlock(s), 40.6 s      (ordered: 0 deadlocks, 1.2 s)
```
Retrying **doesn't remove** deadlocks. Every retry collides again, so the deadlocks **multiply**, each
costs 1 second, and some requests still run out of attempts. **Ordering prevents deadlocks; retry is only
the safety net.**

### What a FAIL usually means

| Message | Mechanism |
|---|---|
| `still deadlocking` | the rows aren't locked first in id order: `lockInOrder` must run **before** the debit, on `m` |
| lots of deadlocks + slow, few failures | you added `withRetry` but not the lock order (see above) |
| `40P01 … → 1 call(s), threw` | `withRetry` only retries 40001: add 40P01 to the condition |
| `23514 … → 2+ call(s)` | `withRetry` now retries everything: only the two codes |
| `total ≠ 500,000` | a step ran outside the transaction (`this.ds` / a repo instead of `m`) |
| step 4 deadlocks, step 2 passes | `chargeFee` doesn't use `lockInOrder` (the rule must be global) |

## Check questions

**Q1.** Transfer A (Ali→Sara) and transfer B (Sara→Ali) run at the same time, each as "debit, then credit". Walk through, step by step, which lock each one holds and waits for, and what Postgres does.

**Q2.** You change both transfers to lock the smaller wallet id first. Why can't they deadlock any more? What happens instead when they run at the same time?

**Q3.** Measured: 40 random transfers, unordered: 23 deadlocks and 10.3 s; ordered: 0 deadlocks and 0.7 s. Why was the unordered batch so much slower, and why was the money total still correct?

Answers and marking guide: [answers/L9](../answers/L09-deadlocks.md).
