/**
 * L11: check idempotency keys against the real database.
 *
 *   npm run start:dev    (terminal 1)
 *   npm run l11:check    (terminal 2, after every change)
 *
 * Uses user ids 9101–9106 and deletes their charges and keys at the start and at the end.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
const USERS = [9101, 9102, 9103, 9104, 9105, 9106];
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO' | 'SKIP';
type Result = { name: string; status: Status; notes: string[]; optional?: boolean };
type Resp = { code: number | 'TIMEOUT'; body: any; ms: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function post(path: string, body: unknown, key?: string, timeoutMs = 8000): Promise<Resp> {
  const t0 = Date.now();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key !== undefined) headers['Idempotency-Key'] = key;
  try {
    const res = await fetch(BASE + path, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    let parsed: any = text;
    try {
      parsed = JSON.parse(text);
    } catch {}
    return { code: res.status, body: parsed, ms: Date.now() - t0 };
  } catch {
    return { code: 'TIMEOUT', body: null, ms: Date.now() - t0 };
  }
}
const fiveAtOnce = (path: string, body: unknown, key: string) => Promise.all(Array.from({ length: 5 }, () => post(path, body, key)));
const codes = (rs: Resp[]) => rs.map((r) => r.code).join(', ');
/** compare values, not key order: jsonb stores keys in its own order ({"amount","chargeId"}) */
const canon = (v: any): any =>
  Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v;
const same = (a: any, b: any) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

