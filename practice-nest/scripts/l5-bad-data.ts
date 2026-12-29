/**
 * L5: plant one bad row, so you can see what happens when you add a rule to a table
 * that already breaks it.
 *
 *   npm run l5:bad -- plant    insert one order with the typo status 'PENDNG' (once)
 *   npm run l5:bad -- status   list rows that break the rules your migration will add
 *
 * Fixing the bad rows is YOUR job (step 2 in docs/L5-constraints-practice.md).
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

const VALID = ['PENDING', 'DELIVERED', 'CANCELLED'];

async function status(ds: DataSource) {
  const bad = await ds.query(
    `SELECT "id", "customer_id", "status", "total" FROM "orders"
      WHERE "status" <> ALL($1) OR "total" < 0 ORDER BY "id"`,
    [VALID],
  );
  const dupes = await ds.query(
    `SELECT lower("email") AS email, count(*)::int AS n FROM "customers"
      GROUP BY lower("email") HAVING count(*) > 1 ORDER BY 1 LIMIT 10`,
  );
  console.log(`Orders that break the status / total rules: ${bad.length}`);
  for (const r of bad) console.log(`  order ${r.id}  customer ${r.customer_id}  status '${r.status}'  total ${r.total}`);
  console.log(`Emails used more than once (any case): ${dupes.length}`);
  for (const d of dupes) console.log(`  ${d.email} × ${d.n}`);
}

async function main() {
  const cmd = process.argv[2] ?? 'status';
  const ds = new DataSource({ ...dataSourceOptions, logging: false });
  await ds.initialize();

  if (cmd === 'plant') {
    const [{ n }] = await ds.query(`SELECT count(*)::int AS n FROM "orders" WHERE "status" = 'PENDNG'`);
    if (n === 0) {
      const [row] = await ds.query(
        `INSERT INTO "orders" ("customer_id", "status", "total") VALUES (777, 'PENDNG', 1500) RETURNING "id"`,
      );
      console.log(`Planted order ${row.id} with status 'PENDNG' (a typo) for customer 777.`);
    } else {
      console.log(`A 'PENDNG' order already exists.`);
    }
  }
  await status(ds);
  await ds.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
