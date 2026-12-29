import { Injectable, NotImplementedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MemoryCache } from './memory-cache';

export const STATS_KEY = 'stats:orders:v1';
export const STATS_TTL_MS = 60_000;

/**
 * L21 · Caching.
 *
 *  1  statsBuggy     (ready)  a 300 ms report computed on every request
 *  2  stats          (TODO)   cache-aside: look in the cache, else compute and store with a TTL
 *  3  addOrder       (TODO)   after the write, invalidate the cached stats (delete the key)
 *  4  stats again    (TODO)   stampede: 50 requests on an EMPTY cache must cause ONE computation (single-flight)
 *
 * `dbCalls` counts how many times the expensive query really ran (the check reads it via GET /cache/debug).
 */
@Injectable()
export class CacheService {
  dbCalls = 0;
  private inFlight?: Promise<unknown>;

  constructor(
    private readonly ds: DataSource,
    private readonly cache: MemoryCache,
  ) {}

  /** the expensive part: 300 ms of "report" */
  async computeStats() {
    this.dbCalls++;
    const [r] = await this.ds.query(`
      SELECT pg_sleep(0.3),
             count(*)::int AS orders,
             count(*) FILTER (WHERE status = 'PENDING')::int AS pending,
             coalesce(sum(total), 0)::bigint AS revenue
      FROM shop_orders_l21`);
    return { orders: r.orders, pending: r.pending, revenue: Number(r.revenue), computedAt: new Date().toISOString() };
  }

  /** 1 (BUGGY, ready): every visitor pays the 300 ms, and the database does the work every time */
  async statsBuggy() {
    return this.computeStats();
  }

  /**
   * 2 + 4 (TODO): cache-aside, with protection against a stampede.
   *  step 2:
   *    const hit = this.cache.get(STATS_KEY); if (hit) return hit;
   *    const fresh = await this.computeStats(); this.cache.set(STATS_KEY, fresh, STATS_TTL_MS); return fresh;
   *  step 4 (single-flight): when the cache is empty and 50 requests arrive together, all 50 miss and all 50
   *    compute (the stampede). Keep the computation's PROMISE in this.inFlight: the first request starts it,
   *    the other 49 await the same promise. Clear this.inFlight when it settles (finally), success or error.
   */
  async stats() {
    throw new NotImplementedException('TODO L21 step 2: cache-aside');
  }

  /**
   * 3 (TODO): write, then invalidate.
   *  - INSERT INTO shop_orders_l21 (status, total) VALUES ($1, $2)
   *  - then this.cache.del(STATS_KEY)  ← AFTER the write has committed, so the next read recomputes fresh numbers
   * (Deleting BEFORE the write leaves a window: another request can re-cache the old numbers in between.)
   * Return { ok: true }.
   */
  async addOrder(status: string, total: number) {
    throw new NotImplementedException('TODO L21 step 3: write then invalidate');
  }

  /** used by the check script */
  debug() {
    return { dbCalls: this.dbCalls, cached: this.cache.get(STATS_KEY) !== undefined };
  }

  reset() {
    this.dbCalls = 0;
    this.cache.clear();
    this.inFlight = undefined;
    return { ok: true };
  }
}
