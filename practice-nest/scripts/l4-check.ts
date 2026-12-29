/**
 * L4: check every report endpoint against the right answer, computed straight from the database.
 *
 *   npm run l4:setup      (once: adds customers with no orders)
 *   npm run start:dev     (in another terminal)
 *   npm run l4:check
 *
 * Each endpoint shows TODO (still 501), PASS, or FAIL with the reason.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
type Result = { name: string; status: 'PASS' | 'FAIL' | 'TODO' | 'DEMO'; notes: string[] };

async function get(path: string): Promise<{ code: number; body: any }> {
  const res = await fetch(BASE + path);
  const text = await res.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {}
  return { code: res.status, body };
}

const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

async function main() {
  const ds = new DataSource({ ...dataSourceOptions, logging: false });
  await ds.initialize();

  try {
    await fetch(BASE + '/health');
  } catch {
    console.error(`Can't reach ${BASE}. Start the app first: npm run start:dev`);
    process.exit(1);
  }

  // ---- test customers -------------------------------------------------------
  const noOrders: number[] = (
    await ds.query(
      `SELECT c."id" FROM "customers" c
        WHERE NOT EXISTS (SELECT 1 FROM "orders" o WHERE o."customer_id" = c."id")
        ORDER BY c."id" LIMIT 2`,
    )
  ).map((r: any) => r.id);
  if (noOrders.length === 0) {
    console.error('No customers without orders. Run: npm run l4:setup');
    process.exit(1);
  }
  const [{ id: withPending }] = await ds.query(
    `SELECT "customer_id" AS id FROM "orders" WHERE "status" = 'PENDING'
      GROUP BY "customer_id" ORDER BY count(*) DESC, "customer_id" LIMIT 1`,
  );
  const [{ id: noPending }] = await ds.query(
    `SELECT "customer_id" AS id FROM "orders" GROUP BY "customer_id"
      HAVING count(*) FILTER (WHERE "status" = 'PENDING') = 0 ORDER BY "customer_id" LIMIT 1`,
  );
  const aIds = [withPending, noPending, ...noOrders].sort((a, b) => a - b);
  const results: Result[] = [];

  // ---- A buggy (demo) -------------------------------------------------------
  {
    const r = await get(`/reports/pending-per-customer/buggy?ids=${aIds.join(',')}`);
    const got = Array.isArray(r.body) ? r.body.map((x: any) => Number(x.id)) : [];
    const missing = aIds.filter((id) => !got.includes(id));
    results.push({
      name: 'A buggy  pending-per-customer/buggy',
      status: 'DEMO',
      notes: [
        `asked for ${aIds.length} customers [${aIds.join(', ')}], got ${got.length} back`,
        missing.length
          ? `missing: ${missing.join(', ')} → the WHERE threw them away (bug reproduced)`
          : 'nobody missing?! (the bug should drop customers without PENDING orders)',
        r.body?.[0] ? `pending comes back as ${typeof r.body[0].pending} (${JSON.stringify(r.body[0].pending)})` : '',
      ].filter(Boolean),
    });
  }

  // ---- A fix ----------------------------------------------------------------
  {
    const r = await get(`/reports/pending-per-customer?ids=${aIds.join(',')}`);
    const res: Result = { name: 'A        pending-per-customer', status: 'PASS', notes: [] };
    if (r.code === 501) res.status = 'TODO';
    else if (r.code !== 200 || !Array.isArray(r.body)) {
      res.status = 'FAIL';
      res.notes.push(`HTTP ${r.code}: ${JSON.stringify(r.body).slice(0, 200)}`);
    } else {
      const truth: { id: number; pending: number }[] = await ds.query(
        `SELECT c."id", count(o."id")::int AS pending FROM "customers" c
           LEFT JOIN "orders" o ON o."customer_id" = c."id" AND o."status" = 'PENDING'
          WHERE c."id" = ANY($1) GROUP BY c."id"`,
        [aIds],
      );
      for (const t of truth) {
        const row = r.body.find((x: any) => Number(x.id) === t.id);
        if (!row) res.notes.push(`customer ${t.id} is missing (expected pending = ${t.pending})`);
        else if (!isNum(row.pending)) res.notes.push(`customer ${t.id}: pending is ${typeof row.pending} ${JSON.stringify(row.pending)}, expected a number`);
        else if (row.pending !== t.pending) res.notes.push(`customer ${t.id}: pending = ${row.pending}, expected ${t.pending}`);
      }
      if (r.body.length !== truth.length) res.notes.push(`got ${r.body.length} rows, expected ${truth.length}`);
      if (res.notes.length) res.status = 'FAIL';
      else res.notes.push(`all ${truth.length} customers present, incl. no-order ones ${noOrders.join(', ')}; counts correct numbers`);
    }
    results.push(res);
  }

  // ---- B top spenders ---------------------------------------------------------
  {
    const limit = 5;
    const r = await get(`/reports/top-spenders?limit=${limit}`);
    const res: Result = { name: 'B        top-spenders', status: 'PASS', notes: [] };
    if (r.code === 501) res.status = 'TODO';
    else if (r.code !== 200 || !Array.isArray(r.body)) {
      res.status = 'FAIL';
      res.notes.push(`HTTP ${r.code}: ${JSON.stringify(r.body).slice(0, 200)}`);
    } else {
      const truth: any[] = await ds.query(
        `SELECT o."customer_id" AS "customerId", c."email", count(*)::int AS orders, sum(o."total")::bigint AS spent
           FROM "orders" o JOIN "customers" c ON c."id" = o."customer_id"
          GROUP BY o."customer_id", c."email" ORDER BY spent DESC, o."customer_id" LIMIT $1`,
        [limit],
      );
      if (r.body.length !== limit) res.notes.push(`got ${r.body.length} rows, expected ${limit}`);
      truth.forEach((t, i) => {
        const row = r.body[i];
        if (!row) return;
        for (const k of ['customerId', 'orders', 'spent'])
          if (!isNum(row[k])) res.notes.push(`row ${i + 1}: ${k} is ${typeof row[k]} ${JSON.stringify(row[k])}, expected a number`);
        if (Number(row.customerId) !== t.customerId) res.notes.push(`row ${i + 1}: customer ${row.customerId}, expected ${t.customerId}`);
        if (Number(row.spent) !== Number(t.spent)) res.notes.push(`row ${i + 1}: spent ${row.spent}, expected ${t.spent}`);
        if (Number(row.orders) !== t.orders) res.notes.push(`row ${i + 1}: orders ${row.orders}, expected ${t.orders}`);
        if (row.email !== t.email) res.notes.push(`row ${i + 1}: email ${row.email}, expected ${t.email}`);
      });
      if (res.notes.length) res.status = 'FAIL';
      else res.notes.push(`top ${limit} correct: #1 customer ${truth[0].customerId}, spent ${Number(truth[0].spent).toLocaleString()}`);
    }
    results.push(res);
  }

  // ---- C latest order per customer -------------------------------------------
  {
    const cIds = [777, 778, noOrders[0]];
    const r = await get(`/reports/latest-order-per-customer?ids=${cIds.join(',')}`);
    const res: Result = { name: 'C        latest-order-per-customer', status: 'PASS', notes: [] };
    if (r.code === 501) res.status = 'TODO';
    else if (r.code !== 200 || !Array.isArray(r.body)) {
      res.status = 'FAIL';
      res.notes.push(`HTTP ${r.code}: ${JSON.stringify(r.body).slice(0, 200)}`);
    } else {
      const truth: any[] = await ds.query(
        `SELECT DISTINCT ON ("customer_id") "customer_id" AS "customerId", "id"::text AS "orderId", "total"::bigint AS total
           FROM "orders" WHERE "customer_id" = ANY($1)
          ORDER BY "customer_id", "created_at" DESC, "id" DESC`,
        [cIds],
      );
      if (r.body.length !== truth.length)
        res.notes.push(`got ${r.body.length} rows, expected ${truth.length} (one per customer that has orders; ${noOrders[0]} has none)`);
      for (const t of truth) {
        const rows = r.body.filter((x: any) => Number(x.customerId) === t.customerId);
        if (rows.length === 0) res.notes.push(`customer ${t.customerId} is missing`);
        else if (rows.length > 1) res.notes.push(`customer ${t.customerId} appears ${rows.length} times (filter rn = 1?)`);
        else {
          const row = rows[0];
          if (String(row.orderId) !== t.orderId) res.notes.push(`customer ${t.customerId}: order ${row.orderId}, expected the latest, ${t.orderId}`);
          if (!isNum(row.total)) res.notes.push(`customer ${t.customerId}: total is ${typeof row.total}, expected a number`);
          else if (row.total !== Number(t.total)) res.notes.push(`customer ${t.customerId}: total ${row.total}, expected ${t.total}`);
        }
      }
      if (res.notes.length) res.status = 'FAIL';
      else res.notes.push(truth.map((t) => `${t.customerId} → order ${t.orderId}`).join(', ') + ' (really the latest)');
    }
    results.push(res);
  }

  // ---- D running total ---------------------------------------------------------
  {
    const id = 777;
    const r = await get(`/customers/${id}/orders/running-total`);
    const res: Result = { name: 'D        customers/:id/orders/running-total', status: 'PASS', notes: [] };
    if (r.code === 501) res.status = 'TODO';
    else if (r.code !== 200 || !Array.isArray(r.body)) {
      res.status = 'FAIL';
      res.notes.push(`HTTP ${r.code}: ${JSON.stringify(r.body).slice(0, 200)}`);
    } else {
      const truth: any[] = await ds.query(
        `SELECT "id"::text AS "orderId", "total"::bigint AS total FROM "orders"
          WHERE "customer_id" = $1 ORDER BY "created_at", "id"`,
        [id],
      );
      if (r.body.length !== truth.length) res.notes.push(`got ${r.body.length} rows, expected ${truth.length}`);
      let sum = 0;
      truth.forEach((t, i) => {
        sum += Number(t.total);
        const row = r.body[i];
        if (!row || res.notes.length > 3) return;
        if (String(row.orderId) !== t.orderId) res.notes.push(`row ${i + 1}: order ${row.orderId}, expected ${t.orderId} (sort oldest first)`);
        else if (!isNum(row.runningTotal)) res.notes.push(`row ${i + 1}: runningTotal is ${typeof row.runningTotal} ${JSON.stringify(row.runningTotal)}, expected a number`);
        else if (row.runningTotal !== sum) res.notes.push(`row ${i + 1}: runningTotal ${row.runningTotal}, expected ${sum}`);
      });
      if (res.notes.length) res.status = 'FAIL';
      else res.notes.push(`${truth.length} orders, running total ends at ${sum.toLocaleString()} = sum of all orders`);
    }
    results.push(res);
  }

  // ---- report -------------------------------------------------------------------
  const icon = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  console.log('\nL4 · Joins and aggregation\n');
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/4 fixes passing.${done === 4 ? ' L4 practice done 🎉' : ''}\n`);
  await ds.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
