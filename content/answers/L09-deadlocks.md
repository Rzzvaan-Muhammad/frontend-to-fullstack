---
id: L9
title: "Answers: Deadlocks"
---

## Q1 · model answer (5 points)

A updates Ali, so it holds Ali's row lock until commit. B updates Sara and holds Sara's lock. A now tries to update Sara and waits for B; B tries to update Ali and waits for A. Each waits for the other: a cycle, so neither can ever finish. After deadlock_timeout (1 s) Postgres checks the waits, finds the cycle, aborts one transaction with 40P01 "deadlock detected" (rolling back its changes, releasing its locks), and the other continues and commits.

**Marking guide**
- 2 pts: A holds Ali's lock and waits for Sara's; B holds Sara's and waits for Ali's: a cycle
- 2 pts: after deadlock_timeout Postgres detects it and aborts one with 40P01, releasing its locks
- 1 pt: the other finishes; the victim must be retried

## Q2 · model answer (5 points)

Both now try to lock Ali (the smaller id) first. Only one gets it; the other waits at that first step while holding nothing. The first finishes both updates and commits, releasing its locks, and then the second takes Ali, then Sara. A deadlock needs each to hold something the other wants; with one global order, the one that's waiting never holds a lock the other needs, so no cycle can form. The cost is a short wait (measured: about 1 s with the pause), not an error.

**Marking guide**
- 3 pts: both lock the smaller id first; the one that waits holds nothing the other needs, so no cycle can form
- 2 pts: instead one waits briefly and then runs: serialised, no 40P01

## Q3 · model answer (5 points)

Postgres only checks for deadlocks after a transaction has waited deadlock_timeout (1 s), so every deadlock first costs a full second of waiting, and the victims' work is thrown away. That adds up to seconds. The total was correct because of atomicity: the aborted transaction is rolled back completely (both its debit and credit), so failures lose requests, not money. The fix is ordering (to stop the cycles) plus retrying 40P01 (so the victim still succeeds).

**Marking guide**
- 3 pts: each deadlock costs a deadlock_timeout (1 s) wait plus thrown-away work
- 2 pts: the total stays right because the victim is rolled back completely (atomicity)
