---
id: L24
title: "Read replicas and replication lag"
tier: 5
tierName: Production concerns
minutes: 120
practice: practice-nest/src/replica
check: npm run l24:check
remember: "A replica replays the primary's write-ahead log a little later. Send most reads there, but a user who just wrote must read the primary until the replica has replayed their write's LSN (read-your-writes)."
---

## The picture first

A head office (the **primary**) and a branch office across town (the **replica**). Every change is written in the head office's logbook first. A courier copies the new pages of the logbook to the branch, and the branch clerk types them in, in order. The branch is always **a little behind**: usually less than a second, sometimes much more when the courier is stuck in traffic.

Customers who only want to **look** something up can go to the branch: the head office stays free for real work. But a customer who **just changed** their address at the head office and walks straight to the branch will see their **old** address. "But I just changed it!"

The fix: give that customer a ticket with the logbook page number of their change. At the branch, the clerk checks: "Have I typed up to page 812 yet?" Yes → answer here. Not yet → send them to the head office.

## Idea 1: what a replica is

- The primary writes every change to its **WAL** (write-ahead log, L7) before anything else.
- A replica connects to the primary as a special "replication" client and **streams** the WAL. It **replays** it in the same order, so it holds an exact copy of the data, a little later.
- A replica is **read-only**: measured, an `UPDATE` on it fails with `cannot execute UPDATE in a read-only transaction`.
- Why have one: spread **read** load (reports, feeds, search pages), keep a hot spare for failover, run heavy analytics without slowing the primary.

> **Remember in one line:** a replica is a read-only copy that replays the primary's log, a little late.

## Idea 2: replication lag, measured

Our practice replica waits on purpose (`recovery_min_apply_delay = '2s'`) so you can see the lag every time. In real life it's usually milliseconds, but it grows under heavy writes, long queries on the replica, a slow network or a big migration (seconds to minutes).

**Why the replica is behind:**

1. The primary commits and writes the change to its **WAL** (log).
2. It streams the WAL to the replica.
3. The replica **replays** it (2 s late here, on purpose).
4. A read on the replica **before** replay sees the old row.

Measured with the buggy endpoints (write on the primary, read on the replica):
- the user saves "Ali …-a" and reloads at once → the page shows the **old** name;
- the replica showed the new name after **2,068 ms**.

That's the bug: **stale reads**. The user thinks the save failed and clicks again, or worse, a later step reads stale data and acts on it (a balance, a permission, an order status).

> **Remember in one line:** lag is normal; the bug is reading your own write from a replica that hasn't got it yet.

## Idea 3: LSN, the page number in the log

An **LSN** (Log Sequence Number) is a position in the WAL, written like `0/94032DD0`. Every commit moves it forward.

| Question | Ask | Function |
|---|---|---|
| Where is the primary's log now? | the primary | `pg_current_wal_lsn()` |
| How far has the replica replayed? | the replica | `pg_last_wal_replay_lsn()` |
| Does the replica have position X? | the replica | `pg_last_wal_replay_lsn() >= 'X'::pg_lsn` |
| How many bytes behind? | the primary | `pg_wal_lsn_diff(a, b)` |

Because the replica replays **in order**, "replay LSN ≥ my write's LSN" means "the replica has my write (and everything before it)".

> **Remember in one line:** after a write, note the primary's LSN; the replica has your write once its replay LSN reaches it.

## Idea 4: read-your-writes, three ways

| Way | How | Trade-off |
|---|---|---|
| **LSN check** (this lesson) | after a write, save the LSN for this user; on reads, use the replica only if `replay_lsn >= saved` | exact, one tiny extra query; the LSN must travel with the user (session/cookie) if you run several app instances |
| **Time window** | after a write, read the primary for the next N seconds | simple, but a guess: wrong when lag > N, wasteful when lag is tiny |
| **Primary for the writer's flow** | the request that writes, and the "after save" page, read the primary | easy to reason about; only covers the pages you remember to mark |

**Read-your-writes with an LSN:**

