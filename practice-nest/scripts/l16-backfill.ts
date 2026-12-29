/**
 * L16 step 3 (TODO): fill orders.channel for the 1M old orders, in small batches.
 *
 *   npm run l16:backfill
 *
 * Why batches: one `UPDATE orders SET channel = 'legacy' WHERE channel IS NULL` is ONE transaction over
 * 1M rows: it row-locks every one of them until it commits (other writers to those orders wait), makes
 * 1M dead row versions at once (L10) and a burst of WAL. Small batches commit often, so each lock is short.
 *
 * Write the loop (batch by id range: keyset, like L6):
 *   - const [{ max }] = await ds.query(`SELECT max(id)::bigint AS max FROM orders`)
 *   - for (let lo = 0; lo < max; lo += BATCH):
 *       UPDATE orders SET channel = 'legacy' WHERE id > $1 AND id <= $2 AND channel IS NULL   [lo, lo + BATCH]
 *     each as its own statement (autocommit: ds.query, NO transaction around the loop)
 *   - TypeORM returns [rows, affected] for an UPDATE: add affected to total
 *   - print progress every 10 batches, and await sleep(20) between batches so other traffic gets a turn
 *   - at the end print the total and the time
 * Measured on 300k rows: id ranges 689 ms; "WHERE channel IS NULL ORDER BY id LIMIT 10000" 1,537 ms,
 * because every batch re-walks the rows already filled (it gets slower as it goes: 64 s for 1M).
 * Safe to run twice: the `channel IS NULL` filter skips rows already done.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

const BATCH = 10000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const ds = new DataSource({ ...dataSourceOptions, logging: false });
  await ds.initialize();
  const t0 = Date.now();
  let total = 0;

  // TODO L16 step 3: the batch loop
  throw new Error('TODO L16 step 3: write the batch loop');

  console.log(`done: ${total} orders filled in ${Date.now() - t0} ms`);
  await ds.destroy();
}

void sleep;
void BATCH;
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
