---
id: L25
title: "Observability: logs, metrics, request ids"
tier: 5
tierName: Production concerns
minutes: 150
practice: practice-nest/src/obs
check: npm run l25:check
remember: "Give every request an id and put it on every log line; log JSON with fields, never secrets; count requests and errors and record latency in a histogram labelled by route pattern; log slow queries with the request id."
---

## The picture first

A hospital ward at night. The bad ward has nurses who shout "someone's temperature is high!" into the corridor. Which patient? When? Was it the same one as an hour ago? Nobody knows.

The good ward gives every patient a **wristband number** (the request id). Every note is written on a **form with fields**: band number, time, what was measured, the value (structured logs). A **board at the nurses' station** shows counts: patients seen this hour, how many with a fever, how long each waited (metrics). And when something takes too long, the note says so, with the band number (slow-query log).

When the morning doctor asks "what happened to bed 12?", you filter the notes by band number and read the whole story in order.

## Idea 1: a request id on every line

Measured with the buggy endpoint (4 requests at the same time, free-text logs):
```
starting report for customer 3
starting report for customer 7
starting report for customer 11
starting report for customer 19
report done, 20 orders
report done, 28 orders
report done, 17 orders
report done, 19 orders
```
Which "done" belongs to which customer? In production there are hundreds of requests per second, so the lines of one request are scattered among thousands.

**How the id gets onto every line:**

1. Middleware: take `X-Request-Id` if it looks safe, otherwise make a new UUID.
2. Put it on the **response header**, so the client or support can quote it.
3. Run the rest of the request inside **AsyncLocalStorage** with that id.
4. Every `log()` adds it automatically. Later you filter the logs by that one id.

The fix: a **middleware** gives each request an id (reuses a safe incoming `X-Request-Id`, otherwise a new UUID), returns it in the response header, and runs the rest of the request inside an **AsyncLocalStorage** box (L12) so every log line, however deep, can add it. Measured: 20 overlapping requests, **20/20** handler lines carried their own request's id.

> **Remember in one line:** one id per request, in the response header and on every log line.

## Idea 2: structured logs: JSON with fields

```json
{"time":"2026-12-30T10:00:00.120Z","level":"info","msg":"request","requestId":"l25-a","method":"GET","path":"/obs/customers/1","route":"/obs/customers/:id","status":200,"durationMs":7.3}
```
- One JSON object per line → your log system can **filter by field**: `requestId="l25-a"`, `level="error"`, `durationMs > 500`, `route="/checkout"`.
- One **access line** per request, written when the response finishes: method, path, route, status, duration. Level `error` for 5xx.
- **Never log secrets or personal data**: passwords, tokens, card numbers, full request bodies, SQL parameters. Logs are copied to many places and kept for months.

> **Remember in one line:** logs are data: one JSON object per line, fields not sentences, no secrets.

## Idea 3: metrics: numbers you can graph and alert on

Logs tell you about **one** request. Metrics tell you about **all** of them, cheaply: a few counters in memory, read by Prometheus every 15 s.

**What happens for each request:**

1. When the response finishes: `requests_total{method, route, status} += 1`.
2. Its duration goes into the **histogram**: every bucket whose limit is at least that duration gets +1.
3. `/metrics` prints the numbers. Prometheus reads them every 15 s and works out rates and p99.

The **RED** method for every service:

| Letter | Means | Metric |
|---|---|---|
| R | Rate: requests per second | `http_requests_total` (counter) |
| E | Errors: share that failed | the same counter with `status="500"` |
| D | Duration: how long they take | `http_request_duration_seconds` (histogram) |

A **histogram** counts requests into buckets: "≤ 5 ms", "≤ 10 ms", … "≤ 2.5 s". The buckets are **cumulative** (≤ 10 ms includes the ≤ 5 ms ones). From them Prometheus works out percentiles: p50, p95, **p99**. You alert on p99 and the error rate, not the average: the average hides the 1% of users waiting 3 seconds.

**Labels** must have few values: `route="/obs/customers/:id"` (the pattern), never `/obs/customers/7`. Each label combination is a separate time series; a raw path means one series per customer, which is called **high cardinality** and can take Prometheus down. Measured with the raw path: **325 series** after one check run; with the pattern: 1.

