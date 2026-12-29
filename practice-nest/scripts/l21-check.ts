/**
 * L21: check cache-aside, invalidation and stampede protection.
 *
 *   npm run migration:run   (once: the given CreateL21Orders migration)
 *   npm run start:dev       (terminal 1)
 *   npm run l21:check       (terminal 2, after every change)
 *
 * Adds a few PENDING orders with total 1 to shop_orders_l21 and deletes them at the end.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };

async function call(method: string, path: string, body?: unknown) {
  const t0 = Date.now();
  try {
    const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    const raw = await res.text();
    let b: any = raw;
    try { b = JSON.parse(raw); } catch {}
    return { code: res.status as number | 'ERR', body: b, ms: Date.now() - t0 };
  } catch (e) {
    return { code: 'ERR' as const, body: String(e), ms: Date.now() - t0 };
  }
}

async function main() {
  const ds = new DataSource({ ...dataSourceOptions, logging: false, extra: { max: 2 } });
  await ds.initialize();
  try { await fetch(BASE + '/health'); } catch {
    console.error(`Can't reach ${BASE}. Start the app first: npm run start:dev`);
    process.exit(1);
  }
  const [{ ok }] = await ds.query(`SELECT to_regclass('public.shop_orders_l21') IS NOT NULL AS ok`);
  if (!ok) { console.error('Table "shop_orders_l21" is missing. Run: npm run migration:run'); process.exit(1); }
  const cleanup = () => ds.query(`DELETE FROM shop_orders_l21 WHERE total = 1`);
  await cleanup();
  const calls = async () => (await call('GET', '/cache/debug')).body?.dbCalls as number;
  const results: Result[] = [];
  const line = (res: Result, good: boolean, text: string, hint?: string) => { res.notes.push(`${good ? '✓' : '✗'} ${text}`); if (!good) { res.status = 'FAIL'; if (hint) res.notes.push(`  ${hint}`); } };

  // ---- 1 demo ---------------------------------------------------------------------------------------
  {
    await call('POST', '/cache/reset');
    const times: number[] = [];
    for (let i = 0; i < 5; i++) times.push((await call('GET', '/cache/stats-buggy')).ms);
    results.push({ name: '1 buggy  GET /cache/stats-buggy (computed every time)', status: 'DEMO', notes: [
      `5 visits → ${times.join(', ')} ms; the expensive query ran ${await calls()} times`,
    ] });
  }

  // ---- 2 cache-aside --------------------------------------------------------------------------------
  const probe = await call('GET', '/cache/stats');
  if (probe.code === 501) {
    for (const n of ['2        GET /cache/stats (cache-aside)', '3        POST /cache/orders (write, then invalidate)', '4        50 requests on an empty cache (single-flight)']) results.push({ name: n, status: 'TODO', notes: [] });
  } else {
    const r2: Result = { name: '2        GET /cache/stats (cache-aside)', status: 'PASS', notes: [] };
    await call('POST', '/cache/reset');
    const first = await call('GET', '/cache/stats');
    const rest: number[] = [];
    for (let i = 0; i < 4; i++) rest.push((await call('GET', '/cache/stats')).ms);
    const n = await calls();
    line(r2, first.ms >= 250, `first visit (empty cache) → ${first.ms} ms (it computes)`);
    line(r2, rest.every((t) => t < 60), `next 4 visits → ${rest.join(', ')} ms (want < 60 each: from the cache)`);
    line(r2, n === 1, `the expensive query ran ${n} time(s) for 5 visits (want 1)`, 'store the result with this.cache.set(STATS_KEY, fresh, STATS_TTL_MS)');
    const [truth] = await ds.query(`SELECT count(*)::int AS orders FROM shop_orders_l21`);
    line(r2, first.body?.orders === truth.orders, `the numbers are right: orders ${first.body?.orders} (want ${truth.orders})`);
    results.push(r2);

    // ---- 3 invalidation -----------------------------------------------------------------------------
    const r3: Result = { name: '3        POST /cache/orders (write, then invalidate)', status: 'PASS', notes: [] };
    const before = (await call('GET', '/cache/stats')).body;
    const w = await call('POST', '/cache/orders', { status: 'PENDING', total: 1 });
    if (w.code === 501) r3.status = 'TODO';
    else {
      const after = await call('GET', '/cache/stats');
      line(r3, w.code === 201 || w.code === 200, `add an order → HTTP ${w.code}`);
      line(r3, after.body?.orders === before.orders + 1 && after.body?.pending === before.pending + 1, `stats right after the write: orders ${before.orders} → ${after.body?.orders}, pending ${before.pending} → ${after.body?.pending} (want +1 each)`, 'the cached stats are stale: this.cache.del(STATS_KEY) after the INSERT');
      const again = await call('GET', '/cache/stats');
      line(r3, again.ms < 60, `and the visit after that is cached again: ${again.ms} ms`);
    }
    results.push(r3);

    // ---- 4 stampede ----------------------------------------------------------------------------------
    const r4: Result = { name: '4        50 requests on an empty cache (single-flight)', status: 'PASS', notes: [] };
    await call('POST', '/cache/reset');
    const t0 = Date.now();
    const rs = await Promise.all(Array.from({ length: 50 }, () => call('GET', '/cache/stats')));
    const total = Date.now() - t0;
    const n4 = await calls();
    line(r4, rs.every((r) => r.code === 200), `50 at once → ${rs.filter((r) => r.code === 200).length} × 200, all done in ${total} ms`);
    line(r4, n4 === 1, `the expensive query ran ${n4} time(s) (want 1)`, 'the first miss starts the computation; the others must await the SAME promise (this.inFlight)');
    const sameTime = new Set(rs.map((r) => r.body?.computedAt)).size;
    line(r4, sameTime === 1, `all 50 got the same result (computedAt values: ${sameTime})`);
    results.push(r4);
  }

  await cleanup();
  await call('POST', '/cache/reset');
  console.log('\nL21 · Caching\n');
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/3 steps passing (2, 3, 4).${done === 3 ? ' L21 practice done 🎉' : ''}\n`);
  await ds.destroy();
}

main().catch((e) => { console.error(e); process.exit(1); });
