---
id: L6
title: "Answers: Pagination: OFFSET vs keyset"
---

## Q1 · model answer (5 points)

An index keeps rows in order, but it doesn't know "where row 900,000 is": Postgres must walk the index from the start, fetch and count 900,020 rows, throw 900,000 away, and return 20. The cost grows with the offset. Keyset gives Postgres a value instead of a count: `(created_at, id) < (…)` lets it jump straight to that spot in the index (a seek), then read the next 20. The cost is the same on any page.

**Marking guide**
- 3 pts: OFFSET makes Postgres walk, fetch and count all 900,020 rows and discard 900,000: cost grows with the offset
- 2 pts: keyset gives a value: the index seeks straight there and reads 20

## Q2 · model answer (5 points)

Page 1 showed rows 1–20. The 3 new orders are newest, so they become rows 1–3 and every old row moves down 3 places: old rows 18–20 are now 21–23. OFFSET 20 counts positions, so page 2 starts at the new row 21, which is old row 18: the last 3 of page 1 appear again. Keyset doesn't count positions; it asks for rows older than the last row the user saw (its created_at and id), so new rows at the top don't move the boundary.

**Marking guide**
- 3 pts: new rows push old rows down 3 positions; OFFSET 20 now starts at old row 18 → repeats
- 2 pts: keyset asks for rows older than the last seen (created_at, id), so new rows at the top don't move the boundary

## Q3 · model answer (5 points)

Postgres stores microseconds (`.463717`), but a JS Date keeps only milliseconds (`.463`), so the cursor is slightly earlier than the real last row. The query asks for rows with `(created_at, id) < ('.463', id)`. The other bulk-inserted rows have `.463717`, which is greater than `.463`, so they don't match and are skipped. Fix: take the cursor from the exact DB value (`created_at::text`), or store timestamps at millisecond precision.

**Marking guide**
- 3 pts: Postgres has microseconds, JS Date milliseconds → the cursor is slightly earlier than the real row
- 1 pt: rows at .463717 > .463 don't match < cursor → skipped
- 1 pt: fix: cursor from the exact DB value (::text) or store ms precision
