import { Injectable, NotImplementedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { pbkdf2, pbkdf2Sync } from 'crypto';
import { promisify } from 'util';

/** CPU work that takes a few hundred ms: hashing a password with many rounds (L19 does this for real) */
export const ITERATIONS = Number(process.env.L17_ITERATIONS ?? 1_500_000);
const pbkdf2Async = promisify(pbkdf2);
const hex = (b: Buffer) => b.toString('hex').slice(0, 16);

/**
 * L17 · The event loop: one thread runs all your JavaScript.
 *
 *  1  ping          (ready)  answers at once, if the event loop is free
 *  2  hashSync      (ready)  CPU work ON the event loop: every other request waits until it's done
 *  3  hash          (TODO)   the same work on libuv's thread pool: the loop stays free
 *  4  dashboardBuggy(ready)  4 independent queries awaited one after another: 4 × 200 ms
 *  5  dashboard     (TODO)   the same 4 queries started together: ~200 ms
 */
@Injectable()
export class LoopService {
  constructor(private readonly ds: DataSource) {}

  ping() {
    return { ok: true, at: Date.now() };
  }

  /** 2 (BUGGY, ready): pbkdf2Sync blocks the only JavaScript thread for the whole computation */
  hashSync(password: string) {
    const t0 = Date.now();
    const out = pbkdf2Sync(password, 'practice-salt', ITERATIONS, 32, 'sha256');
    return { hash: hex(out), ms: Date.now() - t0 };
  }

  /**
   * 3 (TODO): same result, without blocking the loop.
   *  - use the callback version through promisify: await pbkdf2Async(password, 'practice-salt', ITERATIONS, 32, 'sha256')
   *    Node runs it on libuv's thread pool (4 threads by default, UV_THREADPOOL_SIZE), and the event loop
   *    keeps answering other requests while it runs
   *  - return { hash: hex(out), ms }   ← same hash as hashSync for the same password
   * Target: GET /loop/ping stays fast while 4 hashes run.
   */
  async hash(password: string) {
    throw new NotImplementedException('TODO L17 step 3: async pbkdf2');
  }

  /** 4 (BUGGY, ready): each await waits for the previous query before starting the next */
  async dashboardBuggy() {
    const t0 = Date.now();
    const [orders] = await this.ds.query(`SELECT pg_sleep(0.2), count(*)::int AS n FROM orders WHERE status = 'PENDING'`);
    const [customers] = await this.ds.query(`SELECT pg_sleep(0.2), count(*)::int AS n FROM customers`);
    const [revenue] = await this.ds.query(`SELECT pg_sleep(0.2), coalesce(sum(total), 0)::bigint AS n FROM orders WHERE id <= 1000`);
    const [cancelled] = await this.ds.query(`SELECT pg_sleep(0.2), count(*)::int AS n FROM orders WHERE status = 'CANCELLED'`);
    return { pending: orders.n, customers: customers.n, revenueFirst1000: Number(revenue.n), cancelled: cancelled.n, ms: Date.now() - t0 };
  }

  /**
   * 5 (TODO): the 4 queries don't depend on each other, so start them all, then wait once:
   *   const [[orders], [customers], [revenue], [cancelled]] = await Promise.all([ this.ds.query(...), ... ])
   * Each query borrows its own pool connection (4 of the 10), so they really run at the same time in Postgres.
   * Return the same shape as dashboardBuggy. Target: ~200 ms instead of ~800 ms, same numbers.
   */
  async dashboard() {
    throw new NotImplementedException('TODO L17 step 5: Promise.all');
  }
}

void pbkdf2Async;
