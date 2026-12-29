---
id: L7
title: "Answers: ACID"
---

## Q1 · model answer (5 points)

Without BEGIN, each UPDATE commits on its own (autocommit), so the debit is already permanent when the credit fails: Ali −500, Sara unchanged, 500 vanished. Atomicity was missing. In a transaction, both changes stay uncommitted until COMMIT; the failure aborts the transaction, Postgres rolls back the debit, and the database is as if nothing happened.

**Marking guide**
- 2 pts: autocommit: the debit is permanent before the credit fails → 500 vanished
- 1 pt: Atomicity
- 2 pts: in a transaction the failure rolls back the debit too

## Q2 · model answer (5 points)

The transaction lives on one database connection, and only queries sent through `m` use it. `this.walletRepo` takes another connection from the pool, where its UPDATE commits immediately. The error rolls back only the transaction: the debit is undone, but the credit already committed elsewhere stays, so 500 was created. Every query inside must use `m`.

**Marking guide**
- 3 pts: only queries through m use the transaction's connection; this.walletRepo commits on another pool connection
- 2 pts: the rollback undoes the debit but not the credit → 500 created; use m everywhere

## Q3 · model answer (5 points)

Yes (measured: 500 / 1,500 after an immediate stop). Before COMMIT returns, Postgres writes the change to the write-ahead log and flushes it to disk (`synchronous_commit = on`, `fsync = on`). The table pages may not be updated on disk yet, but on restart Postgres replays the WAL ("automatic recovery… redo done") and the committed change is restored. A transaction that never committed is not replayed.

**Marking guide**
- 1 pt: yes, it survives
- 3 pts: COMMIT returns only after the WAL is flushed to disk
- 1 pt: on restart WAL replay restores it; uncommitted work isn't replayed
