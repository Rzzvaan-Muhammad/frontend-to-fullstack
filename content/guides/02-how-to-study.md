---
id: how-to-study
title: "How to study (and pass interviews)"
order: 2
---

## Mechanism, not symptom

Interviewers don't give points for "it gets slow" or "it breaks under load". They give points for **what the database or runtime actually does**: which lock is held, which snapshot a query sees, which rows a plan reads.

Use this sentence pattern for every answer:

> **First** ___ happens, **so** the rows / locks / connections become ___. **Then** ___ runs, which ___. **That's why** ___.

| Symptom (0 points) | Mechanism (full points) |
|---|---|
| "the query is slow" | "a Seq Scan reads all 8,334 pages because the index's leading column isn't in the WHERE" |
| "money disappeared" | "the two UPDATEs autocommitted separately, so the debit was permanent when the credit failed" |
| "the server hangs" | "every pool connection is held by requests waiting on a slow HTTP call, so new queries wait for a free connection" |

## The order

The site suggests an order (tiers 1 → 5) but never blocks you. If an interview is booked, do **Tier 1 and Tier 2** first, then **L19 Auth** and **L15 Pooling**.

## Each day

- 2 hours is enough: one idea + its practice step + one check question.
- **Type the TODO code yourself**, no autocomplete. Explain each line out loud.
- Before reading a new lesson, re-read yesterday's "Remember in one line" box (the **Revisit** list on the dashboard collects the ones you scored low on).
- Once a week, answer three old check questions from memory, without opening the lesson.

## Grading yourself honestly

Tick a marking-guide point only if your answer **says the mechanism**, not just the conclusion. "Yes, it's safe" without the reason gets the conclusion point at most. If you're unsure, use **Copy AI prompt** and ask the AI to grade strictly against the guide.
