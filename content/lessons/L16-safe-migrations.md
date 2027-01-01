---
id: L16
title: "Safe migrations on a big table"
tier: 3
tierName: How the ORM behaves underneath
minutes: 150
practice: practice-nest/src/migrations + scripts/l16-backfill.ts
check: npm run l16:check
remember: "Expand, backfill, contract, in separate deploys. Every DDL statement gets a lock_timeout. NOT NULL via CHECK NOT VALID → VALIDATE → SET NOT NULL. Read every generated migration."
---

## The picture first

A busy road (your table) with cars (queries) driving through. To repaint one lane line (a schema change), the city needs the road **empty** for a moment: that's an `ACCESS EXCLUSIVE` lock.

The worker arrives with a "road closed" sign, but one slow truck (a long transaction) is still on the road, so he waits at the entrance holding his sign. Now **every new car** stops behind him too, even though the road ahead is nearly empty. Ten seconds later the whole city is jammed. That's the **lock queue**.

The safe worker says: "If I can't start within 3 seconds, I'll leave and come back later": that's `lock_timeout`.

## Idea 1: which ALTERs are cheap, which ones lock the table

Measured on 1M orders (Postgres 16):

| Statement | Time | What it does |
|---|---|---|
| `ADD COLUMN channel text` | ~5 ms | metadata only |
| `ADD COLUMN … DEFAULT 'web'` (constant) | **5 ms** | metadata only (Postgres 11+) |
| `ADD COLUMN … DEFAULT random()` (volatile) | **2,276 ms** | **rewrites every row** under ACCESS EXCLUSIVE |
| `ALTER COLUMN … SET NOT NULL` | 81 ms here, minutes at 100M rows | **scans every row** under ACCESS EXCLUSIVE |
| `CHECK (…) NOT VALID` | 0.7 ms | checks only new rows from now on |
| `VALIDATE CONSTRAINT` | 49 ms | scans, but with a lock that **allows reads and writes** |
| `SET NOT NULL` when a valid `CHECK (col IS NOT NULL)` exists | **0.8 ms** | Postgres 12+ trusts the check, no scan |
| `CREATE INDEX` | blocks writes | use `CONCURRENTLY` (L2) |

> **Remember in one line:** adding a column is cheap; rewriting or scanning a big table under ACCESS EXCLUSIVE is an outage.

## Idea 2: the lock queue

Measured: a reader holds a transaction open for 3 s. A migration's `ALTER TABLE` arrives and waits for it. A 0.1 ms `SELECT` arrives next and **waits 2,607 ms**, because it lines up **behind** the waiting ALTER. With `SET LOCAL lock_timeout = '1s'` the ALTER gave up after 1,003 ms, and the line moved again.

**How one ALTER can freeze the whole table:**

1. A long `SELECT` holds a light lock on the table.
2. `ALTER TABLE` needs a strong lock, so it **waits** behind that `SELECT`.
3. Every new query, even a plain `SELECT`, now **queues behind the waiting ALTER**.
4. The site stalls until the long `SELECT` finishes.

The fix: `SET lock_timeout = '2s'`, so the ALTER gives up and you retry later, instead of blocking everyone.

| Without lock_timeout | With lock_timeout '1s' |
|---|---|
| ALTER waits 2.8 s, every query behind it waits too | ALTER errors after 1 s, retry later; queries resume |

> **Remember in one line:** a DDL statement waiting for its lock blocks everyone behind it; always set lock_timeout.

## Idea 3: expand → backfill → contract

Adding a **required** column to a big, live table is three phases, usually three deploys:

**The three deploys:**

1. **Expand**: add the new column (nullable, instant), deploy code that writes **both** old and new.
2. **Backfill**: copy old data into the new column in small id ranges (not one giant UPDATE).
3. **Contract**: once every row is filled and the code only reads the new column, add `NOT NULL` (`CHECK … NOT VALID` → `VALIDATE`), then drop the old column. This is a **separate** deploy.

| Phase | What | Lock / risk |
|---|---|---|
| **Expand** | `ADD COLUMN channel text` (nullable); new code starts writing it | instant |
| **Backfill** | fill old rows in batches of 10,000 by id range, each its own short statement | short row locks, no table lock |
| **Contract** | `CHECK (channel IS NOT NULL) NOT VALID` → (next transaction) `VALIDATE` → `SET NOT NULL`, `SET DEFAULT`, drop the CHECK | none long |

