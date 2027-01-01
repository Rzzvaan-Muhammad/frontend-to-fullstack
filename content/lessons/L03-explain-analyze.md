---
id: L3
title: "EXPLAIN ANALYZE"
tier: 1
tierName: Database fundamentals
minutes: 120
practice: practice-nest/src/orders
check: npm run explain -- --set=l3
remember: "Compare estimated rows with actual rows: a big gap means stale statistics (run ANALYZE) and usually the wrong join type. Numbers in parallel plans are per loop, and 'external merge Disk' means the sort didn't fit in work_mem."
---


## The picture first

A GPS plans a route before you drive, using its map: "this side street is empty, take it". The map is a year old, and today the street is jammed.
Postgres does the same. The **planner** picks a plan from its statistics (how many rows it *thinks* each step returns). `EXPLAIN ANALYZE` then drives the route and shows the **actual** rows and time next to the guesses.
When the guess and the actual are far apart (1 row expected, 300,000 found), the map is stale: run `ANALYZE` and the planner picks a better route.

## Definition (for interviews)

`EXPLAIN` shows the plan Postgres chose (a tree of steps with *estimated* cost and rows). `ANALYZE` runs the query and adds what *actually* happened: real rows, real time, and loops. `BUFFERS` adds pages touched. A plan is Postgres's guess; EXPLAIN ANALYZE shows the guess next to reality.

## Read it as a tree, bottom-up

```
Limit  (cost=14542.50..14544.60 rows=18) (actual time=61.2..66.1 rows=17 loops=1)   ← 4. keep 20
  ->  Gather Merge (Workers Launched: 2)                                             ← 3. merge workers
        ->  Sort  (Sort Key: created_at DESC, quicksort Memory: 25kB)              ← 2. sort
              ->  Parallel Seq Scan on orders  (actual rows=6 loops=3)               ← 1. read every page
                    Filter: (customer_id = 777)
                    Rows Removed by Filter: 333328
                    Buffers: shared hit=8334
Execution Time: 66.144 ms
```

The most indented line runs first; each `->` feeds the line above.

| Part | Means |
| --- | --- |
| `cost=0.42..88.79` | Estimated effort (startup..total), arbitrary units, not ms. Compare plans only |
| `rows=21` | Estimated rows, from table statistics |
| `actual time=0.074..0.367` | Real ms to first row..last row, **per loop** |
| `rows=17` (in actual) | Real rows, **per loop** |
| `loops=3` | Times this step ran: **multiply** time and rows by it |
| `Rows Removed by Filter` | Rows read then thrown away; big = missing index |
| `Index Cond` | Condition handled by the index |
| `Buffers: shared hit / read` | Pages from memory / from disk |
| `Sort Method: external merge Disk` | Sort spilled to disk |

**Rule 1:** compare estimated `rows=` with `actual rows=`; a 10× gap is usually the bug. **Rule 2:** multiply by `loops`. Above: 333,328 removed × 3 workers ≈ 1M rows read to return 17, the signature of a missing index.

## The three join methods (measured)

| Method | How it works | Best when | Measured |
| --- | --- | --- | --- |
| **Nested Loop** | For each left row, look up matches on the right | Left side small, right side indexed | 1 customer + orders: 1.1 ms |
| **Hash Join** | Load the smaller side into an in-memory hash table, stream the bigger side past it | Both sides large | 50k pending orders + emails: 78 ms (`Batches: 1` = fit in memory) |
| **Merge Join** | Both sides sorted on the key; walk them together like a zipper | Both inputs already sorted | Not captured on this data |

## Stale statistics: the bug EXPLAIN ANALYZE catches (measured)

```
-- 300,000 new REFUND orders, statistics not refreshed
Nested Loop  (cost=0.72..15.26 rows=1) (actual time=0.05..438.1 rows=300000 loops=1)
  ->  Index Scan using idx_orders_status on orders o  (rows=1) (actual rows=300000)
  ->  Index Scan using customers_pkey on customers c  (actual rows=1 loops=300000)
Execution Time: 449.359 ms

ANALYZE orders;   -- refresh statistics

Hash Join  (rows=300950) (actual rows=300000)
Execution Time: 148.708 ms   -- 3× faster: same data, same indexes
```

Postgres believed there were no REFUND rows, estimated 1, and picked a Nested Loop that then ran 300,000 times. Autovacuum normally refreshes statistics, but after a bulk load it may not have run yet.

## Sorts that spill to disk (measured)

