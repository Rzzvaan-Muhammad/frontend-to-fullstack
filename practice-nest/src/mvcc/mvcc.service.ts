import { Injectable, NotFoundException, NotImplementedException } from '@nestjs/common';
import { DataSource } from 'typeorm';

/**
 * L10 · MVCC.
 *  1  look at row versions (ctid / xmin / xmax)
 *  2  a report that LEAKS its transaction (early return skips commit + release)
 *  3  the same report, always finishing its transaction
 */
@Injectable()
export class MvccService {
  constructor(private readonly ds: DataSource) {}

  /** 1 (ready): the hidden version columns of one wallet row. */
  async rowVersions(id: number) {
    const [row] = await this.ds.query(
      `SELECT ctid::text AS ctid, xmin::text AS xmin, xmax::text AS xmax, balance::int AS balance
         FROM wallets WHERE id = $1`,
      [id],
    );
    if (!row) throw new NotFoundException('Wallet not found');
    return row;
  }

  /**
   * 2 (BUGGY, ready): the "summary" path returns EARLY, before commit and release.
   *
   * Each call leaves one connection "idle in transaction", holding a REPEATABLE READ snapshot:
   *  - VACUUM can't remove dead row versions newer than that snapshot (bloat)
   *  - the connection never goes back to the pool (pool size is 10 → the 11th request hangs)
   *
   * The comment in the SQL (/* l10-report *\/) lets l10:check find these sessions in pg_stat_activity.
   */
  async reportLeaky(details: boolean) {
    const qr = this.ds.createQueryRunner();
    await qr.connect();
    await qr.startTransaction('REPEATABLE READ');
    const [{ wallets, total }] = await qr.query(
      `/* l10-report */ SELECT count(*)::int AS wallets, coalesce(sum(balance), 0)::bigint AS total FROM wallets`,
    );
    if (!details) {
      return { wallets, total: Number(total) }; // ← BUG: early return, no commit, no release
    }
    const top = await qr.query(`/* l10-report */ SELECT id, balance::int AS balance FROM wallets ORDER BY balance DESC LIMIT 3`);
    await qr.commitTransaction();
    await qr.release();
    return { wallets, total: Number(total), top };
  }

  /**
   * 3 (TODO): the same report, but the transaction ALWAYS ends and the connection ALWAYS goes back.
   *
   * Requirements (checked by `npm run l10:check`):
   *  - same result as reportLeaky
   *  - 12 calls in a row (more than the pool size of 10) all succeed
   *  - no session left "idle in transaction"; VACUUM can clean dead versions afterwards
   *
   * Two good ways (pick one):
   *  A) try / catch / finally with the QueryRunner:
   *       const qr = this.ds.createQueryRunner();
   *       await qr.connect();
   *       await qr.startTransaction('REPEATABLE READ');
   *       try {
   *         ...queries...
   *         await qr.commitTransaction();      ← before EVERY return, or build the result first
   *         return result;
   *       } catch (e) {
   *         await qr.rollbackTransaction();
   *         throw e;
   *       } finally {
   *         await qr.release();                ← runs on every path: return, throw, early exit
   *       }
   *     ⚠️ release() does NOT commit or roll back. It hands the connection back to the pool STILL
   *        inside the open transaction (tested: the next request then runs inside the old one,
   *        and Postgres logs "there is already a transaction in progress"). Every path must
   *        COMMIT or ROLLBACK before release().
   *     ⚠️ hint for step 3: the leaky version has an early `return` for the summary path. Where does
   *        the commit go so that path commits too?
   *  B) this.ds.transaction('REPEATABLE READ', async (m) => { ... }): TypeORM commits/rolls back and
   *     releases for you, even on an early return inside the callback.
   *
   * Keep the /* l10-report *\/ comment in your SQL so the check script can see your sessions.
   */
  async reportSafe(details: boolean): Promise<{ wallets: number; total: number; top?: unknown[] }> {
    throw new NotImplementedException('TODO L10 step 3: see the hints above');
  }
}