> **Remember in one line:** count requests and errors, record latency in a histogram, label by route pattern.

## Idea 4: slow queries, tied to the request

TypeORM already times every query; with `maxQueryExecutionTime: 100` it calls `logQuerySlow` for anything over 100 ms. Log it as a `warn` with the duration and the SQL text (with `$1, $2`, **not** the values). Because it runs inside the request's box, the line gets the request id for free, so "this request was slow" → "because of this query" is one filter. Measured: the `pg_sleep(0.25)` query logged with `durationMs 254` and the right request id; the email in its parameters didn't appear.

> **Remember in one line:** log slow SQL with duration and request id, never the parameter values.

## 1. Definition (for interviews)

**Observability** is being able to answer "what is the system doing, and why" from its outputs: **structured logs** (one JSON event per line, tied together by a request id), **metrics** (aggregated counters and histograms such as request rate, error rate and latency percentiles, labelled with low-cardinality values) and **traces** (the timed steps of one request across services).

## 2. Mechanism

1. The middleware runs before routing: picks the id, sets the header, notes the start time, registers `res.on('finish')`, then calls `next()` **inside** `obsContext.run(...)`.
2. AsyncLocalStorage follows the async chain: the controller, services, `await`s and TypeORM's logger all see the same store. Concurrent requests each have their own.
3. `finish` fires after the last byte is handed to the OS. By then Express has set `req.route` (the matched pattern) and `res.statusCode` is final. That callback runs outside the box, so pass the id explicitly.
4. The metrics are in-process: each instance exposes its own `/metrics`; Prometheus scrapes every instance and adds them up (`sum(rate(http_requests_total[5m])) by (route)`).
5. Percentiles come from the buckets at query time (`histogram_quantile(0.99, …)`), which is why the buckets must be cumulative and the same everywhere.
6. Traces (OpenTelemetry) extend the request id idea across services: a trace id travels in the `traceparent` header, and each step (HTTP call, SQL query) is a span with a start and duration.

## 3. Plain SQL

The database has its own observability. Use it alongside the app's:
```sql
-- the slowest statements overall (extension pg_stat_statements)
SELECT calls, round(mean_exec_time) AS mean_ms, round(total_exec_time) AS total_ms, left(query, 60)
  FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 5;

-- what is running right now, and for how long (application_name tells you which app)
SELECT pid, application_name, state, now() - query_start AS running_for, left(query, 60)
  FROM pg_stat_activity WHERE state <> 'idle' ORDER BY running_for DESC;

-- Postgres can log slow statements itself
ALTER SYSTEM SET log_min_duration_statement = '200ms';
```

## 4. NestJS: the bug, then the fix

```ts
// BUG: free text, no id, nothing to count
console.log(`report done, ${row.orders} orders`);

// FIX: middleware for every route (obs.module.ts: consumer.apply(RequestIdMiddleware).forRoutes('*'))
use(req, res, next) {
  const incoming = req.headers['x-request-id'];
  const id = typeof incoming === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(incoming) ? incoming : randomUUID();
  res.setHeader('X-Request-Id', id);
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    const route = req.route?.path ?? 'unmatched';
    log(res.statusCode >= 500 ? 'error' : 'info', 'request', { requestId: id, method: req.method, path: req.originalUrl, route, status: res.statusCode, durationMs });
    metrics.observe(req.method, route, res.statusCode, durationMs / 1000);
  });
  obsContext.run({ requestId: id }, () => next());
}
```
In real projects: **pino** (`nestjs-pino`) for JSON logs with request ids, **prom-client** for `/metrics`, **OpenTelemetry** for traces. Building them once by hand is how you understand what those libraries do.

## 5. FastAPI (optional)