Sorting 1M orders by `total`: with `work_mem = 4MB`, `external merge Disk: 25488kB`, 799 ms; with 128 MB, `quicksort Memory: 63639kB`, 621 ms. `work_mem` is per sort or hash step, per connection. Fixes, best first: avoid the sort (an index in that order, or a `LIMIT`), sort fewer rows, then raise `work_mem` carefully.

## Plain SQL

```
EXPLAIN SELECT …;                                  -- plan only
EXPLAIN (ANALYZE) SELECT …;                        -- runs it
EXPLAIN (ANALYZE, BUFFERS) SELECT …;               -- + pages
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT …;  -- machine-readable
ANALYZE orders;                                    -- DIFFERENT: refresh statistics

BEGIN; EXPLAIN ANALYZE DELETE FROM orders WHERE …; ROLLBACK;   -- analyze a write safely
```

## The code in both stacks

NestJS · EXPLAIN a query builder

```
const qb = latestOrdersForCustomer(ds, 777);
const [sql, params] = qb.getQueryAndParameters();
const plan = await ds.query(
  `EXPLAIN (ANALYZE, BUFFERS) ${sql}`, params);
```

NestJS · log slow queries

```
// data-source.ts
maxQueryExecutionTime: 100, // log queries > 100 ms
```

FastAPI (optional)

```
stmt = select(Order).where(Order.customer_id == 777)
sql = stmt.compile(dialect=postgresql.dialect(),
    compile_kwargs={"literal_binds": True})
res = await session.execute(
    text(f"EXPLAIN (ANALYZE, BUFFERS) {sql}"))
# literal_binds: debugging only, never user input
```

## Gotchas

- **`ANALYZE` ≠ `EXPLAIN ANALYZE`.** One refreshes statistics; the other runs a query and shows its plan.
- **`EXPLAIN ANALYZE` really executes.** Wrap writes in `BEGIN … ROLLBACK`.
- **First run is colder** (`read=`); later runs hit memory (`hit=`). Compare warm runs.
- **Per-loop numbers:** always multiply by `loops`.
- **`cost` is not ms.**
- **Use realistic data.** On 100 rows every plan is a Seq Scan and fast.
- **Run `ANALYZE` after bulk loads** (your seed script does).

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Estimated `rows=1`, actual 300,000 | Stale statistics | `ANALYZE` |
| Big `Rows Removed by Filter` | Missing index | Right index (L2) |
| Nested Loop with huge `loops` | Bad estimate or unindexed inner side | `ANALYZE`, index the join column |
| `external merge Disk` | Sort > `work_mem` | Avoid the sort; raise `work_mem` carefully |
| `Hash … Batches` > 1 | Hash > `work_mem` | Same |

**Say it in an interview:** "I read plans bottom-up and compare estimated rows with actual rows. A big gap usually means stale statistics, which make the planner pick the wrong join, like a nested loop that runs 300,000 times; I fix that with ANALYZE. Then I look for large 'Rows Removed by Filter', which means a missing index, and for sorts or hashes spilling to disk. I multiply per-loop numbers by loops, and I wrap EXPLAIN ANALYZE of writes in a transaction I roll back."

#### S2 index attempt 1: `(customer_id, total)`, ignored by Postgres

Your migration `AddC2Indexes` created `idx_customers_id_total ON orders (customer_id, total)`. S2 is `ORDER BY total LIMIT 100` over **all** orders, with no customer filter. The index is sorted by customer first, so the smallest totals are scattered across every customer's section: there's no single ordered run of totals to read. Verified: Postgres still does a Parallel Seq Scan + top-N sort (~110 ms); the index isn't used at all. Your 62 → 80 ms is run-to-run variation, not an effect of the index. This is the leftmost-prefix rule from L2: the index's first column must match what the query filters or sorts on first.

**Fix:** `CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_orders_total" ON "orders" ("total")`. Measured: Index Scan, no Sort, ~100 pages, about 1 ms cold and 0.04 ms warm. Also name it after its table: `idx_orders_…`, not `idx_customers_…`.

#### S2 index attempt 2: `("total")`, right column, risky name

Changed the column to `total` but kept the name `idx_customers_id_total`. Verified on a real Postgres: applied cleanly (revert, then run), S2 becomes an **Index Scan, 103 pages, 0.06 ms** ✅. But if the old `(customer_id, total)` index still exists under that name, `CREATE INDEX … IF NOT EXISTS` checks only the **name**, silently skips, and reports success: the old index stays and S2 remains a Seq Scan (~94 ms). Lesson: when you change an index's columns, change its name (`idx_orders_total`).

