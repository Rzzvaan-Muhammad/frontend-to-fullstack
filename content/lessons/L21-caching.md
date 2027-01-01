---
id: L21
title: "Caching: fast answers, fresh enough"
tier: 5
tierName: Production concerns
minutes: 120
practice: practice-nest/src/cache
check: npm run l21:check
remember: "Cache-aside: read the cache, on a miss compute and store with a TTL. After a write, delete the key. On a cold cache, let one request compute and the rest wait for it."
---

## The picture first

A school office gets asked "how many students are enrolled?" fifty times a day. Counting the files takes 5 minutes. So the secretary writes the number on a **sticky note** with the time: "1,204, as of 9:00".
- Someone asks → she reads the note (**cache hit**). No note, or it's older than an hour → she counts and writes a new note (**miss + TTL**).
- A new student enrols → she **throws the note away**, so the next person gets a fresh count (**invalidation**).
- The note blows away at 9:00 and 30 people ask at once. A silly office sends 30 people to count the files at the same time (**stampede**). A smart one: the first person counts, the others **wait for that answer** (**single-flight**).

## Idea 1: cache-aside

```ts
const hit = cache.get(KEY);
if (hit) return hit;                       // ~1 ms
const fresh = await computeStats();        // ~300 ms, hits the database
cache.set(KEY, fresh, 60_000);             // TTL: at worst 60 s old
return fresh;
```
Measured: without a cache, 5 visits = 5 × ~305 ms and 5 expensive queries. With cache-aside: 304 ms, then **1 ms** × 4, and **1** query.

**Cache-aside, step by step:**

1. Look in the cache by key.
2. **Hit**: return it.
3. **Miss**: compute it from the database, store it with a **TTL**, return it.

> **Remember in one line:** look in the cache first; on a miss, compute, store with a TTL, return.

## Idea 2: invalidation

A cache is a **copy**, so after a write it's wrong until it expires. Two tools:
- **TTL**: you accept "at most N seconds old".
- **Delete on write**: after the write commits, `cache.del(KEY)`; the next read recomputes.

**Changing data without serving stale copies:**