Why the order matters (measured): running the contract migration before the backfill fails with `check constraint … is violated by some row`.
Why batches: one `UPDATE` of 1M rows is one transaction holding 1M row locks until it commits and leaving 1M dead row versions at once (L10). Measured backfill: id ranges **689 ms** for 300k rows vs `WHERE channel IS NULL … LIMIT` **1,537 ms** (it re-walks finished rows every batch: 64 s for 1M).

> **Remember in one line:** add nullable, fill in batches, then enforce, each step short and in its own deploy.

## Idea 4: what generated migrations get wrong

`migration:generate` compares your **entities** with the database. Measured: renaming one column in an entity produced a correct `RENAME COLUMN`, **plus** `DROP INDEX idx_accounts_branch` and `DROP CONSTRAINT ck_accounts_balance_non_negative`, because those were created in hand-written SQL migrations and aren't declared on the entity. Also: `synchronize: true` does the same diff **at app start**, in production, with no review.

> **Remember in one line:** read every generated migration line by line; never synchronize in production.

## 1. Definition (for interviews)

A **safe migration** changes the schema of a live table without long ACCESS EXCLUSIVE locks: it avoids table rewrites and full scans under that lock, sets a lock_timeout so it can't start a lock queue, and splits big changes into expand, backfill and contract steps.

## 2. Mechanism

- Most `ALTER TABLE` forms take **ACCESS EXCLUSIVE**: it conflicts with everything, even plain `SELECT`. While held (or waited for), the table is closed.
- Locks queue in order: a waiting ACCESS EXCLUSIVE request blocks later requests that conflict with it, even if those could run alongside the current holder.
- `VALIDATE CONSTRAINT` takes **SHARE UPDATE EXCLUSIVE**: it conflicts with other DDL and VACUUM, not with reads or writes.
- In TypeORM each migration runs in its own transaction (with `migrationsTransactionMode: 'each'`), so locks are held until that migration commits. `NOT VALID` and `VALIDATE` in **one** migration means the ACCESS EXCLUSIVE from the first is held during the whole scan of the second.
- `SET LOCAL lock_timeout` lasts until the end of the transaction, so put it at the top of every migration.

## 3. Plain SQL

```sql
-- deploy 1: expand
BEGIN; SET LOCAL lock_timeout = '3s';
ALTER TABLE orders ADD COLUMN channel text;
COMMIT;

-- backfill (a script, many small statements)
UPDATE orders SET channel = 'legacy' WHERE id > 0 AND id <= 10000 AND channel IS NULL;
UPDATE orders SET channel = 'legacy' WHERE id > 10000 AND id <= 20000 AND channel IS NULL;  -- …

-- deploy 2: contract
BEGIN; SET LOCAL lock_timeout = '3s';
ALTER TABLE orders ADD CONSTRAINT ck_orders_channel_not_null CHECK (channel IS NOT NULL) NOT VALID;
COMMIT;
BEGIN; SET LOCAL lock_timeout = '3s';
ALTER TABLE orders VALIDATE CONSTRAINT ck_orders_channel_not_null;
ALTER TABLE orders ALTER COLUMN channel SET NOT NULL;      -- instant: the valid CHECK proves it
ALTER TABLE orders ALTER COLUMN channel SET DEFAULT 'web';  -- old code that doesn't send it keeps working
ALTER TABLE orders DROP CONSTRAINT ck_orders_channel_not_null;
COMMIT;
```

## 4. NestJS + TypeORM

```ts
// BUG: one "obvious" migration
await q.query(`ALTER TABLE orders ADD COLUMN channel text NOT NULL`);            // fails: existing rows are NULL
await q.query(`ALTER TABLE orders ADD COLUMN channel text NOT NULL DEFAULT 'legacy'`); // ok and instant…
// …but if old rows need different values than new ones, you still need the backfill + contract dance.

// FIX: three migrations, each starting with a lock_timeout
export class AddOrderChannel1797300000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`SET LOCAL lock_timeout = '3s'`);
    await q.query(`ALTER TABLE orders ADD COLUMN channel text`);
  }
  async down(q: QueryRunner) { await q.query(`ALTER TABLE orders DROP COLUMN channel`); }
}
// + OrderChannelCheck (NOT VALID) + OrderChannelNotNull (VALIDATE, SET NOT NULL, SET DEFAULT, DROP CHECK)
```

## 5. FastAPI + Alembic (optional)

```python
def upgrade():
    op.execute("SET LOCAL lock_timeout = '3s'")
    op.add_column("orders", sa.Column("channel", sa.Text(), nullable=True))
# Alembic autogenerate has the same blind spots: renames look like drop + add, and
# indexes/constraints created with op.execute() are invisible to it. Review every file.
```