**S1 with the same index:** an Index Scan reading 1,000,565 pages, 621 ms, no faster than sorting. Reading all 1M rows in index order means one table-page visit per row. An index for ORDER BY pays off with LIMIT (a few rows), not for the whole table.

Answer each one in your own words first, then open the model answer.

## Practice

Goal: **read plans**, not just run them. For each experiment, look at the full plan (`--full`), read it **bottom-up**, and answer the 3 questions:

1. **Is it reading the whole table?** A Seq Scan with a big `Rows Removed by Filter` means a missing index.
2. **Was the guess right?** Compare estimated `rows=` with `actual … rows=`.
3. **Is any step repeating a lot?** Check `loops=`, and multiply.

### What's already built for you

| File | What it is |
|---|---|
| `src/orders/orders.queries.ts` | New L3 queries: `ordersWithEmail` (a join), `customerWithOrders`, `allOrdersByTotal`, `topOrdersByTotal`, and the `L3_QUERIES` list |
| `GET /orders/with-email?status=PENDING&limit=5` | A TypeORM **join** endpoint (orders + customer email) |
| `scripts/explain.ts` | Now takes `--set=l3`, `--full` and `--work-mem=4MB`. New columns: **Est rows** (the guess), **Act rows** (reality), **Max loops**. Flags `⚠ estimate off >10×` |
| `scripts/stale-stats.ts` | `npm run stale -- status / make / fix / reset`: reproduces and fixes stale statistics |

```bash
cd practice-nest
curl 'localhost:3000/orders/with-email?status=pending&limit=5'
npm run explain -- --set=l3          # summary table
npm run explain -- --set=l3 --full   # + every full plan (read these!)
```

### Experiments

**1. Join methods (J1, J2).** Run `npm run explain -- --set=l3 --full`. Find the join line in each plan:
- **J1** (50k pending orders + emails): which join method? Which side is put into the `Hash`?
- **J2** (one customer + their orders): which join method? Why is it the right choice here?

**2. Stale statistics (J3).** This is the bug from the lesson.
```bash
npm run stale -- make                 # 300k REFUND orders, statistics NOT refreshed
npm run stale -- status               # planner THINKS 1, REAL 300,000
npm run explain -- --set=l3 --full    # look at J3
npm run stale -- fix                  # ANALYZE orders
npm run explain -- --set=l3 --full    # look at J3 again
npm run stale -- reset                # clean up (deletes REFUND rows, autovacuum back on)
```
For J3, before and after `fix`: the join method, Est vs Act rows, Max loops, pages and time.

**3. Sorts and memory (S1).** Postgres's default `work_mem` is **4MB**.
```bash
npm run explain -- --set=l3 --full                    # S1: what does "Sort Method" say?
npm run explain -- --set=l3 --full --work-mem=128MB   # S1 again
```
Read `Sort Method` in both. Then the real question: **would you raise `work_mem` in production to fix this? Why not?**

**4. Fix S2 the right way: your task.**
S2 asks for only the 100 smallest totals, but it still reads the **whole table** (Seq Scan) to find them.
- Write a **new migration** with an index that lets Postgres read the 100 smallest totals **directly**, without a sort. Remember: `CREATE INDEX CONCURRENTLY IF NOT EXISTS`, `transaction = false`, a proper name, and `DROP INDEX IF EXISTS` in `down()`.
- Rerun the explain. What happened to S2? **And to S1?**
- Run the seed again: did your new index cost write time?

**5. Slow-query logging: your task.**
In `src/data-source.ts`, add `maxQueryExecutionTime: 100` (log any query slower than 100 ms). Start the app, call `curl 'localhost:3000/orders/with-email?status=delivered&limit=500'` and the other endpoints, and find which one TypeORM logs as slow.

**6. Check yourself.** Paste your `npm run explain` output into the lesson page's checker box, compare it with the numbers above, and answer the check questions on the page.

## Check questions

**Q1.** A plan shows `Nested Loop (cost=0.72..15.26 rows=1) (actual … rows=300000 loops=1)` and the inner Index Scan shows `loops=300000`. What went wrong, why a Nested Loop, and what single command fixes it?

**Q2.** `Parallel Seq Scan … (actual … rows=6 loops=3)` with `Rows Removed by Filter: 333328`. Total rows read, rows returned, and what the ratio tells you?

**Q3.** `Sort Method: external merge Disk: 25488kB`: what is happening, and why is "raise `work_mem` to 1GB" risky in production?

Answers and marking guide: [answers/L3](../answers/L03-explain-analyze.md).
