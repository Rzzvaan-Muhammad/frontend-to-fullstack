---
id: L5
title: "Constraints as correctness"
tier: 1
tierName: Database fundamentals
minutes: 120
practice: practice-nest/src/constraints
check: npm run l5:check
remember: "Rules the app checks can be raced; rules the database enforces (UNIQUE, FK, CHECK, NOT NULL) can't. Catch the error code (23505, 23503, 23514) and map it to 409/400."
---


## The picture first

Two clerks register new members in one big book. Each first checks "is Ali already in the book?": no. Then each writes "Ali".
The check and the write are two separate moments, and the other clerk slipped in between. Now there are two Alis.
A book that **physically refuses** a second "Ali" at the moment of writing can't be beaten like that. That's a **UNIQUE constraint**: the database checks inside the write itself.

Click through it:

:::timeline

## Definition (for interviews)

A constraint is a rule stored in the database (FOREIGN KEY, UNIQUE, CHECK, NOT NULL) that Postgres checks on every insert and update, from every app, script and person, so invalid data can never be saved, even when two requests run at the same moment.

**Picture:** app checks are a receptionist with a notebook at each of many counters; two people at two counters look at the notebook at the same time and both hear "free". A constraint is one guard at the only door, so nobody gets past it twice.

## What the starter schema has

| Rule | Status | Measured without it |
| --- | --- | --- |
| FK `orders.customer_id → customers.id` | ✅ exists | order for customer 999999 → `23503 … is not present in table "customers"`; delete customer 777 → `23503 … is still referenced from table "orders"` |
| UNIQUE email (case-insensitive) | ❌ missing | `user777@example.com` inserted next to `User777@Example.com`; an exact-match app check found 0 |
| CHECK status in the list | ❌ missing | status `PENDNG` saved |
| CHECK total ≥ 0 | ❌ missing | total `-500` saved |
| CHECK wallet balance ≥ 0 | ✅ L1 |  |

## The race: app check vs UNIQUE (measured)

```
-- each signup: BEGIN; SELECT exists(email)?; (0.5 s); INSERT; COMMIT;  two at once
WITHOUT unique:  A sees "free", B sees "free"  → both inserted: 2 customers, same email
WITH unique:     A sees "free", B sees "free"  → A inserted, B: 23505 duplicate key … uq_customers_lower_email
```

Both checks run before either insert, so both see "free". Only the database sees the inserts in order: the UNIQUE index makes the second insert wait for the first, then reject it.

## The SQL

```
CREATE UNIQUE INDEX CONCURRENTLY uq_customers_lower_email ON customers (lower(email));
ALTER TABLE orders ADD CONSTRAINT ck_orders_status CHECK (status IN ('PENDING','DELIVERED','CANCELLED'));
ALTER TABLE orders ADD CONSTRAINT ck_orders_total_non_negative CHECK (total >= 0);
-- FK delete behaviour: NO ACTION / RESTRICT (default: refuse), CASCADE (delete children too), SET NULL
```

Adding a rule checks every existing row. If one row breaks it: `check constraint "ck_orders_status" … is violated by some row`. Find and fix the rows first. On 1M orders a CHECK took 44 ms (it scans the table); `NOT VALID` took 0.4 ms (new rows only, then `VALIDATE CONSTRAINT` later).

## Error codes your API should map

| Code | Meaning | HTTP |
| --- | --- | --- |
| `23505` | unique violation | 409 Conflict |
| `23503` | foreign key violation | 404 / 400 (the referenced row doesn't exist) |
| `23514` | check violation | 400 Bad Request |
| `23502` | not-null violation | 400 Bad Request |

NestJS (tested: e.code, e.driverError.constraint)

```
try {
  return await this.repo.insert({ id, email });
} catch (e) {
  if (e instanceof QueryFailedError &&
      (e as any).driverError?.code === '23505') {
    throw new ConflictException('Email already registered');
  }
  throw e;
}
```

FastAPI (optional)

```
from sqlalchemy.exc import IntegrityError
try:
    await session.commit()
except IntegrityError:
    await session.rollback()
    raise HTTPException(409, "Email already registered")
```

## Gotchas

- An app check alone loses the race (measured above). Keep it for a friendly message; the constraint is the real protection.
- A normal index is not a rule: `idx_customers_lower_email` speeds up lookups but allows duplicates. Only a UNIQUE index or constraint rejects them.
- Case: UNIQUE on `email` treats `User@X.com` and `user@x.com` as different. Use a unique index on `lower(email)`.
- A CHECK sees one row only. It can't compare with other rows or tables (that's UNIQUE or FK).
- Adding a rule fails if old rows break it. Clean the data first; on huge tables use `NOT VALID`, then `VALIDATE CONSTRAINT`.
- `ON DELETE CASCADE` on money data (orders, payments) silently deletes history. Default (refuse) is safer.
- Map by error *code*, never by message text, and name every constraint (`uq_`, `ck_`, `fk_`) so the error tells you which rule fired.

