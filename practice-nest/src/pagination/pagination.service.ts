import { Injectable, NotImplementedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Order } from '../orders/order.entity';
import { decodeCursor, encodeCursor } from './cursor';

export type FeedItem = {
  id: string;
  customerId: number;
  status: string;
  total: number;
  createdAt: string;
};

/**
 * L6 · Pagination. The feed = all orders, NEWEST first: ORDER BY created_at DESC, id DESC.
 */
@Injectable()
export class PaginationService {
  constructor(private readonly ds: DataSource) {}

  /**
   * 1 (READY, the "before" version): OFFSET pagination.
   *
   * page 1 → OFFSET 0, page 45,000 → OFFSET 899,980.
   * Problems you'll measure with `npm run l6:check`:
   *  - deep pages are slow: Postgres reads and throws away every skipped row
   *  - new orders between requests shift the pages → the same orders appear twice
   */
  async feedOffset(page: number, limit: number) {
    const rows = await this.ds
      .getRepository(Order)
      .createQueryBuilder('o')
      .orderBy('o.createdAt', 'DESC')
      .addOrderBy('o.id', 'DESC')
      .offset((page - 1) * limit)
      .limit(limit)
      .getMany();
    return {
      page,
      items: rows.map((r) => ({
        id: r.id,
        customerId: r.customerId,
        status: r.status,
        total: r.total,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  /**
   * 3 + 4 (TODO): keyset (cursor) pagination.
   *
   * Contract:
   *   GET /orders/feed?limit=20                 → first page
   *   GET /orders/feed?cursor=<nextCursor>      → the 20 orders right AFTER the bookmark
   *   returns { items: FeedItem[], nextCursor: string | null }
   *   nextCursor = null when there are no more orders.
   *
   * Requirements (checked by `npm run l6:check`):
   *  - same speed on page 1 and at row 900,000 (needs your (created_at, id) index, step 2)
   *  - 0 duplicates even if new orders arrive between requests
   *  - 0 skipped orders, even when 30 orders share the exact same timestamp (step 4)
   *  - total and customerId are numbers, id is a string
   *
   * Plain SQL to translate:
   *   SELECT id, customer_id, status, total, created_at, created_at::text AS created_at_text
   *   FROM orders
   *   WHERE (created_at, id) < ($1, $2)          -- only when a cursor was given
   *   ORDER BY created_at DESC, id DESC
   *   LIMIT $3;
   *
   * Hints:
   *  - cursor in:   const c = cursor ? decodeCursor(cursor) : undefined;   (helpers in ./cursor.ts)
   *  - the WHERE:   qb.where('(o.created_at, o.id) < (:createdAt, :id)', c)   only if c exists
   *  - you need the EXACT timestamp text for the next cursor, so also select it:
   *        .addSelect('o.created_at::text', 'created_at_text')   and use getRawMany()
   *    (with getRawMany, every alias is yours: pass the alias as the 2nd argument of addSelect!)
   *  - cursor out:  take the LAST row of this page:
   *        encodeCursor(last.created_at_text, last.id)
   *    ⚠️ NOT last.created_at (a JS Date, milliseconds only) → step 4 will catch it.
   *  - nextCursor = null when this page has fewer rows than `limit`
   *    (bonus: fetch limit + 1 rows to know for sure whether a next page exists)
   *  - convert bigints: total → Number(...), id → String(...)
   */
  async feed(cursor: string | undefined, limit: number): Promise<{ items: FeedItem[]; nextCursor: string | null }> {
    throw new NotImplementedException('TODO L6 step 3 + 4: see the hints above');
  }
}

// Imported so they're ready for your TODO:
void decodeCursor;
void encodeCursor;
