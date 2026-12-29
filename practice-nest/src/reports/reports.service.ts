import { Injectable, NotImplementedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Customer } from '../orders/customer.entity';
import { Order } from '../orders/order.entity';

/**
 * L4 · Joins and aggregation.
 *
 * Shapes the check script expects (npm run l4:check):
 *   A  pending-per-customer      → [{ id: number, pending: number }]          one row per requested id
 *   B  top-spenders               → [{ customerId: number, email: string, orders: number, spent: number }]
 *   C  latest-order-per-customer  → [{ customerId: number, orderId: string, total: number, createdAt: string }]
 *   D  running-total              → [{ orderId: string, createdAt: string, total: number, runningTotal: number }]
 *
 * Remember: COUNT / SUM come back from Postgres as bigint → the pg driver gives you STRINGS.
 * Convert them (Number(...)) or cast in SQL (COUNT(o.id)::int).
 * Use getRawMany() for anything with GROUP BY or window functions.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly ds: DataSource) {}

  /**
   * A (BUGGY, ready-made): every requested customer with their PENDING order count.
   *
   * Bug: the status filter is in WHERE. WHERE runs AFTER the LEFT JOIN, so
   * customers with no orders (o.status = NULL) and customers with no PENDING
   * orders are thrown away. The LEFT JOIN quietly behaves like an INNER JOIN.
   * Also returns pending as a string ("3"), because COUNT is bigint.
   */
  async pendingPerCustomerBuggy(ids: number[]) {
    return this.ds
      .getRepository(Customer)
      .createQueryBuilder('c')
      .leftJoin(Order, 'o', 'o.customerId = c.id')
      .select('c.id', 'id')
      .addSelect('COUNT(o.id)', 'pending')
      .where('c.id IN (:...ids)', { ids })
      .andWhere('o.status = :status', { status: 'PENDING' })
      .groupBy('c.id')
      .orderBy('c.id')
      .getRawMany();
  }

  /**
   * A (TODO): same report, fixed.
   *
   * Requirements:
   *  - every requested customer appears, even with 0 orders or 0 PENDING orders
   *  - pending is a NUMBER (0, not "0")
   *
   * Hints:
   *  - copy the buggy query, then move the status condition from WHERE into the
   *    leftJoin's ON condition:  'o.customerId = c.id AND o.status = :status'
   *  - count a column from the RIGHT table (COUNT(o.id)), never COUNT(*)
   *  - convert the string: rows.map(r => ({ id: r.id, pending: Number(r.pending) }))
   *    or use 'COUNT(o.id)::int'
   */
  async pendingPerCustomer(ids: number[]): Promise<{ id: number; pending: number }[]> {
    throw new NotImplementedException('TODO L4 A: see the hints above');
  }

  /**
   * B (TODO): top N customers by total spent, with their email.
   *
   * Requirements:
   *  - sorted by spent DESC, exactly `limit` rows
   *  - fields: customerId, email, orders (count), spent (sum of total), all numbers except email
   *  - use a CTE: step 1 = one row per customer (GROUP BY), step 2 = join customers for the email
   *
   * Plain SQL to translate:
   *   WITH customer_totals AS (
   *     SELECT customer_id, COUNT(*) AS orders, SUM(total) AS spent
   *     FROM orders GROUP BY customer_id
   *   )
   *   SELECT ct.customer_id, c.email, ct.orders, ct.spent
   *   FROM customer_totals ct JOIN customers c ON c.id = ct.customer_id
   *   ORDER BY ct.spent DESC LIMIT $1;
   *
   * Hints:
   *  - this.ds.createQueryBuilder()
   *      .addCommonTableExpression(<orders query builder with groupBy>, 'customer_totals')
   *      .from('customer_totals', 'ct')
   *      .innerJoin(Customer, 'c', 'c.id = ct.customer_id')
   *      ...
   *  - inside the CTE, select the DB column names (o.customer_id), not entity property names
   *  - .limit(limit) is fine here (no entity hydration); then getRawMany() and convert numbers
   */
  async topSpenders(
    limit: number,
  ): Promise<{ customerId: number; email: string; orders: number; spent: number }[]> {
    throw new NotImplementedException('TODO L4 B: see the hints above');
  }

  /**
   * C (TODO): each requested customer's LATEST order (by created_at).
   *
   * Requirements:
   *  - one row per requested customer that has orders (customers with none simply don't appear)
   *  - fields: customerId (number), orderId (string, bigint id), total (number), createdAt
   *  - if two orders share the same created_at, the bigger id wins (add o.id DESC to the window's ORDER BY)
   *
   * Why not GROUP BY + MAX(created_at)? The group collapses the rows, so you can't
   * get the id and total of THAT order. A window function keeps every row and labels it.
   *
   * Plain SQL to translate:
   *   SELECT * FROM (
   *     SELECT o.id, o.customer_id, o.total, o.created_at,
   *            ROW_NUMBER() OVER (PARTITION BY o.customer_id ORDER BY o.created_at DESC, o.id DESC) AS rn
   *     FROM orders o WHERE o.customer_id = ANY($1)
   *   ) t WHERE t.rn = 1 ORDER BY t.customer_id;
   *
   * Hints:
   *  - build the inner query with addSelect('ROW_NUMBER() OVER (...)', 'rn')
   *  - you can't filter on rn in the same query (window functions run after WHERE):
   *    wrap it:  .from('(' + inner.getQuery() + ')', 't').setParameters(inner.getParameters()).where('t.rn = 1')
   *    or put the inner query in a CTE
   */
  async latestOrderPerCustomer(
    ids: number[],
  ): Promise<{ customerId: number; orderId: string; total: number; createdAt: Date }[]> {
    throw new NotImplementedException('TODO L4 C: see the hints above');
  }

  /**
   * D (TODO): all of one customer's orders, oldest first, with a running total.
   *
   * Requirements:
   *  - every order of the customer, ORDER BY created_at ASC, id ASC
   *  - runningTotal = sum of total for this order and every earlier one
   *  - fields: orderId (string), createdAt, total (number), runningTotal (number)
   *
   * Plain SQL to translate:
   *   SELECT id, created_at, total,
   *          SUM(total) OVER (ORDER BY created_at, id) AS running_total
   *   FROM orders WHERE customer_id = $1
   *   ORDER BY created_at, id;
   *
   * Hints:
   *  - the window's ORDER BY is what makes it "running"; without it every row gets the grand total
   *  - add id to the window ORDER BY too, so two orders at the same timestamp don't get summed together
   */
  async runningTotal(
    customerId: number,
  ): Promise<{ orderId: string; createdAt: Date; total: number; runningTotal: number }[]> {
    throw new NotImplementedException('TODO L4 D: see the hints above');
  }
}
