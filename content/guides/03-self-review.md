---
id: self-review
title: "Self-review checklist"
order: 3
---

Run this checklist on your code **before** you run the check. These are the bugs that showed up again and again while this course was built and tested.

## TypeScript / NestJS

- [ ] **Every async call is awaited.** A missing `await` on `m.query(...)` inside a transaction means the query may run after COMMIT, or its error is never caught.
- [ ] **Inside `ds.transaction(async (m) => …)`, every query uses `m`.** `this.repo`, `this.ds` or another service's repository takes a different pool connection and commits on its own (L7, L14).
- [ ] **No catch-all `catch`.** Catch the specific Postgres code (`23505`, `23514`, `40001`, `40P01`) and re-throw everything else. A blanket `catch` turns a dropped connection into a "409".
- [ ] **`affected` / rows returned is checked.** An UPDATE that matches 0 rows is not an error to Postgres (L7, L11).
- [ ] **Column aliases match what you read.** Raw `query()` returns column names as Postgres sends them: `created_at`, not `createdAt`, unless you alias with double quotes.
- [ ] **Raw `UPDATE … RETURNING` through `ds.query` returns `[rows, affected]`** in TypeORM for Postgres, not just rows.
- [ ] **Migrations:** new migration, never edit an applied one; `transaction = false` only for `CONCURRENTLY`, together with `IF NOT EXISTS`.
- [ ] **No network call inside a transaction** (L11, L14, L22).
- [ ] **Money is integer minor units** (`bigint`); TypeORM returns `bigint` as a string, so convert deliberately.

## SQL

- [ ] Values go in `$1, $2`, never string-concatenated (L20). Identifiers (ORDER BY columns) come from an allow-list.
- [ ] Right-table filters of a LEFT JOIN are in `ON`, not `WHERE` (L4).
- [ ] Keyset cursors include a unique tie-breaker (`id`) and use the DB's exact timestamp (L6).

## After the check passes

1. Read the SQL log of one request and say each statement out loud.
2. Answer the check questions on the lesson page **before** opening the model answer.
3. Log one line on the dashboard: what you learned, what to revisit.
