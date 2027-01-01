---
id: L10
title: "MVCC"
tier: 2
tierName: Transactions and concurrency
minutes: 120
practice: practice-nest/src/mvcc
check: npm run l10:check
remember: "An UPDATE writes a new row version; readers use the version their snapshot can see, so they never wait for writers. Dead versions are cleaned by VACUUM, which an idle-in-transaction connection blocks."
---


## The picture first

A shared document where every edit makes a **new copy** instead of changing the old one. While Ali edits, everyone else keeps reading the last **saved** copy. Nobody waits for Ali.
When Ali saves, new readers see his copy. The old copies pile up in a back room until a cleaner (**VACUUM**) throws out the ones no reader needs any more.
That's **MVCC**: an UPDATE writes a new row version; readers use the version their snapshot can see, so readers never wait for writers.

## Definition (for interviews)

MVCC means an UPDATE never overwrites a row in place: it writes a new version and marks the old one as ended. Each row version carries the ids of the transactions that created it (`xmin`) and ended it (`xmax`), and every snapshot simply picks the versions that were committed when it was taken. So readers never block writers, writers never block readers, and VACUUM later removes versions no snapshot can see any more.

**Picture:** a notice board where nobody erases anything. To change a notice, you pin a new copy and stamp the old one "replaced by #2". Each reader has a time stamp and only reads the copies that were valid at that time. A cleaner (VACUUM) later removes old copies nobody can still be reading.

## Measured

| Experiment | Result |
| --- | --- |
| Reader while a writer holds an uncommitted UPDATE on the row | 4 ms, sees the old value (1,000) |
| Writer while a REPEATABLE READ reader is open | 1.4 ms; the reader still sees its old value 3 s later |
| Second writer on the same row while the first hasn't committed | waited 2.5 s (writers do block writers: L1, L9) |
| Hidden columns before / after an UPDATE | `ctid (0,7) xmin 3773` → `ctid (0,8) xmin 3775`: a new version in a new place |
| 1-row table, 10,000 UPDATEs (autovacuum off) | 8 KB → 360 KB, 10,000 dead versions |
| VACUUM | dead 0, size still 360 KB, but reused: 10,000 more updates + VACUUM stayed 360 KB |
| VACUUM FULL | back to 8 KB (rewrites the table, locks it while it runs) |
| VACUUM while an old REPEATABLE READ transaction is open | "5000 are dead but not yet removable"; after it ended: 5,000 removed |
| A TypeORM QueryRunner that never commits | `idle in transaction`, holds a snapshot; `idle_in_transaction_session_timeout = 0` (off) |

## The SQL

```
SELECT ctid, xmin, xmax, * FROM wallets WHERE id = 101;   -- hidden version columns
SELECT n_live_tup, n_dead_tup, last_autovacuum FROM pg_stat_user_tables WHERE relname = 'orders';
VACUUM (VERBOSE) orders;                                   -- removes dead versions, space reusable
SELECT pid, state, now() - xact_start AS open_for, query
FROM pg_stat_activity WHERE state = 'idle in transaction';   -- forgotten transactions
SET idle_in_transaction_session_timeout = '30s';           -- kill them automatically
```

NestJS

```
// prefer ds.transaction(): it always commits or rolls back
await this.ds.transaction(async (m) => { … });

// if you use a QueryRunner yourself, ALWAYS finally-release:
const qr = this.ds.createQueryRunner();
await qr.connect();
await qr.startTransaction();
try {
  …
  await qr.commitTransaction();
} catch (e) {
  await qr.rollbackTransaction();
  throw e;
} finally {
  await qr.release();
}
```

FastAPI (optional)

```
# the context manager always ends the transaction
async with session.begin():
    ...

# data-source / engine option, both stacks:
# idle_in_transaction_session_timeout=30s
```

## Gotchas

- **"Readers don't block writers" is about reads vs writes only.** Two writers on the same row still wait (row lock), which is why L1, L8 and L9 exist.
- **Every UPDATE leaves a dead version.** Hot rows (counters, balances) produce lots of them; autovacuum cleans them in the background. Watch `n_dead_tup`.
- **VACUUM doesn't shrink the file**, it makes the space reusable. VACUUM FULL shrinks it but locks the table: avoid on a live table.
- **A long-open transaction stops cleanup for the whole database:** dead versions newer than its snapshot can't be removed (measured: 5,000 kept). Long reports, forgotten QueryRunners and "idle in transaction" sessions cause bloat.
- **Don't keep a transaction open while waiting** for a user, an HTTP call or a queue.
- **TypeORM `release()` does NOT end a transaction** (tested): it returns the connection to the pool still inside it. The next request then runs inside the old transaction (Postgres: `WARNING: there is already a transaction in progress`) and VACUUM stays blocked. Every path must COMMIT or ROLLBACK first, or use `ds.transaction()`.
- **A pool of 10 + 10 leaked transactions = every other DB request hangs** (measured).
- **MVCC is why snapshots are cheap:** REPEATABLE READ (L8) doesn't copy data; it just ignores versions committed after its snapshot.

