---
id: L16
title: "Answers: safe migrations"
---

## Fill-in table

| Statement on 100M rows | Blocks reads/writes? | For how long? |
|---|---|---|
| `ADD COLUMN x text` | barely | milliseconds (metadata only), but it still needs the lock: see Q1 |
| `ADD COLUMN x uuid DEFAULT gen_random_uuid()` | yes | the whole table rewrite (minutes) |
| `ALTER COLUMN x SET NOT NULL` (no CHECK) | yes | a full scan (seconds to minutes) |
| `VALIDATE CONSTRAINT` | no (only other DDL/VACUUM) | the scan, but traffic flows |

## Q1 · model answer (5 points)

Even a 5 ms `ADD COLUMN` needs an ACCESS EXCLUSIVE lock for a moment. The analytics query held an ACCESS SHARE lock on the table for its whole run, so the ALTER had to wait. While the ALTER waited in the lock queue, every new query on that table (plain SELECTs and INSERTs from the API) queued **behind** it, because they conflict with the ACCESS EXCLUSIVE request that's ahead of them. So the API stalled until the analytics query finished and the ALTER ran: 40 seconds. Prevention: `SET LOCAL lock_timeout = '3s'` at the top of the migration: the ALTER gives up after 3 s, the queue drains, and you retry the migration later.

**Marking guide**
- 1 pt: even a metadata-only ALTER needs ACCESS EXCLUSIVE briefly
- 1 pt: it waited behind the long query's lock
- 2 pts: the lock queue: new queries wait behind the waiting ALTER (the key insight)
- 1 pt: `lock_timeout` (and retry), not "run it at night" alone

## Q2 · model answer (5 points)

Deploy 1 (expand): `SET LOCAL lock_timeout`, `ADD COLUMN channel text` (nullable: instant, brief ACCESS EXCLUSIVE); the app starts writing channel on new rows. Then add `CHECK (channel IS NOT NULL) NOT VALID` (brief ACCESS EXCLUSIVE, no scan; only new rows are checked from now on). Backfill: a script that updates id ranges of ~10k rows, each in its own short transaction (row locks only, briefly), with `channel IS NULL` so it can be re-run; watch replication lag and bloat. Deploy 2 (contract), after the backfill finished: `VALIDATE CONSTRAINT` (SHARE UPDATE EXCLUSIVE: scans 200M rows while reads and writes continue), then `SET NOT NULL` (instant, because the valid CHECK proves it), `SET DEFAULT` if old code paths don't send the value, then drop the CHECK. Every migration starts with a lock_timeout, and NOT VALID and VALIDATE are in different transactions.

**Marking guide**
- 1 pt: nullable column first
- 1 pt: batched backfill in short transactions
- 2 pts: CHECK NOT VALID → VALIDATE (doesn't block traffic) → SET NOT NULL (no scan), with the locks named
- 1 pt: split into deploys in the right order, plus lock_timeout

## Q3 · model answer (5 points)

`migration:generate` only diffs the entities against the database. Check: (1) the rename is a `RENAME COLUMN`, not `DROP COLUMN` + `ADD COLUMN` (that would lose the data); (2) it doesn't drop indexes, CHECK constraints, partial/expression indexes or triggers that were created in hand-written SQL and aren't declared on the entity (measured: it generated `DROP INDEX idx_accounts_branch` and `DROP CONSTRAINT ck_accounts_balance_non_negative`); (3) no surprise type or default changes (it also re-set a default); (4) each statement is safe on a big table (no rewrites, no `CREATE INDEX` without CONCURRENTLY) and there's a lock_timeout; (5) `down()` really reverses it. You can't trust it because it has no idea about intent, history, table size or locks.

**Marking guide**
- 1 pt: rename vs drop + add (data loss)
- 2 pts: drops of objects not declared on the entity (indexes/constraints)
- 1 pt: big-table safety (locks, rewrites, CONCURRENTLY, lock_timeout)
- 1 pt: a reason (it diffs schema, knows nothing about intent or load) or checking `down()`
