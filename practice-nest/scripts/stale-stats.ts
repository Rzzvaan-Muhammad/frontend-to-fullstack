/**
 * L3: reproduce and fix STALE STATISTICS.
 *
 *   npm run stale -- status   what the planner THINKS vs the REAL count of REFUND orders
 *   npm run stale -- make     turn off autovacuum on orders, insert 300,000 REFUND orders,
 *                             and do NOT refresh statistics → the planner's notes are now wrong
 *   npm run stale -- fix      ANALYZE orders → refresh the notes
 *   npm run stale -- reset    delete the REFUND orders, turn autovacuum back on, VACUUM ANALYZE
 *
 * Workflow:  make → explain --set=l3 (look at J3) → fix → explain again → reset
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

async function status(ds: DataSource) {
  const [{ real }] = await ds.query(`SELECT count(*)::int AS real FROM "orders" WHERE "status" = 'REFUND'`);
  const plan = await ds.query(`EXPLAIN (FORMAT JSON) SELECT * FROM "orders" WHERE "status" = 'REFUND'`);
  const raw = plan[0]['QUERY PLAN'];
  const est = (typeof raw === 'string' ? JSON.parse(raw) : raw)[0].Plan['Plan Rows'];
  const [{ autovacuum }] = await ds.query(
    `SELECT COALESCE((SELECT option_value FROM pg_options_to_table(reloptions) WHERE option_name = 'autovacuum_enabled'), 'true (default)') AS autovacuum
       FROM pg_class WHERE relname = 'orders'`,
  );
  console.log(`REFUND orders: planner THINKS ${Number(est).toLocaleString()}, REAL count ${real.toLocaleString()}`);
  console.log(`autovacuum on orders: ${autovacuum}`);
}

async function main() {
  const cmd = process.argv[2] ?? 'status';
  const ds = new DataSource({ ...dataSourceOptions, logging: false });
  await ds.initialize();

  if (cmd === 'make') {
    // Stop the background worker from quietly fixing the statistics while you look.
    await ds.query(`ALTER TABLE "orders" SET (autovacuum_enabled = false)`);
    await ds.query(`
      INSERT INTO "orders" ("customer_id", "status", "total", "created_at")
      SELECT (random() * 49999)::int + 1, 'REFUND', 100, now() FROM generate_series(1, 300000)
    `);
    console.log('Inserted 300,000 REFUND orders. Statistics NOT refreshed (no ANALYZE).');
  } else if (cmd === 'fix') {
    await ds.query(`ANALYZE "orders"`);
    console.log('ANALYZE orders: statistics refreshed.');
  } else if (cmd === 'reset') {
    await ds.query(`DELETE FROM "orders" WHERE "status" = 'REFUND'`);
    await ds.query(`ALTER TABLE "orders" RESET (autovacuum_enabled)`);
    await ds.query(`VACUUM ANALYZE "orders"`);
    console.log('REFUND orders deleted, autovacuum back on, table vacuumed and analyzed.');
  } else if (cmd !== 'status') {
    throw new Error(`Unknown command "${cmd}". Use: status | make | fix | reset`);
  }

  await status(ds);
  await ds.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
