---
id: L24
title: "Answers: read replicas and replication lag"
---

## Fill-in table

| Time | Who reads | Replica replay LSN | Goes to | Sees the new name? |
|---|---|---|---|---|
| t=0.1 s | Ali | `0/400` | primary (`0/400 < 0/500`: not caught up) | yes |
| t=0.1 s | Sara | `0/400` | replica (she wrote nothing) | no, the old name, which is fine for her: she never saw the new one |
| t=2.5 s | Ali | `0/520` | replica (`0/520 >= 0/500`) | yes |

## Q1 · model answer (5 points)

The write goes to the primary and commits there; its change is now in the primary's WAL. Replication is asynchronous: the primary doesn't wait for the replica, it streams the WAL afterwards and the replica replays it a little later. The reload is a read, and the app sends reads to the replica. If that read arrives before the replica has replayed the write's WAL position, it returns the row as it was: the old name. "Only sometimes": lag is usually a few milliseconds, so most reloads arrive after replay; it shows up when the reload is very fast or the lag is larger (heavy write load, a migration, a long query on the replica delaying replay, network). Locally there's often no replica at all, so it never happens there.

**Marking guide**
- 2 pts: write on primary, read on replica; asynchronous replication means the replica replays the WAL later
- 2 pts: the read arrives before replay → the old row (a stale read), named as such
- 1 pt: "sometimes" = it depends on lag vs reload timing, with a reason lag grows

## Q2 · model answer (5 points)

After the write commits, I ask the primary for `pg_current_wal_lsn()`, a position in the log that is at or after my commit. The replica replays the WAL strictly in order, so if its `pg_last_wal_replay_lsn()` is greater than or equal to that position, it has replayed my commit and everything before it. One comparison is enough because the log is a single ordered sequence: there's no way to have position 520 without 500. If it hasn't reached it, I read the primary, so the user always sees their own write. With four instances, an in-memory map only lives in the instance that handled the write; the next request may hit another instance that doesn't know the LSN and reads the stale replica. So the LSN must travel with the user: in the session store, a cookie, or a header the client sends back.

**Marking guide**
- 1 pt: `pg_current_wal_lsn()` after the commit = a position that includes the write
- 2 pts: replay is in order, so replay LSN ≥ saved LSN means the write is there; otherwise read the primary
- 2 pts: several instances → per-process memory isn't shared → store the LSN in the session/cookie

## Q3 · model answer (5 points)

Keep on the primary: (1) reads by a user who just wrote (read-your-writes, unless you have the LSN check); (2) any read that decides a write: checking a balance, stock or a seat before changing it must happen on the primary, in the same transaction, with the right lock or isolation (L10), because a replica's answer can be old and it can't take row locks for the primary anyway; (3) reads right after a migration or in a flow that must be consistent across steps (checkout, payments, permission checks). Feeds, search, reports, dashboards and other users' profiles can go to replicas. Replicas don't help with **writes**: every replica must replay every write, so write load, lock contention and WAL volume are unchanged (for that: batching, queues, partitioning, sharding).

**Marking guide**
- 2 pts: the writer's own next reads stay on the primary (or use the LSN check)
- 2 pts: check-then-write reads stay on the primary inside the transaction, with the reason (staleness + locks)
- 1 pt: replicas don't scale writes, with the reason
