---
id: L2
title: "Answers: Indexes"
---

## Q1 · model answer (5 points)

**(a) Yes, fully.** The equality on the leading column jumps to customer 7's slice of the index; within it, entries are already ordered by `created_at`, so Postgres reads backwards and stops after 20. No sort step.

**(b) No.** `created_at` isn't the leading column. Recent orders are scattered under every customer, so there's no single range to read. Expect a Seq Scan (measured: 82 ms).

**(c) Partly.** The index narrows to customer 7's rows using `customer_id`; `status` isn't in the index, so each of those rows is fetched and filtered. Fine when one customer has few orders.

**Marking guide**
- 2 pts: (a) fully: leading column equality, entries already ordered by created_at, read backwards, stop at 20, no sort
- 2 pts: (b) no: created_at isn't the leading column, no single range → Seq Scan
- 1 pt: (c) partly: narrows by customer_id, status filtered on those rows

## Q2 · model answer (5 points)

**Not a bug: the planner is right.** DELIVERED matches about 90% of rows. Using the index means reading the index, then jumping to a heap page for each of 900k rows, revisiting the same pages many times in random order. A Seq Scan reads all 8,334 pages once, sequentially. When a query returns a large share of the table, the sequential read is cheaper. An index pays off when the filter is selective (PENDING, 5%, used a Bitmap Index Scan).

**Marking guide**
- 1 pt: not a bug, the planner is right
- 3 pts: ~90% of rows → index = random heap page visits for each row vs one sequential read of all pages
- 1 pt: indexes pay off for selective filters

## Q3 · model answer (5 points)

Plain `CREATE INDEX` takes a lock that **blocks every INSERT, UPDATE and DELETE** on the table until the build finishes, which can be minutes on 50M rows, so checkout stalls. Use `CREATE INDEX CONCURRENTLY`: it builds without blocking writes (slower, scans the table twice). It can't run inside a transaction, so the TypeORM migration class sets `transaction = false`, and the data source sets `migrationsTransactionMode: 'each'` (TypeORM's default runs all migrations in one transaction and refuses the opt-out). If it fails, it leaves an INVALID index you must drop before retrying.

**Marking guide**
- 2 pts: plain CREATE INDEX blocks writes for the whole build → checkout stalls
- 2 pts: CREATE INDEX CONCURRENTLY doesn't block writes (slower, two passes)
- 1 pt: it can't run in a transaction: transaction = false + migrationsTransactionMode 'each'
