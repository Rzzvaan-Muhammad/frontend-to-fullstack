---
id: L23
title: "Answers: testing against a real database"
---

## Fill-in table

| | Leaky test | With rollback per test |
|---|---|---|
| run 1 | passes | passes |
| run 2 | fails: email already registered | passes |
| rows left after both runs | 1 | 0 |

## Q1 · model answer (5 points)

Any two, with why: (1) **L13's stale save()**: the bug is that TypeORM re-reads the row and writes columns that changed meanwhile; a mock of `save()` just records the call. (2) **L5/L19's duplicate email**: rejected by the unique index on `lower(email)` in Postgres; a mock has no index, so "ALI@" and "ali@" both "succeed". (3) **L11/L22's races**: one charge or one claim per key/job depends on the UNIQUE insert or `FOR UPDATE SKIP LOCKED` behaviour under concurrency, which only the real database implements. (4) **L20/L4 SQL mistakes**: wrong SQL, injection, string-typed bigints, camelCase aliases: a mock never parses SQL. (5) **L16 migrations**: whether they apply on real data. Each needs the database because the behaviour being tested **is** the database's (constraints, locks, SQL semantics), not your function calls.

**Marking guide**
- 2 pts: a first bug, named, with the database behaviour the mock can't reproduce
- 2 pts: a second bug, named, with the database behaviour the mock can't reproduce
- 1 pt: the general point (mocks test calls; data bugs live in the database)

## Q2 · model answer (5 points)

Each test runs between `BEGIN` and `ROLLBACK`: everything the code under test inserts or updates is part of that transaction, and the rollback undoes it, so the next test sees exactly the starting state (and nothing is ever committed, which is also fast). The DataSource has one connection because a transaction belongs to a connection: with a pool, the service's queries could go out on a different connection, outside the test's transaction, and they'd commit for real (the L7/L14 trap). It breaks when the code under test opens its **own** transaction (`ds.transaction()` sends a nested BEGIN and its COMMIT ends the outer transaction early), when it uses a second connection or DataSource, or when you need concurrency between two connections (a race test needs two). Then use savepoints, truncation, or a fresh database per run.

**Marking guide**
- 2 pts: everything runs inside one transaction and the rollback restores the starting state
- 1.5 pts: one connection because transactions belong to a connection (a pool would escape it)
- 1.5 pts: a valid breaking case (own transactions/commits, second connection, concurrency tests)

## Q3 · model answer (5 points)

Likely causes: shared data (test B relies on rows test A created, or A leaves rows that make B's unique insert or count fail); no cleanup or a cleanup that doesn't run on failure (`ROLLBACK` not in `finally`); global state in the app (in-memory caches like L21's, singletons, a fake mailer remembering calls, environment variables); time and sequence assumptions ("id = 1", fixed dates); tests running in parallel against one database with the same fixed emails. Fix: each test arranges its own data with unique values; isolate with rollback/truncate per test (in `finally`/`afterEach`); reset in-memory state between tests (or make a new service instance per test); avoid hard-coded ids; and run the suite in random order (`--test-shuffle` / `jest --randomize`) so order dependence shows up early.

**Marking guide**
- 2 pts: shared/leftover data between tests as the main cause, with mechanism
- 1 pt: another valid cause (global in-memory state, parallel runs, fixed ids/time, cleanup not in finally)
- 2 pts: fixes (own data per test, isolation per test, reset state, randomized order)