1. Write to the **database** first.
2. Then **delete** the cache key (don't try to update it).
3. The next read misses and fills fresh data. The TTL is the safety net if a delete is ever missed.

Delete **after** the commit. Deleting before leaves a window: another request misses, reads the old data, and caches it again just before your write lands.
Measured: after adding an order, the stats went 10,000 → **10,001** on the very next request.

> **Remember in one line:** after a write commits, delete the cached copy; TTL is the safety net, not the plan.

## Idea 3: the stampede

When a hot key is missing (expired, or right after a deploy), every request misses **at the same moment** and they all run the expensive query.
Measured: 50 requests on an empty cache → **50 computations, 1,551 ms** (the pool of 10 ran them in waves). With single-flight → **1 computation, 316 ms**.

**The stampede, and the fix:**

1. A popular key expires, and 50 requests arrive together.
2. All 50 miss, so all 50 run the **same expensive query**.
3. Single-flight: the first request stores its **Promise** in a map; the other 49 **await that same Promise**. One computation, 50 answers.

```ts
this.inFlight ??= this.computeStats()
  .then((fresh) => { this.cache.set(KEY, fresh, TTL); return fresh; })
  .finally(() => { this.inFlight = undefined; });
return this.inFlight;           // 49 requests await the promise the first one started
```

> **Remember in one line:** on a cold cache, one request computes and the others await the same promise.

## 1. Definition (for interviews)

**Cache-aside** keeps a copy of expensive results in a fast store: reads check the cache and fill it on a miss with a TTL, writes invalidate the key after committing, and a stampede, where many concurrent misses all recompute, is prevented with single-flight or locking.

## 2. Mechanism

- Where: in-process memory (fastest, but each instance has its own copy and invalidation reaches only one) vs a shared cache such as **Redis** (one copy for all instances, ~0.5 ms over the network). HTTP caching (`Cache-Control`, ETag from L18) is another layer.
- TTL trades freshness for load. Add a little random **jitter** to TTLs so thousands of keys don't expire in the same second.
- Single-flight in one process = share the promise (above). Across instances = a short Redis lock (`SET key NX PX 5000`) or "serve stale while one refreshes".
- Cache **keys** include everything the result depends on (`stats:orders:v1:tenant42`); bump the version when the shape changes.
- Never cache per-user private data under a shared key (that's a data leak, not a bug).

## 3. Plain SQL

The database has caches too (shared_buffers, the OS page cache), but they cache **pages**, not your computed answer. A materialized view is a database-side cache of a query:
```sql
CREATE MATERIALIZED VIEW order_stats AS SELECT count(*) AS orders, sum(total) AS revenue FROM orders;
REFRESH MATERIALIZED VIEW CONCURRENTLY order_stats;   -- needs a unique index; you decide when
```

## 4. NestJS: the bug, then the fix

```ts
// BUG: every request pays the 300 ms
statsBuggy() { return this.computeStats(); }

// FIX: cache-aside + single-flight
async stats() {
  const hit = this.cache.get(STATS_KEY);
  if (hit) return hit;
  this.inFlight ??= this.computeStats()
    .then((fresh) => { this.cache.set(STATS_KEY, fresh, STATS_TTL_MS); return fresh; })
    .finally(() => { this.inFlight = undefined; });
  return this.inFlight;
}

// write, then invalidate
async addOrder(status: string, total: number) {
  await this.ds.query(`INSERT INTO shop_orders_l21 (status, total) VALUES ($1, $2)`, [status, total]);
  this.cache.del(STATS_KEY);
}
```
With Redis (ioredis): `await redis.get(k)`, `await redis.set(k, JSON.stringify(v), 'PX', ttl)`, `await redis.del(k)`.

## 5. FastAPI (optional)

```python
cached = await redis.get(KEY)
if cached: return json.loads(cached)
async with stats_lock:                     # asyncio.Lock: single-flight within the process
    cached = await redis.get(KEY)          # someone may have filled it while we waited
    if cached: return json.loads(cached)
    fresh = await compute_stats()
    await redis.set(KEY, json.dumps(fresh), px=60_000)
    return fresh
```

## 6. Gotchas

| Gotcha | What happens | Do instead |
|---|---|---|
| no invalidation, long TTL | users see old data after their own change | delete on write (+ TTL as a safety net) |
| delete **before** the write | a concurrent read re-caches old data | delete after commit |
| in-memory cache with several instances | each instance invalidates only itself | Redis (shared), or very short TTLs |
| cold cache + popular key | a stampede of identical queries | single-flight / lock / serve stale |
| all keys with the same TTL | they expire together, a periodic spike | TTL + random jitter |
| caching per-user data under a shared key | user A sees user B's data | user id in the key, or don't cache it |
| caching errors or empty results forever | a short outage sticks | don't cache failures (or very short TTL) |
| caching everything | memory grows, invalidation becomes impossible | cache the few hot, expensive reads |

**Say it in an interview:** "I use cache-aside: check the cache, on a miss compute and store with a TTL, and invalidate by deleting the key after the write commits. The trap is the stampede: when a hot key expires, every request recomputes at once; I measured 50 identical 300 ms queries. With single-flight, one request computes and the rest await the same promise: one query. Across instances I'd use Redis, with a short lock or serve-stale-while-revalidate, and jitter on TTLs."

## 7. Practice

Code: `practice-nest/src/cache/cache.service.ts` (`MemoryCache` is given). Run `npm run migration:run` once, then `npm run l21:check`.

1. **See it.** `stats-buggy`: 5 × 300 ms, 5 queries.
2. **TODO `stats()`**: cache-aside with `STATS_TTL_MS`. Target: 1 query for 5 visits, < 60 ms when cached.
3. **TODO `addOrder()`**: INSERT, then `cache.del(STATS_KEY)`. Target: +1 on the next read.
4. **TODO single-flight in `stats()`**: keep the promise in `this.inFlight`. Target: 50 at once → 1 query.

Done = `3/3 steps passing (2, 3, 4)`.

| When the check says | It means |
|---|---|
| `ran 5 time(s) (want 1)` | nothing stored, or a new key each time |
| `orders 10000 → 10000` | no invalidation after the write |
| `ran 50 time(s)` on 50 at once | no single-flight |
| `computedAt values: 47` | same: each request computed its own |

## 8. Check questions

Fill in first (TTL 60 s, single-flight on; an order is added at 10:00:30):

| Time | Request | Cache before | What happens | Cache after |
|---|---|---|---|---|
| 10:00:00 | GET stats | empty | ___ | ___ |
| 10:00:10 | GET stats | ___ | ___ | ___ |
| 10:00:30 | POST order | ___ | ___ | ___ |
| 10:00:31 | GET stats | ___ | ___ | ___ |

**Q1.** Explain cache-aside step by step for a read and for a write. Why delete the key after the write commits rather than before?

**Q2.** At 09:00 every morning the dashboard API spikes to 100% DB CPU for a few seconds, exactly when the cached stats expire. Name the problem, explain the mechanism, and give two fixes.

**Q3.** Your app runs on 4 instances, each with an in-memory cache. A user updates their profile and still sees the old one on refresh, sometimes. Why "sometimes"? What would you change?

Answers and marking guide: [answers/L21](../answers/L21-caching.md).
