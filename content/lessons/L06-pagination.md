---
id: L6
title: "Pagination: OFFSET vs keyset"
tier: 1
tierName: Database fundamentals
minutes: 120
practice: practice-nest/src/pagination
check: npm run l6:check
remember: "OFFSET reads and throws away every skipped row and shifts when rows are added; keyset (WHERE (created_at, id) < cursor ORDER BY \u2026 LIMIT) seeks straight to the spot, costs the same on every page and never repeats rows."
---


## The picture first

A 900-page book. To read page 450 with **OFFSET**, you start at page 1 and count 449 pages, every time. The deeper you go, the longer it takes.
A **bookmark** is different: "continue after the last thing I read". You open the book right there. That's **keyset pagination**: `WHERE (created_at, id) < (last seen) ORDER BY … LIMIT 20`.
Bonus: if someone adds new pages at the front while you read, page numbers shift (OFFSET shows repeats), but your bookmark still points at the right place.

## Definition (for interviews)

OFFSET pagination asks for "skip N rows, then give me 20", so the database must read and throw away all N rows, and the page shifts when rows are added or removed. Keyset (cursor) pagination asks for "the 20 rows after this last one" using an indexed sort key, so every page costs the same and never duplicates or skips rows.

**Picture:** a 1,000-page book. OFFSET is "count 900 pages from the front, then read the next one", every time. Keyset is a bookmark: open where you left off.

## Measured on 1M orders (newest first, 20 per page, warm cache)

| Position | OFFSET: time · rows read | Keyset: time · rows read |
| --- | --- | --- |
| page 1 | 0.10 ms · 21 | 0.09 ms · 21 |
| row 100,000 | 95.8 ms · 100,021 | 0.20 ms · 21 |
| row 900,000 | 801 ms · 900,021 | 0.15 ms · 21 |

An index doesn't save OFFSET: with an index on `(created_at, id)`, OFFSET 900,000 still took 828 ms and walked 900,020 index entries. The index helps keyset (it jumps straight to the bookmark) and removes the Incremental Sort step.

## The bug users see: shifting pages (measured)

```
page 1 (OFFSET 0)  → 20 orders
3 new orders arrive
page 2 (OFFSET 20) → first 3 rows = the last 3 of page 1 (duplicates)
page 2 (keyset)    → 0 duplicates
```

New rows push everything down, so "skip 20" now lands 3 rows earlier. Deletes do the opposite: rows slide up past the boundary and are never shown.

## The SQL

```
-- OFFSET
SELECT … FROM orders ORDER BY created_at DESC, id DESC LIMIT 20 OFFSET 900000;

-- keyset: cursor = (created_at, id) of the last row on the previous page
SELECT … FROM orders
WHERE (created_at, id) < ($1, $2)
ORDER BY created_at DESC, id DESC
LIMIT 20;

CREATE INDEX idx_orders_created_at_id ON orders (created_at, id);   -- matches the sort
```

Why `id` too: `created_at` alone isn't unique. Two orders with the same time would be ambiguous at the page edge; the id breaks the tie so the order is exact.

NestJS (tested)

```
const qb = repo.createQueryBuilder('o')
  .orderBy('o.createdAt', 'DESC')
  .addOrderBy('o.id', 'DESC')
  .limit(20);
if (cursor) {
  qb.where('(o.createdAt, o.id) < (:createdAt, :id)', cursor);
}
// cursor.createdAt must be the exact DB text,
// e.g. '2026-11-27 00:23:13.463717+05', not a JS Date
```

FastAPI (optional)

```
from sqlalchemy import tuple_
stmt = (select(Order)
  .order_by(Order.created_at.desc(), Order.id.desc())
  .limit(20))
if cursor:
    stmt = stmt.where(
      tuple_(Order.created_at, Order.id)
      < (cursor.created_at, cursor.id))
```

## Gotchas

- **JS Date loses microseconds (measured).** Postgres stores `…13.463717`, a JS Date keeps `…13.463`. 30 orders inserted in one statement: page 2 with a Date cursor showed **0 of the remaining 10** (all skipped); with the exact text cursor, all 10. Build the cursor from `created_at::text`, or store milliseconds only.
- **Always add a unique tiebreaker** (`id`) to both ORDER BY and the cursor.
- **The sort and the cursor must match:** same columns, same direction (DESC → `<`, ASC → `>`).
- **"Page X of Y" needs COUNT(*)** (43 ms on 1M rows, every request). Keyset has no page numbers: use "Load more" or infinite scroll, or a cached/estimated count.
- **Keyset can't jump to page 500.** Only next/previous. For admin tables with small data, OFFSET is fine.
- **Make the cursor opaque** (base64 of created_at + id), so clients don't build or edit it.

