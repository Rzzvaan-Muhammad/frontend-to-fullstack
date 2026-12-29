---
id: L17
title: "Answers: the event loop"
---

## Fill-in table

| Moment | Loop is doing | B's state |
|---|---|---|
| 0–300 ms | A's sync hash (nothing else can run) | arrived, not even read yet |
| 300 ms | B's handler (1 ms) | being served |
| B's total wait | | ≈ 290 ms (300 − 10, plus 1 ms of work) |

## Q1 · model answer (5 points)

`bcrypt.hashSync` with cost 12 runs for a few hundred ms of CPU **on the event-loop thread**. While it runs, the loop can't run any other callback: new requests (including the health check) aren't read or answered, timers fire late. With several logins at once they run one after another, so the health check can wait for several hashes and time out. Fix: the async version (`await bcrypt.hash(pw, 12)` or `crypto.scrypt`/`pbkdf2` promisified), which runs on libuv's thread pool, so the loop stays free; under heavy load raise `UV_THREADPOOL_SIZE` (up to your cores) or move hashing to worker threads/a separate service.

**Marking guide**
- 2 pts: sync CPU work runs on the single event-loop thread and blocks all other callbacks
- 1 pt: several logins queue one after another → the health check waits/times out
- 2 pts: async hashing on the thread pool (or workers), and why that frees the loop

## Q2 · model answer (5 points)

Each `await` waits for one query to finish before the next starts: 50 round trips one after another, so ~50 × latency (it's the N+1 pattern from L12, written as a loop). Better: (1) one query: `findBy({ id: In(ids) })`, then map the results back by id (2 round trips at most: one); (2) if they must be separate calls, `Promise.all` in **batches** (e.g. 10 at a time). The risk of a plain `Promise.all` over 50 (or 5,000) items: it asks for that many connections at once, so it empties the pool (10) and every other request waits behind it (L15); inside a transaction it gains nothing, because one connection runs one query at a time.

**Marking guide**
- 1 pt: sequential awaits = N × latency
- 2 pts: a single `IN` query (best) and/or batched Promise.all
- 2 pts: the risk: pool exhaustion (or no gain inside a transaction)

## Q3 · model answer (5 points)

An `async def` route runs **on the event loop**. `requests.get` is blocking: it holds the thread until the HTTP response arrives, so for that whole time the loop can't run any other coroutine; every request handled by that worker process waits. Under load these waits stack up and all endpoints slow down. Fixes: (1) use an async client (`httpx.AsyncClient`) and `await` it; (2) make the route a plain `def`, so FastAPI runs it in its thread pool (or wrap the call in `await run_in_threadpool(...)` / `asyncio.to_thread(...)`).

**Marking guide**
- 2 pts: async routes run on the single event loop; a sync call blocks it for every request in that process
- 1 pt: under load the blocking stacks up
- 2 pts: two fixes (async client; plain def / threadpool / to_thread)
