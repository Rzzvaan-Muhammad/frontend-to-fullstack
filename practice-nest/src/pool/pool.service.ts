import { Injectable, NotImplementedException, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ReportsPool } from './reports-pool';

/** the slow part of a "report": 1 second of database work */
const REPORT_SQL = `SELECT pg_sleep(1), count(*)::int AS customers FROM customers`;

/**
 * L15 · Connection pooling.
 *
 *  1  ping          (ready)  SELECT 1 on the MAIN pool: how long does a tiny request wait?
 *  2  reportBuggy   (ready)  a 1 s report on the MAIN pool: 30 of them starve everything else
 *  3  ReportsPool   (TODO)   reports-pool.ts: a separate pool of 3 for reports
 *  4  report        (TODO)   run on that pool; when it's busy for > 1 s, answer 503 fast instead of hanging
 */
@Injectable()
export class PoolService {
  constructor(
    private readonly ds: DataSource,
    private readonly reports: ReportsPool,
  ) {}

  async ping() {
    const t0 = Date.now();
    await this.ds.query('SELECT 1');
    return { ok: true, waitedMs: Date.now() - t0 };
  }

  /** 2 (BUGGY, ready): holds one of the main pool's 10 connections for a whole second */
  async reportBuggy() {
    const [r] = await this.ds.query(REPORT_SQL);
    return { customers: r.customers };
  }

  /**
   * 4 (TODO):
   *  - const ds = await this.reports.get();  then run REPORT_SQL on it (ds.query)
   *  - when the reports pool has no free connection within 1 s, pg throws an Error whose message contains
   *    'timeout exceeded when trying to connect'. Turn exactly that into
   *        throw new ServiceUnavailableException('reports are busy, try again shortly')   → HTTP 503
   *    and let every other error through unchanged (a catch-all would hide real bugs: your L5/L7 habit!)
   *  - return { customers }
   * Target: 30 reports at once → at most 3 run at a time, the rest get a quick 503, and /pool/ping stays fast.
   */
  async report() {
    throw new NotImplementedException('TODO L15 step 4: run on the reports pool, 503 when it is busy');
  }
}

void ServiceUnavailableException;
