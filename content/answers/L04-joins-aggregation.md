---
id: L4
title: "Answers: Joins and aggregation"
---

## Q1 · model answer (5 points)

The LEFT JOIN keeps a customer with no matching orders as one row with NULL order columns (and a customer with only DELIVERED orders keeps rows with `status = 'DELIVERED'`). WHERE runs after the join: `NULL = 'PENDING'` and `'DELIVERED' = 'PENDING'` aren't true, so those rows are removed, and the customer vanishes. In effect it's an INNER JOIN. Fix: move the condition into ON: `LEFT JOIN orders o ON o.customer_id = c.id AND o.status = 'PENDING'`, so it decides which orders attach without removing customers. Count with `COUNT(o.id)` to get 0.

**Marking guide**
- 2 pts: LEFT JOIN keeps non-matching customers with NULLs
- 2 pts: WHERE runs after the join and removes NULL/other-status rows → acts as INNER JOIN
- 1 pt: move the condition into ON

## Q2 · model answer (5 points)

The LEFT JOIN produces one row for customer 50001, with NULL in every order column. `COUNT(*)` counts rows, so 1. `COUNT(o.id)` counts only non-NULL values of that column, so 0. With a LEFT JOIN, count a column from the right table (its primary key is the safe choice).

**Marking guide**
- 3 pts: LEFT JOIN produces one row with NULL order columns; COUNT(*) counts rows → 1
- 2 pts: COUNT(o.id) counts non-NULL values → 0

## Q3 · model answer (5 points)

GROUP BY collapses each customer's orders into one row, so you can only select the grouped column and aggregates. `MAX(created_at)` gives the latest date, but `o.id` and `o.total` aren't aggregates; Postgres can't know which row's values to show and errors (`must appear in the GROUP BY clause`). `MAX(id)` or `MAX(total)` would come from different rows. Use a window function: `ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY created_at DESC)` in a subquery, then `WHERE rn = 1`, which keeps whole rows. (Postgres also offers `DISTINCT ON (customer_id) … ORDER BY customer_id, created_at DESC`.)

**Marking guide**
- 2 pts: GROUP BY collapses rows; only grouped columns and aggregates can be selected
- 1 pt: MAX of other columns would come from different rows
- 2 pts: ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY created_at DESC) = 1 (or DISTINCT ON / LATERAL)