**Say it in an interview:** "Postgres uses MVCC: an UPDATE writes a new row version instead of overwriting, and each version records which transaction created and ended it. A query's snapshot picks the versions that were committed when it started, so readers never wait for writers and writers never wait for readers; only two writers on the same row wait. The cost is dead versions: I saw a one-row table grow from 8 KB to 360 KB after 10,000 updates until VACUUM cleaned it. VACUUM can only remove versions no open snapshot needs, so a long or forgotten transaction blocks cleanup and causes bloat. I keep transactions short and set idle_in_transaction_session_timeout."

Answer each one in your own words first, then open the model answer.

## Practice

Your code goes in two places:
- `practice-nest/src/mvcc/mvcc.service.ts`: `reportSafe()` (step 3)
- `practice-nest/src/data-source.ts`: one setting in `extra` (step 4)

The check script uses wallet 9401 and removes it at the end. Any leaked sessions it creates are
terminated at the end, so your app recovers.

Type the code yourself, and be able to say what each line does.

### Run it

```bash
cd practice-nest
npm run start:dev        # terminal 1
npm run l10:check        # terminal 2: after every change
```

---

### Step 1: see the row versions (no code)
```bash
curl localhost:3040/mvcc/row-versions/1
```
The 🐞 line in `l10:check` shows `ctid` and `xmin` **before and after** an UPDATE: a new version in a new place.

### Step 2: the leak (no code)
Read `reportLeaky()`: the summary path does `return` **before** `commitTransaction()` and `release()`.
The 🐞 lines show:
- 3 calls → 3 sessions **"idle in transaction"**, each holding a snapshot
- 1,000 updates + VACUUM → **1,000 dead versions not removable** (bloat)
- 10 calls → the **whole pool** (size 10) is taken, so any other database request **hangs**

**Write down:** why can't VACUUM remove those 1,000 versions?

### Step 3: `reportSafe()`: the transaction always ends
Two good ways (both tested, details in the comment above the method):
- **A)** QueryRunner with `try / catch / finally`: commit on **every** path (including the summary path),
  rollback in `catch`, release in `finally`
- **B)** `this.ds.transaction('REPEATABLE READ', async (m) => { ... })`: TypeORM ends it for you,
  even on an early `return` inside

⚠️ **The trap I found while building this:** `release()` alone does **not** end the transaction. It gives the
connection back to the pool **still inside** it. The next request then runs inside the old transaction (Postgres
logs `WARNING: there is already a transaction in progress`), and VACUUM stays blocked. `l10:check` catches this.

### Step 4: the safety net: `idle_in_transaction_session_timeout`
In `src/data-source.ts`, add to `extra` (it's already `{ max: 10 }`):
```ts
extra: { max: 10, idle_in_transaction_session_timeout: 5000 },   // ms: kill a session idle in a transaction for 5 s
```
**Restart the app** after editing. The check leaks one session on purpose and proves Postgres kills it, while the app keeps working.

Done = `2/2 steps passing. L10 practice done 🎉`

---

### What a FAIL usually means

| Message | Mechanism |
|---|---|
| `13 calls … TIMEOUT / 500` | connections aren't released: the pool runs out after 10 |
| `sessions left "idle in transaction": 1` | a path returns without COMMIT/ROLLBACK (release() alone isn't enough) |
| `1000 dead left` | an open transaction is still holding its snapshot, so VACUUM must keep them |
| `currently 0 (off)` | step 4 not done, or the app wasn't restarted |
| `no leak seen` | the app isn't using the setting you edited: restart it |

## Check questions

**Q1.** Session A has updated Ali's balance from 1,000 to 500 but not committed. Session B reads Ali's balance. What does B see, does B wait, and why (in terms of row versions)?

**Q2.** A table with one row grew from 8 KB to 360 KB after 10,000 UPDATEs. Why? What does VACUUM do, and why didn't the size go back down?

**Q3.** A NestJS endpoint starts a QueryRunner transaction, runs a SELECT, and an early return skips commit and release. Hours later the database is bloated. Explain the chain from the forgotten transaction to the bloat.

Answers and marking guide: [answers/L10](../answers/L10-mvcc.md).