1. After a user's write, take `pg_current_wal_lsn()` on the primary and **remember it for that user**.
2. On that user's next read, ask the replica: `pg_last_wal_replay_lsn() >= saved`?
3. **Yes**: read the replica. **No**: read the primary.
4. Everyone else reads the replica, as usual.

And some reads should **always** go to the primary: anything that decides money, stock or permissions right before a write (L10: the check and the write must be in one transaction on the primary).

> **Remember in one line:** most reads go to the replica; the writer's next reads go to the primary until the replica catches up.

## 1. Definition (for interviews)

A **read replica** is a read-only copy that streams and replays the primary's write-ahead log asynchronously, so it lags slightly; **read-your-writes consistency** means a user always sees their own writes, which you get by reading the primary until the replica's replay LSN has reached the LSN of that user's last write.

## 2. Mechanism

1. `UPDATE … COMMIT` on the primary → the change is in the WAL at, say, `0/94032DD0`.
2. The primary's **walsender** streams WAL to the replica's **walreceiver** (usually within milliseconds).
3. The replica's **startup process** replays it. Until then, a read there returns the old row.
4. Asynchronous replication (the default): the primary's COMMIT does **not** wait for the replica. Fast, but the replica can be behind, and if the primary dies, the last few transactions may not have reached it.
5. Synchronous replication (`synchronous_commit = remote_apply` + `synchronous_standby_names`): COMMIT waits until the replica has **applied** it, so no stale reads, but every write pays the network round trip, and writes stop if the replica is down.
6. Long queries on a replica can conflict with replay (a cleaned-up row they still need): Postgres either delays replay (more lag) or cancels the query (`canceling statement due to conflict with recovery`). Settings: `max_standby_streaming_delay`, `hot_standby_feedback`.

## 3. Plain SQL

```sql
-- on the primary, right after the write commits
UPDATE replica_profiles SET name = 'Ali K' WHERE id = 1;
SELECT pg_current_wal_lsn()::text;              -- '0/94032DD0'  → remember it for this user

-- on the replica, before reading for that user
SELECT pg_last_wal_replay_lsn() >= '0/94032DD0'::pg_lsn AS caught_up;   -- false → read the primary

-- health (on the primary)
SELECT application_name, state, replay_lag FROM pg_stat_replication;
```

## 4. NestJS: the bug, then the fix

Two DataSources: the app's normal one (primary) and a second one for the replica (`ReplicaDb`, port 5434). TypeORM can also do this for you with `replication: { master, slaves }` (reads from `find`/query builder go to a replica), but then **every** read can be stale, which is exactly this lesson's bug.

```ts
// BUG: write on the primary, read on the replica
await this.primary.query(`UPDATE replica_profiles SET name = $2 WHERE id = $1`, [id, name]);
// … the page reloads …
const [p] = await replica.query(`SELECT id, name FROM replica_profiles WHERE id = $1`, [id]);  // old name

// FIX: remember the LSN of the write, check it before using the replica
async update(id: number, name: string, userId: string) {
  /* UPDATE on this.primary, 404 when nothing changed */
  const [{ lsn }] = await this.primary.query(`SELECT pg_current_wal_lsn()::text AS lsn`);
  this.lastWriteLsn.set(userId, lsn);
  return { ok: true, lsn };
}

async get(id: number, userId: string) {
  const need = this.lastWriteLsn.get(userId);
  const replica = await this.replicaDb.get();
  if (need) {
    const [{ caught_up }] = await replica.query(`SELECT pg_last_wal_replay_lsn() >= $1::pg_lsn AS caught_up`, [need]);
    if (!caught_up) return { profile: await read(this.primary, id), readFrom: 'primary' };
  }
  return { profile: await read(replica, id), readFrom: 'replica' };
}
```
The in-memory Map is fine for one process. With several app instances, put the LSN in the user's session or a cookie, so whichever instance serves the next request knows it.

## 5. FastAPI (optional)

```python
primary = create_async_engine(PRIMARY_URL); replica = create_async_engine(REPLICA_URL)
lsn = (await s_primary.execute(text("SELECT pg_current_wal_lsn()::text"))).scalar_one()
ok = (await s_replica.execute(text("SELECT pg_last_wal_replay_lsn() >= :l::pg_lsn"), {"l": lsn})).scalar_one()
```

