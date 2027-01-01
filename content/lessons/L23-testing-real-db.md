---
id: L23
title: "Testing against a real database"
tier: 5
tierName: Production concerns
minutes: 120
practice: practice-nest/test
check: npm run l23:check
remember: "Test database code against a real Postgres, not mocks. Every test starts clean: wrap it in a transaction and roll back (or a fresh database per run). Tests never depend on each other or their order."
---

## The picture first

You're testing a new recipe. A **mock** is reading the recipe and nodding: "yes, it says add salt". A **real test** is cooking it in a real kitchen and tasting it. Most database bugs we've seen in this course (the lost deposit in L13, the race in L11, the lock queue in L16, injection in L20) **only exist in the real kitchen**; a mock would have nodded through every one of them.

But a real kitchen gets dirty. If every test leaves pots and leftovers, the next test cooks in a mess, and results depend on who cooked before. So each test gets a clean kitchen: you cook, taste, and then **undo everything** (roll back).

## Idea 1: why not mock the database?

| Mocked repository | Real Postgres |
|---|---|
| tests that your code **calls** `save()` | tests what the database **does**: constraints, unique indexes, CHECKs, transactions, SQL syntax |
| passes with wrong SQL, a missing index, a race | fails like production would |
| fast, but proves little for data code | a little slower (ms per test), proves a lot |

Mocks are fine for **outside** things you don't control (a payment provider, an email API: like our FakeMailer and FakeStripe). Your own database is part of your code.

> **Remember in one line:** mock what's outside your system; test against your real database.

## Idea 2: every test starts clean

Measured with the leaky test: run 1 → **passed**; run 2 → **failed** (`email already registered`), only because run 1's user was still there. Tests like this pass or fail depending on history and order: they become "flaky", and teams stop trusting them.

**How every test starts clean:**

1. The test opens **one** connection and runs `BEGIN`.
2. The code under test uses **that same connection**.
3. The test ends with `ROLLBACK`: every row it wrote disappears.
4. The next test starts from exactly the same data.

Ways to start clean:

| Technique | How | Trade-off |
|---|---|---|
| **transaction per test** | `BEGIN` before, `ROLLBACK` after, on one connection | fastest (nothing is written for real); breaks if the code under test commits on its own or uses another connection |
| truncate between tests | `TRUNCATE … RESTART IDENTITY CASCADE` | works with any code; slower; tests can't run in parallel on one DB |
| fresh database per run | **testcontainers** starts a throwaway Postgres in Docker, runs migrations | the most isolated, CI-friendly; a few seconds to start |

> **Remember in one line:** each test leaves the database exactly as it found it.

## Idea 3: test behaviour, through the real code

A good database test reads like a promise your code makes:
- "a duplicate email is rejected, whatever its case" (the unique index on `lower(email)`, L5)
- "a reused refresh token kills the family" (L19)
- "two concurrent claims never get the same job" (L22)

Each test sets up **its own** data, calls the real service, and checks the result **and** the rows. Never rely on another test having run first.

> **Remember in one line:** each test arranges its own data, acts through the real service, and asserts on results and rows.

## 1. Definition (for interviews)

**Integration tests against a real database** run your data-access code on an actual Postgres, so constraints, SQL and transactions are exercised for real, while isolation techniques (transaction rollback per test, truncation, or a throwaway database per run) keep every test independent and repeatable.

## 2. Mechanism

- One connection (`max: 1`) + `BEGIN` / `ROLLBACK` per test: every statement the service sends runs inside your transaction; the rollback undoes inserts, updates and sequence-consuming writes (sequences still advance, which is harmless).
- If the code under test calls `ds.transaction()` itself, it sends a nested `BEGIN` (Postgres warns "already a transaction in progress") and its `COMMIT` ends **your** outer transaction. Fixes: savepoints (`SAVEPOINT` / `ROLLBACK TO`), or truncate, or a database per run.
- Unique test data (emails with a run id) also prevents collisions when tests run in parallel against one database.
- In CI: start Postgres (a service container or testcontainers), run migrations, run tests; the same migrations as production, so the schema can't drift.
- Node's built-in runner: `node --test` with `test()`, `before()`, `after()`, `node:assert/strict`. Jest and Vitest work the same way.

## 3. Plain SQL

