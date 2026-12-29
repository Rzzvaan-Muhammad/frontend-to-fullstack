---
id: L5
title: "Answers: Constraints as correctness"
---

## Q1 · model answer (5 points)

Both requests run their SELECT before either has inserted, so both see "free" and both INSERT. Nothing in the app can see the other request's unfinished work. With a unique index on `lower(email)`, Postgres itself checks the index during the INSERT: the second insert waits for the first transaction, and once it commits, the second fails with `23505`. The app catches it and returns 409. The check moves from "before the insert, in the app" to "inside the insert, in the database".

**Marking guide**
- 2 pts: both SELECTs run before either INSERT, so both see 'free'
- 2 pts: a UNIQUE index makes Postgres check during INSERT; the second waits and then fails with 23505
- 1 pt: catch 23505 → 409

## Q2 · model answer (5 points)

It's a normal (non-unique) index: a lookup table that makes searching fast, with no rule about duplicates. Postgres happily adds a second entry for the same value. A `UNIQUE` index on `lower(email)` adds the rule: before adding an entry, Postgres checks whether that value already exists and rejects the insert with 23505. Lowercasing makes `User777@Example.com` and `user777@example.com` the same key.

**Marking guide**
- 2 pts: a normal index only speeds up lookups; it has no rule about duplicates
- 2 pts: a UNIQUE index rejects a second entry with 23505
- 1 pt: on lower(email) so case variants are the same key

## Q3 · model answer (5 points)

Adding a CHECK makes Postgres scan every existing row; at least one row already has a status outside the list (e.g. `PENDNG`), so the rule can't be true for the table and the ALTER is rejected (nothing changes). Find the rows (`SELECT … WHERE status NOT IN (…)`), fix or remove them, then add the constraint. For a huge table you can add it `NOT VALID` (new rows only, instant) and run `VALIDATE CONSTRAINT` after cleaning.

**Marking guide**
- 2 pts: adding a CHECK scans existing rows; some row breaks it, so the ALTER is rejected
- 2 pts: find and fix the bad rows, then add it
- 1 pt: big table: NOT VALID, then VALIDATE CONSTRAINT
