---
id: L20
title: "Answers: SQL injection"
---

## Fill-in table

| Code | Input | SQL Postgres parses |
|---|---|---|
| `` `… WHERE email = '${e}'` `` | `' OR '1'='1` | `… WHERE email = '' OR '1'='1'` (always true) |
| `… WHERE email = $1`, `[e]` | `' OR '1'='1` | `… WHERE email = $1` (and the value is the text `' OR '1'='1`) |
| `` `… ORDER BY ${s}` `` | `id; DELETE FROM customers` | two statements: `… ORDER BY id` and `DELETE FROM customers` |

## Q1 · model answer (5 points)

With a parameter, the driver sends the SQL text `… WHERE email = $1` and the value **separately** (extended protocol: Parse, then Bind, then Execute). Postgres parses and plans the SQL before it ever sees the value; the value is then bound as a plain `text` datum, so no character in it (quotes, semicolons, comments) can change the query's structure. With string concatenation, the input becomes part of the SQL text that the parser reads, so a quote in the input ends the string literal and the rest is parsed as SQL (`OR '1'='1'`, or a second statement after `;`). Escaping by hand isn't the fix because it's easy to get wrong: you must handle every special character, backslash rules and encodings, every place, forever; one miss is a hole. Parameters remove the whole class of bug instead of filtering inputs.

**Marking guide**
- 2 pts: SQL and value sent separately; parsed/planned before the value is bound (data can't change structure)
- 2 pts: concatenation puts input into the text the parser reads (the quote ends the literal)
- 1 pt: why manual escaping isn't enough (error-prone, every case and place)

## Q2 · model answer (5 points)

Parameters can only stand for **values**, not identifiers or keywords. `ORDER BY $1` with `'price'` sorts by the constant string `'price'` (the same for every row), so nothing is sorted, and `ASC`/`DESC` can't be a parameter at all. Safe version: an allow-list that maps the user's choice to your own SQL text, e.g. `{ price: 'price', newest: 'created_at' }`, and `dir` to exactly `'ASC'` or `'DESC'`; anything else → 400 before running any SQL. Then build `ORDER BY ${col} ${dir}, id` only from those mapped strings (adding `id` makes the order stable for pagination, L6).

**Marking guide**
- 2 pts: parameters are values, not identifiers (sorting by a constant / can't bind ASC/DESC)
- 2 pts: allow-list mapping for the column and the direction; reject unknown with 400
- 1 pt: the SQL text is built only from your own strings (bonus: stable tiebreaker)

## Q3 · model answer (5 points)

It's safe from **injection** (the value can't become SQL), but not correct: `%` and `_` are LIKE wildcards inside the value, so `q = '%'` gives the pattern `'%%%'`, which matches every row, and `_` matches any single character. Users get wrong results, and an attacker can force a full-table scan with a cheap one-character request (and a pattern like `%a%b%c%…` costs a lot of CPU per row), which is a denial-of-service lever. Fix: escape the wildcards and the escape character first (`q.replace(/[\\%_]/g, c => '\\' + c)`), then wrap in `%…%` and use `ILIKE $1 ESCAPE '\'`; also cap the input length and, for real search, use a trigram index or full-text search.

**Marking guide**
- 1 pt: parameterized = safe from injection, but…
- 2 pts: % and _ are wildcards → matches everything / wrong results
- 1 pt: performance: full scans/expensive patterns triggered cheaply
- 1 pt: the fix: escape + `ESCAPE` clause (bonus: length limit, trigram/FTS)
