---
id: L13
title: "Unit of work: what save() really sends"
tier: 3
tierName: How the ORM behaves underneath
minutes: 120
practice: practice-nest/src/uow
check: npm run l13:check
remember: "save() writes every column that differs from the database now, not the ones you changed. Change one column with update(); change many rows with one UPDATE."
---

## The picture first

You keep a paper copy of a customer's form. While you fill in their new name, the bank adds 500 to their balance in the real file.
Then you walk to the cabinet, compare **your whole paper copy** with the file, and copy over every box that looks different.
The balance box looks different (your copy says 1000, the file says 1500), so you write 1000 back. The 500 is gone, and you never touched the balance.

That is exactly what TypeORM's `save()` does.

## Idea 1: TypeORM has no identity map

**Identity map** means: inside one request, one database row = one object in memory. SQLAlchemy's `Session` and Hibernate keep one.

TypeORM doesn't. Every `find()` builds a brand-new object.

```ts
const a = await accounts.findOneBy({ id: 1 });
const b = await accounts.findOneBy({ id: 1 });
a === b;               // false (measured)
a.ownerName = 'Ali';   // b still says the old name
```

> **Remember in one line:** in TypeORM two finds of the same row give two separate copies; nothing keeps them in sync.

## Idea 2: save() compares with the database at save time

You changed one field and called `save()`. You'd expect "write the name". That's not what happens. `save()` doesn't know which fields **you** changed. It does three things:

1. **Read the row again**: `SELECT` it as it is in the database **now**.
2. **Compare** every column of your object with that fresh row.
3. **Write every column that differs**, whoever changed it.

If nobody else touched the row, only your name differs, and all is fine. But if someone changed the balance after you loaded your copy, your **old** balance now "differs" too, so `save()` writes it back.

