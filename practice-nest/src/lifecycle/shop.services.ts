import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

/**
 * L14 (given): two small services, like in a real app. Each works with the DEFAULT connection
 * unless you hand it an EntityManager. The `…With(m, …)` versions run on the manager you pass,
 * so they join YOUR transaction.
 */
@Injectable()
export class OrdersL14Service {
  constructor(private readonly ds: DataSource) {}

  /** own statement on the pool: commits on its own, right away (autocommit) */
  create(productId: number, qty: number, email: string) {
    return this.createWith(this.ds.manager, productId, qty, email);
  }

  async createWith(m: EntityManager, productId: number, qty: number, email: string) {
    const [o] = await m.query(`INSERT INTO shop_orders (product_id, qty, email) VALUES ($1, $2, $3) RETURNING id`, [productId, qty, email]);
    return o.id as number;
  }
}

@Injectable()
export class StockService {
  constructor(private readonly ds: DataSource) {}

  /** opens ITS OWN transaction: commits or rolls back on its own, separately from anything else */
  reserve(productId: number, qty: number) {
    return this.ds.transaction((m) => this.reserveWith(m, productId, qty));
  }

  /** takes qty off the stock; CHECK (stock >= 0) makes Postgres refuse an over-sized order (23514) */
  async reserveWith(m: EntityManager, productId: number, qty: number) {
    const [, affected] = await m.query(`UPDATE shop_products SET stock = stock - $2 WHERE id = $1`, [productId, qty]);
    if (!affected) throw new Error(`product ${productId} not found`);
  }
}

/** a slow outside call (an email or SMS provider): 500 ms, no database */
export const sendReceiptEmail = async (_email: string, _orderId: number) => new Promise((r) => setTimeout(r, 500));