```sql
BEGIN;
INSERT INTO auth_users (email, password_hash) VALUES ('ali@l23.test', 'scrypt$…');
SELECT count(*) FROM auth_users WHERE email = 'ali@l23.test';   -- 1 inside the test
ROLLBACK;
SELECT count(*) FROM auth_users WHERE email = 'ali@l23.test';   -- 0 afterwards
```

## 4. NestJS: the bug, then the fix

```ts
// BUG: writes real rows, never cleans up
test('registerBuggy creates a user', async () => {
  await new AuthService(testDs).registerBuggy('leaky@l23.test', 'password123');   // 2nd run: 409
});

// FIX: a harness
export function dbTest(name: string, fn: () => Promise<void>) {
  test(name, async () => {
    await testDs.query('BEGIN');
    try { await fn(); } finally { await testDs.query('ROLLBACK'); }
  });
}

dbTest('register rejects a duplicate email, case-insensitively', async () => {
  const auth = new AuthService(testDs);
  await auth.register('ali@l23.test', 'password123');                       // arrange (own data)
  await assert.rejects(() => auth.register('ALI@l23.test', 'password123'),  // act + assert
                       ConflictException);
});
```

## 5. FastAPI (optional)

```python
@pytest.fixture
async def session(engine):
    async with engine.connect() as conn:
        trans = await conn.begin()
        async with AsyncSession(bind=conn) as s:
            yield s
        await trans.rollback()
```

## 6. Gotchas

| Gotcha | What happens | Do instead |
|---|---|---|
| tests share data / depend on order | pass alone, fail together (or the reverse) | each test arranges its own data |
| no cleanup | the 2nd run fails (measured) | rollback per test / truncate |
| the code under test commits by itself | the rollback can't undo it | savepoints, truncate, or a DB per run |
| a second connection in the service | its writes are outside your transaction (L7) | inject the test DataSource |
| mocking the repository | SQL/constraint bugs pass the tests | real Postgres for data code |
| testing against your dev data | results depend on what's in there | a separate test DB or a container |
| `ROLLBACK` not in `finally` | a failing test leaves its data behind | `try … finally` |

**Say it in an interview:** "For data-access code I test against a real Postgres, because the bugs live in the database: constraints, races, SQL. Each test is isolated: on one connection I wrap it in BEGIN and ROLLBACK, so the database ends as it started; when the code manages its own transactions I use truncation or a throwaway database from testcontainers per run, with the same migrations as production. I mock only external services. A test that passes once but fails on the second run is a cleanup bug, and I fix it before trusting the suite."

## 7. Practice

Code: `practice/test/` (`db.ts` and the leaky test are given). The tests test **your L19 `AuthService`**, so finish L19 first. Run `npm run l23:check` (no app needed).

1. **See it.** `npm run test:leaky` twice: pass, then fail.
2. **TODO `harness.ts`**: `dbTest()` with BEGIN / ROLLBACK in `finally`, plus `before`/`after` for the connection.
3. **TODO `auth.test.ts`**: replace the 4 `test.todo` lines with `dbTest` tests (hashing, duplicate, login, refresh reuse). Run `npm run test:l23`.

Done = `2/2 steps passing (2, 3)`: 4 tests pass twice in a row, and the database is unchanged.

| When the check says | It means |
|---|---|
| `run 2 → fewer passed` | a test relies on data from a previous run |
| `users 3 → 7` after 2 runs | something committed: no rollback, or another connection |
| `TODO L19 step 3` in the failure | finish L19 first: the tests are right |
| `the test file doesn't compile` | read the TS error it prints |

## 8. Check questions

Fill in first (the same test file run twice):

| | Leaky test | With rollback per test |
|---|---|---|
| run 1 | ___ | ___ |
| run 2 | ___ | ___ |
| rows left after both runs | ___ | ___ |

**Q1.** Your teammate mocks the repository in all service tests ("they're faster"). Give two real bugs from this course that such tests would never catch, and explain why each needs a real database.

**Q2.** Explain how "BEGIN before, ROLLBACK after" isolates tests, why the test DataSource has exactly one connection, and one situation where this technique breaks.

**Q3.** A test passes when run alone but fails in the full suite. List the likely causes and how you'd fix the suite so order doesn't matter.

Answers and marking guide: [answers/L23](../answers/L23-testing-real-db.md).
