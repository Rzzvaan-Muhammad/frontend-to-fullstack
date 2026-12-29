/**
 * L14: check the transaction lifecycle per request.
 *
 *   npm run migration:run   (once: the given CreateShop migration)
 *   npm run start:dev       (terminal 1)
 *   npm run l14:check       (terminal 2, after every change)
 *
 * Uses its own products (names starting with 'l14-') and deletes them at the start and at the end.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function post(path: string, body: unknown) {
  try {
    const res = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    const text = await res.text();
    let parsed: any = text;
    try { parsed = JSON.parse(text); } catch {}
    return { code: res.status as number | 'ERR', body: parsed };
  } catch (e) {
    return { code: 'ERR' as const, body: String(e) };
  }
}

async function main() {
  const ds = new DataSource({ ...dataSourceOptions, logging: false, extra: { ...(dataSourceOptions as any).extra, max: 3 } });
  await ds.initialize();
  try { await fetch(BASE + '/health'); } catch {
    console.error(`Can't reach ${BASE}. Start the app first: npm run start:dev`);
    process.exit(1);
  }
  const [{ ok }] = await ds.query(`SELECT to_regclass('public.shop_products') IS NOT NULL AS ok`);
  if (!ok) {
    console.error('Tables "shop_products"/"shop_orders" are missing. Run the given migration first: npm run migration:run');
    process.exit(1);
  }
  const cleanup = async () => {
    await ds.query(`DELETE FROM shop_orders WHERE product_id IN (SELECT id FROM shop_products WHERE name LIKE 'l14-%')`);
    await ds.query(`DELETE FROM shop_products WHERE name LIKE 'l14-%'`);
  };
  await cleanup();
  const product = async (name: string, stock: number) => (await ds.query(`INSERT INTO shop_products (name, stock) VALUES ($1, $2) RETURNING id`, ['l14-' + name, stock]))[0].id as number;
  const ordersOf = async (id: number) => Number((await ds.query(`SELECT count(*) AS n FROM shop_orders WHERE product_id = $1`, [id]))[0].n);
  const stockOf = async (id: number) => Number((await ds.query(`SELECT stock FROM shop_products WHERE id = $1`, [id]))[0].stock);
  const results: Result[] = [];

  // ---- 1 demo: half a checkout --------------------------------------------------------------
  {
    const p = await product('lamp', 5);
    const r = await post('/lifecycle/checkout-buggy', { productId: p, qty: 999, email: 'ali@example.com' });
    results.push({ name: '1 buggy  POST /lifecycle/checkout-buggy (each service commits on its own)', status: 'DEMO', notes: [
      `order for 999 lamps, 5 in stock → HTTP ${r.code}`,
      `rows left in shop_orders: ${await ordersOf(p)}, stock still ${await stockOf(p)}: the customer was told "out of stock", but an order exists`,
    ] });
  }

  // ---- 2 checkout: all or nothing -------------------------------------------------------------
  {
    const res: Result = { name: '2        POST /lifecycle/checkout (one transaction for both services)', status: 'PASS', notes: [] };
    const p = await product('chair', 5);
    const bad = await post('/lifecycle/checkout', { productId: p, qty: 999, email: 'sara@example.com' });
    if (bad.code === 501) res.status = 'TODO';
    else {
      const left = await ordersOf(p);
      const a = bad.code === 400 && left === 0;
      res.notes.push(`${a ? '✓' : '✗'} 999 chairs, 5 in stock → HTTP ${bad.code} (want 400), orders left: ${left} (want 0)`);
      if (left > 0) res.notes.push('  the order committed on its own: run BOTH createWith(m, …) and reserveWith(m, …) on the same m');
      if (bad.code === 500) res.notes.push('  a 500: catch the CHECK error (outOfStock(e)) and throw BadRequestException inside the transaction');
      const good = await post('/lifecycle/checkout', { productId: p, qty: 2, email: 'sara@example.com' });
      const b = (good.code === 201 || good.code === 200) && (await ordersOf(p)) === 1 && (await stockOf(p)) === 3 && typeof good.body?.orderId === 'number';
      res.notes.push(`${b ? '✓' : '✗'} 2 chairs → HTTP ${good.code}, orders: ${await ordersOf(p)}, stock: ${await stockOf(p)} (want 1 order, stock 3, { orderId })`);
      if (!(a && b)) res.status = 'FAIL';
    }
    results.push(res);
  }

  // ---- 3/4 receipts: how long the transaction holds the connection ----------------------------
  const rush = async (path: string) => {
    const p = await product('mug-' + path, 1000);
    let maxIdle = 0, watching = true;
    const watcher = (async () => {
      while (watching) {
        const [{ n }] = await ds.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND state = 'idle in transaction'`);
        maxIdle = Math.max(maxIdle, n);
        await sleep(50);
      }
    })();
    const t0 = Date.now();
    const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => post(`/lifecycle/${path}`, { productId: p, email: `c${i}@example.com` })));
    const ms = Date.now() - t0;
    watching = false;
    await watcher;
    return { p, rs, ms, maxIdle, orders: await ordersOf(p), stock: await stockOf(p) };
  };
  {
    const r = await rush('receipt-buggy');
    results.push({ name: '3 buggy  POST /lifecycle/receipt-buggy (email inside the transaction)', status: 'DEMO', notes: [
      `20 customers at once → ${r.ms} ms (one email is 500 ms); up to ${r.maxIdle} session(s) "idle in transaction" at a time`,
      `each transaction holds the ROW LOCK on the mug's stock during its 500 ms email, so the 20 run one after another:`,
      `20 × 500 ms ≈ 10 s. The others wait on the lock while holding a pool connection, so the pool (10) is taken too`,
    ] });
  }
  {
    const res: Result = { name: '4        POST /lifecycle/receipt (email after the commit)', status: 'PASS', notes: [] };
    const probe = await post('/lifecycle/receipt', { productId: 0, email: 'x' });
    if (probe.code === 501) res.status = 'TODO';
    else {
      const r = await rush('receipt');
      const allOk = r.rs.every((x) => x.code === 201 || x.code === 200) && r.orders === 20 && r.stock === 980;
      res.notes.push(`${allOk ? '✓' : '✗'} 20 receipts → ${r.rs.filter((x) => x.code === 201 || x.code === 200).length} ok, ${r.orders} orders, stock ${r.stock} (want 20, 20, 980)`);
      const fast = r.ms < 900;
      res.notes.push(`${fast ? '✓' : '✗'} ${r.ms} ms for 20 at once (want < 900: about one email's time, not two)`);
      const idle = r.maxIdle === 0;
      res.notes.push(`${idle ? '✓' : '✗'} sessions "idle in transaction" during the emails: ${r.maxIdle} (want 0)`);
      if (!idle) res.notes.push('  the email still runs inside ds.transaction(...): await it after the transaction returns');
      if (!(allOk && fast && idle)) res.status = 'FAIL';
    }
    results.push(res);
  }

  await cleanup();
  console.log('\nL14 · Session lifecycle per request\n');
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/2 steps passing (2, 4).${done === 2 ? ' L14 practice done 🎉' : ''}\n`);
  await ds.destroy();
}

main().catch((e) => { console.error(e); process.exit(1); });
