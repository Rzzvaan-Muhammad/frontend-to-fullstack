---
id: L14
title: "Session lifecycle: one request, one unit of work"
tier: 3
tierName: How the ORM behaves underneath
minutes: 120
practice: practice-nest/src/lifecycle
check: npm run l14:check
remember: "One business action = one transaction, shared by every service it calls. Keep it as short as the database work: never wait on the network inside it."
---

## The picture first

A shop counter with one till drawer. To sell a lamp you write the order slip **and** take the lamp off the shelf. If the shelf is empty, you tear up the slip: both or neither.

Now imagine two clerks: one writes slips, the other takes lamps. They don't talk. The slip clerk files the slip, the shelf clerk finds no lamp, and the customer leaves with "sorry, out of stock", but the slip is already in the drawer. That's two services with **two transactions**.

And a third mistake: the clerk keeps the till drawer open (and the lamp shelf locked) while he walks to the post office to mail the receipt. Everyone behind him waits.

## Idea 1: one action, one transaction

Each service that calls `this.ds.transaction(...)` or a repository on its own commits **on its own**. Chain two of them and a failure in the second can't undo the first.

**What happens when two services each use their own repository:**

1. `OrderService` saves the order through its repository: it takes its own pool connection and **commits right away**.
2. `StockService` changes the stock through another repository: **another connection, another commit**.
3. If step 2 fails, step 1 is already permanent: an order with no stock taken.

The fix: open **one** transaction at the top, and pass its manager (`m`) to every service (`…With(m)`).

| Step | `orders.create()` | `stock.reserve()` | Result |
|---|---|---|---|
| 1 | INSERT order → **COMMIT** | | order exists |
| 2 | | UPDATE stock - 999 → CHECK fails → ROLLBACK | stock untouched |
| end | | | customer told "out of stock", **order row stays** (measured) |

Fix: open **one** transaction at the top (the controller/service that owns the business action) and **hand its `EntityManager` down**, so both services run on the same connection and commit or roll back together.

> **Remember in one line:** if two writes must both happen or neither, they must run on one EntityManager inside one transaction.

## Idea 2: a transaction holds a connection and its locks until it ends

**What a transaction holds, and for how long:**

1. `BEGIN` takes one **connection** from the pool (10 in this app) and keeps it until `COMMIT`.
2. Every `UPDATE` **locks the rows it changed** (here: the mug's stock row) until `COMMIT`.
3. A network call inside the transaction means the connection and the locks stay held for the **whole call**.
4. Anyone who needs those rows waits, and the pool runs dry.

Click through it:

:::timeline

Measured: 20 customers buy the same mug. Each transaction updates the mug's stock (row lock), then waits 500 ms for an email provider, then commits.

| Version | 20 at once | Why |
|---|---|---|
| email **inside** the transaction | **10,058 ms** | the stock row stays locked for each 500 ms email, so the 20 queue up one by one |
| email **after** the commit | **549 ms** | the lock lives for a few ms; the 20 emails run side by side |

> **Remember in one line:** never wait on the network (HTTP, email, queue) while a transaction is open.

## 1. Definition (for interviews)

The **session/transaction lifecycle** is how long one request holds a database connection and transaction: it should span exactly one business action, be shared by every service that action calls, and end before any slow non-database work.

## 2. Mechanism

- `ds.transaction(cb)` takes a connection from the pool, sends `BEGIN`, runs `cb(m)`, sends `COMMIT` (or `ROLLBACK` if `cb` throws), and returns the connection.
- Only queries sent through **that** `m` are in the transaction. `this.ds.query`, `this.repo`, or another service's own `ds.transaction` take **other** connections (L7's trap, now across services).
- Row locks taken by `UPDATE` / `SELECT … FOR UPDATE` are held **until COMMIT/ROLLBACK**, not until the statement ends.
- `await somethingSlow()` inside `cb` = the connection is "idle in transaction" (L10): no work, but still holding the pool slot, the locks and the snapshot.
- SQLAlchemy has the same idea: one `AsyncSession` per request (a FastAPI dependency with `yield`), `async with session.begin():` around the write, and the slow call outside.

## 3. Plain SQL

```sql
BEGIN;
INSERT INTO shop_orders (product_id, qty, email) VALUES (1, 999, 'ali@example.com');
UPDATE shop_products SET stock = stock - 999 WHERE id = 1;   -- CHECK (stock >= 0) fails
ROLLBACK;                                                     -- the order row goes too
-- send the email here, after COMMIT, never between BEGIN and COMMIT
```

## 4. NestJS + TypeORM: the bug, then the fix

