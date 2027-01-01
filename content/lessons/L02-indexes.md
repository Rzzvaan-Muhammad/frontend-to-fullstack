---
id: L2
title: "Indexes"
tier: 1
tierName: Database fundamentals
minutes: 150
practice: practice-nest/src/orders
check: npm run explain
remember: "A B-tree index is a sorted copy of some columns: it helps equality and ranges on its leading columns, the planner skips it when a query returns a large share of the table, and on big tables you build it CONCURRENTLY."
---


## The picture first

You need "Ali Khan" in a notebook of 50,000 names written in no order. You read every page until you find him. That's a **Seq Scan**.
A phone book is the same names **sorted**, so you jump to K, then Kh, then Khan: a few pages, not all of them. That's an **index**: a sorted copy of some columns, each entry pointing at the full row.
The catch: the phone book is sorted by last name. If you search by first name, it doesn't help. An index only helps searches on its **leading** columns.

## Definition (for interviews)

An index is a separate, sorted data structure (a B-tree by default in Postgres) that maps column values to the physical location of their rows, so Postgres can find matching rows in a few page reads instead of scanning the whole table.

## Mechanism

**Without an index**, the table (the *heap*) is a pile of 8 KB pages with rows in no order. Finding `customer_id = 777` means reading every page: a **Seq Scan**.

**With a B-tree**, Postgres descends root → internal → leaf (3–4 page reads even for millions of rows), reads the sorted leaf entries, each pointing to a row's location (page, slot), then fetches those heap pages: an **Index Scan**. Leaves are linked, so ranges and sorting come for free.

```
                [ root page ]
               /      |      \
        [internal] [internal] [internal]
         /    \        ...
    [leaf: 775→(p12,3) 776→(p88,1) 777→(p4,7), 777→(p901,2) …] → next leaf →
```

Measured on Postgres 16, 1M orders (65 MB): latest 20 orders for one customer.

|  | Plan | Pages read | Time |
| --- | --- | --- | --- |
| No index | Parallel Seq Scan + sort | 8,408 (whole table) | 44 ms |
| `(customer_id, created_at DESC)` | Index Scan, no sort | 18 | 0.14 ms |

About 300× faster, because it reads fewer pages. **The planner decides:** Postgres estimates the cost of each plan from table statistics and picks the cheapest. Creating an index doesn't force its use.

## Composite indexes: column order

`(customer_id, created_at)` is sorted by customer first, then by date within each customer, like a phone book (last name, then first name).

| Query | Uses it? | Measured |
| --- | --- | --- |
| `customer_id = 777 ORDER BY created_at DESC LIMIT 20` | Yes jumps to 777, reads in order, stops at 20 | 0.14 ms, no sort |
| `customer_id = 777 AND created_at > now() - '30 days'` | Yes both columns in Index Cond | 0.04 ms |
| `created_at > now() - '1 day'` | No not the leading column | Seq Scan, 82 ms |

**Rule:** equality columns first, then the range or sort column (the leftmost-prefix rule). Postgres 18 can sometimes skip-scan a low-cardinality leading column; don't design around it.

## Why Postgres ignores an index

| Reason | Test | Result |
| --- | --- | --- |
| Low selectivity | `status = 'DELIVERED'` (90% of rows) | Seq Scan: reading 8,334 pages in order beats 900k random index jumps |
| Selective value | `status = 'PENDING'` (5%) | Bitmap Index Scan, 25.7 ms |
| Function on the column | `lower(email) = …`, index on `email` | Seq Scan, 15.6 ms |
| Fixed with expression index | index on `lower(email)` | 0.10 ms |
| Others | `LIKE '%foo'`, type mismatch forcing a cast, stale statistics (`ANALYZE`), tiny table | |

## Special index kinds (measured)

- **Partial** `(created_at) WHERE status = 'PENDING'`: 1.1 MB instead of 30 MB; pending queue in 0.26 ms.
- **Covering** `(customer_id) INCLUDE (total)`: Index Only Scan, Heap Fetches 0.
- **Expression** `(lower(email))`: case-insensitive lookup in 0.10 ms.

## What indexes cost

Every INSERT, and every UPDATE of an indexed column, updates every index. Measured: 200k inserts took **0.47 s** with only a primary key and **2.68 s** with four extra indexes (about 5.7× slower). Each full index on `orders` was 30 MB. Index for the queries you run, not every column.

## Plain SQL

```
CREATE INDEX ix_orders_customer_id_created_at ON orders (customer_id, created_at DESC);
CREATE INDEX ix_orders_pending_created_at ON orders (created_at) WHERE status = 'PENDING';
CREATE INDEX ix_orders_customer_id_incl_total ON orders (customer_id) INCLUDE (total);
CREATE INDEX ix_customers_lower_email ON customers (lower(email));

EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE customer_id = 777 ORDER BY created_at DESC LIMIT 20;
```

## The code in both stacks

NestJS · the bug: FK without an index

```
@Column({ name: 'customer_id' }) customerId: number;
@ManyToOne(() => Customer)
@JoinColumn({ name: 'customer_id' }) customer: Customer;
// FK constraint created, NO index

this.orders.find({ where: { customerId },
  order: { createdAt: 'DESC' }, take: 20 });
```

