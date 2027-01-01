---
id: L22
title: "Background jobs and the outbox"
tier: 5
tierName: Production concerns
minutes: 150
practice: practice-nest/src/jobs
check: npm run l22:check
remember: "Write the job in the same transaction as the data (outbox). Workers claim with FOR UPDATE SKIP LOCKED, retry with backoff, recover stuck jobs, and do idempotent work because delivery is at least once."
---

## The picture first

A restaurant. A customer orders at the counter (the HTTP request). The bad cashier walks to the kitchen, cooks the meal, and only then gives the receipt: the queue behind grows, and if the stove fails, the customer is told "error" even though they already paid.

The good cashier writes the order **and** the kitchen ticket at the same moment, on the same pad (one transaction), gives the receipt right away, and the cooks (workers) pick tickets off the rail. Each cook **takes a ticket off the rail** before cooking, so two cooks never cook the same order. If a cook faints mid-order, the ticket goes back on the rail after a while. If the stove fails, the ticket is retried later, not lost.

## Idea 1: don't do slow or flaky work inside the request

Measured with the buggy signup:
- every signup waits **~320 ms** for the mail provider;
- when the mail fails: **HTTP 500**, but the user **was** created, the email is never retried, and when the client retries it gets "email already registered".

> **Remember in one line:** the request records what must happen; a worker does it.

## Idea 2: the outbox: data and job in one transaction

```ts
await this.ds.transaction(async (m) => {
  const [user] = await m.query(`INSERT INTO jobs_users (email) VALUES ($1) RETURNING id, email`, [email]);
  await m.query(`INSERT INTO jobs (type, payload) VALUES ('welcome_email', $1)`, [JSON.stringify({ email })]);
  return user;
});
```
Both commit or neither: no user without their email job, no email to someone who doesn't exist. Measured: 20 signups answered in **≤ 54 ms**, and a duplicate signup rolled back its job too.
Why not "commit, then push to a queue (SQS, RabbitMQ)"? If the process dies between the two, the job is lost. With an outbox, the job is in the same commit; a relay can forward it to a broker later.

**The outbox, step by step:**

1. In **one** transaction: insert the user **and** a job row ("send welcome email").
2. `COMMIT`: both exist, or neither does. No user without an email, no email without a user.
3. A worker later picks up pending jobs and sends the email.

> **Remember in one line:** the job row commits together with the data, or not at all.

## Idea 3: claiming jobs safely: FOR UPDATE SKIP LOCKED

```sql
UPDATE jobs SET status = 'running', attempts = attempts + 1, locked_until = now() + interval '30 seconds'
 WHERE id IN (
   SELECT id FROM jobs
    WHERE (status = 'queued' AND run_at <= now())
       OR (status = 'running' AND locked_until < now())    -- a crashed worker's job
    ORDER BY id LIMIT 5
    FOR UPDATE SKIP LOCKED                                  -- skip rows another worker is claiming
 )
RETURNING id, payload, attempts;
```
Measured with 3 workers: `SELECT` then `UPDATE` (two steps) → **9 emails sent twice**; the atomic claim with `SKIP LOCKED` → **0 duplicates**, and the job "stuck" from a crashed worker was taken over.

**How workers claim different jobs:**

1. Each worker runs one statement: `UPDATE jobs SET status = 'running' … WHERE id IN (SELECT id … FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`.
2. `FOR UPDATE` **locks** the row it picks; `SKIP LOCKED` makes other workers **skip** locked rows instead of waiting.
3. So each worker gets a **different** job, with no duplicates.

> **Remember in one line:** claim jobs in one statement with FOR UPDATE SKIP LOCKED, never select-then-update.

## Idea 4: retries, backoff, at-least-once

