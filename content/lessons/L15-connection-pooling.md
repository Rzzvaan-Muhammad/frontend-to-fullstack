---
id: L15
title: "Connection pooling: when 1 ms requests wait 3 seconds"
tier: 3
tierName: How the ORM behaves underneath
minutes: 120
practice: practice-nest/src/pool
check: npm run l15:check
remember: "A pool is a fixed number of seats. Slow work must not take every seat: give it its own small pool, fail fast when it's full, and keep instances × pool size under max_connections."
---

## The picture first

A bank branch with **10 counters** (the pool). Each customer takes a counter, does their business, leaves. Normally a counter frees up every few seconds.

Now 30 people arrive, each with a **1-hour** loan application. They take all 10 counters. Someone who only wants to deposit a cheque (10 seconds of work) waits behind them for hours. Nobody is "slow" at the counter they hold; there just aren't any free counters.

Two fixes a bank would use: a **separate loan desk** with 3 counters (loans can never take the cheque counters), and a sign that says "**loan desk full, come back later**" instead of an endless queue.

## Idea 1: what a pool is

Opening a Postgres connection costs a process on the server, memory (several MB), authentication and a TLS handshake: milliseconds you don't want per request. So the app opens a few connections once and **lends** them out: that's the pool (`extra: { max: 10 }` in your data-source).

**What happens in a pool:**

1. The app keeps up to N open connections (N = `max`, 10 here).
2. A query **borrows** one, runs, and **gives it back**.
3. When all N are borrowed, the next query **waits in line**, even a cheap `/ping`.
4. So a few slow queries holding connections make every request slow.

- A query **borrows** a connection, runs, **returns** it.
- When all 10 are lent out, the next query **waits** in the pool's queue (no error, it just hangs).

Measured: 30 reports of 1 s on a pool of 10 → all done after **3,061 ms**, and a 1 ms `SELECT 1` sent meanwhile **waited 2,727 ms**.

> **Remember in one line:** when the pool is empty, the next query waits; a few slow queries can make every fast request slow.

## Idea 2: the server has a limit too

Postgres allows `max_connections` (default **100**). Every app instance has its own pool.

| Instances | Pool each | Wanted | max_connections | Result (measured) |
|---|---|---|---|---|
| 11 | 10 | 110 | 100 | **99 ok, 11 refused**: `53300 sorry, too many clients already` |

Scaling the app to more instances can break the database. Rule of thumb: **instances × pool max + admin/migration connections < max_connections**. With many instances (serverless!) put **PgBouncer** in front: thousands of client connections share a few dozen real ones.

> **Remember in one line:** pool size × instances must fit under max_connections; more connections isn't more speed.

## Idea 3: bulkhead + fail fast

- **Bulkhead**: give slow work its own small pool (`max: 3`). It can never use more than 3 connections, so the main pool stays free.
- **Fail fast**: `connectionTimeoutMillis: 1000`: if no connection frees up within 1 s, the pool throws `timeout exceeded when trying to connect` (measured: after 301 ms with a 300 ms setting). Turn that into **503 Service Unavailable**, and the client can retry later instead of hanging.

**How a bulkhead protects the rest:**

1. Slow work (reports) gets its **own small pool** (max 3).
2. When those 3 are busy, the 4th report waits at most 1 s, then **fails fast with 503**.
3. The main pool stays free, so normal requests never queue behind reports.

Measured with both: 30 reports → **3 at a time**, **4 × 200, 26 × 503** (each 503 after ~1 s), and `/pool/ping` during the storm: **2 ms**.

> **Remember in one line:** isolate slow work in its own pool, and answer 503 quickly when it's full.

## 1. Definition (for interviews)

A **connection pool** keeps a fixed set of open database connections and lends them to queries; when every connection is busy, new queries queue, so pool exhaustion turns a few slow queries into latency for every request.

## 2. Mechanism

- `pg.Pool` (used by TypeORM): `max` connections, a FIFO queue of waiting queries, `connectionTimeoutMillis` (how long a query may wait for a connection, 0 = forever), `idleTimeoutMillis` (close idle connections).
- A connection is held **from borrow to release**: one statement in autocommit, or the whole transaction (L14: the email inside the transaction held it for 500 ms).
- What makes a pool run dry: slow queries, long transactions, **leaks** (a QueryRunner never released, L10), waiting on the network inside a transaction.
- Sizing: a small pool is usually faster. Postgres does real work on CPU cores and disk; 200 connections on an 8-core server just fight for the same cores. A common start: about cores × 2–4 for the whole database, split across instances.
- PgBouncer in **transaction mode** gives a connection only for the length of a transaction, so session state doesn't survive: `SET` without `LOCAL`, session advisory locks, `LISTEN`, and (older setups) prepared statements.

