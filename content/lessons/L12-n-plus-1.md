---
id: L12
title: "N+1 queries"
tier: 3
tierName: How the ORM behaves underneath
minutes: 150
practice: practice-nest/src/n1
check: npm run l12:check
remember: "One query for the list plus one per row is N+1. Load related rows with a join (relations + take) or one batched IN query grouped in a Map, or DataLoader in GraphQL: the count stays at 1\u20132 for any page size."
---


## The picture first

You need 100 items from the stockroom. The slow way: one trip per item, 100 trips. The fast way: one list, one trip, everything in one basket.
An **N+1** is the slow way in code: 1 query for the list of customers, then 1 more query **per customer** for their orders. 100 customers means 101 round trips to the database.
The fixes all make it 2 trips: a **JOIN**, or one `IN (…)` query for all the orders, grouped in a Map, or a **DataLoader** that collects the ids first.

## Definition (for interviews)

An N+1 is a list endpoint that sends 1 query for the parent rows and then 1 more query per row for its children, so the number of database round trips grows with the page size instead of staying at 1 or 2.

**Picture:** a waiter with 3 tables (Ali, Sara, Omar). The N+1 waiter walks to the kitchen once for the table list, then once more for *each* table's food: 4 trips. A good waiter takes one list of all 3 tables' orders and comes back with one tray: 2 trips. Each trip is quick; the number of trips is the problem.

## Measured on your data (50,000 customers, 1M orders, ~19 orders each; page of 100 customers)

| Approach | Queries | Time | Result |
| --- | --- | --- | --- |
| A · loop: `await orderRepo.find()` per customer | 101 | 57–81 ms | 100 customers, 1,911 orders |
| B · same with `Promise.all` | 101 | 27–45 ms (uses all 10 pool connections at once) | same |
| C · `find({ relations: { orders: true }, take: 100 })` (JOIN) | 2 | 16–18 ms | same, 1,911 joined rows |
| E · customers, then `orders WHERE customer_id IN (…)` | 2 | 8–14 ms | same |
| F · DataLoader: 100 "resolvers" each call `load(id)` | 2 | 7–9 ms | same |
| D · `relationLoadStrategy: 'query'` | 3 | 421–550 ms (200 customers: 1,640 ms) | same, but slow (see gotchas) |
| G · query builder `leftJoinAndSelect` + `.limit(100)` | 1 | 1 ms | 7 customers, 100 orders (wrong data) |
| N+1 with **no index** on `orders.customer_id` | 101 | ~35 ms each → ~3.5 s | each child query is a Seq Scan of 1M rows |

The scratch database runs on the same machine, so one round trip is about 0.3 ms. On a cloud database a round trip is typically 1–2 ms, so 101 queries spend roughly **100–200 ms just waiting on the network**, before any work. That is why N+1 looks fine on your laptop and is slow in production.

**Remember in one line.** N+1 costs round trips: the query count grows with the page size. Fix it so the count stays at 1–2, whatever the page size.

## Mechanism: the three fixes

1. **JOIN** (`relations` / `leftJoinAndSelect`): one result with a row per *order*, customer columns repeated on each. TypeORM folds the rows back into objects. With `take`, TypeORM first runs `SELECT DISTINCT` ids, then the JOIN (2 queries).
2. **Batch with IN**: query 1 gets the customers, query 2 gets `orders WHERE customer_id IN (1..100)` (one Bitmap Index Scan, ~5 ms), then you group the orders by `customer_id` in a `Map`.
3. **DataLoader** (GraphQL): each resolver calls `loader.load(id)`; DataLoader waits until the current tick ends, collects every id asked for, and calls your batch function *once* with all of them: the same IN query, without the resolvers knowing about each other.

## The SQL

```
-- N+1: the same statement 100 times, only the parameter changes
SELECT * FROM orders WHERE customer_id = $1;   -- $1 = 1, then 2, then 3 … 100

-- JOIN: one trip, one row per order
SELECT c.id, c.email, o.id AS order_id, o.total
FROM (SELECT * FROM customers ORDER BY id LIMIT 100) c        -- limit the PARENTS first
LEFT JOIN orders o ON o.customer_id = c.id;

-- Batch: two trips, no repeated customer columns
SELECT * FROM customers ORDER BY id LIMIT 100;
SELECT * FROM orders WHERE customer_id = ANY($1);             -- $1 = '{1,2,…,100}'
```

NestJS + TypeORM (bug → fixes)

