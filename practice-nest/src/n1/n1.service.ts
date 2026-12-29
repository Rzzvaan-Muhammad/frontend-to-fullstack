import { Injectable, NotImplementedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Customer } from '../orders/customer.entity';
import { Order } from '../orders/order.entity';
import { makeOrdersLoader } from './orders-loader';

/** What every endpoint returns: a page of customers, each with ALL their orders. */
export type CustomerWithOrders = { id: number; email: string; orders: { id: number; status: string; total: number }[] };

const shape = (c: Customer, orders: Order[]): CustomerWithOrders => ({
  id: c.id,
  email: c.email,
  orders: orders.map((o) => ({ id: Number(o.id), status: o.status, total: Number(o.total) })),
});

/**
 * L12 · N+1 hands-on. All endpoints return the first `limit` customers by id, each with all of
 * their orders (orders sorted by id). `curl -i` shows `X-Query-Count`: the SQL statements it took.
 *
 *  1  customersBuggy   (ready)  1 query for the page + 1 per customer       → limit=100: 101 queries
 *  2  Customer.orders  (TODO)   add the @OneToMany side to customer.entity.ts (no migration needed)
 *  3  customersJoin    (TODO)   one JOIN with relations + take              → ≤ 2 queries, any limit
 *  4  customersBatch   (TODO)   customers, then orders WHERE customer_id IN (...), group in a Map → 2
 *  5  feed             (ready, uses YOUR loader in orders-loader.ts)       → 1 + 1 batch = 2
 */
@Injectable()
export class N1Service {
  constructor(
    @InjectRepository(Customer) private readonly customers: Repository<Customer>,
    @InjectRepository(Order) private readonly orders: Repository<Order>,
  ) {}

  /** 1 (BUGGY, ready): one query per customer inside the loop. */
  async customersBuggy(limit: number): Promise<CustomerWithOrders[]> {
    const page = await this.customers.find({ order: { id: 'ASC' }, take: limit });
    const result: CustomerWithOrders[] = [];
    for (const c of page) {
      const os = await this.orders.find({ where: { customerId: c.id }, order: { id: 'ASC' } }); // ← N+1
      result.push(shape(c, os));
    }
    return result;
  }

  /**
   * 3 (TODO): one JOIN.
   *  - First do step 2: in customer.entity.ts add
   *        @OneToMany(() => Order, (o) => o.customer) orders: Order[];
   *    and in order.entity.ts point the other side back: @ManyToOne(() => Customer, (c) => c.orders)
   *  - Then: this.customers.find({ relations: { orders: true }, order: { id: 'ASC' }, take: limit })
   *  - Sort each customer's orders by id in JavaScript, then return page.map((c) => shape(c, sortedOrders))
   * Trap 1: with the query builder, `.limit(limit)` cuts JOINED ROWS (measured: 7 customers for limit=100).
   *         Use `take`: TypeORM then picks the customer ids first, then joins their orders.
   * Trap 2 (measured, TypeORM 0.3): adding `order: { orders: { id: 'ASC' } }` puts orders.id into that
   *         first DISTINCT query, so `take: 20` counts (customer, order) PAIRS → 2 customers. Sort children in JS.
   */
  async customersJoin(limit: number): Promise<CustomerWithOrders[]> {
    throw new NotImplementedException('TODO L12 step 3: relations + take');
  }

  /**
   * 4 (TODO): batch with IN.
   *  a. page = first `limit` customers by id (1 query)
   *  b. rows = this.orders.find({ where: { customerId: In(page.map((c) => c.id)) }, order: { id: 'ASC' } })   (1 query)
   *  c. group rows by customerId in a Map<number, Order[]>  ← a Map, NOT rows.filter(...) per customer
   *  d. return page.map((c) => shape(c, byCustomer.get(c.id) ?? []))
   */
  async customersBatch(limit: number): Promise<CustomerWithOrders[]> {
    throw new NotImplementedException('TODO L12 step 4: IN + Map');
  }

  /**
   * 5 (ready): GraphQL-style. Each customer's orders are asked for separately and at the same time,
   * like a `Customer.orders` field resolver. It is only as good as YOUR loader in orders-loader.ts.
   */
  async feed(limit: number): Promise<CustomerWithOrders[]> {
    const loader = makeOrdersLoader(this.orders); // a new loader per request
    const page = await this.customers.find({ order: { id: 'ASC' }, take: limit });
    return Promise.all(page.map(async (c) => shape(c, await loader.load(c.id))));
  }
}

void In;
