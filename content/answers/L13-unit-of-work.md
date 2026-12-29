---
id: L13
title: "Answers: unit of work"
---

> Try the questions first. Grade yourself with the marking guide: points go to the **mechanism** (what the database or ORM actually did), not to the symptom ("data got lost").

## Fill-in table

| Step | Your object's balance | DB balance | What save() writes |
|---|---|---|---|
| after findOneBy | 1000 | 1000 | |
| after the deposit | 1000 | 1500 | |
| save() | 1000 | 1500 | `SET owner_name = 'Sara Khan', balance = 1000` |

## Q1 · model answer (5 points)

First `findOneBy` loaded the row into an object with balance 1000. During the 300 ms, the deposit ran `UPDATE … SET balance = balance + 500`, so the row became 1500, but the object in memory still said 1000. Then `save()` sent a `SELECT` by id to read the current row, compared every column with the object, and found two differences: `owner_name` (changed by us) and `balance` (1000 in the object, 1500 in the row). So it sent `UPDATE accounts SET owner_name = $1, balance = $2` with balance = 1000, inside its own BEGIN/COMMIT. That's why the deposit disappeared: save() writes every column that differs from the database **now**, not the columns we changed.

**Marking guide**
- 1 pt: the object kept the old balance (1000) while the row became 1500
- 1 pt: save() re-reads the row with a SELECT
- 2 pts: it compares *every* column and writes all that differ, so balance = 1000 was written back
- 1 pt: names the statements (SELECT, BEGIN, UPDATE of both columns, COMMIT)
- 0 pts for "TypeORM overwrote it" with no mechanism

## Q2 · model answer (5 points)

It's true only when nobody else changed the row between your load and your save: then the only differing column is the one you changed, and save() writes just that. It's dangerous whenever the object is stale (loaded before slow work, cached, passed between requests): any column changed by someone else in the meantime "differs" and gets overwritten with your old value. It also costs 4 statements (SELECT, BEGIN, UPDATE, COMMIT). To change only the name: `accounts.update({ id }, { ownerName })`, which sends one `UPDATE accounts SET owner_name = $1 WHERE id = $2` and never touches balance. (If you must save a whole object safely, add a `@VersionColumn` so the stale write is refused: L1.)

**Marking guide**
- 2 pts: true only if the row didn't change since the load / the diff is against the current row
- 1 pt: names the danger (stale object overwrites concurrent changes)
- 1 pt: `update()` with only `ownerName`, one statement
- 1 pt: mentions the cost (SELECT + transaction) or the version-column alternative

## Q3 · model answer (5 points)

`find()` is 1 SELECT that ships 2M rows to Node (memory!), then `save(all)` sends a SELECT for the ids plus one UPDATE per row: about 2 million statements (measured: 1,001 for 1,000 rows). Almost all the time is round trips and per-statement work, not the math. One statement: `UPDATE accounts SET balance = balance + balance / 100` (integer division rounds down). Risk of one giant UPDATE: it runs as one transaction that rewrites 2M rows, so it creates 2M dead row versions at once (MVCC, L10: table bloat until VACUUM), holds row locks on all of them until COMMIT (blocking other writers to those rows), and writes a lot of WAL. A common middle way: UPDATE in batches of, say, 10,000 ids, each in its own transaction.

**Marking guide**
- 1 pt: ~2M statements (one UPDATE per row, plus SELECTs)
- 1 pt: time goes to round trips / per-statement cost, and 2M rows in Node memory
- 1 pt: correct single UPDATE with the expression
- 2 pts: a real risk with mechanism (2M dead tuples / bloat, long-held row locks, WAL volume, replication lag), and batching as the fix