```
// Customer needs the reverse side (an entity change, no migration):
@OneToMany(() => Order, (o) => o.customer) orders: Order[];

// BUG: 1 + N queries
const cs = await customers.find({ order: { id: 'ASC' }, take: 100 });
for (const c of cs) c.orders = await orders.find({ where: { customerId: c.id } });

// FIX 1: JOIN (use take/skip, never .limit() with a join)
customers.find({ relations: { orders: true }, order: { id: 'ASC' }, take: 100 });

// FIX 2: batch with IN + a Map
const cs = await customers.find({ order: { id: 'ASC' }, take: 100 });
const os = await orders.find({ where: { customerId: In(cs.map((c) => c.id)) } });
const byCustomer = new Map<number, Order[]>();
for (const o of os) {
  const list = byCustomer.get(o.customerId) ?? [];
  list.push(o);
  byCustomer.set(o.customerId, list);
}
for (const c of cs) c.orders = byCustomer.get(c.id) ?? [];

// FIX 3: DataLoader (one per request!)
const loader = new DataLoader<number, Order[]>(async (ids) => {
  const os = await orders.find({ where: { customerId: In([...ids]) } });
  const by = new Map<number, Order[]>();
  for (const o of os) by.set(o.customerId, [...(by.get(o.customerId) ?? []), o]);
  return ids.map((id) => by.get(id) ?? []);   // same order as ids
});
```

FastAPI + SQLAlchemy (optional)

```
# BUG: in async SQLAlchemy a lazy load inside a loop
# doesn't even run: it raises MissingGreenlet
for c in customers:
    c.orders            # error (sync: 1 query each)

# FIX 1: JOIN
stmt = select(Customer).options(joinedload(Customer.orders)).limit(100)
rows = (await s.execute(stmt)).unique().scalars().all()
#   .unique() is required for collections

# FIX 2: batch with IN (the usual choice)
stmt = select(Customer).options(selectinload(Customer.orders)).limit(100)

# Make N+1 impossible by default:
orders = relationship(back_populates="customer", lazy="raise")
```

## Which fix when

| Fix | Queries | Good for | Watch out |
| --- | --- | --- | --- |
| JOIN | 1 (2 with `take`) | One child collection, small children | Parent columns repeated per child; two collections multiply (20 orders × 10 payments = 200 rows per customer) |
| Batch with IN | 1 per relation level | REST list endpoints, several collections | Group with a `Map`, not `filter` inside `map` |
| DataLoader | 1 per relation per tick | GraphQL field resolvers | A new loader per request (it caches); return results in the same order as the ids |

## Gotchas

- **`.limit()` with a join limits joined *rows*, not customers** (measured: 7 customers, 100 orders). Use `.take()`/`.skip()`: TypeORM then pages the parent ids first.
- **`relationLoadStrategy: 'query'` is slow in TypeORM 0.3.31**: the SQL is a fine IN query (~5 ms), but matching children to parents in JavaScript grows with customers × orders: 50 ms (25 customers), 550 ms (100), 1,640 ms (200). Your old DataLoader note used `posts.filter(...)` per id: the same problem. Group with a `Map`.
- **`Promise.all` doesn't fix N+1.** It's still 101 queries; it only runs 10 at a time, and holds the whole pool (L10) while it does.
- **Index the foreign key.** A foreign key is a rule, not an index (L2). Without `idx_orders_customer_id`, every child query is a 1M-row Seq Scan: N+1 × Seq Scan ≈ 3.5 s.
- **The relation needs both sides declared** (`@ManyToOne(() => Customer, (c) => c.orders)` and `@OneToMany`) before `relations: { orders: true }` works. No migration needed: the column already exists.
- **`eager: true` and lazy (`Promise<Order[]>`) relations hide the queries:** eager loads on every `find`; lazy fires a query on each `await c.orders` in a loop (N+1 again).
- **How to catch it:** count queries per request (SQL log, a test that asserts the count, APM). The symptom is the same SQL repeating with a different parameter.

**Say it in an interview:** "N+1 is when a list endpoint runs one query for the parents and one per parent for the children, so round trips grow with page size. On 100 customers I measured 101 queries; with a JOIN or a batched `IN` query it was 2. For REST I usually batch with IN and group in a Map, or JOIN when there's one small collection; with joins I page by parent ids, because LIMIT on a join cuts rows, not parents. In GraphQL I use a per-request DataLoader. And the foreign key must be indexed, or each child query is a full scan."

Answer each one in your own words first, then open the model answer.

## Practice

Your code goes in:
- `practice-nest/src/orders/customer.entity.ts` and `order.entity.ts` (step 2: the relation)
- `practice-nest/src/n1/n1.service.ts` (steps 3 and 4)
- `practice-nest/src/n1/orders-loader.ts` (step 5: your own tiny DataLoader)

The check script changes no data. It needs the seeded `customers` + `orders` (from L2: `npm run seed:orders`).

