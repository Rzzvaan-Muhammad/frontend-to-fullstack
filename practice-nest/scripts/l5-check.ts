/**
 * L5: check every step, against the real database.
 *
 *   npm run start:dev    (terminal 1)
 *   npm run l5:check     (terminal 2, after every change)
 *
 * Shows 🐞 DEMO for the buggy race, then ⬜ TODO / ✅ PASS / ❌ FAIL for each step.
 * Cleans up every customer and order it creates.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };

async function post(path: string, body: unknown): Promise<{ code: number; body: any }> {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {}
  return { code: res.status, body: parsed };
}

const tag = () => `l5check-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

async function main() {
  const ds = new DataSource({ ...dataSourceOptions, logging: false });
  await ds.initialize();
  try {
    await fetch(BASE + '/health');
  } catch {
    console.error(`Can't reach ${BASE}. Start the app first: npm run start:dev`);
    process.exit(1);
  }
  const countEmail = async (email: string) =>
    (await ds.query(`SELECT count(*)::int AS n FROM "customers" WHERE lower("email") = lower($1)`, [email]))[0].n;
  const removeEmail = (email: string) =>
    ds.query(`DELETE FROM "customers" WHERE lower("email") = lower($1)`, [email]);

  const results: Result[] = [];

  // ---- 1 buggy race (demo) ----------------------------------------------------------
  {
    const email = `${tag()}@example.com`;
    const [a, b] = await Promise.all([post('/customers/buggy', { email }), post('/customers/buggy', { email })]);
    const n = await countEmail(email);
    await removeEmail(email);
    const notes = [`2 signups at once with the same email → HTTP ${a.code} and ${b.code}, ${n} customer(s) saved`];
    if (n >= 2) notes.push('both passed the app check ("free") and both inserted → duplicate (bug reproduced)');
    else if ([a.code, b.code].includes(500))
      notes.push('one insert was stopped by the database (23505) → your UNIQUE rule works; the buggy code just doesn\'t catch it (500)');
    results.push({ name: '1 buggy  POST /customers/buggy (race)', status: 'DEMO', notes });
  }

  // ---- 2 migration: the rules exist --------------------------------------------------------
  {
    const res: Result = { name: '2        migration: UNIQUE email + 2 CHECKs', status: 'PASS', notes: [] };
    const uniq = await ds.query(
      `SELECT ci.relname AS name, i.indisvalid AS valid
         FROM pg_index i JOIN pg_class t ON t.oid = i.indrelid JOIN pg_class ci ON ci.oid = i.indexrelid
        WHERE t.relname = 'customers' AND i.indisunique AND pg_get_indexdef(i.indexrelid) ILIKE '%lower(%email%'`,
    );
    if (uniq.length === 0) res.notes.push('no UNIQUE index on lower(email) yet');
    else if (!uniq.some((u: any) => u.valid)) res.notes.push(`unique index ${uniq[0].name} is INVALID (a failed CONCURRENTLY build?). Drop it and rebuild`);
    else res.notes.push(`unique index: ${uniq.find((u: any) => u.valid).name}`);

    // Prove the CHECKs by behaviour, inside a transaction that is always rolled back.
    const tryInsert = async (status: string, total: number) => {
      const qr = ds.createQueryRunner();
      await qr.startTransaction();
      try {
        await qr.query(`INSERT INTO "orders" ("customer_id","status","total") VALUES (777,$1,$2)`, [status, total]);
        return 'saved';
      } catch (e: any) {
        return e.driverError?.code === '23514' ? `rejected by ${e.driverError.constraint}` : `error ${e.driverError?.code}`;
      } finally {
        await qr.rollbackTransaction();
        await qr.release();
      }
    };
    const st = await tryInsert('PENDNG', 100);
    const tot = await tryInsert('PENDING', -5);
    res.notes.push(`status 'PENDNG' → ${st}`, `total -5 → ${tot}`);
    if (uniq.length === 0 || !uniq.some((u: any) => u.valid) || st === 'saved' || tot === 'saved') res.status = 'TODO';

    const [{ n: bad }] = await ds.query(
      `SELECT count(*)::int AS n FROM "orders" WHERE "status" NOT IN ('PENDING','DELIVERED','CANCELLED') OR "total" < 0`,
    );
    if (bad > 0) res.notes.push(`${bad} existing order(s) break the rules → your migration will fail until you fix them (npm run l5:bad -- status)`);
    const mig = await ds.query(`SELECT "name" FROM "migrations" ORDER BY "id" DESC LIMIT 1`);
    if (res.status === 'PASS') res.notes.push(`latest migration recorded: ${mig[0]?.name}`);
    results.push(res);
  }

  // ---- 3 fixed signup -------------------------------------------------------------------
  {
    const res: Result = { name: '3        POST /customers (409 on duplicate)', status: 'PASS', notes: [] };
    const email = `${tag()}@example.com`;
    const [a, b] = await Promise.all([post('/customers', { email }), post('/customers', { email })]);
    if (a.code === 501 && b.code === 501) res.status = 'TODO';
    else {
      const n = await countEmail(email);
      const codes = [a.code, b.code].sort();
      res.notes.push(`race: HTTP ${codes.join(' + ')}, ${n} customer(s) saved`);
      if (n !== 1) res.notes.push(`expected exactly 1 customer${n > 1 ? ' (is the UNIQUE index there?)' : ''}`);
      if (codes.join() !== '201,409') res.notes.push('expected one 201 and one 409');
      await removeEmail(email);

      const mixed = `${tag()}@Example.COM`;
      const first = await post('/customers', { email: mixed });
      const second = await post('/customers', { email: mixed.toLowerCase() });
      res.notes.push(`case test: '${mixed.slice(-12)}' → ${first.code}, same email lowercase → ${second.code}`);
      if (first.code !== 201 || second.code !== 409) res.notes.push('expected 201 then 409 (UNIQUE must be on lower(email))');
      if (first.code === 201 && !(first.body?.id && first.body?.email)) res.notes.push('201 body should be { id, email }');
      await removeEmail(mixed);
      if (res.notes.length > 2) res.status = 'FAIL';
    }
    results.push(res);
  }

  // ---- 4 create order: map the codes ---------------------------------------------------------
  {
    const res: Result = { name: '4        POST /orders (201 / 404 / 400)', status: 'PASS', notes: [] };
    const cases = [
      { label: 'valid order', body: { customerId: 777, total: 500, status: 'PENDING' }, want: 201 },
      { label: 'customer 999999', body: { customerId: 999999, total: 500 }, want: 404 },
      { label: 'total -5', body: { customerId: 777, total: -5 }, want: 400 },
      { label: "status 'PENDNG'", body: { customerId: 777, total: 500, status: 'PENDNG' }, want: 400 },
    ];
    let todo = 0;
    for (const c of cases) {
      const r = await post('/orders', c.body);
      if (r.code === 501) {
        todo++;
        continue;
      }
      const ok = r.code === c.want;
      res.notes.push(`${ok ? '✓' : '✗'} ${c.label} → ${r.code}${ok ? '' : ` (expected ${c.want})`}${r.code >= 400 && r.body?.message ? `: ${r.body.message}` : ''}`);
      if (!ok) res.status = 'FAIL';
      if (r.code === 201 && r.body?.id) await ds.query(`DELETE FROM "orders" WHERE "id" = $1`, [r.body.id]);
      if (c.want === 201 && r.code === 201 && !r.body?.id) {
        res.notes.push('201 body should include the new order id');
        res.status = 'FAIL';
      }
    }
    // remove anything a broken handler may have saved
    await ds.query(`DELETE FROM "orders" WHERE "customer_id" = 777 AND ("total" = -5 OR ("status" = 'PENDNG' AND "total" = 500))`);
    if (todo === cases.length) res.status = 'TODO';
    results.push(res);
  }

  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  console.log('\nL5 · Constraints as correctness\n');
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/3 steps passing.${done === 3 ? ' L5 practice done 🎉' : ''}\n`);
  await ds.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