```python
request_id: ContextVar[str] = ContextVar("request_id", default="-")   # Python's AsyncLocalStorage
@app.middleware("http")
async def rid(request, call_next):
    token = request_id.set(request.headers.get("x-request-id") or str(uuid4()))
    start = time.perf_counter(); response = await call_next(request)
    response.headers["X-Request-Id"] = request_id.get()
    log.info("request", extra={"status": response.status_code, "duration_ms": (time.perf_counter() - start) * 1000})
    request_id.reset(token); return response
# libraries: structlog, prometheus-fastapi-instrumentator, opentelemetry-instrumentation-fastapi
```

## 6. Gotchas

| Gotcha | What happens | Do instead |
|---|---|---|
| free-text logs | can't filter or connect lines | JSON with fields + request id |
| trusting any incoming request id | huge or malicious values in logs | accept a short safe pattern, else generate |
| `next()` outside `obsContext.run` | handler logs have no id (measured: 0/20) | run next inside the box |
| logging bodies, tokens, SQL params | secrets and PII in the log system for months | log ids and sizes, not values |
| raw path as a metric label | one series per id: high cardinality (measured: 325) | the route pattern |
| alerting on the average | the slow 1% is invisible | p95/p99 from histograms, plus error rate |
| non-cumulative buckets | wrong percentiles | each bucket counts everything ≤ its limit |
| durations in ms in a `_seconds` metric | graphs off by 1,000× | Prometheus uses base units: seconds, bytes |
| a public `/metrics` | leaks internals | internal network only |
| logging everything at info | cost and noise | levels; debug off in production |

**Say it in an interview:** "Every request gets an id in a middleware, reused from `X-Request-Id` if it's safe, returned in the response, and stored in AsyncLocalStorage so every log line, including TypeORM's slow-query log, carries it. Logs are one JSON object per line, never with secrets or SQL parameters. For metrics I follow RED: a request counter and a latency histogram labelled by method, route pattern and status, never the raw path because of cardinality, and I alert on p99 latency and error rate. For calls across services I'd add OpenTelemetry tracing, which carries the same idea in the `traceparent` header."

## 7. Practice

Code: `practice-nest/src/obs/` (`log.ts`, `context.ts`, the controller and the slow-query wrapper are given). Run `npm run l25:check`.

1. **See it.** The buggy report: 4 requests at once, and the lines can't be told apart.
2. **TODO `request-id.middleware.ts`**: id, header, access line on `finish`, `obsContext.run`.
3. **TODO `metrics.ts`**: `observe()` and `render()` in the Prometheus text format.
4. **TODO `slow-query.ts`**: `log('warn', 'slow query', { durationMs, sql })`, no params.

Done = `3/3 steps passing (2, 3, 4)`. Then look at it yourself: `curl -i localhost:3000/obs/customers/7`, `curl localhost:3000/metrics`.

| When the check says | It means |
|---|---|
| `0/20 handler log lines carry their own request's id` | `next()` isn't called inside `obsContext.run` |
| `access lines ("request"): 0` | no `res.on('finish')`, or the log has no `requestId` field (pass it explicitly) |
| `route: /obs/customers/1` | you used the URL, not `req.route?.path` |
| `series labelled with a raw path: 325` | the same bug, in the metrics labels |
| `buckets 2, 3, 20, 4 …` (going down) | buckets aren't cumulative |
| `_sum 63.2 s` for 5 fast requests | you stored milliseconds; divide by 1,000 |
| `"secret-ali@example.com" leaked` | you logged `params` |

## 8. Check questions

Fill in first (5 requests took 3 ms, 8 ms, 40 ms, 120 ms, 2 s; buckets ≤0.01, ≤0.05, ≤0.25, ≤2.5, +Inf):

| Bucket | Count (cumulative) |
|---|---|
| le="0.01" | ___ |
| le="0.05" | ___ |
| le="0.25" | ___ |
| le="2.5" | ___ |
| le="+Inf" | ___ |

**Q1.** A user reports "checkout failed at about 10:42". With your setup, how do you find out what happened? What would you need if checkout calls two other services?

**Q2.** Why is a histogram labelled by route pattern better than (a) an average latency and (b) a label with the full URL? Explain the mechanism of each problem.

**Q3.** What must never go into logs, and why? A teammate wants to log the full request body "for debugging". What do you suggest instead?

Answers and marking guide: [answers/L25](../answers/L25-observability.md).
