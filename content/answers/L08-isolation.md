---
id: L8
title: "Answers: Isolation levels and anomalies"
---

## Q1 · model answer (5 points)

At READ COMMITTED every statement takes a new snapshot. The first SELECT saw Ali before a transfer committed (1,000); the transfer then committed; the second SELECT saw Sara after it (1,500). The two reads are from different moments, so the 500 is counted in both: 2,500 instead of 2,000. Fix: run the report in one REPEATABLE READ transaction, so both SELECTs use the same snapshot (or compute it in a single statement).

**Marking guide**
- 3 pts: READ COMMITTED = new snapshot per statement; the two SELECTs see different moments, so the transfer is counted twice
- 2 pts: one REPEATABLE READ transaction (one snapshot) or a single statement

## Q2 · model answer (5 points)

Both transactions read 1,000 from their snapshot. A updates and commits (900). B tries to update the same row, but it was changed after B's snapshot, so Postgres refuses with 40001 "could not serialize access due to concurrent update" instead of overwriting A's change. Ali ends at 900, and B has failed. The code must catch 40001 and retry B's whole transaction: re-read (900), write 800.

**Marking guide**
- 3 pts: B's update hits a row changed after its snapshot → 40001 instead of overwriting
- 2 pts: catch 40001 and retry the whole transaction (re-read 900, write 800)

## Q3 · model answer (5 points)

Each transaction reads the same snapshot (2 on call), the rule passes for both, and they update *different* rows (Ali's and Sara's). No row is written by both, so there's no concurrent-update conflict for REPEATABLE READ to catch: write skew. SERIALIZABLE tracks that each transaction read data the other one changed, and aborts one with 40001 ("read/write dependencies"). Alternatives: lock the rows you checked with SELECT … FOR UPDATE, or enforce the rule with a constraint.

**Marking guide**
- 3 pts: each reads the same snapshot and updates a different row: no shared write, so RR sees no conflict (write skew)
- 2 pts: SERIALIZABLE (aborts one with 40001) or lock the checked rows (FOR UPDATE)