NestJS · declare the index

```
@Entity('orders')
@Index('ix_orders_customer_id_created_at', ['customerId', 'createdAt'])
@Index('ix_orders_pending_created_at', ['createdAt'],
       { where: `"status" = 'PENDING'` })
export class Order { /* ... */ }
```

NestJS · production migration

```
// data-source.ts: required, or TypeORM throws ForbiddenTransactionModeOverrideError
migrationsTransactionMode: 'each',

export class AddOrderIndexes1794500000000 implements MigrationInterface {
  transaction = false; // CONCURRENTLY can't run in a transaction
  async up(q: QueryRunner) {
    await q.query(`CREATE INDEX CONCURRENTLY IF NOT EXISTS
      "ix_orders_customer_id_created_at" ON "orders" ("customer_id", "created_at")`);
  }
  async down(q: QueryRunner) {
    // migration:revert ignores transaction = false, so a plain DROP here
    await q.query(`DROP INDEX IF EXISTS "ix_orders_customer_id_created_at"`);
  }
}
```

FastAPI · model (optional)

```
class Order(Base):
    __tablename__ = "orders"
    __table_args__ = (
        Index("ix_orders_customer_id_created_at",
              "customer_id", "created_at"),
        Index("ix_orders_pending_created_at", "created_at",
              postgresql_where=text("status = 'PENDING'")),
    )
```

FastAPI · Alembic, concurrently (optional)

```
def upgrade():
    with op.get_context().autocommit_block():
        op.create_index(
            "ix_orders_customer_id_created_at", "orders",
            ["customer_id", "created_at"],
            postgresql_concurrently=True)
```

## Gotchas

- **Foreign keys aren't indexed automatically**, by Postgres or TypeORM. PRIMARY KEY and UNIQUE get indexes; FKs don't. The most common missing index in real apps.
- **Plain `CREATE INDEX` blocks writes** for the whole build. In production use `CONCURRENTLY`: no write block, slower, no transaction, and a failure leaves an INVALID index to drop and retry.
- **TypeORM needs two settings for CONCURRENTLY**: `transaction = false` on the migration *and* `migrationsTransactionMode: 'each'` in the data source. TypeORM's default, `'all'`, runs every pending migration in one transaction and throws `ForbiddenTransactionModeOverrideError`. Also, `migration:revert` ignores `transaction = false`: use a plain `DROP INDEX` in `down()`, or revert with `-t none`.
- **Name your indexes** (`ix_table_columns`); unnamed TypeORM indexes get hashed names.
- **DESC is usually unnecessary:** a B-tree reads backwards. It matters only for mixed sorts like `a ASC, b DESC`.
- **`migration:generate` emits plain `CREATE INDEX`**; rewrite as CONCURRENTLY for big tables.
- **The `@Index` decorator can't express functions or INCLUDE**: those are raw SQL migrations.
- **One composite index can replace single ones:** `(customer_id, created_at)` also serves `customer_id` alone.

**Say it in an interview:** "An index is a sorted B-tree that turns a full-table scan into a few page reads. I design composite indexes with equality columns first and the range or sort column last, because of the leftmost-prefix rule. I always verify with EXPLAIN ANALYZE, because the planner skips an index when the query matches a large share of the table. Every index slows writes, so I index for real queries, add indexes on foreign keys myself, and build them CONCURRENTLY in production."

#### `DROP INDEX … ON "orders"` is MySQL syntax

In MySQL an index belongs to a table, so you name both. In Postgres an index is its own named object in the schema, so `DROP INDEX "name"` is enough; `ON` is a syntax error. And `CONCURRENTLY` fails during revert anyway, because `migration:revert` ignores `transaction = false`. Fix: `DROP INDEX IF EXISTS "idx_orders_customer_id"` (tested: reverts and re-applies cleanly).

#### Migration order comes from the timestamp in the filename

TypeORM sorts migrations by that number. My `CreateCustomersAndOrders` had a made-up timestamp later than the real one `migration:create` gave yours, so on an empty database your index ran before the `orders` table existed (`relation "orders" does not exist`). Your existing database worked only because the table was already there. Lesson: **always test migrations on an empty database too**, and never hand-write timestamps.

#### A half-applied migration: `relation "idx_orders_customer_id" already exists`

An earlier run created two indexes, then failed on the third (`customers` has no `created_at`). With `transaction = false` there's no all-or-nothing rollback: the first two indexes stayed, but TypeORM didn't record the migration. The next run tried to create them again. Fix: `CREATE INDEX CONCURRENTLY IF NOT EXISTS` on every statement, so the migration is safe to run twice. Also: an expression index must match the query's exact expression (`lower("email")` only), and the name should say what it does (`lower_email`, not `case_sensitive`).

#### Name

`idx_orders_customer_id` covers two columns but names one. Convention: `ix_orders_customer_id_created_at`.

Answer each one in your own words first, then open the model answer.

## Practice

Goal: **measure** slow queries, add the right indexes in a migration, and **measure again**.
Every claim you make about an index must come with an `EXPLAIN` result.

