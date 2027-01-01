---
id: L17
title: "The event loop: one thread runs all your JavaScript"
tier: 4
tierName: Runtime and API design
minutes: 120
practice: practice-nest/src/loop
check: npm run l17:check
remember: "CPU work on the event loop freezes every request; send it to the thread pool or a worker. Waiting (I/O) is free; start independent waits together with Promise.all."
---

## The picture first

A restaurant with **one waiter** (the event loop) and a big kitchen (the database, the network, the thread pool).
The waiter takes an order, hands it to the kitchen, and serves the next table while the food cooks. One waiter can serve 50 tables, because **cooking happens elsewhere**.

Now the waiter decides to **peel 10 kg of potatoes himself** at one table (CPU work: hashing, a giant JSON, a big loop). For those minutes nobody gets served, not even someone who only wants the bill.

And a second mistake: the waiter brings the starter, waits for it to be finished, then orders the drinks, waits, then the main... when he could have ordered all four at once.

## Idea 1: one thread, two kinds of work

| Work | Where it runs | Blocks other requests? |
|---|---|---|
| waiting for Postgres, HTTP, disk (I/O) | the OS / the database | **no**: the loop serves others meanwhile |
| your JavaScript (loops, JSON.parse, `*Sync` calls) | **the event loop thread** | **yes**, for its whole duration |
| `crypto.pbkdf2`, `zlib`, `fs` (callback/promise versions) | libuv's **thread pool** (4 threads by default) | no |

**What happens on the one thread:**

1. Node runs your JavaScript on **one** thread.
2. `await` on I/O (database, HTTP) hands the waiting to the OS, so the thread serves **other requests** meanwhile.
3. CPU work (`pbkdf2Sync`, a huge `JSON.parse`, a long loop) keeps the thread **busy**: nothing else runs.
4. So every request waits behind it.

Measured (practice app): one `pbkdf2Sync` = ~195 ms of CPU. Four at once on the loop = **809 ms** (one after another), and a 4 ms ping waited **159 ms**. With async `pbkdf2`: the ping waited **5 ms**.
In a plain Node script: a 10 ms timer fired after **39 ms** during sync work, after **11 ms** during async work.

> **Remember in one line:** the event loop is one thread; anything CPU-heavy on it makes every other request wait.

## Idea 2: sequential awaits are slow

```ts
const a = await q1();   // 200 ms
const b = await q2();   // starts only now: +200 ms
```
Measured: 4 independent 200 ms queries awaited one by one = **827 ms**; started together with `Promise.all` = **214 ms**.
Each query borrows its own pool connection, so they really run at the same time in Postgres (watch the pool size, L15).

**Why the order of awaits matters:**

1. `await a(); await b();` starts `b` only **after** `a` finishes, so the times add up.
2. `await Promise.all([a(), b()])` starts **both at once**, so the total is about the slowest one.

> **Remember in one line:** if the next query doesn't need the previous result, don't await in between: Promise.all.

## 1. Definition (for interviews)

Node runs all JavaScript on **one event-loop thread** and does I/O asynchronously, so I/O-bound servers handle many requests concurrently, but any synchronous CPU work blocks every request until it finishes.

## 2. Mechanism

- The event loop repeatedly takes the next ready callback (a finished query, a new HTTP request, a timer) and runs it **to completion**.
- `await x` returns control to the loop until `x` settles; nothing else is paused.
- Sync CPU work (`pbkdf2Sync`, `bcrypt.hashSync`, `JSON.parse` of 50 MB, a 10M-iteration loop, a slow regex) keeps the loop busy: timers fire late, new requests aren't even read, health checks time out.
- Offload: async crypto/zlib/fs use libuv's thread pool (`UV_THREADPOOL_SIZE`, default 4); heavy custom CPU work goes to `worker_threads` or a separate service/queue (L22).
- Measure it: `perf_hooks.monitorEventLoopDelay()`, or watch how late a `setInterval` fires.
- **Python asyncio is the same model**: one loop per process. A sync call (`time.sleep`, `requests.get`, a sync DB driver) inside `async def` blocks every request in that worker. FastAPI runs plain `def` routes in a thread pool to avoid exactly that.

## 3. Plain SQL

Nothing new in SQL; the point is what your app does **between** queries. Four independent queries can run at the same time on four connections:
```sql
-- connection 1             -- connection 2           -- connection 3 …
SELECT count(*) FROM …;     SELECT count(*) FROM …;    SELECT sum(total) FROM …;
```

