/**
 * L4: add customers that have NO orders, so you can watch them disappear.
 *
 *   npm run l4:setup            add customers 50001, 50002, 50003 (no orders). Safe to run twice.
 *   npm run l4:setup -- reset   remove them again (only if they still have no orders)
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

const IDS = [50001, 50002, 50003];

async function main() {
  const reset = process.argv[2] === 'reset';
  const ds = new DataSource({ ...dataSourceOptions, logging: false });
  await ds.initialize();

  if (reset) {
    await ds.query(
      `DELETE FROM "customers" c WHERE c."id" = ANY($1)
         AND NOT EXISTS (SELECT 1 FROM "orders" o WHERE o."customer_id" = c."id")`,
      [IDS],
    );
    console.log(`Removed customers ${IDS.join(', ')}.`);
  } else {
    await ds.query(
      `INSERT INTO "customers" ("id", "email")
       SELECT id, 'New' || id || '@Example.com' FROM unnest($1::int[]) AS id
       ON CONFLICT ("id") DO NOTHING`,
      [IDS],
    );
    const [{ n }] = await ds.query(
      `SELECT count(*)::int AS n FROM "customers" c
        WHERE c."id" = ANY($1) AND NOT EXISTS (SELECT 1 FROM "orders" o WHERE o."customer_id" = c."id")`,
      [IDS],
    );
    console.log(`Customers ${IDS.join(', ')} exist with no orders (${n}/3). Now run: npm run l4:check`);
  }
  await ds.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
