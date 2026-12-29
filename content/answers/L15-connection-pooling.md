---
id: L15
title: "Answers: connection pooling"
---

## Fill-in table

| Time | Reports running | Waiting in the pool queue | Ping |
|---|---|---|---|
| 0.3 s | 10 | 20 (+ the ping) | waiting |
| 1.0 s | 10 (the second 10) | 10 (+ the ping) | waiting |
| 3.0 s | 0 | 0 | done (waited ≈ 2.7 s) |

(The ping joins the queue behind the 20 waiting reports, so it gets a connection only when the third wave starts, at about 2 s, plus the queue order: measured 2.7 s.)

## Q1 · model answer (5 points)

The reports each hold a pool connection for their whole run, and there are only 10. When the reports take all 10, every other query (including `SELECT 1`) waits in the pool's queue for a free connection: the 3 s is waiting for a seat, not database work, which is why CPU is low. Fixes: (1) a separate small pool for reports (bulkhead), so they can use at most, say, 3 connections and the main pool stays free; (2) a `connectionTimeoutMillis` on the reports pool so extra reports get a fast 503 instead of queuing forever; also good: run reports on a read replica (L24), or make the report query faster (indexes, L2–L3).

**Marking guide**
- 2 pts: connections are held for the whole report; with all 10 taken, other queries queue in the pool
- 1 pt: the wait isn't CPU work (explains the 20% CPU)
- 2 pts: two valid fixes (bulkhead pool, connection timeout + 503, replica, faster query)

## Q2 · model answer (5 points)

Each instance has its own pool: 12 × 10 = 120 possible connections, but Postgres allows `max_connections` = 100 (minus a few reserved for superusers/admin). Under load the instances open more than 100, and Postgres refuses the rest with error 53300. Ways out: (1) smaller pools per instance, so 12 × max + admin headroom < 100; (2) PgBouncer (or a managed pooler) in front, so many client connections share a small number of real server connections; (3) raising `max_connections` is possible but costs memory per connection and rarely adds throughput.

**Marking guide**
- 2 pts: pools are per instance; 12 × 10 = 120 > 100
- 1 pt: names the error (too many clients / 53300) as the server refusing new connections
- 2 pts: two valid ways out (smaller pools, PgBouncer/pooler; raising the limit only with its cost)

## Q3 · model answer (5 points)

More connections don't add CPU cores or disk: with 200 queries running at once on an 8-core server they compete for the same cores, locks and memory, so each one runs slower and total throughput often drops. Each connection is also a server process with its own memory (and `work_mem` per sort, L3), and 200 per instance quickly breaks `max_connections` when you have several instances. What to check first: **what holds the connections** (`pg_stat_activity`: long-running queries, "idle in transaction", leaked QueryRunners, network calls inside transactions), then fix that, and bulkhead the slow work.

**Marking guide**
- 2 pts: more connections ≠ more throughput (contention for cores/locks/memory)
- 1 pt: memory per connection and/or max_connections across instances
- 2 pts: check `pg_stat_activity` for what holds connections (slow queries, idle in transaction, leaks) before resizing
