---
id: L18
title: "REST semantics: the status code is the answer"
tier: 4
tierName: Runtime and API design
minutes: 120
practice: practice-nest/src/rest
check: npm run l18:check
remember: "The status code says what happened; the body gives details. 201 + Location, 404, 400 with field errors, 204, 412 for stale edits. One error format: problem+json."
---

## The picture first

A parcel service. The tracking page shows a **big coloured badge** first: *Delivered*, *Address not found*, *Refused*. You don't read the driver's notes to know whether it arrived; the badge tells you, and every app that reads tracking pages (yours, your bank's, a smartwatch) understands it.

An API that answers **200 OK** to everything and hides "not found" inside the body is a tracking page that always shows *Delivered* in green and writes "actually we lost it" in small print. Browsers, caches, retry logic, monitoring dashboards and API gateways all read the badge, so they're all wrong.

## Idea 1: status codes are part of the contract

| Situation | Code | Extra |
|---|---|---|
| created something | **201 Created** | `Location: /notes/42` + the new resource |
| read / updated fine | **200 OK** | |
| deleted, nothing to say | **204 No Content** | empty body |
| the client sent bad data | **400 Bad Request** (or 422) | which fields, why |
| not logged in / not allowed | **401** / **403** | L19 |
| doesn't exist | **404 Not Found** | |
| a duplicate / a state conflict | **409 Conflict** | L5, L11 |
| edit based on an old version | **412 Precondition Failed** | with `If-Match` |
| too many requests | **429** | `Retry-After` |
| our bug / busy | **500** / **503** | L15 |

**Who reads your status code, and what they do with it:**

1. Browsers and proxies **cache** a `200` GET, never a `500`.
2. Client libraries **retry** `503`/`429`, but not `400`.
3. Monitoring counts `5xx` as **your** fault and `4xx` as the caller's.

So a wrong code breaks other people's software, not just yours.

Measured on the buggy API: a missing title crashed with **500** (it was the client's mistake: 400); a missing note came back **200** `{ success: false }`.

> **Remember in one line:** pick the status code first; the body only adds details.

## Idea 2: methods have meanings

| Method | Meaning | Safe (no change)? | Idempotent (repeat = same state)? |
|---|---|---|---|
| GET | read | yes | yes |
| POST | create / run an action | no | **no** (use an Idempotency-Key, L11) |
| PUT | **replace** the whole resource | no | yes |
| PATCH | change some fields | no | not guaranteed |
| DELETE | remove | no | yes |

`PUT { title }` without `body` means "the note now has no body". Measured: our PUT set `body` to `null`, PATCH kept it.

> **Remember in one line:** PUT replaces, PATCH changes; GET/PUT/DELETE are safe to retry, POST isn't.

## Idea 3: one error format and safe edits

**Problem details** (RFC 9457) is a standard JSON error shape, so every client can handle every error the same way:
```http
HTTP/1.1 400 Bad Request
Content-Type: application/problem+json

{ "type": "about:blank", "title": "Bad Request", "status": 400,
  "detail": "validation failed", "errors": ["title must be shorter than or equal to 100 characters"] }
```

**ETag / If-Match** stops lost updates between two browser tabs (L1, over HTTP):
1. `GET /notes/42` → `ETag: "v1"`
2. tab B saves → the note is now v2
3. tab A sends `PATCH` with `If-Match: "v1"` → **412 Precondition Failed**, instead of silently overwriting B

> **Remember in one line:** errors in one shape (problem+json); edits carry If-Match so stale ones get 412.

## 1. Definition (for interviews)

**REST semantics** means using HTTP as designed: methods state intent and their safety/idempotency, status codes state the outcome, and headers such as Location, ETag and If-Match carry the resource's address and version, so clients, caches and proxies can act correctly without reading your body format.

## 2. Mechanism

- Clients branch on the status: `fetch` sets `res.ok` only for 2xx; retry libraries retry 503/429 but not 400; caches store 200s; monitoring alerts on 5xx rates. A 200 with an error inside fools all of them.
- In Nest: `@Post` defaults to 201, others to 200; `@HttpCode(204)` overrides; throwing `NotFoundException` etc. becomes that status; an unexpected error (TypeError) becomes 500.
- The `ValidationPipe` turns DTO violations into a 400 with `message: string[]`. An **exception filter** reshapes any `HttpException` into problem+json.
- `ETag` is a version tag of the representation; `If-Match` makes the write conditional; the server checks it **in the UPDATE's WHERE** (`AND version = $n`): the same optimistic lock as L1.

## 3. Plain SQL

```sql
-- the conditional write behind If-Match: "v3"
UPDATE rest_notes SET body = $2, version = version + 1, updated_at = now()
WHERE id = $1 AND version = 3
RETURNING *;          -- 0 rows + the note exists → 412; 0 rows + no note → 404
```

## 4. NestJS: the bug, then the fix

```ts
// BUG
@Get(':id') async get(@Param('id') id: string) {
  const n = await this.store.find(Number(id));
  return n ? { success: true, data: n } : { success: false, error: 'not found' };   // 200 either way
}

// FIX
@Get(':id') async get(@Param('id', ParseIntPipe) id: number, @Res({ passthrough: true }) res: Response) {
  const n = await this.store.find(id);
  if (!n) throw new NotFoundException(`note ${id} not found`);        // → 404 problem+json via the filter
  res.setHeader('ETag', etagOf(n.version));
  return n;
}

@Post() async create(@Body() dto: CreateNoteDto, @Res({ passthrough: true }) res: Response) {
  const n = await this.store.create(dto.title, dto.body ?? null);
  res.location(`/rest/notes/${n.id}`);                                // 201 is @Post's default
  return n;
}

@Patch(':id') async patch(@Param('id', ParseIntPipe) id: number, @Body() dto: PatchNoteDto,
                         @Headers('if-match') ifMatch?: string) {
  const n = await this.store.update(id, dto, versionFrom(ifMatch));
  if (n === 'stale') throw new PreconditionFailedException('note changed since you loaded it');
  if (!n) throw new NotFoundException();
  return n;
}
```

## 5. FastAPI (optional)

```python
@app.post("/notes", status_code=201)
async def create(dto: NoteIn, response: Response):
    note = await store.create(dto)
    response.headers["Location"] = f"/notes/{note.id}"
    return note
# raise HTTPException(404, "note not found"); FastAPI's own 422 for validation;
# a custom exception handler returns JSONResponse(..., media_type="application/problem+json")
```

## 6. Gotchas

| Gotcha | What happens | Do instead |
|---|---|---|
| 200 + `{ success: false }` | clients, caches, retries and alerts misread it | the right 4xx/5xx |
| client mistakes become 500 | you get paged for users' typos; they don't learn what's wrong | validate input → 400 with fields |
| PUT that only changes sent fields | clients can't clear a field; it's really PATCH | PUT = full replace |
| `404` vs `403` for other users' data | 403 confirms the resource exists | often 404 (L19, IDOR) |
| a body on 204 | some clients choke | no body |
| retrying POST blindly | duplicates (L11) | Idempotency-Key |
| a new error shape per endpoint | client code full of special cases | one filter, problem+json |

**Say it in an interview:** "The status code is the contract: 201 with a Location for creates, 404 for missing, 400 with field errors for bad input, 204 for deletes, 409 for conflicts, and 412 when an If-Match ETag is stale, which is optimistic locking over HTTP. Errors use one shape, RFC 9457 problem details, through a global exception filter. And I keep method semantics: PUT replaces, PATCH changes, and POST isn't idempotent unless you add an idempotency key."

## 7. Practice

Code: `practice-nest/src/rest/rest.controller.ts` and `problem.filter.ts`. Run `npm run migration:run` once, then `npm run l18:check`.

1. **See it.** `/rest-buggy/notes`: no title → **500**, missing note → **200** `{ success: false }`, no `Location`.
2. **TODO `ProblemDetailsFilter`**: problem+json for every error, `errors` for validation.
3. **TODO `create`**: 201 + `Location`.
4. **TODO `get`**: 200 + `ETag`, or 404.
5. **TODO `replace` / `patch`**: PUT replaces (missing body → null), PATCH changes; `If-Match` stale → 412.
6. **TODO `remove`**: 204 empty, or 404.

Done = `5/5 steps passing (2–6)`.

| When the check says | It means |
|---|---|
| `content-type application/json` on an error | the filter still sends Nest's default |
| `Location: none` | `res.location(...)` missing |
| `body kept: "hello"` after PUT | your PUT behaves like PATCH |
| `412 ✗ (got 200)` | If-Match isn't passed into the UPDATE's WHERE |
| `204, body "{…}"` | return nothing with `@HttpCode(204)` |

## 8. Check questions

Fill in first (what code and why?):

| Request | Code | One-line reason |
|---|---|---|
| POST /notes with a valid body | ___ | |
| POST /notes without the required title | ___ | |
| GET /notes/999 (doesn't exist) | ___ | |
| PATCH /notes/42 with If-Match "v3", note is at v5 | ___ | |
| DELETE /notes/42 (exists) | ___ | |

**Q1.** Your API returns `200 { "success": false, "error": "not found" }` for missing notes. Name three things in the ecosystem (not your frontend) that behave wrongly because of that, and what each does.

**Q2.** Two tabs edit the same note. Tab A loaded it at v3; tab B saved, making it v4; then tab A saves. Walk through the requests and headers with ETag/If-Match, the SQL the server runs, and the response tab A gets. What happens without If-Match?

**Q3.** Explain the difference between PUT and PATCH for `{ "title": "New" }` on a note that has a body. Which of POST, PUT, PATCH, DELETE are idempotent, and why does it matter for retries?

Answers and marking guide: [answers/L18](../answers/L18-rest-semantics.md).
