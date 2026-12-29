---
id: L22
title: "Answers: background jobs and the outbox"
---

## Fill-in table

| Worker | Claim SQL with SKIP LOCKED gets | With SELECT-then-UPDATE might get |
|---|---|---|
| W1 | jobs 1, 2 | jobs 1, 2 |
| W2 | jobs 3, 4 (1, 2 are locked → skipped) | jobs 1, 2 (its SELECT ran before W1's UPDATE) |
| W3 | jobs 5, 6 | jobs 1, 2 or 3, 4 → duplicates |

## Q1 · model answer (5 points)

"Commit, then publish" is two separate actions with no shared transaction. If the process crashes, is deployed, or the broker is down after the commit and before the publish, the user exists but the message is lost forever (no email, no downstream event). Publishing **first** is worse: the message can go out for a user whose transaction then rolls back. The outbox writes the job/event row **in the same transaction** as the user, so they commit or roll back together; a worker (or a relay to a broker) reads the outbox afterwards. What it doesn't fix: the processing side is still at-least-once (a job can run twice), so consumers must be idempotent; and the relay/worker must keep up (monitor queue depth).

**Marking guide**
- 2 pts: the gap between commit and publish → lost (or phantom) messages, with the mechanism
- 2 pts: outbox = same transaction, so data and job commit/roll back together; delivered later by a worker/relay
- 1 pt: what it doesn't fix (at-least-once → idempotent consumers, or lag/monitoring)

## Q2 · model answer (5 points)

`SELECT … FOR UPDATE` locks every row it returns until the transaction ends; `SKIP LOCKED` tells it to leave out rows that another transaction has already locked instead of waiting for them. Done inside one `UPDATE … WHERE id IN (SELECT … ORDER BY id LIMIT 5 FOR UPDATE SKIP LOCKED) RETURNING`, worker 1 locks and marks jobs 1–5, worker 2 skips those and takes 6–10, worker 3 takes 11–15, all at the same time, with no waiting and no overlap. Select-then-update is two statements: all three workers can run the SELECT before any of them runs the UPDATE, so they all see jobs 1–5 as "queued", all mark them running (the UPDATEs just overwrite each other) and all send them → duplicates (measured: 9 duplicate emails).

**Marking guide**
- 2 pts: FOR UPDATE locks the rows; SKIP LOCKED skips locked ones instead of waiting
- 1 pt: in one statement each worker gets a different batch at the same time
- 2 pts: select-then-update race: all SELECTs see the same queued rows before any UPDATE → duplicate processing

## Q3 · model answer (5 points)

The job stays `running` with a `locked_until` in the future. When the lease expires, the claim query's `status = 'running' AND locked_until < now()` branch picks it up again, increments attempts and sends the email **again**: the user gets it twice. Exactly-once isn't possible because the email provider and your database are two systems with no shared transaction: whatever order you do "send" and "mark done" in, a crash between them leaves one done and the other not (send-then-mark gives duplicates, mark-then-send gives losses). So you choose at-least-once and make the work idempotent: pass the job id as an idempotency key to the provider, or record "sent for job 42" and skip if it's already there (the L11 pattern), so the second run has no effect.

**Marking guide**
- 2 pts: the lease expires → another worker reclaims it → the email is sent again
- 2 pts: why exactly-once is impossible (two systems, no shared transaction; either order loses or duplicates)
- 1 pt: idempotent processing (provider idempotency key / dedupe by job id)