async function main() {
  const ds = new DataSource({ ...dataSourceOptions, logging: false, extra: { ...(dataSourceOptions as any).extra, max: 3 } });
  await ds.initialize();
  try {
    await fetch(BASE + '/health');
  } catch {
    console.error(`Can't reach ${BASE}. Start the app first: npm run start:dev`);
    process.exit(1);
  }
  const hasTable = async (t: string) => Number((await ds.query(`SELECT count(*) AS n FROM information_schema.tables WHERE table_name = $1`, [t]))[0].n) > 0;
  if (!(await hasTable('charges'))) {
    console.error('Table "charges" is missing. Run the given migration first: npm run migration:run');
    process.exit(1);
  }
  const keysTable = await hasTable('idempotency_keys');
  const cleanup = async () => {
    await ds.query(`DELETE FROM charges WHERE user_id = ANY($1)`, [USERS]);
    if (keysTable) await ds.query(`DELETE FROM idempotency_keys WHERE user_id = ANY($1)`, [USERS]);
  };
  const chargesOf = async (u: number) => Number((await ds.query(`SELECT count(*) AS n FROM charges WHERE user_id = $1`, [u]))[0].n);
  await cleanup();
  const run = Date.now().toString(36);
  const results: Result[] = [];

  // ---- 1 the bug (demo) --------------------------------------------------------------------
  {
    const rs = await fiveAtOnce('/payments/charge-buggy', { userId: 9101, amount: 500 }, `buggy-${run}`);
    const n = await chargesOf(9101);
    const later = await post('/payments/charge-buggy', { userId: 9101, amount: 500 }, `buggy-${run}`);
    results.push({
      name: '1 buggy  POST /payments/charge-buggy (SELECT key → charge)',
      status: 'DEMO',
      notes: [
        `5 requests, same key, same moment → HTTP ${codes(rs)} → ${n} charge(s) of 500 (want 1)`,
        `   all 5 SELECTs ran before any INSERT committed, so all 5 saw "no key"`,
        `a 6th request AFTER they finished → HTTP ${later.code}, charges still ${await chargesOf(9101)} (sequential retries ARE caught; the race isn't)`,
      ],
    });
  }

  // ---- 2 your migration --------------------------------------------------------------------
  let step2ok = false;
  {
    const res: Result = { name: '2        migration: idempotency_keys table', status: 'PASS', notes: [] };
    if (!keysTable) {
      res.status = 'TODO';
      res.notes.push('no table "idempotency_keys" yet: create it in a NEW migration (see docs/L11-idempotency-practice.md)');
    } else {
      const cols: { column_name: string; is_nullable: string }[] = await ds.query(
        `SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'idempotency_keys'`,
      );
      const has = (c: string) => cols.find((x) => x.column_name === c);
      for (const c of ['user_id', 'key', 'request_hash', 'status_code', 'response', 'created_at']) {
        const ok = !!has(c);
        if (!ok) res.status = 'FAIL';
        res.notes.push(`${ok ? '✓' : '✗'} column ${c}${ok ? '' : ' is missing'}`);
      }
      const nn = has('request_hash')?.is_nullable === 'NO' && has('user_id')?.is_nullable === 'NO' && has('key')?.is_nullable === 'NO';
      res.notes.push(`${nn ? '✓' : '✗'} user_id, key, request_hash are NOT NULL`);
      if (!nn) res.status = 'FAIL';
      const uniq: { cols: string }[] = await ds.query(`
        SELECT string_agg(a.attname, ',' ORDER BY a.attname) AS cols
          FROM pg_index i
          JOIN pg_class t ON t.oid = i.indrelid AND t.relname = 'idempotency_keys'
          JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(i.indkey)
         WHERE i.indisunique AND i.indpred IS NULL
         GROUP BY i.indexrelid`);
      const pk = uniq.some((u) => u.cols === 'key,user_id');
      res.notes.push(`${pk ? '✓' : '✗'} a UNIQUE / PRIMARY KEY on exactly (user_id, key)${pk ? '' : `  (found: ${uniq.map((u) => '(' + u.cols + ')').join(' ') || 'none'})`}`);
      if (!pk) {
        res.status = 'FAIL';
        if (uniq.some((u) => u.cols === 'key')) res.notes.push('  unique on key alone: two users who pick the same key would block each other');
      }
      res.notes.push(`${has('locked_until') ? '✓' : '·'} locked_until ${has('locked_until') ? 'present' : 'not there (only needed for optional step 5)'}`);
      step2ok = res.status === 'PASS';
    }
    results.push(res);
  }

  // ---- 3 charge once -------------------------------------------------------------------------
  {
    const res: Result = { name: '3        POST /payments/charge (claim + charge, one transaction)', status: 'PASS', notes: [] };
    const probe = await post('/payments/charge', { userId: 9106, amount: 1 }, `probe-${run}`);
    if (probe.code === 501) res.status = 'TODO';
    else if (!step2ok) {
      res.status = 'SKIP';
      res.notes.push('step 2 has to pass first');
    } else {
      const key = `once-${run}`;
      const body = { userId: 9102, amount: 500 };
      const rs = await fiveAtOnce('/payments/charge', body, key);
      const n = await chargesOf(9102);
      const okCodes = rs.every((r) => r.code === 201 || r.code === 409) && rs.some((r) => r.code === 201);
      const firsts = rs.filter((r) => r.code === 201);
      const sameBody = firsts.every((r) => same(r.body, firsts[0].body));
      res.notes.push(`${n === 1 ? '✓' : '✗'} 5 requests, same key, same moment → HTTP ${codes(rs)} → ${n} charge(s) (want 1)`);
      if (n > 1) res.notes.push('  more than one charge: the key isn\'t claimed by the UNIQUE insert BEFORE charging (a SELECT can\'t stop a race)');
      if (!okCodes) res.notes.push(`✗ want 201 for the winner and 201 (replay) or 409 for the rest`);
      const shape = typeof firsts[0]?.body?.chargeId === 'number' && firsts[0]?.body?.amount === 500;
      res.notes.push(`${shape ? '✓' : '✗'} body { chargeId, amount } as numbers: ${JSON.stringify(firsts[0]?.body)}`);
      res.notes.push(`${sameBody ? '✓' : '✗'} every 201 has the SAME body (replays send the saved response)`);
      if (rs.some((r) => r.code === 409)) res.notes.push('· some got 409: fine, but in one transaction they would wait and replay instead');

      const retry = await post('/payments/charge', body, key);
      const replayOk = retry.code === 201 && same(retry.body, firsts[0]?.body) && (await chargesOf(9102)) === 1;
      res.notes.push(`${replayOk ? '✓' : '✗'} retry after they finished → HTTP ${retry.code}, same body: ${same(retry.body, firsts[0]?.body)}, charges still ${await chargesOf(9102)}`);

      const [row] = await ds.query(`SELECT status_code, response FROM idempotency_keys WHERE user_id = 9102 AND key = $1`, [key]);
      const saved = row && Number(row.status_code) === 201 && same(row.response, firsts[0]?.body);
      res.notes.push(`${saved ? '✓' : '✗'} saved in idempotency_keys: status_code ${row?.status_code}, response ${JSON.stringify(row?.response)}`);

      const other = await post('/payments/charge', { userId: 9103, amount: 500 }, key);
      const scoped = other.code === 201 && other.body?.chargeId !== firsts[0]?.body?.chargeId && (await chargesOf(9103)) === 1;
      res.notes.push(`${scoped ? '✓' : '✗'} another user with the SAME key gets their own charge (keys are per user): HTTP ${other.code}`);

      if (!(n === 1 && okCodes && shape && sameBody && replayOk && saved && scoped)) res.status = 'FAIL';
    }
    results.push(res);
  }

  // ---- 4 bad requests ------------------------------------------------------------------------
  {
    const res: Result = { name: '4        POST /payments/charge: no key → 400, reused key → 422', status: 'PASS', notes: [] };
    const probe = await post('/payments/charge', { userId: 9106, amount: 1 }, `probe2-${run}`);
    if (probe.code === 501) res.status = 'TODO';
    else if (!step2ok) {
      res.status = 'SKIP';
      res.notes.push('step 2 has to pass first');
    } else {
      const before = await chargesOf(9104);
      const nokey = await post('/payments/charge', { userId: 9104, amount: 500 });
      const a = nokey.code === 400 && (await chargesOf(9104)) === before;
      res.notes.push(`${a ? '✓' : '✗'} no Idempotency-Key header → HTTP ${nokey.code} (want 400), charges made: ${(await chargesOf(9104)) - before}`);

      const key = `reuse-${run}`;
      const first = await post('/payments/charge', { userId: 9104, amount: 500 }, key);
      const changed = await post('/payments/charge', { userId: 9104, amount: 900 }, key);
      const n = (await chargesOf(9104)) - before;
      const b = first.code === 201 && changed.code === 422 && n === 1;
      res.notes.push(`${b ? '✓' : '✗'} same key, amount 500 then 900 → HTTP ${first.code}, ${changed.code} (want 201, 422), charges made: ${n}`);
      if (changed.code === 201 && n === 1) res.notes.push('  the 900 request got the 500 answer back: compare request_hash before replaying');
      if (!(a && b)) res.status = 'FAIL';
    }
    results.push(res);
  }

  // ---- 5 optional: outside side effect (FakeStripe) --------------------------------------------
  {
    const res: Result = { name: '5 opt.   POST /payments/charge-stripe (claim → commit → Stripe → save)', status: 'PASS', notes: [], optional: true };
    const probe = await post('/payments/charge-stripe', { userId: 9106, amount: 1 }, `probe3-${run}`, 10000);
    if (probe.code === 501) res.status = 'TODO';
    else {
      const stripeCount = async (u: number) => Number((await (await fetch(`${BASE}/payments/stripe-charges/${u}`)).json()).realCharges);
      const key = `stripe-${run}`;
      const body = { userId: 9105, amount: 700 };
      const base5 = await stripeCount(9105); // FakeStripe lives in the app's memory: count only what THIS run adds
      // watch for a transaction held open during the slow call
      let maxIdleTx = 0;
      let watching = true;
      const watcher = (async () => {
        while (watching) {
          const [{ n }] = await ds.query(
            `SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND state = 'idle in transaction'`,
          );
          maxIdleTx = Math.max(maxIdleTx, Number(n));
          await sleep(100);
        }
      })();
      const rs = await fiveAtOnce('/payments/charge-stripe', body, key);
      watching = false;
      await watcher;
      const real = (await stripeCount(9105)) - base5;
      const winners = rs.filter((r) => r.code === 201);
      const a = real === 1 && winners.length === 1 && rs.filter((r) => r.code === 409).length === 4;
      res.notes.push(`${a ? '✓' : '✗'} 5 at once → HTTP ${codes(rs)} (want one 201, four 409) → Stripe took money ${real} time(s)`);
      const b = maxIdleTx === 0;
      res.notes.push(`${b ? '✓' : '✗'} sessions "idle in transaction" during the 1 s Stripe call: ${maxIdleTx} (want 0: don't hold a transaction open across it)`);
      const again = await post('/payments/charge-stripe', body, key, 10000);
      const c = again.code === 201 && same(again.body, winners[0]?.body);
      res.notes.push(`${c ? '✓' : '✗'} retry after it finished → HTTP ${again.code}, same body: ${same(again.body, winners[0]?.body)}`);

      // crash after Stripe took the money, before we saved the result
      const ck = `crash-${run}`;
      const base6 = await stripeCount(9106);
      const crashed = await post('/payments/charge-stripe?crash=true', { userId: 9106, amount: 300 }, ck, 10000);
      const soon = await post('/payments/charge-stripe', { userId: 9106, amount: 300 }, ck, 10000);
      await sleep(3500);
      const late = await post('/payments/charge-stripe', { userId: 9106, amount: 300 }, ck, 10000);
      const realCrash = (await stripeCount(9106)) - base6;
      const d = crashed.code === 500 && soon.code === 409 && late.code === 201 && realCrash === 1;
      res.notes.push(`${d ? '✓' : '✗'} crash after Stripe → HTTP ${crashed.code}; retry at once → ${soon.code} (want 409); after the lease expires → ${late.code} (want 201); Stripe took money ${realCrash} time(s) (want 1)`);
      if (late.code === 409) res.notes.push('  key stuck in "processing" forever: a retry must be able to take over once locked_until has passed');
      if (realCrash > 1) res.notes.push('  charged twice: pass the SAME downstream key to Stripe on the retry');
      if (!(a && b && c && d)) res.status = 'FAIL';
    }
    results.push(res);
  }

  await cleanup();
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO', SKIP: '⏭  SKIP' };
  console.log('\nL11 · Idempotency keys\n');
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS' && !r.optional).length;
  console.log(`\n${done}/3 steps passing (2, 3, 4).${done === 3 ? ' L11 practice done 🎉' : ''}  Step 5 is optional.\n`);
  await ds.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
