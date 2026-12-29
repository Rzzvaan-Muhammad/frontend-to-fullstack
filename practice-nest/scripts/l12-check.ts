/**
 * L12: check the N+1 fixes against the real database.
 *
 *   npm run start:dev    (terminal 1)
 *   npm run l12:check    (terminal 2, after every change)
 *
 * Read-only: it changes no data. It needs the seeded customers + orders from L2.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[]; optional?: boolean };
type Got = { code: number | 'ERR'; body: any; queries: number; ms: number };

async function get(path: string): Promise<Got> {
  try {
    const res = await fetch(BASE + path, { signal: AbortSignal.timeout(30000) });
    const text = await res.text();
    let body: any = text;
    try {
      body = JSON.parse(text);
    } catch {}
    return { code: res.status, body, queries: Number(res.headers.get('x-query-count') ?? NaN), ms: Number(res.headers.get('x-time-ms') ?? NaN) };
  } catch (e) {
    return { code: 'ERR', body: String(e), queries: NaN, ms: NaN };
  }
}

async function main() {
  const ds = new DataSource({ ...dataSourceOptions, logging: false, extra: { ...(dataSourceOptions as any).extra, max: 2 } });
  await ds.initialize();
  try {
    await fetch(BASE + '/health');
  } catch {
    console.error(`Can't reach ${BASE}. Start the app first: npm run start:dev`);
    process.exit(1);
  }
  const [{ n }] = await ds.query(`SELECT count(*)::int AS n FROM orders`);
  if (n < 1000) {
    console.error('Too few orders to see anything. Seed them first: npm run seed:orders');
    process.exit(1);
  }

  // the truth, straight from SQL: for the first N customers, their order ids in id order
  const truth = async (limit: number) => {
    const rows: { id: number; ids: string[] | null }[] = await ds.query(
      `SELECT c.id, array_agg(o.id ORDER BY o.id) FILTER (WHERE o.id IS NOT NULL) AS ids
         FROM (SELECT id FROM customers ORDER BY id LIMIT $1) c
         LEFT JOIN orders o ON o.customer_id = c.id
        GROUP BY c.id ORDER BY c.id`,
      [limit],
    );
    return rows.map((r) => ({ id: r.id, ids: (r.ids ?? []).map(Number) }));
  };
  const compare = (body: any, want: { id: number; ids: number[] }[]): string | null => {
    if (!Array.isArray(body)) return `the body isn't an array: ${JSON.stringify(body).slice(0, 80)}`;
    if (body.length !== want.length) return `${body.length} customers came back, want ${want.length}${body.length < want.length ? ' (a .limit() on a JOIN cuts joined rows, not customers: use take)' : ''}`;
    for (let i = 0; i < want.length; i++) {
      const c = body[i];
      if (c?.id !== want[i].id) return `customer #${i + 1} is id ${c?.id}, want ${want[i].id} (first customers by id, in order)`;
      if (!Array.isArray(c.orders)) return `customer ${c.id} has no orders array`;
      const got = c.orders.map((o: any) => Number(o.id));
      if (got.length !== want[i].ids.length) return `customer ${c.id} has ${got.length} orders, want ${want[i].ids.length}`;
      if (got.some((id: number, k: number) => id !== want[i].ids[k])) return `customer ${c.id}: orders differ or aren't sorted by id`;
      if (typeof c.orders[0]?.total === 'string') return `customer ${c.id}: total is a string ("${c.orders[0].total}"): bigint comes back as text, use Number() (L4)`;
    }
    return null;
  };

  const results: Result[] = [];
  const t20 = await truth(20), t100 = await truth(100), t500 = await truth(500);

  // ---- 1 demo -----------------------------------------------------------------------------
  {
    const a = await get('/n1/customers-buggy?limit=20');
    const b = await get('/n1/customers-buggy?limit=100');
    results.push({
      name: '1 buggy  GET /n1/customers-buggy (a query per customer)',
      status: 'DEMO',
      notes: [
        `limit=20  → ${a.queries} queries, ${a.ms} ms`,
        `limit=100 → ${b.queries} queries, ${b.ms} ms   (1 for the page + 1 per customer: grows with the page)`,
        `on a cloud database each query is a 1–2 ms round trip, so 101 queries ≈ 100–200 ms of waiting alone`,
      ],
    });
  }

  // ---- 3 join -----------------------------------------------------------------------------
  const check = async (name: string, path: string, maxQ: number, sizes: [number, typeof t20][], hint: string) => {
    const res: Result = { name, status: 'PASS', notes: [] };
    const first = await get(`${path}?limit=${sizes[0][0]}`);
    if (first.code === 501 || (path === '/n1/feed' && first.queries === sizes[0][0] + 1)) {
      res.status = 'TODO';
      results.push(res);
      return;
    }
    for (const [limit, want] of sizes) {
      const r = await get(`${path}?limit=${limit}`);
      if (r.code !== 200) {
        res.status = 'FAIL';
        res.notes.push(`✗ limit=${limit} → HTTP ${r.code}: ${JSON.stringify(r.body).slice(0, 160)}`);
        if (/relation|property.*orders|orders.*not found/i.test(JSON.stringify(r.body))) res.notes.push('  the Customer.orders relation is missing: do step 2 (@OneToMany on Customer, and point @ManyToOne back)');
        continue;
      }
      const wrong = compare(r.body, want);
      const okQ = r.queries <= maxQ;
      res.notes.push(`${okQ && !wrong ? '✓' : '✗'} limit=${limit} → ${r.queries} queries (want ≤ ${maxQ}), ${r.ms} ms${wrong ? ' · ' + wrong : ', data matches SQL'}`);
      if (!okQ) res.notes.push(`  ${hint}`);
      if (!okQ || wrong) res.status = 'FAIL';
    }
    results.push(res);
  };

  await check('2+3      GET /n1/customers-join (relations + take)', '/n1/customers-join', 2, [[20, t20], [100, t100]],
    'still one query per customer: use find({ relations: { orders: true }, take }) instead of a loop');
  await check('4        GET /n1/customers-batch (IN + Map)', '/n1/customers-batch', 2, [[20, t20], [100, t100], [500, t500]],
    'want exactly 2: the page, then ONE orders query WHERE customer_id IN (...ids)');
  await check('5        GET /n1/feed (your loader in orders-loader.ts)', '/n1/feed', 2, [[20, t20], [100, t100]],
    'each load() still queries on its own: queue the ids and flush them in ONE query with queueMicrotask');

  // timing note for batch at 500 (the Map vs filter trap)
  const big = results.find((r) => r.name.startsWith('4'));
  if (big?.status === 'PASS') {
    const r = await get('/n1/customers-batch?limit=500');
    big.notes.push(`· limit=500 took ${r.ms} ms${r.ms > 300 ? ': slow for 2 queries; are you grouping with filter() per customer instead of a Map?' : ''}`);
  }

  console.log('\nL12 · N+1 hands-on\n');
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const note of r.notes) console.log(`          ${note}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/3 steps passing (3, 4, 5).${done === 3 ? ' L12 practice done 🎉' : ''}\n`);
  await ds.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