## 3. Plain SQL

```sql
SHOW max_connections;                                   -- 100
SELECT count(*), state, application_name                -- who holds connections right now
FROM pg_stat_activity WHERE datname = current_database()
GROUP BY state, application_name;
```

## 4. NestJS + TypeORM: the bug, then the fix

```ts
// BUG: slow reports on the main pool
async reportBuggy() { return this.ds.query(`SELECT pg_sleep(1), count(*) FROM customers`); }

// FIX: a bulkhead pool, created once
this.reportsDs ??= new DataSource({
  ...dataSourceOptions, migrations: [], migrationsRun: false, logging: false,
  extra: { max: 3, connectionTimeoutMillis: 1000, application_name: 'practice-reports' },
}).initialize();

// ...and fail fast
try {
  return await (await this.reportsDs).query(REPORT_SQL);
} catch (e: any) {
  if (String(e?.message).includes('timeout exceeded when trying to connect'))
    throw new ServiceUnavailableException('reports are busy, try again shortly');
  throw e;            // anything else is a real bug: don't hide it
}
```

## 5. FastAPI + SQLAlchemy 2.0 (optional)

```python
main_engine = create_async_engine(URL, pool_size=10, max_overflow=0, pool_timeout=30)
reports_engine = create_async_engine(URL, pool_size=3, max_overflow=0, pool_timeout=1)
# pool_timeout → sqlalchemy.exc.TimeoutError → return 503
```

## 6. Gotchas

| Gotcha | What happens | Do instead |
|---|---|---|
| raising `max` to "fix" slowness | more DB processes fighting for the same CPU; can hit max_connections | find what holds connections; bulkhead slow work |
| no `connectionTimeoutMillis` | requests hang until the HTTP client gives up | set it, map to 503 |
| a new pool (DataSource) per request | connection storms, hits max_connections | create once (store the Promise), reuse |
| autoscaling app instances | instances × pool > max_connections → 53300 | PgBouncer, or smaller pools |
| catch-all `catch` around the query | real errors become 503s | match only the pool-timeout error |
| leaked QueryRunner / open transaction | a connection never comes back (L10) | `finally { release() }`, idle timeouts |

**Say it in an interview:** "A pool is a fixed set of connections; when they're all busy, queries queue. I measured 30 one-second reports on a pool of 10 making a 1 ms health check wait 2.7 seconds. I isolate slow work in its own small pool, a bulkhead, set a connection timeout so it fails fast with a 503, and size pools so instances times pool size stays under max_connections, using PgBouncer when there are many instances."

## 7. Practice

Code: `practice-nest/src/pool/reports-pool.ts` and `pool.service.ts`. Run `npm run l15:check` (takes ~15 s).

1. **See it.** 30 `report-buggy` at once → ~3 s, and `/pool/ping` waits **~2.7 s**.
2. **Write down** why a 1 ms query waited almost 3 s.
3. **TODO `ReportsPool.get()`**: one `DataSource` with `max: 3`, `connectionTimeoutMillis: 1000`, `application_name: 'practice-reports'`, created once (store the Promise).
4. **TODO `report()`**: run on that pool; turn only the pool-timeout error into `ServiceUnavailableException`.

Done = `1/1 step passing`. Target: ≤ 3 reports at a time, ping < 200 ms, quick 503s, ≤ 3 `practice-reports` connections.

| When the check says | It means |
|---|---|
| `up to 10 running at a time` | reports still use the main pool |
| `ping waited 2700 ms` | same: the main pool is full |
| `500s` | the timeout error isn't mapped, or another error is thrown |
| `practice-reports: 30` | a new pool per request |

## 8. Check questions

Fill in first (pool of 10, 30 reports of 1 s each sent at t = 0, a ping at t = 0.3 s):

| Time | Reports running | Waiting in the pool queue | Ping |
|---|---|---|---|
| 0.3 s | ___ | ___ | waiting |
| 1.0 s | ___ | ___ | ___ |
| 3.0 s | 0 | 0 | done (waited ≈ ___ s) |

**Q1.** Your health check (`SELECT 1`) suddenly takes 3 seconds whenever the finance team runs reports. The database CPU is at 20%. Explain the mechanism, and give two fixes.

**Q2.** You scale your API from 4 to 12 instances (pool max 10 each) and users start seeing `sorry, too many clients already`. Why? Give two ways out.

**Q3.** A teammate wants to set the pool to `max: 200` "so requests never wait." Why is that usually worse? What would you check first?

Answers and marking guide: [answers/L15](../answers/L15-connection-pooling.md).
