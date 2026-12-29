---
id: L12
title: "Answers: N+1 queries"
---

## Q1 · model answer (5 points)

First 1 query loads the 50 customers. Then the code loops over them and, for each one, sends `SELECT … FROM orders WHERE customer_id = $1`: 50 more queries, each a separate round trip, so 51. Fix 1: JOIN (`relations: { orders: true }` with `take`): 1–2 queries. Fix 2: batch: customers, then `orders WHERE customer_id IN (…50 ids)`, grouped in a Map: 2 queries. Either way the count stays at 2 whether the page has 50 or 500 customers.

**Marking guide**
- 2 pts: 1 query for 50 customers + 1 per customer for orders = 51 round trips
- 2 pts: JOIN (relations + take): 1–2 queries; batch IN + Map: 2 queries
- 1 pt: the count no longer grows with page size

## Q2 · model answer (5 points)

The JOIN returns one row per order, with the customer repeated on each. `.limit(10)` is a plain SQL LIMIT, so it keeps the first 10 *joined rows*; if the first customer has 10+ orders, all 10 rows belong to them, and TypeORM folds them into 1 customer (measured: `.limit(100)` → 7 customers, 100 orders). Fix: `.take(10)`, which makes TypeORM first select 10 distinct customer ids, then join their orders; or in SQL, limit the customers in a subquery before joining.

**Marking guide**
- 3 pts: the JOIN returns one row per order; .limit is a SQL LIMIT on joined rows, which may all be one customer's
- 2 pts: .take(10) (distinct ids first) or limit customers in a subquery

## Q3 · model answer (5 points)

GraphQL calls the field resolver separately for each parent object, so each call only knows its own customer id and sends its own query: 1 + 100. DataLoader's `load(id)` doesn't query right away: it queues the id and returns a promise. When the current tick ends, it calls the batch function once with every queued id, which runs one `WHERE customer_id IN (…)` query, then resolves each promise with that customer's orders, in the same order as the ids. A new loader is created per request, so its cache doesn't leak data between users.

**Marking guide**
- 2 pts: each field resolver call only knows its own parent
- 3 pts: DataLoader queues ids during the tick, calls the batch function once with an IN query, and resolves each promise from a Map
