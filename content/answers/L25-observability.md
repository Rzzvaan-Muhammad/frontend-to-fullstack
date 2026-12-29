---
id: L25
title: "Answers: observability"
---

## Fill-in table

| Bucket | Count (cumulative) |
|---|---|
| le="0.01" | 2 (3 ms, 8 ms) |
| le="0.05" | 3 (+40 ms) |
| le="0.25" | 4 (+120 ms) |
| le="2.5" | 5 (+2 s) |
| le="+Inf" | 5 (always equals _count) |

## Q1 · model answer (5 points)

Ideally the user (or the app's error screen) gives the request id from the `X-Request-Id` response header; otherwise I filter the logs by `route="/checkout"`, `status >= 500` around 10:42 and take the requestId from the access line. Then I filter all logs by that requestId: the access line (status, duration), the handler's own lines, any slow-query warnings and the error with its message, in order. Metrics show whether it was one user or many: the error rate and p99 latency for `/checkout` around 10:42 (a spike means a wider incident: a deploy, a provider down, the pool exhausted). With two downstream services, my request id stops at my service unless I pass it on: forward it as a header on outgoing calls, or better, use distributed tracing (OpenTelemetry) so a trace id travels in `traceparent` and every service's spans and logs share it; then one trace shows which service and which step failed or was slow.

**Marking guide**
- 2 pts: find the request id (header, or filter access logs by route/status/time), then filter every line by it
- 1 pt: metrics to see whether it's one request or an incident (error rate / latency for that route)
- 2 pts: across services: propagate the id / distributed tracing with a trace id in a header

## Q2 · model answer (5 points)

(a) An average mixes everyone into one number: if 99% of requests take 20 ms and 1% take 3 s, the average is about 50 ms, which looks fine while 1 user in 100 waits 3 seconds; and you can't recover percentiles from an average. A histogram keeps counts per latency bucket, so Prometheus can compute p95/p99 (`histogram_quantile`) and add histograms from many instances correctly. (b) Every distinct label value creates a separate time series that Prometheus stores and indexes forever. `/customers/7`, `/customers/8`… means one series per customer (times every bucket and status): millions of series, memory blow-up, slow queries, and each series has too little data to be useful. The route pattern has a handful of values, so the series count is small and each one aggregates all requests to that endpoint.

**Marking guide**
- 2 pts: the average hides the tail; a histogram gives percentiles (p95/p99) and aggregates across instances
- 2 pts: each label value = a time series; raw URLs → unbounded series (high cardinality) with the consequence
- 1 pt: the route pattern keeps cardinality bounded and groups requests meaningfully

## Q3 · model answer (5 points)

Never log: passwords, tokens and API keys (session tokens, JWTs, refresh tokens, Authorization headers), card and bank numbers, government ids, and personal data you don't need (emails, addresses, health data), including SQL parameters and full request/response bodies, which contain all of these. Why: logs are copied to log systems, backups, dashboards and laptops, kept for months, readable by many people and vendors; a token in a log is a working credential for anyone who reads it, and personal data in logs breaks privacy law (GDPR/HIPAA) and your own deletion promises. Instead: log the request id, user id, route, status and duration, sizes and counts (`items: 3`), the error message and code, and specific safe fields chosen on purpose; redact known fields automatically (pino's `redact` for `authorization`, `password`, `token`); for a hard bug, reproduce it locally or in staging, or use short, sampled debug logging that is turned off again.

**Marking guide**
- 2 pts: secrets/credentials and personal data, including bodies and SQL params
- 1 pt: why (copied widely, kept long; a logged token is a usable credential; privacy law)
- 2 pts: the alternative: ids/status/duration/sizes + deliberate safe fields + automatic redaction
