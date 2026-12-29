---
id: L3
title: "Answers: EXPLAIN ANALYZE"
---

## Q1 · model answer (5 points)

The planner **estimated 1 row but got 300,000**: its statistics are stale (collected before a bulk insert). For 1 row, a Nested Loop is the cheapest plan, so it chose one; with 300,000 real rows, the inner lookup ran 300,000 times. Fix: `ANALYZE orders;`. With correct estimates, the planner switches to a Hash Join (measured: 449 ms → 149 ms).

**Marking guide**
- 2 pts: estimated 1 row vs 300,000 actual: stale statistics
- 2 pts: for 1 row a Nested Loop is cheapest, so the inner scan ran 300,000 times
- 1 pt: ANALYZE orders → Hash Join

## Q2 · model answer (5 points)

Numbers are per loop, and there were 3 loops (the leader plus 2 workers). Read: about 333,334 × 3 ≈ **1,000,000** rows. Returned: 6 × 3 = 18 (17 after the limit). Reading a million rows to return 17 means the filter has no index to use: add an index on `customer_id` (with `created_at` for the sort).

**Marking guide**
- 2 pts: numbers are per loop: 3 loops → ~1M rows read
- 1 pt: 18 returned
- 2 pts: reading a million to return 18 = no usable index on the filter: add one

## Q3 · model answer (5 points)

The rows to sort didn't fit in `work_mem`, so Postgres wrote sorted chunks to temporary files and merged them, which is slower than an in-memory quicksort. Raising it to 1GB is risky because `work_mem` is allowed **per sort or hash step, per connection**: one complex query can use several, and 100 connections running them can exhaust the server's RAM. Better fixes: avoid the sort (an index in that order plus `LIMIT`), sort fewer rows, or raise `work_mem` only for that one session or query.

**Marking guide**
- 2 pts: the sort didn't fit in work_mem → temp files + merge
- 2 pts: work_mem is per sort/hash step per connection: many connections × steps can exhaust RAM
- 1 pt: better: avoid the sort (index + LIMIT) or raise it for one session
