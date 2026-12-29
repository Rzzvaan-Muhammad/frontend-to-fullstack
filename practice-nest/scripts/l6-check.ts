/**
 * L6: check pagination against the real database.
 *
 *   npm run start:dev    (terminal 1)
 *   npm run l6:check     (terminal 2, after every change)
 *
 * 🐞 DEMO for the OFFSET version, then ⬜ TODO / ✅ PASS / ❌ FAIL for each step.
 * Cleans up every order it inserts.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';
import { encodeCursor } from '../src/pagination/cursor';

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };
const MARK = 4242; // orders this script inserts: customer 777, total 4242, dated in the FUTURE (cleanup only touches those)

async function get(path: string): Promise<{ code: number; body: any; ms: number }> {
  const t0 = performance.now();
  const res = await fetch(BASE + path);
  const text = await res.text();
  const ms = performance.now() - t0;
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {}
  return { code: res.status, body, ms };
}

async function main() {
  const ds = new DataSource({ ...dataSourceOptions, logging: false });
  await ds.initialize();
  try {
    await fetch(BASE + '/health');
  } catch {
    console.error(`Can't reach ${BASE}. Start the app first: npm run start:dev`);
    process.exit(1);
  }
  const cleanup = () => ds.query(`DELETE FROM "orders" WHERE "customer_id" = 777 AND "total" = $1 AND "created_at" > now()`, [MARK]);
  await cleanup();
  const insertNew = (n: number, sameTime = false) =>
    ds.query(
      sameTime
        ? `INSERT INTO "orders" ("customer_id","status","total","created_at")
             SELECT 777,'PENDING',$1, now() + interval '1 day' FROM generate_series(1,$2)`
        : `INSERT INTO "orders" ("customer_id","status","total","created_at")
             SELECT 777,'PENDING',$1, now() + interval '1 day' + g * interval '1 second' FROM generate_series(1,$2) g`,
      [MARK, n],
    );
  const truthIds = async (offset: number, limit: number): Promise<string[]> =>
    (
      await ds.query(`SELECT "id"::text FROM "orders" ORDER BY "created_at" DESC, "id" DESC OFFSET $1 LIMIT $2`, [
        offset,
        limit,
      ])
    ).map((r: any) => r.id);
  const ids = (body: any): string[] => (Array.isArray(body?.items) ? body.items.map((i: any) => String(i.id)) : []);
  const best = async (path: string) => {
    let r = await get(path);
    for (let i = 0; i < 2; i++) {
      const again = await get(path);
      if (again.ms < r.ms) r = again;
    }
    return r;
  };
  const results: Result[] = [];

  // ---- 1 OFFSET demo -----------------------------------------------------------------
  {
    const p1 = await best('/orders/feed/offset?page=1');
    const deep = await best('/orders/feed/offset?page=45000');
    const a = await get('/orders/feed/offset?page=1');
    await insertNew(3);
    const b = await get('/orders/feed/offset?page=2');
    await cleanup();
    const dup = ids(b.body).filter((id) => ids(a.body).includes(id)).length;
    results.push({
      name: '1 ready  GET /orders/feed/offset',
      status: 'DEMO',
      notes: [
        `page 1: ${p1.ms.toFixed(1)} ms   page 45,000 (row 899,980): ${deep.ms.toFixed(1)} ms`,
        `load page 1, 3 new orders arrive, load page 2 → ${dup} order(s) shown twice`,
      ],
    });
  }

  // ---- 2 migration: (created_at, id) index ----------------------------------------------
  {
    const res: Result = { name: '2        migration: index on (created_at, id)', status: 'PASS', notes: [] };
    const idx = await ds.query(
      `SELECT ci.relname AS name, i.indisvalid AS valid, pg_get_indexdef(i.indexrelid) AS def
         FROM pg_index i JOIN pg_class t ON t.oid = i.indrelid JOIN pg_class ci ON ci.oid = i.indexrelid
        WHERE t.relname = 'orders'`,
    );
    const hit = idx.find((x: any) => /\(created_at( DESC)?, id( DESC)?\)/.test(x.def));
    if (!hit) {
      res.status = 'TODO';
      res.notes.push('no index on (created_at, id) yet');
    } else if (!hit.valid) {
      res.status = 'FAIL';
      res.notes.push(`${hit.name} is INVALID (a failed CONCURRENTLY build). Drop it and run the migration again`);
    } else res.notes.push(`${hit.name}: ${hit.def.replace(/^.*USING btree /, '')}`);
    results.push(res);
  }

  // ---- 3 keyset feed ---------------------------------------------------------------------------
  {
    const res: Result = { name: '3        GET /orders/feed (keyset)', status: 'PASS', notes: [] };
    const first = await get('/orders/feed');
    if (first.code === 501) res.status = 'TODO';
    else if (first.code !== 200 || !Array.isArray(first.body?.items)) {
      res.status = 'FAIL';
      res.notes.push(`HTTP ${first.code}: ${JSON.stringify(first.body).slice(0, 200)}`);
    } else {
      const fail = (m: string) => res.notes.push('✗ ' + m);
      const ok = (m: string) => res.notes.push('✓ ' + m);
      const it = first.body.items[0] ?? {};
      if (typeof it.id !== 'string' || typeof it.total !== 'number' || typeof it.customerId !== 'number')
        fail(`item types: id ${typeof it.id}, total ${typeof it.total}, customerId ${typeof it.customerId} (want string, number, number)`);
      if (typeof first.body.nextCursor !== 'string' || !first.body.nextCursor) fail('page 1 has no nextCursor');
      else if (/\d{4}-\d{2}-\d{2}/.test(first.body.nextCursor)) fail('nextCursor shows a raw date: make it opaque (encodeCursor)');

      // a) first 100 pages = first 2,000 orders, in order, no gaps or repeats
      let cursor: string | null = null;
      const seen: string[] = [];
      for (let p = 0; p < 100; p++) {
        const r: any = await get('/orders/feed' + (cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''));
        if (r.code !== 200) {
          fail(`page ${p + 1}: HTTP ${r.code} ${JSON.stringify(r.body).slice(0, 120)}`);
          break;
        }
        seen.push(...ids(r.body));
        cursor = r.body.nextCursor;
        if (!cursor) break;
      }
      const truth = await truthIds(0, 2000);
      const same = seen.length === truth.length && seen.every((id, i) => id === truth[i]);
      if (same) ok('walked 100 pages: 2,000 orders, same order as the database, 0 duplicates, 0 skipped');
      else {
        const dups = seen.length - new Set(seen).size;
        const missing = truth.filter((id) => !seen.includes(id)).length;
        fail(`walked ${seen.length} orders: ${dups} duplicate(s), ${missing} skipped vs the database order`);
      }

      // b) deep page speed: cursor at row 900,000
      const [deepRow] = await ds.query(
        `SELECT "created_at"::text AS t, "id"::text AS id FROM "orders" ORDER BY "created_at" DESC, "id" DESC OFFSET 899999 LIMIT 1`,
      );
      const p1 = await best('/orders/feed');
      const deep = await best(`/orders/feed?cursor=${encodeURIComponent(encodeCursor(deepRow.t, deepRow.id))}`);
      const deepTruth = await truthIds(900000, 20);
      if (deep.code !== 200) fail(`deep cursor: HTTP ${deep.code} ${JSON.stringify(deep.body).slice(0, 150)} (use decodeCursor from ./cursor.ts)`);
      else {
        const right = ids(deep.body).join() === deepTruth.join();
        const fast = deep.ms < Math.max(30, p1.ms * 5);
        (right && fast ? ok : fail)(
          `after row 900,000: ${deep.ms.toFixed(1)} ms (page 1: ${p1.ms.toFixed(1)} ms)${right ? '' : ', but wrong rows'}${fast ? '' : ', too slow: is the WHERE using the cursor + index?'}`,
        );
      }

      // c) new orders between requests
      const a = await get('/orders/feed');
      await insertNew(3);
      const b = await get(`/orders/feed?cursor=${encodeURIComponent(a.body.nextCursor ?? '')}`);
      await cleanup();
      const dup = ids(b.body).filter((id) => ids(a.body).includes(id)).length;
      (dup === 0 ? ok : fail)(`3 new orders between page 1 and page 2 → ${dup} duplicate(s)`);

      // d) end of the feed
      const [oldest] = await ds.query(
        `SELECT "created_at"::text AS t, "id"::text AS id FROM "orders" ORDER BY "created_at", "id" LIMIT 1`,
      );
      const end = await get(`/orders/feed?cursor=${encodeURIComponent(encodeCursor(oldest.t, oldest.id))}`);
      (end.code === 200 && ids(end.body).length === 0 && end.body.nextCursor === null ? ok : fail)(
        `after the oldest order → ${end.code === 200 ? `${ids(end.body).length} items, nextCursor ${JSON.stringify(end.body.nextCursor)}` : 'HTTP ' + end.code} (want 0 items, null)`,
      );
      if (res.notes.some((n) => n.startsWith('✗'))) res.status = 'FAIL';
    }
    results.push(res);
  }

  // ---- 4 full precision: same-timestamp burst ------------------------------------------------------
  {
    const res: Result = { name: '4        cursor keeps full precision', status: 'PASS', notes: [] };
    const probe = await get('/orders/feed');
    if (probe.code === 501) res.status = 'TODO';
    else {
      await insertNew(30, true);
      const burst: string[] = (
        await ds.query(`SELECT "id"::text FROM "orders" WHERE "customer_id" = 777 AND "total" = $1 AND "created_at" > now()`, [MARK])
      ).map((r: any) => r.id);
      const p1 = await get('/orders/feed');
      const p2 = p1.body?.nextCursor ? await get(`/orders/feed?cursor=${encodeURIComponent(p1.body.nextCursor)}`) : null;
      await cleanup();
      const shown = [...ids(p1.body), ...ids(p2?.body)].filter((id) => burst.includes(id));
      const unique = new Set(shown).size;
      res.notes.push(`30 orders with the exact same timestamp: page 1 + page 2 showed ${unique} of 30`);
      if (unique !== 30) {
        res.status = 'FAIL';
        res.notes.push(
          `${30 - unique} skipped → the cursor lost microseconds. Build it from created_at::text, not a JS Date / toISOString()`,
        );
      }
    }
    results.push(res);
  }

  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  console.log('\nL6 · Pagination\n');
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/3 steps passing.${done === 3 ? ' L6 practice done 🎉 (Tier 1 complete!)' : ''}\n`);
  await ds.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
