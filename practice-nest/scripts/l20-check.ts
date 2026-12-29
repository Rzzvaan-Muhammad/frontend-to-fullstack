/**
 * L20: attack the endpoints with real injection strings.
 *
 *   npm run start:dev    (terminal 1)
 *   npm run l20:check    (terminal 2, after every change)
 *
 * Read-only: the payloads only read data or sleep. Needs the seeded customers + orders.
 */
import 'dotenv/config';
const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };

async function get(path: string, params: Record<string, string>) {
  const t0 = Date.now();
  try {
    const res = await fetch(`${BASE}${path}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(20000) });
    const raw = await res.text();
    let b: any = raw;
    try { b = JSON.parse(raw); } catch {}
    return { code: res.status as number | 'ERR', body: b, ms: Date.now() - t0 };
  } catch (e) {
    return { code: 'ERR' as const, body: String(e), ms: Date.now() - t0 };
  }
}

async function main() {
  try { await fetch(BASE + '/health'); } catch {
    console.error(`Can't reach ${BASE}. Start the app first: npm run start:dev`);
    process.exit(1);
  }
  const results: Result[] = [];
  const line = (res: Result, good: boolean, text: string, hint?: string) => { res.notes.push(`${good ? '✓' : '✗'} ${text}`); if (!good) { res.status = 'FAIL'; if (hint) res.notes.push(`  ${hint}`); } };
  const OR = "' OR '1'='1";
  const SLEEP = 'id; SELECT pg_sleep(2)';

  // ---- 1 demo -----------------------------------------------------------------------------------
  {
    const a = await get('/sqli-buggy/customers', { email: OR });
    const b = await get('/sqli-buggy/orders', { sort: SLEEP, dir: '' });
    const c = await get('/sqli-buggy/search', { q: '%' });
    results.push({ name: '1 buggy  /sqli-buggy/* (input glued into the SQL text)', status: 'DEMO', notes: [
      `email=${OR} → ${a.body?.count} customers (want 0: nobody has that email)`,
      `sort=${SLEEP} → answered after ${b.ms} ms: the injected second statement RAN (it could have been DELETE)`,
      `q=% → ${c.body?.count} matches: every email "contains" % because % is LIKE's wildcard`,
    ] });
  }

  // ---- 2 -----------------------------------------------------------------------------------------
  {
    const res: Result = { name: '2        GET /sqli/customers?email= (a $1 parameter)', status: 'PASS', notes: [] };
    const real = await get('/sqli/customers', { email: 'User7@Example.com' });
    if (real.code === 501) res.status = 'TODO';
    else {
      line(res, real.body?.count === 1, `a real email → ${real.body?.count} customer (want 1)`);
      const a = await get('/sqli/customers', { email: OR });
      line(res, a.code === 200 && a.body?.count === 0, `email=${OR} → ${a.body?.count ?? a.code} (want 0)`, "the value must travel as a parameter: WHERE email = $1, [email]");
      const q = await get('/sqli/customers', { email: "O'Brien@example.com" });
      line(res, q.code === 200, `an honest email with a quote (O'Brien) → HTTP ${q.code} (want 200, not a syntax error)`);
    }
    results.push(res);
  }

  // ---- 3 -----------------------------------------------------------------------------------------
  {
    const res: Result = { name: '3        GET /sqli/orders?sort=&dir= (allow-list)', status: 'PASS', notes: [] };
    const ok = await get('/sqli/orders', { sort: 'total', dir: 'desc' });
    if (ok.code === 501) res.status = 'TODO';
    else {
      const totals = (ok.body?.rows ?? []).map((r: any) => Number(r.total));
      line(res, ok.code === 200 && totals.length > 0 && totals.every((t: number, i: number) => i === 0 || totals[i - 1] >= t), `sort=total&dir=desc → HTTP ${ok.code}, totals ${totals.join(', ')} (want descending)`);
      const s = await get('/sqli/orders', { sort: SLEEP, dir: 'asc' });
      line(res, s.code === 400 && s.ms < 1500, `sort=${SLEEP} → HTTP ${s.code} after ${s.ms} ms (want 400, fast: nothing ran)`, 'unknown sort → BadRequestException before any SQL');
      const d = await get('/sqli/orders', { sort: 'id', dir: 'asc; SELECT pg_sleep(2)' });
      line(res, d.code === 400 && d.ms < 1500, `dir=asc; SELECT pg_sleep(2) → HTTP ${d.code} after ${d.ms} ms (want 400)`, 'allow-list dir too: only ASC or DESC');
      const n = await get('/sqli/orders', { sort: 'newest', dir: 'desc' });
      line(res, n.code === 200, `sort=newest (a friendly name mapped to created_at) → HTTP ${n.code}`);
    }
    results.push(res);
  }

  // ---- 4 -----------------------------------------------------------------------------------------
  {
    const res: Result = { name: '4        GET /sqli/search?q= (parameter + escaped wildcards)', status: 'PASS', notes: [] };
    const real = await get('/sqli/search', { q: 'user12345@' });
    if (real.code === 501) res.status = 'TODO';
    else {
      line(res, real.body?.count === 1, `q=user12345@ → ${real.body?.count} match (want 1, case-insensitive)`);
      const inj = await get('/sqli/search', { q: "' OR 'a'='a" });
      line(res, inj.code === 200 && inj.body?.count === 0, `q=' OR 'a'='a → ${inj.body?.count ?? inj.code} (want 0)`);
      const pct = await get('/sqli/search', { q: '%' });
      line(res, pct.body?.count === 0, `q=% → ${pct.body?.count} (want 0: no email contains a literal %)`, "escape %, _ and \\ before wrapping in %…%, and add ESCAPE '\\'");
      const und = await get('/sqli/search', { q: 'user1_' });
      line(res, und.body?.count === 0, `q=user1_ → ${und.body?.count} (want 0: _ means "any one character" unless escaped)`);
    }
    results.push(res);
  }

  console.log('\nL20 · SQL injection\n');
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/3 steps passing (2, 3, 4).${done === 3 ? ' L20 practice done 🎉' : ''}\n`);
}

main().catch((e) => { console.error(e); process.exit(1); });
