---
id: L18
title: "Answers: REST semantics"
---

## Fill-in table

| Request | Code | One-line reason |
|---|---|---|
| POST /notes with a valid body | 201 | created; Location points to it |
| POST /notes without the required title | 400 | client error; problem+json lists the field |
| GET /notes/999 (doesn't exist) | 404 | no such resource |
| PATCH /notes/42 with If-Match "v3", note is at v5 | 412 | the precondition (version 3) failed |
| DELETE /notes/42 (exists) | 204 | done, nothing to return |

## Q1 · model answer (5 points)

Any three, with what they do: (1) **HTTP caches/CDNs** may cache the 200 response, so later requests keep getting "not found" (or a deleted item looks present) without asking the server; (2) **retry/circuit-breaker logic** sees success and never reacts; a 404 would stop retries, a 503 would trigger them; (3) **monitoring/alerting** counts it as a success, so error-rate dashboards stay green while users fail; (4) **`fetch`/axios** treat it as ok (`res.ok === true`), so every client must parse the body to find errors; (5) **API gateways, logs and SEO crawlers** record or index it as a valid page.

**Marking guide**
- 1 pt: a first correct consumer named (browser/proxy/client library/load balancer…)
- 1 pt: a second correct consumer named
- 1 pt: a third correct consumer named
- 2 pts: says what each one does wrong because it trusts the 2xx status (mechanism, not "it's confusing")

## Q2 · model answer (5 points)

Tab A did `GET /notes/42` → `200`, `ETag: "v3"`. Tab B saved: `PATCH` with `If-Match: "v3"` → server runs `UPDATE … SET …, version = version + 1 WHERE id = 42 AND version = 3` → 1 row, now v4, response `ETag: "v4"`. Tab A saves with `If-Match: "v3"` → `UPDATE … WHERE id = 42 AND version = 3` → **0 rows**; the server sees the note exists, so it answers **412 Precondition Failed** (problem+json). Tab A must re-load (GET → v4), merge or redo the edit, and save with `If-Match: "v4"`. Without If-Match, the server runs the UPDATE with no version check and tab A's old content overwrites tab B's change silently: a lost update (L1).

**Marking guide**
- 1 pt: GET returns the ETag, client sends it back in If-Match
- 2 pts: the version check is inside the UPDATE's WHERE; 0 rows → 412 (and 404 only when the note is gone)
- 1 pt: tab A must reload and retry with the new ETag
- 1 pt: without If-Match → silent lost update

## Q3 · model answer (5 points)

PUT means "this is the whole new resource": `PUT { "title": "New" }` sets the title **and** clears the body (it's missing, so null). PATCH means "change these fields": the title changes and the body stays. Idempotent (doing it twice leaves the same state as once): GET, PUT, DELETE (a second DELETE may answer 404, but the state is the same: gone). Not idempotent: POST (each call creates another note); PATCH isn't guaranteed (e.g. `{ "increment": 1 }`). It matters for retries: after a timeout, clients, proxies and libraries may safely retry idempotent requests automatically; retrying a POST can duplicate a payment or an order, which is why POSTs that must not repeat carry an Idempotency-Key (L11).

**Marking guide**
- 2 pts: PUT replaces (body cleared) vs PATCH changes (body kept)
- 1 pt: correct idempotent list (GET, PUT, DELETE; not POST; PATCH not guaranteed)
- 2 pts: why it matters: safe automatic retries vs duplicates, Idempotency-Key for POST