- On failure: back to `queued` with `run_at = now() + base × 2^(attempts-1)` (exponential **backoff**, so a struggling provider isn't hammered), and `dead` after N attempts (a human looks at it).
- **At least once**: if the worker sends the email and crashes before marking the job done, the job is retried and the email goes out again. Exactly-once delivery isn't available between two systems; you get **at-least-once delivery + idempotent processing** (L11: dedupe by job id, or an idempotency key at the provider).

**When a job fails:**

1. `attempts + 1`, and `run_at = now + 2^attempts seconds` (exponential backoff).
2. After the maximum attempts: status `dead`, for a human to look at.
3. A worker can crash **after** sending but **before** marking done, so the job runs again. That's at-least-once delivery: jobs must be safe to repeat.

> **Remember in one line:** retry with backoff, give up to "dead", and make every job safe to run twice.

## 1. Definition (for interviews)

The **transactional outbox** writes a job (or event) row in the same transaction as the business data, so it can't be lost or invented; workers claim jobs atomically (`FOR UPDATE SKIP LOCKED`), retry with backoff, and process idempotently because delivery is at-least-once.

## 2. Mechanism

- `FOR UPDATE` locks the selected rows; `SKIP LOCKED` makes other workers **skip** locked rows instead of waiting, so N workers grab N different batches with no blocking.
- `locked_until` is a lease: a worker that dies stops renewing it, and after it passes another worker may take the job.
- The external call happens **outside** a transaction (L14): claim (commit) → call → mark done (commit).
- This Postgres queue is enough for thousands of jobs per second. Beyond that, or for fan-out to many consumers, use a broker (RabbitMQ, SQS, Kafka), often fed **from** the outbox by a relay process.
- Watch: queue depth (queued count), oldest job age, dead jobs. These are the job system's health metrics (L25).

## 3. Plain SQL

```sql
-- enqueue (inside the business transaction)
INSERT INTO jobs (type, payload) VALUES ('welcome_email', '{"email":"ali@example.com"}');

-- retry with backoff
UPDATE jobs SET status = 'queued', run_at = now() + make_interval(secs => 0.2 * 2 ^ (attempts - 1)), last_error = $2
 WHERE id = $1;
```

## 4. NestJS: the bug, then the fix

```ts
// BUG: the mail inside the request
const [user] = await this.ds.query(`INSERT INTO jobs_users …`);
await this.mailer.sendWelcome(email, null);           // 300 ms; failure → 500 after the user exists

// FIX: outbox (above) + a worker round
async workOnce(batch = 5) {
  const [jobs] = await this.ds.query(CLAIM_SQL, [batch]);   // UPDATE … RETURNING → [rows, affected]
  for (const job of jobs) {
    try {
      await this.mailer.sendWelcome(job.payload.email, Number(job.id));
      await this.ds.query(`UPDATE jobs SET status = 'done', locked_until = NULL WHERE id = $1`, [job.id]);
    } catch (e: any) {
      const dead = job.attempts >= MAX_ATTEMPTS;
      await this.ds.query(dead ? DEAD_SQL : RETRY_SQL, …);
    }
  }
}
```
Run workers in a separate process (or a `setInterval` loop with `@nestjs/schedule`), several at once.

## 5. FastAPI (optional)

```python
async with session.begin():
    session.add(User(email=email))
    session.add(Job(type="welcome_email", payload={"email": email}))
# worker: the same CLAIM_SQL through session.execute(text(...)); Celery/RQ/arq are the usual libraries
```

## 6. Gotchas

| Gotcha | What happens | Do instead |
|---|---|---|
| slow/flaky calls in the request | slow responses, 500s after partial work | enqueue, answer 201 |
| commit, then publish to a queue | a crash between them loses the job | outbox in the same transaction |
| SELECT jobs, then UPDATE | two workers take the same job (measured: 9 duplicates) | one UPDATE … WHERE id IN (… FOR UPDATE SKIP LOCKED) |
| no lease / `locked_until` | a crashed worker's jobs stay "running" forever | lease + take over expired ones |
| retry immediately, forever | hammers a sick provider, endless loops | exponential backoff + max attempts → dead |
| assuming exactly once | duplicate emails/charges after a crash | idempotent jobs (dedupe by job id / key) |
| the external call inside the claim transaction | locks held during the call (L14) | claim, commit, call, update |
| no monitoring | a dead queue is noticed by users | alert on queue depth, oldest age, dead count |

**Say it in an interview:** "I don't send emails or call providers inside the request. I use a transactional outbox: the job row is inserted in the same transaction as the user, so it can't be lost or orphaned. Workers claim jobs with a single UPDATE over a SELECT … FOR UPDATE SKIP LOCKED, with a lease so crashed workers' jobs get picked up, and failures retry with exponential backoff until they're dead-lettered. With a naive select-then-update I measured 9 duplicate emails from 3 workers; SKIP LOCKED gave zero. Delivery is still at-least-once, so the jobs themselves are idempotent."

## 7. Practice

Code: `practice-nest/src/jobs/jobs.service.ts` (`FakeMailer` is given). Run `npm run migration:run` once, then `npm run l22:check` (restart the app between runs: the fake mailer remembers its failures).

1. **See it.** `jobs-buggy/signup`: ~320 ms each; a flaky email → 500, but the user exists and no email is ever sent.
2. **TODO `signup()`**: user + job in one transaction, 409 on a duplicate. Target: < 250 ms, a job per user.
3. **TODO `workOnce()`**: the atomic claim, send, done / retry with backoff / dead, take over expired leases. Target: every email sent exactly once by 3 parallel workers, flaky ones retried.

Done = `2/2 steps passing (2, 3)`.

| When the check says | It means |
|---|---|
| `slowest answer 330 ms` | the mail is still sent inside the request |
| `jobs for it: 0` / `users 20, jobs 19` | the job isn't in the same transaction |
| `9 duplicates` | select-then-update: no SKIP LOCKED claim |
| `flaky … status queued` forever | run_at/backoff not set, or attempts not counted |
| `stuck job: running` | expired leases aren't taken over |

## 8. Check questions

Fill in first (3 workers, jobs 1–6 queued, batch of 2, all claiming at the same moment):

| Worker | Claim SQL with SKIP LOCKED gets | With SELECT-then-UPDATE might get |
|---|---|---|
| W1 | ___ | ___ |
| W2 | ___ | ___ |
| W3 | ___ | ___ |

**Q1.** Why is "commit the user, then publish a message to the queue" not safe, and how does the outbox fix it? What does the outbox not fix?

**Q2.** Explain step by step what `FOR UPDATE SKIP LOCKED` does when three workers run the claim at the same moment, and why "SELECT the ready jobs, then UPDATE them to running" sends some emails twice.

**Q3.** A worker sends an email and then the server is killed before it marks the job done. What happens next with your design? Why can't you get exactly-once, and how do you make that safe?

Answers and marking guide: [answers/L22](../answers/L22-background-jobs.md).