## 6. Gotchas

| Gotcha | What happens | Do instead |
|---|---|---|
| every read on the replica | the user sees old data right after saving | read-your-writes (LSN check) |
| LSN kept only in process memory | instance B doesn't know what instance A wrote | session/cookie |
| a check-then-write read on the replica | decisions on stale stock/balance (L10) | that read goes to the primary, in the write's transaction |
| writing to the replica | `cannot execute UPDATE in a read-only transaction` | writes always go to the primary |
| "replication is instant" | it usually is, until a migration or a long query makes it minutes | alert on `replay_lag` / bytes behind |
| long reports on the replica | replay conflicts → canceled queries or more lag | tune `max_standby_streaming_delay`, or a separate analytics replica |
| async replica as backup | the last transactions can be lost on failover | synchronous replication where that matters |
| replica = "more write capacity" | replicas don't help writes at all | partitioning, sharding, queues (L22) |

**Say it in an interview:** "Replicas replay the primary's WAL asynchronously, so they lag, usually milliseconds, sometimes seconds. I send most reads to replicas, but for read-your-writes I record the primary's `pg_current_wal_lsn()` after a user's write and keep it in their session; on their next reads I use the replica only if `pg_last_wal_replay_lsn()` has reached it, otherwise the primary. In my practice app with a 2-second delay the naive version showed the old name and the LSN version always showed the new one. Anything that decides money or stock right before a write reads the primary, inside the transaction."

## 7. Practice

Code: `practice-nest/src/replica/replica.service.ts` (`ReplicaDb` and the controller are given).

0. **Start the replica, once.** `docker compose up -d postgres` (picks up the new `pg_hba.conf`; your data stays), then `docker compose up -d replica` and wait ~10 s. Check with `docker compose logs replica`: it should say `started streaming WAL from primary`. Then `npm run migration:run` (creates `replica_profiles`: Ali, Sara, Omar; the replica gets it through replication too).
1. **See it.** `npm run l24:check`: the buggy step shows the old name, and how long the replica took (~2,000 ms: the deliberate delay).
2. **TODO `update()`**: write on the primary, then `pg_current_wal_lsn()`, store it for the user, return `{ ok, lsn }`.
3. **TODO `get()`**: replica when there's no recent write or it has caught up; otherwise the primary.

Done = `1/1 step passing (2+3)`.

| When the check says | It means |
|---|---|
| `The replica isn't reachable` | the replica container isn't running, or port 5434 is taken (`docker compose ps`) |
| `LSN to wait for: undefined` | `update()` doesn't return `lsn` (or it isn't `::text`) |
| `ali reloads at once → "Ali …-a" from replica` | you don't check the LSN before reading the replica |
| `sara … from primary` | everyone reads the primary: correct but the replica does no work |
| `2.6 s later ali … from primary` | you never move back to the replica (compare `>=` the saved LSN) |
| `HTTP 500` on a missing profile | check `affected` and throw `NotFoundException` |

## 8. Check questions

Fill in first (replica 2 s behind; Ali saves at t=0 at LSN `0/500`):

| Time | Who reads | Replica replay LSN | Goes to | Sees the new name? |
|---|---|---|---|---|
| t=0.1 s | Ali | `0/400` | ___ | ___ |
| t=0.1 s | Sara | `0/400` | ___ | ___ |
| t=2.5 s | Ali | `0/520` | ___ | ___ |

**Q1.** A user changes their display name and the page reloads showing the old one, but only in production, and only sometimes. Explain the mechanism step by step and why it's "only sometimes".

**Q2.** Explain how your LSN check guarantees read-your-writes. Why is it enough to compare one number, and what changes when you run four instances of the app behind a load balancer?

**Q3.** Your team wants to move *all* reads to replicas to cut the primary's CPU. Which reads would you keep on the primary, and why? Name one thing replicas don't help with at all.

Answers and marking guide: [answers/L24](../answers/L24-read-replicas.md).
