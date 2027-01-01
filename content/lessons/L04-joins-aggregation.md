---
id: L4
title: "Joins and aggregation"
tier: 1
tierName: Database fundamentals
minutes: 150
practice: practice-nest/src/reports
check: npm run l4:check
remember: "WHERE runs after the join, so a right-table filter in WHERE turns a LEFT JOIN into an INNER JOIN: put it in ON. Count a right-table column, not *, and use window functions to keep row details while ranking."
---


## The picture first

You have a guest list (customers) and a box of receipts (orders).
**INNER JOIN** keeps only guests who have at least one receipt. **LEFT JOIN** keeps every guest, and writes "none" next to those without a receipt.
The classic mistake: LEFT JOIN, then "keep only rows where the receipt says PENDING". The guests with "none" have no receipt at all, so that filter throws them away, and your LEFT JOIN quietly became an INNER JOIN. To keep them, put the condition in the **join itself** (`ON`), not in `WHERE`.

> **Remember in one line:** WHERE runs after the join, so a right-table filter in WHERE turns a LEFT JOIN into an INNER JOIN: put it in ON.

## Definition (for interviews)

**Definitions.** A JOIN combines rows from two tables that match a condition. **INNER JOIN** keeps only rows with a match on both sides; **LEFT JOIN** keeps every left row and fills `NULL` where there's no match. **GROUP BY** collapses many rows into one per group; a **window function** (`OVER (PARTITION BY …)`) computes the same kind of values but keeps every row.

## INNER vs LEFT (measured: 3 new customers with no orders)

| Query | Customers returned |
| --- | --- |
| `customers` table | 50,003 |
| `INNER JOIN orders` | 50,000: the 3 new customers vanished |
| `LEFT JOIN orders` | 50,003: everyone kept |

Class register (customers) and homework (orders): INNER = only students who handed something in; LEFT = every student, with an empty column if they didn't. "Every customer" or "including those with none" means LEFT JOIN.

## Bug 1: LEFT JOIN + WHERE on the right table becomes an INNER JOIN

```
-- ❌ measured: 0 rows for customers 777, 50001–50003
SELECT c.id, COUNT(o.id) AS pending
FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.status = 'PENDING'
GROUP BY c.id;

-- ✅ measured: all 4 customers, pending = 0
LEFT JOIN orders o ON o.customer_id = c.id AND o.status = 'PENDING'
```

The LEFT JOIN keeps a customer with no orders as one row with `o.status = NULL`. WHERE runs after the join: `NULL = 'PENDING'` isn't true, so the row is removed. **ON decides which orders attach; WHERE decides which final rows survive.**

## Bug 2: COUNT(*) vs COUNT(o.id)

```
 id    | COUNT(*) | COUNT(o.id)
 777   |   17     |   17
 50001 |    1     |    0      ← no orders, but COUNT(*) says 1
```

With a LEFT JOIN, a customer with no orders still has one row (with NULLs). `COUNT(*)` counts rows; `COUNT(o.id)` counts non-NULL values. Count a right-side column.

## GROUP BY, WHERE vs HAVING

GROUP BY = one envelope per customer, with the count and sum written on it. After grouping you may select only the grouped column or aggregates: an envelope holds 20 orders, so "which `o.id`?" has no answer (`column "o.id" must appear in the GROUP BY clause…`).

|  | Runs | Filters | Measured |
| --- | --- | --- | --- |
| **WHERE** | before grouping | rows | `WHERE status = 'PENDING'`: only pending orders go into the envelopes |
| **HAVING** | after grouping | groups | `HAVING COUNT(*) >= 35`: 75 customers; with WHERE PENDING and HAVING ≥ 3: 4,055 |

## CTE and window functions

```
WITH customer_totals AS (
  SELECT customer_id, SUM(total) AS spent, COUNT(*) AS orders FROM orders GROUP BY customer_id
)
SELECT ct.customer_id, c.email, ct.orders, ct.spent
FROM customer_totals ct JOIN customers c ON c.id = ct.customer_id
ORDER BY ct.spent DESC LIMIT 3;          -- top: 28861, 39 orders, 2,234,982

-- latest order per customer: GROUP BY can't give its id/total, a window can
SELECT * FROM (
  SELECT o.*, ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY created_at DESC) AS rn
  FROM orders o
) t WHERE rn = 1;                        -- 777 → order 63565

SUM(total) OVER (ORDER BY created_at)    -- running total
RANK()     OVER (ORDER BY total DESC)    -- position by size
```

GROUP BY squashes each group into one row; a window writes the group's value onto every row. Measured for customers 777 and 778: GROUP BY 2 rows, window 40 rows. `PARTITION BY` = restart per customer; `ORDER BY` inside `OVER` = the order the numbering or running total follows.

## The code in both stacks (tested)

NestJS · LEFT JOIN + COUNT

```
repo.createQueryBuilder('c')
  .leftJoin(Order, 'o',
    'o.customerId = c.id AND o.status = :status',
    { status: 'PENDING' })
  .select('c.id', 'id')
  .addSelect('COUNT(o.id)', 'pending')
  .groupBy('c.id')
  .getRawMany();  // pending: "0" (string!)
```

NestJS · HAVING, CTE, window

```
.groupBy('o.customerId')
.having('COUNT(*) >= :n', { n: 40 })

ds.createQueryBuilder()
  .addCommonTableExpression(totalsQb, 'customer_totals')
  .from('customer_totals', 'ct')

.addSelect('ROW_NUMBER() OVER (PARTITION BY o.customer_id ORDER BY o.created_at DESC)', 'rn')
```

