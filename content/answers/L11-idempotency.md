---
id: L11
title: "Answers: Idempotency keys"
---

## Q1 · model answer (5 points)

Without a key the server sees a brand-new request and charges again: 1,000 taken (measured: 3 retries, 3 charges). With a key, the retry carries the same key; the INSERT … ON CONFLICT DO NOTHING returns 0 rows because the key is already stored, so the server skips the charge, checks the body hash matches, and returns the saved 201 response. The user is charged once and the app gets the same answer it missed.

**Marking guide**
- 1 pt: without a key, the retry charges again
- 3 pts: with a key: INSERT … ON CONFLICT DO NOTHING returns 0 rows, the charge is skipped, the body hash is checked
- 1 pt: the saved response is replayed

## Q2 · model answer (5 points)

All five SELECTs run before any INSERT has committed, so all five see "no key" and all five charge (check-then-act race, like L5's signup). The fix is to let the database decide: claim the key first with INSERT … ON CONFLICT (user_id, key) DO NOTHING on a unique index. Only one INSERT can create the row; the others get 0 rows (or wait for the first transaction and then get 0 rows) and replay or answer 409 instead of charging.

**Marking guide**
- 2 pts: all SELECTs run before any INSERT commits, so all see 'no key' (check-then-act race)
- 3 pts: claim first with INSERT … ON CONFLICT on a unique index: only one creates the row; others get 0 rows

## Q3 · model answer (5 points)

The transaction would stay open (idle in transaction) for the whole HTTP call: it holds a pool connection and a snapshot (L10), so under load the pool runs out and VACUUM is blocked. And a rollback can't undo a Stripe charge anyway. Instead: claim the key with status "processing" and a `locked_until` time, commit; call Stripe passing your own idempotency key; then save the response and mark it done. Repeats during processing get 409. If the server crashes after the claim, the key stays "processing"; once `locked_until` passes, a retry may take it over and call Stripe again with the same Stripe key, so Stripe returns the original charge instead of charging twice.

**Marking guide**
- 2 pts: the transaction would stay open for the HTTP call: a held connection and snapshot, and rollback can't undo Stripe
- 2 pts: claim (processing + locked_until), commit, call Stripe with an idempotency key, save the result
- 1 pt: after a crash the lease expires and a retry takes over; Stripe's own key prevents a double charge
