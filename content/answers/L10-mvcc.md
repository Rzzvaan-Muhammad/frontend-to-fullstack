---
id: L10
title: "Answers: MVCC"
---

## Q1 · model answer (5 points)

B sees 1,000 immediately (measured: 4 ms) and doesn't wait. A's UPDATE didn't overwrite the row: it created a new version (500) with xmin = A's transaction id, and marked the old version (1,000) with xmax = A. A hasn't committed, so for B's snapshot the new version doesn't exist yet and the old one hasn't ended; B reads the old version. No lock is needed, because nothing B reads is being changed in place.

**Marking guide**
- 2 pts: B sees 1,000 at once and doesn't wait
- 2 pts: A wrote a new version (xmin = A) and marked the old one (xmax = A); A isn't committed, so B's snapshot sees the old version
- 1 pt: no lock needed: nothing is changed in place

## Q2 · model answer (5 points)

Each UPDATE wrote a new version and left the old one behind as a dead version, so after 10,000 updates there were 1 live and 10,000 dead versions taking space. VACUUM finds dead versions no snapshot can see any more and marks their space as free to reuse (measured: dead 0, and 10,000 more updates didn't grow the table). It doesn't return the space to the operating system; only VACUUM FULL rewrites the table smaller, and it locks the table while doing so.

**Marking guide**
- 2 pts: each UPDATE leaves a dead version → 10,000 dead versions
- 2 pts: VACUUM marks space of versions no snapshot needs as reusable
- 1 pt: it doesn't shrink the file (only VACUUM FULL, with a lock)

## Q3 · model answer (5 points)

The connection stays "idle in transaction", holding its snapshot. VACUUM may only remove dead versions that no open snapshot could still need, so every version that died after that old snapshot is kept (measured: "5000 are dead but not yet removable"). Meanwhile all other updates keep creating dead versions, so tables and indexes grow and queries scan more pages. Fix: always commit or roll back and release in finally (or use ds.transaction), and set idle_in_transaction_session_timeout so forgotten sessions are killed.

**Marking guide**
- 2 pts: the connection stays idle in transaction, holding an old snapshot
- 2 pts: VACUUM can't remove versions that died after that snapshot, so dead versions pile up → bloat
- 1 pt: fix: commit/rollback + release in finally; idle_in_transaction_session_timeout