FastAPI (optional)

```
stmt = (select(Customer.id,
          func.count(Order.id).label("pending"))
  .outerjoin(Order, and_(
      Order.customer_id == Customer.id,
      Order.status == "PENDING"))
  .group_by(Customer.id))

rn = func.row_number().over(
  partition_by=Order.customer_id,
  order_by=Order.created_at.desc()).label("rn")
latest = select(Order.id, Order.customer_id, rn).subquery()
stmt = select(latest).where(latest.c.rn == 1)
```

## Gotchas (found by running them)

- **Aggregates come back as strings** in TypeORM (`COUNT` is bigint, and pg returns bigint as a string): `Number()` or `COUNT(o.id)::int`.
- **`getMany()` + `groupBy` fails**: TypeORM adds the primary key to the SELECT. Use `getRawMany()` for aggregates.
- **LEFT JOIN + WHERE on the right table** → effectively an INNER JOIN. Conditions go in ON.
- **`COUNT(*)` with a LEFT JOIN** counts the NULL row. Count a right-side column.
- **Fan-out:** joining a second one-to-many table multiplies rows, so `SUM` double-counts. Aggregate in a CTE first, then join.
- **Window functions run after WHERE:** filter on `rn` in an outer query or CTE.

| You want | Use |
| --- | --- |
| Rows matching on both sides | INNER JOIN |
| Every left row, even without matches | LEFT JOIN, conditions in ON |
| One row per group with totals | GROUP BY + aggregates |
| Filter groups by their totals | HAVING |
| Totals or rankings next to each row | Window function |
| Top/latest N per group | `ROW_NUMBER()` in a subquery, `WHERE rn <= N` |
| Readable multi-step query | CTE (`WITH`) |

**Say it in an interview:** "INNER JOIN keeps only matches; LEFT JOIN keeps every left row and fills NULLs. The classic bug is filtering the right table in WHERE, which removes the NULL rows and turns it into an inner join, so those conditions go in ON. GROUP BY collapses rows into one per group: WHERE filters rows before grouping, HAVING filters groups after. For per-row results with group values, like the latest order per customer or a running total, I use window functions with PARTITION BY, because they compute across the group without collapsing it."

Answer each one in your own words first, then open the model answer.

## Practice

All work is in `practice-nest/src/reports/reports.service.ts`. Each `TODO` method has the
plain SQL to translate and hints in its comment.

### Run it

```bash
cd practice-nest
npm run l4:setup        # once: adds customers 50001–50003 with NO orders
npm run start:dev       # terminal 1 (keep it running, it reloads on save)
npm run l4:check        # terminal 2: run after every change
```

`l4:check` computes the right answer straight from the database and compares it with each endpoint.
Each row shows ⬜ TODO (still 501), ✅ PASS or ❌ FAIL with the reason.

### Steps

### 1. See the bug (no code yet)
```bash
npm run l4:check
curl 'localhost:3000/reports/pending-per-customer/buggy?ids=777,50001,50002'
```
You asked for 3 customers and got fewer back. Look at the SQL in the app log: the
`"o"."status" = $…` filter is in the **WHERE**. Write down **why** that removes them (step A, then step B).

### 2. A: fix `pendingPerCustomer` → `GET /reports/pending-per-customer?ids=…`
Every requested customer appears, `pending` is a **number**, and it's 0 for customers with none.

### 3. B: `topSpenders` → `GET /reports/top-spenders?limit=5`
CTE: step 1 = one row per customer (`GROUP BY`), step 2 = join `customers` for the email.

### 4. C: `latestOrderPerCustomer` → `GET /reports/latest-order-per-customer?ids=777,778,50001`
`ROW_NUMBER() OVER (PARTITION BY … ORDER BY created_at DESC, id DESC)`, then keep `rn = 1`
in an outer query.

### 5. D: `runningTotal` → `GET /customers/777/orders/running-total`
`SUM(total) OVER (ORDER BY created_at, id)`.

Done = `4/4 fixes passing`.

### What a FAIL usually means

| Message | Mechanism |
|---|---|
| `customer 50001 is missing` | status filter still in WHERE → runs after the LEFT JOIN and drops the NULL rows |
| `pending is string "0"` | COUNT/SUM are bigint → the pg driver returns strings. `Number()` or `::int` |
| `pending = 1, expected 0` | `COUNT(*)` counts the NULL row. Count `o.id` |
| `customer 777 appears 17 times` | window labels rows but doesn't filter. Add the outer `WHERE rn = 1` |
| `runningTotal 871497 on every row` | window has no ORDER BY → "total so far" becomes the grand total |
| `column "o.id" must appear in the GROUP BY clause` | `getMany()` adds the primary key. Use `getRawMany()` |

## Check questions

**Q1.** A teammate writes `LEFT JOIN orders o ON o.customer_id = c.id WHERE o.status = 'PENDING'` to list every customer with their pending count. Customers with no pending orders are missing. Why, step by step, and what's the fix?

**Q2.** Customer 50001 has no orders, but `COUNT(*)` in a LEFT JOIN query shows 1. Why, and what should you count?

**Q3.** You need each customer's most recent order, with its id and total. Why can't `GROUP BY customer_id` with `MAX(created_at)` give you the id and total, and what do you use instead?

Answers and marking guide: [answers/L4](../answers/L04-joins-aggregation.md).
