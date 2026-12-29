---
id: L14
title: "Answers: session lifecycle"
---

> Try first. Points go to the mechanism: which connection, which transaction, which lock.

## Fill-in table

| Statement | Which connection / transaction | Committed? |
|---|---|---|
| INSERT shop_orders | a pool connection, autocommit (its own implicit transaction) | yes, immediately |
| UPDATE shop_products (fails) | another connection, StockService's own `ds.transaction` | no, rolled back |

## Q1 · model answer (5 points)

First `orders.create()` ran the INSERT through `this.ds.manager`, i.e. on a pool connection in autocommit, so it committed as soon as the statement finished. Then `stock.reserve()` opened its **own** transaction on another connection; its UPDATE broke `CHECK (stock >= 0)` (error 23514), so that transaction rolled back, but a rollback only undoes statements in its own transaction, and the INSERT was already committed elsewhere. That's why the order row stayed. Change: open one `ds.transaction(async (m) => …)` in the checkout and call `orders.createWith(m, …)` and `stock.reserveWith(m, …)` with that same `m`; turn the 23514 into a `BadRequestException` and **throw** it inside the callback, so the whole transaction (INSERT included) rolls back.

**Marking guide**
- 2 pts: INSERT committed on its own (autocommit / separate connection)
- 1 pt: the failing UPDATE was in a different transaction, so its ROLLBACK can't touch the INSERT
- 1 pt: one transaction with the same EntityManager passed to both services
- 1 pt: the error must be thrown inside the callback to roll back (not caught and returned)

## Q2 · model answer (5 points)

Each request's `UPDATE shop_products SET stock = stock - 1 WHERE id = mug` takes a row lock on the mug that is held until COMMIT. In the buggy version COMMIT comes after the 500 ms email, so request 2's UPDATE waits for request 1's commit, request 3 waits for request 2, and so on: the 20 run one after another, about 20 × 500 ms = 10 s (measured 10,058 ms). It isn't ~1 s (two waves of the pool's 10) because the bottleneck is the single row lock, not the pool; the waiting requests even hold pool connections while they wait. With 20 different products there's no shared row lock, so it's limited by the pool: 10 run, 10 wait for a free connection → about 2 × 500 ms ≈ 1 s. With the email after the commit: ≈ 0.5 s either way.

**Marking guide**
- 2 pts: the row lock on the same stock row is held until COMMIT, which is after the email
- 1 pt: so they serialize: 20 × 500 ms
- 1 pt: why not 1 s (pool waves): the lock is the bottleneck, not the pool
- 1 pt: different products → pool-bound, ~2 waves ≈ 1 s

## Q3 · model answer (5 points)

(1) **Locks and pool held across the network**: every request holds a connection and all its row locks until the end, including the Stripe call (hundreds of ms to seconds), so hot rows serialize (measured: 10 s for 20 orders) and the pool (10) runs out: other requests wait or time out. (2) **It doesn't even give atomicity for Stripe**: a ROLLBACK can't undo a card charge, so you can end up charged with no order, or with an order rolled back after the charge. Also: long transactions keep old row versions alive (VACUUM can't clean them, L10) and can hit `idle_in_transaction_session_timeout`. Instead: one short transaction per business action around the DB writes only; call Stripe outside it with an idempotency key, and record the outcome in another short transaction (L11 pattern: claim → commit → call → save), or use an outbox (L22) for "must happen" side effects.

**Marking guide**
- 2 pts: locks/pool held during network calls → serialization or pool exhaustion (with mechanism)
- 1 pt: rollback can't undo the external charge
- 1 pt: a third valid issue (VACUUM/MVCC bloat, idle timeout, long snapshot)
- 1 pt: the right alternative (short transactions + idempotency key / claim-commit-call-save / outbox)