|  | OFFSET | Keyset |
| --- | --- | --- |
| Deep pages | slower and slower (reads every skipped row) | same speed everywhere |
| New / deleted rows | duplicates / skipped rows | stable |
| Jump to page N, "page X of Y" | yes | no (next / previous only) |
| Use for | small admin tables, jump-to-page UIs | feeds, infinite scroll, APIs, exports |

**Say it in an interview:** "OFFSET makes Postgres read and discard every skipped row, so page 45,000 read 900,000 rows and took 800 ms, and inserts between requests shift the pages, causing duplicates or gaps. Keyset pagination uses the last row's sort key as a cursor, WHERE (created_at, id) < (…) with a matching index, so every page is an index seek: 0.15 ms at any depth, and stable. The trade-off is no jump-to-page, and the cursor must keep full precision and a unique tiebreaker."

## Practice

Your code goes in two places:
- **a new migration** (step 2), created with the CLI
- `practice-nest/src/pagination/pagination.service.ts` → `feed()` (steps 3 and 4)

The cursor helpers (`encodeCursor`, `decodeCursor`) are ready in `src/pagination/cursor.ts`.
Type the code yourself, and be able to say what each line does.

### Run it

```bash
cd practice-nest
npm run start:dev        # terminal 1
npm run l6:check         # terminal 2: after every step
```

---

### Step 1: see the OFFSET problems (no code)
```bash
npm run l6:check
curl 'localhost:3040/orders/feed/offset?page=1'
curl 'localhost:3040/orders/feed/offset?page=45000'
```
The 🐞 DEMO line shows page 1 vs page 45,000 times, and orders **shown twice** after 3 new ones arrive.

**Write down:** why is page 45,000 slow, and why do orders repeat?

---

### Step 2: migration, index on `(created_at, id)`
```bash
npm run migration:create -- src/migrations/AddL6FeedIndex
```
One statement: an index on `orders ("created_at", "id")`, named `idx_orders_created_at_id`.

**This time `CONCURRENTLY` + `transaction = false` is the right choice.** Why is it OK here, when it wasn't in L5?
- `orders` has **1M rows**: a normal `CREATE INDEX` locks writes to the table while it builds.
  On a live shop, that means no new orders for that time.
- The migration has **one statement only**, so there's nothing to leave half-done.
- Add `IF NOT EXISTS`, and remember L2: a failed CONCURRENTLY build leaves an **INVALID** index
  (`l6:check` tells you if that happens).

`down()`: plain `DROP INDEX IF EXISTS …` (no CONCURRENTLY: `migration:revert` runs inside a transaction).

---

### Step 3: `GET /orders/feed` (keyset)
Fill in `feed(cursor, limit)`. The comment above it has the plain SQL and the hints.
```bash
curl 'localhost:3040/orders/feed'
curl 'localhost:3040/orders/feed?cursor=<paste nextCursor here>'
```
Returns `{ items: [...], nextCursor: "..." }`, and `nextCursor: null` at the end.

### Step 4: full precision
Nothing new to write, if you built the cursor from `created_at::text`.
`l6:check` inserts 30 orders with the **same timestamp** and fails if any are skipped.
If you used `last.created_at` (a JS Date), you'll see `10 skipped`. That's Idea 4 from the lesson, live.

Done = `3/3 steps passing. L6 practice done 🎉 (Tier 1 complete!)`

---

### What a FAIL usually means

| Message | Mechanism |
|---|---|
| `walked … N duplicate(s)` | the cursor isn't used in the WHERE (every page = page 1), or the sign is wrong (`>` instead of `<`) |
| `… skipped vs the database order` | ORDER BY and the cursor don't match (both must be `created_at DESC, id DESC`) |
| `after row 900,000: … too slow` | no WHERE on the cursor (you're still skipping rows), or OFFSET is still in the query |
| `nextCursor shows a raw date` | you returned the timestamp itself. Wrap it with `encodeCursor(...)` |
| `HTTP 400 Invalid cursor` | you decoded the cursor yourself. Use `decodeCursor(...)` |
| `10 skipped → the cursor lost microseconds` | cursor built from a JS Date. Use the `created_at::text` column |
| `total is string` | bigint from `getRawMany()`. Use `Number(...)` |
| `after the oldest order → 1 items` / nextCursor not null | return `nextCursor: null` when the page has fewer than `limit` rows (or fetch `limit + 1`) |

## Check questions

**Q1.** OFFSET 900000 LIMIT 20 took 801 ms even though there's an index on created_at. Why does the index not make it fast, and why does keyset take 0.15 ms?

**Q2.** A user loads page 1 (OFFSET 0), 3 new orders arrive, then they load page 2 (OFFSET 20). They see 3 orders again. Why, step by step, and why doesn't keyset have this problem?

**Q3.** The API builds the next cursor from the entity's `createdAt` (a JS Date). After a bulk insert, 10 orders never appear in the list. What happened?

Answers and marking guide: [answers/L6](../answers/L06-pagination.md).