**Say it in an interview:** "I put business rules in the database as constraints, because app checks can race: two requests both check, both see 'free', both insert. A UNIQUE index makes Postgres serialize the inserts, so the second fails with 23505, which I map to 409. FKs stop orphan rows, CHECKs stop invalid values. App validation is for friendly errors; constraints are the guarantee."

## Practice

Your code goes in two places:
- **a new migration** (step 2), which you create with the CLI
- `practice-nest/src/constraints/constraints.service.ts` (steps 3 and 4: the `TODO` methods)

Type the code yourself (no autocomplete), and be able to say what each line does.

### Run it

```bash
cd practice-nest
npm run start:dev        # terminal 1 (keep running)
npm run l5:check         # terminal 2: run after every step
```

`l5:check` tests everything against the real database and cleans up the rows it creates.

---

### Step 1: see the bug (no code)

```bash
npm run l5:check
```
Look at the 🐞 DEMO line: 2 signups with the same email at the same moment → **2 customers saved**.
Open `signupBuggy` in the service: it checks first (SELECT), waits, then inserts.

**Write down:** why did both signups see "free"?

---

### Step 2: your migration (UNIQUE email + 2 CHECKs)

### 2a. Plant a bad row first (on purpose)
```bash
npm run l5:bad -- plant      # adds one order with status 'PENDNG' (a typo)
```

### 2b. Create the migration
```bash
npm run migration:create -- src/migrations/AddL5Constraints
```
In `up()`, add three rules (use these names):

| Rule | Name |
|---|---|
| UNIQUE index on `lower(email)` in `customers` | `uq_customers_lower_email` |
| CHECK: `status` is one of `'PENDING'`, `'DELIVERED'`, `'CANCELLED'` | `ck_orders_status` |
| CHECK: `total >= 0` | `ck_orders_total_non_negative` |

In `down()`, remove them in **reverse order** (`DROP CONSTRAINT IF EXISTS …`, `DROP INDEX IF EXISTS …`).

**Use a normal `CREATE UNIQUE INDEX` here, NOT `CONCURRENTLY`.** `customers` has only 50k rows (fast),
and this keeps the whole migration in **one transaction**: if any rule fails, **all three roll back**.
(Remember L2: CONCURRENTLY needs `transaction = false`, and then a failure leaves a half-done migration.)

### 2c. Run it, and watch it fail
```bash
npm run migration:run
```
Expected: `check constraint "ck_orders_status" … is violated by some row`.

**Write down:** what did Postgres check, and why did nothing get applied, not even the unique index?

### 2d. Fix the data, run again
```bash
npm run l5:bad -- status     # shows the bad row(s)
```
Fix them yourself in `psql` (`UPDATE …` to a valid status, or `DELETE`), then:
```bash
npm run migration:run
npm run l5:check             # step 2 should be ✅, and the DEMO now shows a 500
```
Why a 500 in the demo now? The database stopped the duplicate (23505), but `signupBuggy` doesn't catch it.

---

### Step 3: fixed signup → `POST /customers`
Insert and catch `23505` → **409 Conflict**. The hints are in the method's comment.
```bash
curl -X POST localhost:3040/customers -H 'content-type: application/json' -d '{"email":"Ali.Test@Example.com"}'
curl -X POST localhost:3040/customers -H 'content-type: application/json' -d '{"email":"ali.test@example.com"}'   # → 409
```

### Step 4: `POST /orders`
Insert and map: `23503` → **404**, `23514` → **400**, anything else → rethrow.
```bash
curl -X POST localhost:3040/orders -H 'content-type: application/json' -d '{"customerId":777,"total":500}'      # 201
curl -X POST localhost:3040/orders -H 'content-type: application/json' -d '{"customerId":999999,"total":500}'   # 404
curl -X POST localhost:3040/orders -H 'content-type: application/json' -d '{"customerId":777,"total":-5}'       # 400
```

Done = `3/3 steps passing`.

---

### What a FAIL usually means

| Message | Mechanism |
|---|---|
| `2 customer(s) saved` | no UNIQUE rule: both requests checked before either inserted |
| `same email lowercase → 201` | UNIQUE is on `email`, not `lower(email)` (`Ali@X` ≠ `ali@x` as text) |
| `HTTP 201 + 500` | the database said no (23505) but nothing caught it → map it to 409 |
| `customer 999999 → 400 (expected 404)` | you mapped every error to 400. Check the code: 23503 is "the customer doesn't exist" |
| `total -5 → 201` | the CHECK isn't there (migration not run?) |
| `unique index … is INVALID` | a failed `CONCURRENTLY` build left a broken index (L2). Drop it, rebuild |

## Check questions

**Q1.** Two people sign up with new@example.com at the same moment. The code does: SELECT (is the email taken?) → if not, INSERT. Without a UNIQUE rule, both get accounts. Why, step by step? How does a UNIQUE index stop it?

**Q2.** You already have `idx_customers_lower_email` on `lower(email)`. Why didn't it stop `user777@example.com` from being inserted, and what would?

**Q3.** `ALTER TABLE orders ADD CONSTRAINT ck_orders_status CHECK (status IN (…))` fails with "is violated by some row". What happened, and what do you do?

Answers and marking guide: [answers/L5](../answers/L05-constraints.md).