Click through it (Sara's account, balance 1000, a deposit of 500 lands while you rename):

:::timeline

What `save(acc)` actually sent (measured, Postgres log). That's 4 statements for one changed field:

```sql
SELECT "id", "owner_name", "balance" ... FROM "accounts" WHERE "id" IN ($1)   -- 1. read the row again
START TRANSACTION
UPDATE "accounts" SET "owner_name" = $1, "balance" = $2 WHERE "id" IN ($3) -- 3. every column that differs
COMMIT
```

So: you only meant to change the name, but you handed back your whole old copy.

> **Remember in one line:** a stale object passed to save() overwrites every column that changed since you loaded it.

## Idea 3: update() writes only what you name

```ts
await accounts.update({ id }, { ownerName: 'Sara Khan' });
// UPDATE "accounts" SET "owner_name" = $1 WHERE "id" = $2   ← 1 statement, balance untouched
```

> **Remember in one line:** to change one column, say which column: update(), not load-modify-save.

## Idea 4: many rows → one statement

Monthly interest for 1,000 accounts (measured):

| Code | Statements | Time |
|---|---|---|
| `find()` all, add 1% in JS, `save(all)` | **1,001** | 215 ms |
| `update()` per account in a loop | **1,001** | 276 ms |
| `UPDATE accounts SET balance = balance + balance / 100 WHERE branch = $1` | **1** | 4 ms |

The database can do the math on every row itself. Moving rows into JavaScript and back costs a round trip per row.

> **Remember in one line:** if the new value can be computed from the row, compute it in SQL with one UPDATE.

## 1. Definition (for interviews)

**Unit of work** is an ORM pattern that tracks the objects you load and change during a request and writes all the changes in one flush; TypeORM doesn't track changes this way: `save()` re-reads the row and writes every column that differs, so a stale object can overwrite concurrent changes.

## 2. Mechanism

- **SQLAlchemy `Session`**: identity map + unit of work. You change attributes; the session remembers them (dirty tracking). `flush()` sends the INSERT/UPDATE statements for **just the changed attributes**, inside the open transaction. `commit()` flushes, then commits. *Autoflush* sends pending changes before a query, so your own query sees them.
- **TypeORM**: no tracking. `save()` = SELECT by primary key → diff against your object → UPDATE of differing columns, in its own transaction (unless you're already in one). `update()` / `insert()` / query builder = exactly one statement, no SELECT.
- **flush vs commit**: *flush* = the SQL is sent and the rows are changed and locked, but other connections still can't see them; *commit* = they become visible and durable (L7). In TypeORM every write is sent immediately (there's no flush step); inside `ds.transaction(m)` it becomes visible at COMMIT.

## 3. Plain SQL

```sql
-- what a careful "rename" is
UPDATE accounts SET owner_name = 'Sara Khan' WHERE id = 7;

-- what "interest for the branch" is
UPDATE accounts SET balance = balance + balance / 100 WHERE branch = 'main';   -- bigint / 100 rounds down
```

## 4. NestJS + TypeORM: the bug, then the fix

```ts
// BUG: stale load-modify-save
const acc = await this.accounts.findOneBy({ id });
await slowWork();
acc.ownerName = ownerName;
await this.accounts.save(acc);          // writes the old balance back too

// FIX: write only the column
if (!(await this.accounts.existsBy({ id }))) throw new NotFoundException();
await slowWork();
await this.accounts.update({ id }, { ownerName });

// BUG: 1,001 statements
const all = await this.accounts.find({ where: { branch } });
all.forEach((a) => (a.balance += Math.floor(a.balance / 100)));
await this.accounts.save(all);

// FIX: 1 statement
await this.accounts.createQueryBuilder().update()
  .set({ balance: () => 'balance + balance / 100' })
  .where('branch = :branch', { branch }).execute();
```

## 5. FastAPI + SQLAlchemy 2.0 (optional)

```python
acc = await session.get(Account, id)     # same object for the whole session (identity map)
acc.owner_name = "Sara Khan"             # tracked as dirty
await session.commit()                   # UPDATE accounts SET owner_name=... WHERE id=...  (only that column)

# but a stale read is still stale: if you compute balance in Python from an old value,
# the flush writes that old-based value. Use update() with an SQL expression:
await session.execute(update(Account).where(Account.branch == "main")
                      .values(balance=Account.balance + Account.balance / 100))
```

## 6. Gotchas

| Gotcha | What happens | Do instead |
|---|---|---|
| `save()` on an object loaded earlier | overwrites columns changed meanwhile | `update()` the columns you mean, or a version column (L1) |
| `save()` "just to update" | SELECT + BEGIN + UPDATE + COMMIT: 4 statements | `update()`: 1 |
| `save(array)` / `update()` in a loop | 1 statement per row | one `UPDATE … SET col = <expression>` |
| expecting two `find()`s to be the same object | they're separate copies | pass the object around, or re-read |
| `Object.assign(entity, dto)` + `save()` | same stale overwrite, plus fields you didn't mean | pick the fields, `update()` them |
| `update()` returns no entity | `UpdateResult { affected }` only | re-read, or `RETURNING` with the query builder |

**Say it in an interview:** "TypeORM's save() isn't a unit of work: it re-selects the row, diffs every column against my object and updates the ones that differ, so a stale object silently overwrites concurrent changes, like a deposit. For a single field I use update(), which sends one UPDATE of that column. For bulk changes I push the math into SQL, one UPDATE instead of a SELECT plus an UPDATE per row: 1 statement instead of 1,001."

## 7. Practice

Code: `practice-nest/src/uow/uow.service.ts`. Run `npm run migration:run` once (creates `accounts`), then `npm run start:dev` and `npm run l13:check`. Every `/uow` response has an `X-Query-Count` header.

1. **See it (no code).** The check shows: `identity` → `sameObject: false`; `rename-buggy` during a deposit of 500 → **balance 1000, deposit gone**; `interest-buggy` → **1,001 statements**.
2. **Write down** the timeline of the lost deposit in your own words (use the table above as a pattern).
3. **TODO `rename()`**: keep the 404 check and the 300 ms of slow work, write only `owner_name` with `update()`, return the row as it is now. Target: deposit survives, ≤ 3 statements.
4. **TODO `interest()`**: one UPDATE with `set({ balance: () => 'balance + balance / 100' })`, return `{ branch, updated: result.affected }`. Target: 1 statement, same totals.
5. **Optional:** add a `@VersionColumn()` to `Account` in a new migration and see `save()` refuse the stale write instead (L1).

Done = `2/2 steps passing (3, 5)`.

| When the check says | It means |
|---|---|
| `balance 1000 (want 1500)` | something still writes balance: you're still calling save() on a loaded object |
| `5 statements (want ≤ 3)` | a save() is hiding in there (SELECT + BEGIN + UPDATE + COMMIT) |
| `1001 statement(s) (want 1)` | rows still travel to JavaScript: do the math in SQL |
| `updated: undefined` | return `result.affected` |

## 8. Check questions

Fill in first (Sara: balance 1000, a deposit of 500 lands during your rename):

| Step | Your object's balance | DB balance | What save() writes |
|---|---|---|---|
| after findOneBy | ___ | 1000 | |
| after the deposit | ___ | ___ | |
| save() | ___ | ___ | `SET owner_name = …, balance = ___` |

**Q1.** A request loads an account, spends 300 ms calling another service, changes only `ownerName`, and calls `save()`. A deposit of 500 happened during those 300 ms, and it's gone. Explain step by step which statements `save()` sent and why the balance column was written.

**Q2.** A teammate says "`save()` is fine, it only updates changed columns." When is that true, and when is it dangerous? What would you use instead to change only the name?

**Q3.** A nightly job adds 1% interest to 2 million accounts with `find()` + `save(all)`. Estimate the number of statements, explain where the time goes, and give the one-statement version. What's one risk of a single giant UPDATE on 2M rows (think L10)?

Sentence pattern: "First ___ happens, so ___. Then ___ runs, which ___. That's why ___."

Answers and marking guide: [answers/L13](../answers/L13-unit-of-work.md).
