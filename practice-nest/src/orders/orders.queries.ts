import { DataSource, SelectQueryBuilder } from 'typeorm';
import { Customer } from './customer.entity';
import { Order } from './order.entity';

/**
 * Every L2 query lives here, as a function that RETURNS a query builder (it doesn't run it).
 * - The service runs them for the API endpoints.
 * - scripts/explain.ts takes the exact same SQL and runs EXPLAIN (ANALYZE, BUFFERS) on it.
 * So the plan you measure is the plan your endpoint really uses.
 */

/** GET /customers/:id/orders: a customer's latest orders, newest first. */
export const latestOrdersForCustomer = (ds: DataSource, customerId: number, limit = 20) =>
  ds
    .getRepository(Order)
    .createQueryBuilder('o')
    .where('o.customerId = :customerId', { customerId })
    .orderBy('o.createdAt', 'DESC')
    .limit(limit);

/** GET /orders/pending: the oldest pending orders first (a work queue). */
export const pendingOrders = (ds: DataSource, limit = 50) =>
  ds
    .getRepository(Order)
    .createQueryBuilder('o')
    .where('o.status = :status', { status: 'PENDING' })
    .orderBy('o.createdAt', 'ASC')
    .limit(limit);

/** GET /customers/by-email?email=: case-insensitive lookup. */
export const customerByEmail = (ds: DataSource, email: string) =>
  ds
    .getRepository(Customer)
    .createQueryBuilder('c')
    .where('LOWER(c.email) = LOWER(:email)', { email });

// ---------------------------------------------------------------- experiments (no endpoint)

/** Orders from the last day, across ALL customers: filters on created_at alone. */
export const ordersLastDay = (ds: DataSource) =>
  ds
    .getRepository(Order)
    .createQueryBuilder('o')
    .select('COUNT(*)', 'count')
    .where(`o.createdAt > now() - interval '1 day'`);

/** All delivered orders: matches ~90% of the table. */
export const deliveredOrders = (ds: DataSource) =>
  ds
    .getRepository(Order)
    .createQueryBuilder('o')
    .select(['o.id', 'o.total'])
    .where('o.status = :status', { status: 'DELIVERED' });

export type NamedQuery = { name: string; build: (ds: DataSource) => SelectQueryBuilder<any> };

/** What `npm run explain` measures, in this order. */
export const L2_QUERIES: NamedQuery[] = [
  { name: 'E1 customer latest 20      (endpoint)', build: (ds) => latestOrdersForCustomer(ds, 777) },
  { name: 'E2 pending queue, oldest 50 (endpoint)', build: (ds) => pendingOrders(ds) },
  { name: 'E3 email, case-insensitive (endpoint)', build: (ds) => customerByEmail(ds, 'user777@example.com') },
  { name: 'X1 last day, all customers (experiment)', build: (ds) => ordersLastDay(ds) },
  { name: 'X2 DELIVERED, ~90% rows    (experiment)', build: (ds) => deliveredOrders(ds) },
];

// ================================================================ L3: EXPLAIN ANALYZE

/**
 * GET /orders/with-email: orders JOINed to their customer's email.
 * limit undefined = every matching row (what the explain script measures).
 */
export const ordersWithEmail = (ds: DataSource, status: string, limit?: number) => {
  const qb = ds
    .getRepository(Order)
    .createQueryBuilder('o')
    .innerJoin('o.customer', 'c')
    .select('o.id', 'id')
    .addSelect('o.total', 'total')
    .addSelect('o.status', 'status')
    .addSelect('c.email', 'email')
    .where('o.status = :status', { status });
  return limit ? qb.limit(limit) : qb;
};

/** One customer joined to all their orders: a small join. */
export const customerWithOrders = (ds: DataSource, customerId: number) =>
  ds
    .getRepository(Customer)
    .createQueryBuilder('c')
    .innerJoin(Order, 'o', 'o.customerId = c.id')
    .select('c.email', 'email')
    .addSelect('o.total', 'total')
    .where('c.id = :customerId', { customerId });

/** Every order sorted by total: 1M rows to sort. */
export const allOrdersByTotal = (ds: DataSource) =>
  ds
    .getRepository(Order)
    .createQueryBuilder('o')
    .select(['o.id', 'o.total'])
    .orderBy('o.total', 'ASC');

/** Only the 100 smallest totals. */
export const topOrdersByTotal = (ds: DataSource, limit = 100) =>
  ds
    .getRepository(Order)
    .createQueryBuilder('o')
    .select(['o.id', 'o.total'])
    .orderBy('o.total', 'ASC')
    .limit(limit);

export type ExplainQuery = NamedQuery & { warmup?: boolean };

/** What `npm run explain -- --set=l3` measures. */
export const L3_QUERIES: ExplainQuery[] = [
  { name: 'J1 PENDING orders + email   (join, ~50k rows)', build: (ds) => ordersWithEmail(ds, 'PENDING') },
  { name: 'J2 customer 777 + orders    (join, ~20 rows)', build: (ds) => customerWithOrders(ds, 777) },
  { name: 'J3 REFUND orders + email    (stale stats)', build: (ds) => ordersWithEmail(ds, 'REFUND') },
  { name: 'S1 ALL orders by total      (1M-row sort)', build: (ds) => allOrdersByTotal(ds), warmup: false },
  { name: 'S2 100 smallest by total    (sort + LIMIT)', build: (ds) => topOrdersByTotal(ds) },
];