### What's already built for you

| File | What it is |
|---|---|
| `src/migrations/1794546000000-CreateCustomersAndOrders.ts` | `customers` + `orders` tables, foreign key `fk_orders_customer_id`, **no indexes** besides primary keys |
| `scripts/seed-orders.ts` | `npm run seed:orders`: 50k customers + **1M orders** (~90% DELIVERED, ~5% PENDING, ~5% CANCELLED) in about 10 s |
| `src/orders/orders.queries.ts` | Every L2 query, written once. The endpoints run them; the explain script measures the **same SQL** |
| `src/orders/orders.controller.ts` | 3 endpoints (below) |
| `scripts/explain.ts` | `npm run explain`: runs `EXPLAIN (ANALYZE, BUFFERS)` on each query and prints plan, pages and time |
| `src/data-source.ts` | Now has `migrationsTransactionMode: 'each'`, which you need for `CREATE INDEX CONCURRENTLY` (see gotchas) |

### Endpoints
```bash
curl localhost:3000/customers/777/orders                                    # latest 20 orders of one customer
curl localhost:3000/orders/pending                                          # oldest 50 pending orders (a work queue)
curl 'localhost:3000/customers/by-email?email=USER777@example.COM'          # case-insensitive lookup
```

### Steps

**1. Create the tables and seed them**
```bash
cd practice-nest
npm run migration:run      # applies CreateCustomersAndOrders
npm run seed:orders        # 1M orders
```

**2. Record the baseline**
```bash
npm run explain            # summary table
npm run explain -- --full  # also prints every full plan
```
Copy the numbers into the table at the bottom of this file (the "Before" columns). Everything should be a **Seq Scan**.

**3. Decide which indexes you need.** For each endpoint query, write down **before** you build anything:
- which columns it filters on with `=`, and which it sorts or ranges on
- which kind of index fits (composite, partial, expression, covering)
- the column order, and **why** (leftmost-prefix rule)

**4. Write your index migration (your task)**
```bash
npm run migration:create -- src/migrations/AddL2Indexes
```
In the generated file:
- set `transaction = false;` on the class
- in `up()`: one `CREATE INDEX CONCURRENTLY "ix_..." ON ...` per index, each with a proper name
- in `down()`: `DROP INDEX IF EXISTS "ix_..."` for each one (see gotcha 2 for why not `CONCURRENTLY`)

Then:
```bash
npm run migration:run
npm run explain
```
Fill in the "After" columns. Each endpoint query should now use **your** index, and read far fewer pages.

**5. Experiments**, using the same `npm run explain` output:
- **X1** (orders from the last day, all customers) filters on `created_at` alone. Does your composite index help? Why or why not?
- **X2** (DELIVERED, about 90% of rows). Add a temporary migration with an index on `status`, run `explain`, then revert it. Does Postgres use it? Explain using pages.
- **Write cost:** time `npm run seed:orders` before and after your indexes. How much slower is it?

**6. Prove you can undo it:** `npm run migration:revert` should remove your indexes, and `npm run explain` should show Seq Scans again. Then `npm run migration:run` to put them back.

**7. Check yourself.** Paste your `npm run explain` output into the lesson page's checker box, compare it with the numbers above, and answer the check questions on the page.

### Gotchas found while building this (TypeORM 0.3)

1. **`transaction = false` alone isn't enough.** By default, TypeORM runs **all** pending migrations in one shared transaction (`migrationsTransactionMode: 'all'`) and refuses a migration that opts out, with `ForbiddenTransactionModeOverrideError`. `src/data-source.ts` now sets `migrationsTransactionMode: 'each'`, so each migration gets its own transaction and yours can opt out.
2. **`migration:revert` ignores `transaction = false`**, so `DROP INDEX CONCURRENTLY` in `down()` fails with "cannot run inside a transaction block". Two ways that both work:
   - use a plain `DROP INDEX IF EXISTS` in `down()` (dropping is quick; this is the simple choice), or
   - keep `DROP INDEX CONCURRENTLY` and revert with `npx typeorm-ts-node-commonjs -d src/data-source.ts migration:revert -t none`.
3. **A failed `CREATE INDEX CONCURRENTLY` leaves an INVALID index.** Drop it before running the migration again.
4. **Re-seeding wipes the orders** (`TRUNCATE`). Indexes stay, but run `npm run explain` again afterwards; the seed refreshes statistics with `ANALYZE`.

## Check questions

**Q1.** Index on `(customer_id, created_at)`. Does Postgres use it efficiently for (a) `customer_id = 7 ORDER BY created_at DESC LIMIT 20`, (b) `created_at > now() - interval '1 day'`, (c) `customer_id = 7 AND status = 'PENDING'`?

**Q2.** Index on `orders.status`, but `WHERE status = 'DELIVERED'` still shows a Seq Scan. Is that a bug? Explain in terms of pages.

**Q3.** New index on a 50M-row production `orders` table: what happens to checkout with plain `CREATE INDEX`, what do you run instead, and what does the TypeORM migration need?

Answers and marking guide: [answers/L2](../answers/L02-indexes.md).
