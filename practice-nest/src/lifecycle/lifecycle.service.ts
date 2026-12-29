import { BadRequestException, Injectable, NotImplementedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { OrdersL14Service, StockService, sendReceiptEmail } from './shop.services';

/** Postgres refused because stock would go below 0 → a 400 for the client */
const outOfStock = (e: any) => (e?.driverError?.code ?? e?.code) === '23514';

/**
 * L14 · Session (transaction) lifecycle per request.
 *
 *  1  checkoutBuggy  (ready)  each service commits on its own → out of stock leaves an ORDER with no stock taken
 *  2  checkout       (TODO)   ONE transaction for the whole checkout, handed to both services
 *  3  receiptBuggy   (ready)  the transaction stays open during a 500 ms email call → pool starves
 *  4  receipt        (TODO)   short transaction for the DB work; the email AFTER the commit
 */
@Injectable()
export class LifecycleService {
  constructor(
    private readonly ds: DataSource,
    private readonly orders: OrdersL14Service,
    private readonly stock: StockService,
  ) {}

  /** 1 (BUGGY, ready): two units of work where the business has one. */
  async checkoutBuggy(productId: number, qty: number, email: string) {
    const orderId = await this.orders.create(productId, qty, email); // commits now
    try {
      await this.stock.reserve(productId, qty); // its own transaction: fails if stock would go < 0
    } catch (e) {
      if (outOfStock(e)) throw new BadRequestException('out of stock'); // ...but the order row stays
      throw e;
    }
    return { orderId };
  }

  /**
   * 2 (TODO): all or nothing.
   *  - open ONE transaction:  return this.ds.transaction(async (m) => { ... })
   *  - inside it call the services' manager versions with that m:
   *        const orderId = await this.orders.createWith(m, productId, qty, email);
   *        await this.stock.reserveWith(m, productId, qty);
   *  - if Postgres refuses the stock (outOfStock(e)), throw BadRequestException('out of stock') so the
   *    transaction ROLLS BACK: the order row disappears with it
   *  - return { orderId }
   * Target: an over-sized order → 400 and NO new row in shop_orders; a good order → 201, stock goes down.
   */
  async checkout(productId: number, qty: number, email: string) {
    throw new NotImplementedException('TODO L14 step 2: one transaction for both services');
  }

  /**
   * 3 (BUGGY, ready): the whole request is one transaction, INCLUDING the 500 ms email call.
   * During the email the connection sits "idle in transaction": it's taken from the pool (max 10) and
   * still holds the ROW LOCK on the product's stock from reserveWith(). Every other order for that product
   * waits for that lock, so 20 customers at once run one after another: measured 20 × 500 ms ≈ 10 s.
   */
  async receiptBuggy(productId: number, email: string) {
    return this.ds.transaction(async (m) => {
      const orderId = await this.orders.createWith(m, productId, 1, email);
      await this.stock.reserveWith(m, productId, 1);
      await sendReceiptEmail(email, orderId); // ← 500 ms with a transaction open
      return { orderId };
    });
  }

  /**
   * 4 (TODO): keep the transaction as short as the DB work.
   *  - const { orderId } = await this.ds.transaction(async (m) => { create + reserve with m; return { orderId } })
   *  - THEN, after the commit:  await sendReceiptEmail(email, orderId)
   *  - return { orderId }
   * Target: 20 at once finish in about one email's time (not two), with 0 sessions "idle in transaction".
   * (If the email fails now, the order still stands: that's what you want for a receipt. For
   *  "must happen exactly once" side effects, see the outbox pattern in L22.)
   */
  async receipt(productId: number, email: string) {
    throw new NotImplementedException('TODO L14 step 4: email after the commit');
  }
}