## 4. NestJS: the bug, then the fix

```ts
// BUG: blocks the loop for ~200 ms per call
hashSync(pw: string) { return pbkdf2Sync(pw, salt, ITERATIONS, 32, 'sha256'); }

// FIX: same work on the thread pool
const pbkdf2Async = promisify(pbkdf2);
async hash(pw: string) { return pbkdf2Async(pw, salt, ITERATIONS, 32, 'sha256'); }

// BUG: 4 × 200 ms
const a = await this.ds.query(q1); const b = await this.ds.query(q2); /* … */

// FIX: ~200 ms
const [a, b, c, d] = await Promise.all([this.ds.query(q1), this.ds.query(q2), this.ds.query(q3), this.ds.query(q4)]);
```

## 5. FastAPI (optional)

```python
@app.get("/bad")
async def bad():
    time.sleep(1)            # blocks the whole event loop for 1 s
@app.get("/ok-thread")
def ok_thread():             # plain def → FastAPI runs it in a thread pool
    time.sleep(1)
@app.get("/ok-async")
async def ok_async():
    await asyncio.sleep(1)   # yields to the loop
a, b = await asyncio.gather(q1(), q2())   # Python's Promise.all (needs a session per task)
```

## 6. Gotchas

| Gotcha | What happens | Do instead |
|---|---|---|
| `*Sync` APIs in a request (`readFileSync`, `pbkdf2Sync`, `bcrypt.hashSync`) | the loop freezes | async versions |
| a "fast" CPU task × many requests | 200 ms each, one at a time | thread pool / worker_threads / a queue |
| `await` inside a `for` loop over independent items | N × latency | `Promise.all` (in batches, mind the pool) |
| `Promise.all` with 1,000 queries | pool exhausted, everything queues (L15) | batches of ~10, or one SQL query |
| `Promise.all` inside one transaction | one connection runs one query at a time anyway | sequential awaits in a transaction |
| thread pool of 4 | the 5th async hash waits | `UV_THREADPOOL_SIZE` (up to your cores) |
| async ≠ parallel CPU | async helps waiting, not computing | workers for CPU |

**Say it in an interview:** "Node runs my JavaScript on one event-loop thread. I/O is asynchronous, so waiting on Postgres is free, but synchronous CPU work blocks every request: four pbkdf2Sync calls made a 4 ms ping wait 160 ms; with async pbkdf2 on the thread pool it stayed at 5 ms. For independent queries I use Promise.all (827 ms down to 214 ms), keeping the pool size in mind. Python asyncio has the same rule: never call blocking code inside async def."

## 7. Practice

Code: `practice-nest/src/loop/loop.service.ts`. Run `npm run l17:check`.

1. **See it.** 4 × `hash-sync` → ~4 × the time of one, and the ping waits. `dashboard-buggy` → ~800 ms.
2. **TODO `hash()`**: `await pbkdf2Async(...)`. Target: same hash, the ping stays fast.
3. **TODO `dashboard()`**: start the 4 queries together with `Promise.all`. Target: same numbers in ~200 ms.
4. **Optional:** start the app with `UV_THREADPOOL_SIZE=8 npm run start:dev` and compare "4 hashes took … ms" with 8 hashes.

Done = `2/2 steps passing (3, 5)`.

| When the check says | It means |
|---|---|
| `a ping during 4 hashes waited 600 ms` | still sync work on the loop |
| `different hash` | different salt, iterations or key length |
| `800 ms (want < 450)` | the queries still await each other |

## 8. Check questions

Fill in first (one event loop, request A runs a 300 ms sync hash, request B is a 1 ms ping arriving 10 ms after A):

| Moment | Loop is doing | B's state |
|---|---|---|
| 0–300 ms | ___ | ___ |
| 300 ms | ___ | ___ |
| B's total wait | | ≈ ___ ms |

**Q1.** Your health check starts timing out only while users log in. Login hashes passwords with `bcrypt.hashSync(pw, 12)`. Explain the mechanism and the fix.

**Q2.** An endpoint does `for (const id of ids) results.push(await this.repo.findOneBy({ id }))` for 50 ids. Why is it slow, and what are two better versions? What's the risk of the "obvious" `Promise.all` version?

**Q3.** In FastAPI, a teammate calls `requests.get(...)` (a sync HTTP client) inside an `async def` route. Under load every endpoint gets slow. Why? Give two fixes.

Answers and marking guide: [answers/L17](../answers/L17-event-loop.md).
