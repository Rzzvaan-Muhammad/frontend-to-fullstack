---
id: L1
title: "Answers: Lost update"
---

## Q1 · model answer (5 points)

A single statement runs in its own implicit transaction (autocommit), so the read of `balance`, the check and the write all happen inside **one statement**, with no gap for another request to get between them.

The UPDATE takes a **row-level write lock** on the row it matches. B's UPDATE on the same row **blocks** until A commits. When B gets the lock, Postgres (at READ COMMITTED) **re-evaluates B's WHERE clause against the newly committed row version**: balance is now 50, `50 >= 100` is false, so B updates 0 rows. B never acts on a stale value.

**Marking guide**
- 2 pts: one statement = its own transaction (autocommit): read, check and write happen together
- 2 pts: the UPDATE takes a row lock; the second waits for the first to commit
- 1 pt: after the wait, READ COMMITTED re-checks the WHERE on the new version (50 < 100) → 0 rows → 409

## Q2 · model answer (5 points)

B sees **50**, the value A committed.

`FOR UPDATE` asks for the same row lock that A holds, so B **waits**. When A commits and releases the lock, B's SELECT continues and returns the **latest committed version** of the row.

In the buggy version, B's plain `SELECT` takes **no lock**. It reads the committed snapshot at the moment the statement starts, which is before A has committed, so it returns 150 straight away. The difference: a locking read waits and then reads fresh data; a plain read never waits and can return data that's about to be overwritten.

**Marking guide**
- 2 pts: B sees 50, the committed value, after waiting
- 2 pts: FOR UPDATE asks for the same row lock, so B waits and then reads the latest committed version
- 1 pt: the buggy plain SELECT takes no lock and returns the old 150 at once

## Q3 · model answer (5 points)

**No.** Both requests read `balance = 150, version = 1`. Each `save()` sends an UPDATE along the lines of:

```
UPDATE "wallets" SET "balance" = 50, "version" = "version" + 1 WHERE "id" = 1
```

The WHERE clause has **no `AND version = 1`**, so both updates match the row and succeed. The balance ends at 50, the version ends at 3, and 200 has still been paid out. The version column only *records* that two writes happened; it doesn't *prevent* either of them.

TypeORM's own optimistic check (`findOne({ lock: { mode: 'optimistic', version } })`) compares the version at **read** time, which doesn't cover the gap between read and write. The fix is to write the UPDATE yourself with `WHERE version = :readVersion` and treat `affected === 0` as a conflict (409). In SQLAlchemy, `version_id_col` adds that WHERE clause for you.

**Marking guide**
- 1 pt: no, the bug stays
- 2 pts: the UPDATE has no AND version = … in its WHERE, so both match and succeed
- 2 pts: the version only counts writes; it prevents nothing unless the WHERE checks it (0 rows → conflict)