```ts
// BUG: two transactions
const orderId = await this.orders.create(productId, qty, email);  // commits
await this.stock.reserve(productId, qty);                         // own transaction, may fail

// FIX: one transaction, handed down
return this.ds.transaction(async (m) => {
  const orderId = await this.orders.createWith(m, productId, qty, email);
  try {
    await this.stock.reserveWith(m, productId, qty);
  } catch (e) {
    if (outOfStock(e)) throw new BadRequestException('out of stock'); // throw → ROLLBACK
    throw e;
  }
  return { orderId };
});

// BUG: email inside
await this.ds.transaction(async (m) => { ...; await sendReceiptEmail(email, id); });

// FIX: email after
const { orderId } = await this.ds.transaction(async (m) => { ...; return { orderId }; });
await sendReceiptEmail(email, orderId);
```

Passing `m` by hand works, but gets noisy in big apps. Two common upgrades: a library that keeps the current transaction in `AsyncLocalStorage` (for example `typeorm-transactional`, with a `@Transactional()` decorator), or a request-scoped "unit of work" provider. The rule stays the same: one action, one transaction, nothing slow inside.

## 5. FastAPI + SQLAlchemy 2.0 (optional)

```python
async def get_session():              # one session per request
    async with SessionLocal() as s:
        yield s

@app.post("/checkout")
async def checkout(body: Checkout, s: AsyncSession = Depends(get_session)):
    async with s.begin():             # one transaction for both writes
        order_id = await create_order(s, body)
        await reserve_stock(s, body)  # raises → the whole block rolls back
    await send_receipt_email(body.email, order_id)   # after the commit
```

## 6. Gotchas

| Gotcha | What happens | Do instead |
|---|---|---|
| each service opens its own transaction | partial writes on failure | one transaction at the top, pass `m` down |
| using `this.repo` inside `ds.transaction` | that query runs on another connection, outside | `m.getRepository(X)` / `m.query` |
| HTTP/email/queue call inside the transaction | locks and pool slots held for the whole call (measured 10 s for 20 orders) | do it after COMMIT (or via an outbox, L22) |
| catching the error inside the callback and returning normally | the transaction **commits** what ran so far | re-throw (or throw an HTTP error) to roll back |
| one transaction for the *whole* request "to be safe" | long locks, starved pool | as short as the DB work |
| request-scoped providers everywhere | a new instance graph per request (slower) | pass the manager, or use AsyncLocalStorage |

**Say it in an interview:** "I make one business action one transaction, opened by the service that owns the action and passed down as the EntityManager, so the order and the stock change commit or roll back together. And I keep it short: an open transaction holds a pool connection and its row locks, so a 500 ms email inside it made 20 orders take 10 seconds; after the commit it was half a second."

## 7. Practice

Code: `practice-nest/src/lifecycle/lifecycle.service.ts` (the services are in `shop.services.ts`). Run `npm run migration:run` once, then `npm run l14:check`.

1. **See it (no code).** `checkout-buggy` with 999 lamps (5 in stock) → **400, but an order row stays**. `receipt-buggy` × 20 → **~10 s**.
2. **Write down** why the 20 receipts took 20 × 500 ms (hint: which row do they all lock?).
3. **TODO `checkout()`**: one `ds.transaction`, both `…With(m, …)` calls, throw `BadRequestException` on `outOfStock(e)`. Target: 400 and **0 orders left**; a good order → 201, stock goes down.
4. **TODO `receipt()`**: DB work in the transaction, `sendReceiptEmail` after it. Target: 20 at once **< 900 ms**, **0** idle in transaction.

Done = `2/2 steps passing (2, 4)`.

| When the check says | It means |
|---|---|
| `orders left: 1 (want 0)` | one of the writes used its own connection/transaction |
| `HTTP 500 (want 400)` | the CHECK error (23514) wasn't turned into a 400 |
| `10000 ms` / `idle in transaction: 1` | the email is still inside the transaction |

## 8. Check questions

Fill in first (999 lamps, 5 in stock, buggy version):

| Statement | Which connection / transaction | Committed? |
|---|---|---|
| INSERT shop_orders | ___ | ___ |
| UPDATE shop_products (fails) | ___ | ___ |

**Q1.** In the buggy checkout, the customer gets "out of stock" but an order row remains. Explain step by step which transaction each statement ran in and why the order wasn't rolled back. What exactly do you change?

**Q2.** 20 people buy the same mug at once; each request locks the stock row, then waits 500 ms for an email, then commits. Why does it take ~10 s and not ~0.5 s or ~1 s? What would happen with 20 different products?

**Q3.** Your teammate wraps **every** request in one big transaction "so we never get partial writes", including calls to Stripe. Give two concrete problems (with mechanism) and what you'd do instead.

Answers and marking guide: [answers/L14](../answers/L14-session-lifecycle.md).