## 6. Gotchas

| Gotcha | What happens | Do instead |
|---|---|---|
| no `lock_timeout` | an ALTER waiting behind a long transaction blocks every query (measured 2.6 s) | `SET LOCAL lock_timeout = '3s'`, retry later |
| `SET NOT NULL` straight away | full scan under ACCESS EXCLUSIVE | CHECK NOT VALID → VALIDATE → SET NOT NULL |
| NOT VALID + VALIDATE in one migration | the first lock is held through the scan | two migrations |
| volatile default (`now()` is fine, `random()`/`gen_random_uuid()` aren't) | table rewrite (measured 2.3 s for 1M) | add nullable, backfill |
| one giant backfill UPDATE | 1M row locks, 1M dead tuples, WAL burst | id-range batches, autocommit |
| contract before backfill | `violated by some row` | separate deploys, in order |
| `migration:generate` / `synchronize` | drops indexes and constraints the entity doesn't declare | review; declare them with `@Index`/`@Check`, never synchronize in prod |
| editing an applied migration | the change never runs anywhere it already ran | always a new migration |

**Say it in an interview:** "On a big live table I avoid anything that rewrites or scans under ACCESS EXCLUSIVE, and every migration starts with a lock_timeout, because a waiting ALTER blocks every query behind it: I measured a 0.1 ms select waiting 2.6 seconds. For a required column I expand with a nullable column, backfill in id-range batches, then contract with a CHECK NOT VALID, VALIDATE, SET NOT NULL, as separate deploys. And I read every generated migration, because TypeORM's generator happily drops indexes that only exist in SQL."

## 7. Practice

Your code: new migrations in `practice-nest/src/migrations/` and the loop in `scripts/l16-backfill.ts`. Check: `npm run l16:check` (no app needed).

The product team wants `orders.channel` (where an order came from): **required**, old orders `'legacy'`, new orders `'web'` by default.

1. **See it.** The check's demo shows the lock queue live (a 0.1 ms SELECT waiting ~2.6 s) and the same with `lock_timeout`.
2. **Expand (deploy 1).** `npm run migration:create src/migrations/AddOrderChannel` → `SET LOCAL lock_timeout = '3s'`, then `ADD COLUMN channel text` (nullable). Also create `OrderChannelCheck` with `ADD CONSTRAINT ck_orders_channel_not_null CHECK (channel IS NOT NULL) NOT VALID`. `npm run migration:run`.
3. **Backfill.** Write the id-range loop in `scripts/l16-backfill.ts`, run `npm run l16:backfill`. Target: 0 NULLs.
4. **Contract (deploy 2).** Only now create `OrderChannelNotNull`: lock_timeout, `VALIDATE CONSTRAINT`, `SET NOT NULL`, `SET DEFAULT 'web'`, `DROP CONSTRAINT`. `npm run migration:run`.
5. **Optional.** Rename a column in an entity and run `npm run typeorm -- migration:generate src/migrations/Try --dr`. Read what it wants to drop.

Done = `3/3 steps passing (2, 3, 4)`.

| When the check says | It means |
|---|---|
| `sets lock_timeout ✗` | add `SET LOCAL lock_timeout = '3s'` at the top of `up()` |
| `ADD COLUMN … NOT NULL` | add it nullable first |
| `violated by some row` (from migration:run) | you ran the contract migration before the backfill |
| `NOT VALID and VALIDATE are in ONE transaction` | split them into two migrations |
| `INSERT without channel → null value…` | add `SET DEFAULT 'web'` |

## 8. Check questions

Fill in first (is the table blocked for normal reads and writes?):

| Statement on 100M rows | Blocks reads/writes? | For how long? |
|---|---|---|
| `ADD COLUMN x text` | ___ | ___ |
| `ADD COLUMN x uuid DEFAULT gen_random_uuid()` | ___ | ___ |
| `ALTER COLUMN x SET NOT NULL` (no CHECK) | ___ | ___ |
| `VALIDATE CONSTRAINT` | ___ | ___ |

**Q1.** A migration that only adds a nullable column (normally 5 ms) took the whole API down for 40 seconds. A long analytics query was running on that table. Explain the chain of events, and give the one line that would have prevented the outage.

**Q2.** You must make `orders.channel` NOT NULL on a 200M-row table with live traffic. Write the steps (with the lock each takes), and say which ones go in which deploy.

**Q3.** After renaming a property, `migration:generate` produced a migration that you're about to merge. What do you check before merging, and why can't you trust it blindly?

Answers and marking guide: [answers/L16](../answers/L16-safe-migrations.md).
