---
id: L21
title: "Answers: caching"
---

## Fill-in table

| Time | Request | Cache before | What happens | Cache after |
|---|---|---|---|---|
| 10:00:00 | GET stats | empty | miss → compute (300 ms) → store | stats, expires 10:01:00 |
| 10:00:10 | GET stats | stats | hit → return (~1 ms) | stats (unchanged) |
| 10:00:30 | POST order | stats | INSERT commits, then delete the key | empty |
| 10:00:31 | GET stats | empty | miss → compute fresh numbers → store | new stats, expires 10:01:31 |

## Q1 · model answer (5 points)

Read: look up the key in the cache; on a hit return it; on a miss run the expensive query, store the result under the key with a TTL, and return it. Write: change the database (commit), then delete the cache key, so the next read misses and recomputes from the new data. Delete **after** the commit because deleting first opens a race: between your delete and your commit, another request can miss, read the **old** rows (your write isn't visible yet), and put that stale result back in the cache, where it stays until the TTL ends.

**Marking guide**
- 1 pt: read path (hit returns; miss computes, stores with TTL)
- 1 pt: write path (commit, then delete the key)
- 3 pts: the race when deleting before the commit (a concurrent miss re-caches old data)

## Q2 · model answer (5 points)

A cache stampede (thundering herd): the hot key expires at 09:00, so every request in that moment misses at the same time, and each one runs the same expensive query. The database does N copies of the same work (measured: 50 requests → 50 identical 300 ms queries), CPU spikes, and the queries slow each other down. Fixes (any two): single-flight (one request computes, the others await the same promise or a short lock); serve stale while one request refreshes in the background; refresh the value proactively before it expires; add random jitter to TTLs so keys don't expire together; precompute it with a materialized view refreshed on a schedule.

**Marking guide**
- 1 pt: names it (stampede / thundering herd / dogpile)
- 2 pts: the mechanism: many simultaneous misses → N identical expensive queries
- 2 pts: two valid fixes

## Q3 · model answer (5 points)

Each instance has its own copy. The update request landed on one instance (say B), which wrote to the database and deleted the key **in its own memory**. Instances A, C and D still hold the old profile until their TTL expires. The load balancer sends each refresh to any instance, so the user sees the new profile when they hit B (or an instance whose copy expired) and the old one otherwise: "sometimes". Fix: one shared cache (Redis) so a single delete invalidates it for everyone; or broadcast invalidations (Redis pub/sub) to every instance; or keep only very short TTLs in local memory; and for a user's own data, read-your-writes (skip the cache right after their own write).

**Marking guide**
- 2 pts: per-instance copies; the invalidation only reached the instance that handled the write
- 1 pt: the load balancer explains "sometimes"
- 2 pts: a shared cache (Redis) or broadcast invalidation (or short TTLs / read-your-writes)
