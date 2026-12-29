/**
 * Seeds 50,000 customers and 1,000,000 orders for L2 (Indexes).
 *   npm run seed:orders
 * Safe to re-run: it empties customers + orders first (wallets are untouched).
 * Status mix: ~90% DELIVERED, ~5% PENDING, ~5% CANCELLED. Dates spread over the last year.
 * Takes roughly 10–30 seconds. The whole insert runs inside Postgres (generate_series),
 * because inserting a million rows one at a time from Node would take far longer.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

async function main() {
  const ds = new DataSource({ ...dataSourceOptions, logging: false });
  await ds.initialize();
  const t0 = Date.now();

  await ds.query(`TRUNCATE "orders", "customers" RESTART IDENTITY CASCADE`);

  await ds.query(`
    INSERT INTO "customers" ("id", "email")
    SELECT g, 'User' || g || '@Example.com' FROM generate_series(1, 50000) g
  `);

  await ds.query(`
    INSERT INTO "orders" ("customer_id", "status", "total", "created_at")
    SELECT (random() * 49999)::int + 1,
           CASE WHEN r < 0.90 THEN 'DELIVERED' WHEN r < 0.95 THEN 'CANCELLED' ELSE 'PENDING' END,
           (random() * 100000)::bigint,
           now() - random() * interval '365 days'
    FROM (SELECT random() AS r FROM generate_series(1, 1000000)) s
  `);

  // Refresh the planner's statistics, so its estimates match the new data.
  await ds.query(`ANALYZE "customers"`);
  await ds.query(`ANALYZE "orders"`);

  const mix = await ds.query(
    `SELECT status, count(*)::int AS n FROM "orders" GROUP BY status ORDER BY n DESC`,
  );
  const [{ size }] = await ds.query(`SELECT pg_size_pretty(pg_relation_size('orders')) AS size`);

  console.log(`Seeded 50,000 customers and 1,000,000 orders in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log(`orders table: ${size}`);
  for (const { status, n } of mix) console.log(`  ${status.padEnd(10)} ${n.toLocaleString()}`);
  await ds.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