Type the code yourself (no autocomplete), and be able to say what each line does.

### Run it

```bash
cd practice-nest
npm run start:dev        # terminal 1
npm run l12:check        # terminal 2: after every change
```

Every `/n1/...` endpoint sends back the header **`X-Query-Count`**: the number of SQL statements that request took.
```bash
curl -s -D - 'localhost:3040/n1/customers-buggy?limit=5' -o /dev/null | grep -i x-query
```

All 4 endpoints return the same data: the first `limit` customers by id, each with **all** their orders, sorted by id.
The checker compares your answer with plain SQL, so a fast but wrong answer fails.

---

### Step 1: see the N+1 (no code)

| Page size | Queries (buggy) |
|---|---|
| 20 | 21 |
| 100 | 101 |

**Write down:** where do the 101 come from?
(Pattern: "First 1 query loads ___. Then the loop sends ___ for each customer. That's why the count grows with ___.")

### Step 2: the relation (your code)
In `customer.entity.ts`:
```ts
@OneToMany(() => Order, (o) => o.customer)
orders: Order[];
```
and in `order.entity.ts` point the other side back: `@ManyToOne(() => Customer, (c) => c.orders)`.
**No migration:** the `customer_id` column already exists. This only tells TypeORM how the two tables connect.

### Step 3: `customersJoin()`: one JOIN (your code)
```ts
const page = await this.customers.find({ relations: { orders: true }, order: { id: 'ASC' }, take: limit });
```
then sort each customer's orders by id **in JavaScript** and return `page.map((c) => shape(c, sorted))`.

Target: **≤ 2 queries** at limit 20 and 100, and the right 100 customers.

⚠️ **Two traps, both measured while building this:**
| You write | You get | Why |
|---|---|---|
| query builder `.leftJoinAndSelect(...).limit(100)` | **7 customers** | LIMIT counts joined rows (1 per order), not customers |
| `find({ ..., order: { orders: { id: 'ASC' } }, take: 20 })` | **2 customers** | TypeORM puts `orders.id` into its first `SELECT DISTINCT`, so `take` counts (customer, order) pairs |

### Step 4: `customersBatch()`: IN + a Map (your code)
1. the page of customers (1 query)
2. `orders.find({ where: { customerId: In(ids) }, order: { id: 'ASC' } })` (1 query)
3. group by `customerId` in a `Map<number, Order[]>`
4. `page.map((c) => shape(c, byCustomer.get(c.id) ?? []))`

Target: **exactly 2 queries** at 20, 100 and 500.

### Step 5: your own DataLoader (your code, `orders-loader.ts`)
`feed()` asks for each customer's orders **separately and at the same time**, like a GraphQL `Customer.orders` resolver.
Make `load(id)` wait and batch:
1. `load(id)` pushes `{ id, resolve, reject }` into a queue and returns a Promise
2. the **first** `load()` of a batch calls `queueMicrotask(flush)`
3. `flush()` runs **one** `In(ids)` query, groups with a Map, resolves each Promise with its own list (or `[]`)
4. on an error, reject every waiting Promise

Target: limit 100 → **2 queries** (the page + 1 batch).

Done = `3/3 steps passing (3, 4, 5). L12 practice done 🎉`

---

### What a FAIL usually means

| Message | Mechanism |
|---|---|
| `101 queries (want ≤ 2)` | still a query inside a loop or per `load()` |
| `7 customers came back, want 100` | `.limit()` on a JOIN, or ordering by the joined column with `take` |
| `customer 12 has 0 orders, want 9` | you grouped by the wrong key, or forgot customers with no orders (`?? []`) |
| `total is a string` | bigint comes back as text: `Number()` (L4) |
| `the Customer.orders relation is missing` | step 2 not done, or `@ManyToOne` not pointing back |

### Check questions
See the handbook / course page for L12: Q1 (where 51 queries come from), Q2 (`.limit()` with a join), Q3 (why a GraphQL resolver can't see the other customers, and how DataLoader batches).
Model answers: `docs/answers/L12.md`.

## Check questions

**Q1.** A `GET /customers?limit=50` page shows each customer with their orders. The SQL log shows 51 queries. Explain step by step where they come from, then name two fixes and how many queries each sends.

**Q2.** A teammate writes `createQueryBuilder('c').leftJoinAndSelect('c.orders', 'o').limit(10).getMany()` and gets back 1 customer instead of 10. Why, and what's the fix?

**Q3.** In a GraphQL API, the `Customer.orders` field resolver runs once per customer. A query for 100 customers sends 101 queries. Why can't the resolver see the other customers, and how does DataLoader turn this into 2 queries?

Answers and marking guide: [answers/L12](../answers/L12-n-plus-1.md).
