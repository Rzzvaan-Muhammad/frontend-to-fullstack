/**
 * L10: check MVCC / transaction hygiene against the real database.
 *
 *   npm run start:dev    (terminal 1)
 *   npm run l10:check    (terminal 2, after every change)
 *
 * Uses wallet 9401 for updates, and removes it at the end. Any leaked report sessions
 * it creates are terminated at the end, so your app recovers.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
const W = 9401;
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };

async function get(path: string, timeoutMs = 4000): Promise<{ code: number | 'TIMEOUT'; body: any; ms: number }> {
  const t0 = Date.now();
  try {
    const res = await fetch(BASE + path, { signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    let body: any = text;
    try {
      body = JSON.parse(text);
    } catch {}
    return { code: res.status, body, ms: Date.now() - t0 };
  } catch {
    return { code: 'TIMEOUT', body: null, ms: Date.now() - t0 };
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const ds = new DataSource({ ...dataSourceOptions, logging: false, extra: { ...(dataSourceOptions as any).extra, max: 2 } });
  await ds.initialize();
  try {
    await fetch(BASE + '/health');
  } catch {
    console.error(`Can't reach ${BASE}. Start the app first: npm run start:dev`);
    process.exit(1);
  }
  const leaked = async () =>
    Number(
      (
        await ds.query(
          `SELECT count(*) AS n FROM pg_stat_activity
            WHERE datname = current_database() AND state = 'idle in transaction' AND query LIKE '%l10-report%'`,
        )
      )[0].n,
    );
  const killLeaked = () =>
    ds.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE datname = current_database() AND state = 'idle in transaction' AND query LIKE '%l10-report%'`,
    );
  /** make 1,000 dead versions of wallet 9401, VACUUM, and report how many dead are left */
  const deadAfterVacuum = async () => {
    await ds.query(`DO $$ BEGIN FOR i IN 1..1000 LOOP UPDATE wallets SET balance = balance + 1 WHERE id = ${W}; END LOOP; END $$`);
    await ds.query(`VACUUM wallets`);
    await sleep(800);
    return Number((await ds.query(`SELECT n_dead_tup AS d FROM pg_stat_user_tables WHERE relname = 'wallets'`))[0].d);
  };
  const timeoutSetting = async () =>
    String((await ds.query(`SELECT current_setting('idle_in_transaction_session_timeout') AS t`))[0].t);
  const toMs = (t: string) => {
    const m = /^(\d+)(ms|s|min)?$/.exec(t);
    if (!m) return 0;
    const n = Number(m[1]);
    return m[2] === 's' ? n * 1000 : m[2] === 'min' ? n * 60000 : n;
  };

  await killLeaked();
  await ds.query(`DELETE FROM wallets WHERE id = $1`, [W]);
  await ds.query(`INSERT INTO wallets (id, balance) VALUES ($1, 1000)`, [W]);
  const results: Result[] = [];

  // ---- 1 row versions (demo) ----------------------------------------------------------
  {
    const a = await get(`/mvcc/row-versions/${W}`);
    await ds.query(`UPDATE wallets SET balance = 900 WHERE id = $1`, [W]);
    const b = await get(`/mvcc/row-versions/${W}`);
    results.push({
      name: '1 ready  GET /mvcc/row-versions/:id',
      status: 'DEMO',
      notes: [
        `before UPDATE: ctid ${a.body?.ctid}  xmin ${a.body?.xmin}  balance ${a.body?.balance}`,
        `after  UPDATE: ctid ${b.body?.ctid}  xmin ${b.body?.xmin}  balance ${b.body?.balance}   ← a NEW version in a new place`,
      ],
    });
  }

  // ---- 2 the leak (demo) ------------------------------------------------------------------
  {
    const notes: string[] = [];
    for (let i = 0; i < 3; i++) await get('/mvcc/reports/leaky');
    notes.push(`3 calls → ${await leaked()} session(s) "idle in transaction", each holding a snapshot`);
    notes.push(`1,000 updates + VACUUM → ${await deadAfterVacuum()} dead version(s) NOT removable (bloat)`);
    for (let i = 0; i < 7; i++) await get('/mvcc/reports/leaky', 1500);
    const stuck = await get(`/mvcc/row-versions/${W}`, 3000);
    notes.push(
      stuck.code === 'TIMEOUT'
        ? `10 leaks = the whole pool (size 10) → any other DB request now HANGS (waited ${(stuck.ms / 1000).toFixed(1)} s, no answer)`
        : `after 10 leaks another request answered HTTP ${stuck.code} in ${stuck.ms} ms (timeout already killing the leaks?)`,
    );
    await killLeaked();
    await sleep(500);
    results.push({ name: '2 buggy  GET /mvcc/reports/leaky (early return)', status: 'DEMO', notes });
  }

  // ---- 3 the safe report ----------------------------------------------------------------------
  {
    const res: Result = { name: '3        GET /mvcc/reports/safe (always end + release)', status: 'PASS', notes: [] };
    const probe = await get('/mvcc/reports/safe');
    if (probe.code === 501) res.status = 'TODO';
    else {
      const codes: (number | string)[] = [probe.code];
      codes.push((await get('/mvcc/reports/safe?details=true')).code);
      // end on the early-return path: if that path doesn't COMMIT/ROLLBACK, its connection goes back
      // to the pool still inside the transaction (release() does NOT end a transaction)
      for (let i = 0; i < 11; i++) codes.push((await get('/mvcc/reports/safe')).code);
      await sleep(300);
      const ok = codes.every((c) => c === 200);
      res.notes.push(`${ok ? '✓' : '✗'} 13 calls in a row (pool size is 10) → ${ok ? 'all 200' : 'HTTP ' + codes.join(', ')}`);
      const same = typeof probe.body?.total === 'number' && typeof probe.body?.wallets === 'number';
      res.notes.push(`${same ? '✓' : '✗'} result shape { wallets, total } as numbers`);
      const left = await leaked();
      res.notes.push(`${left === 0 ? '✓' : '✗'} sessions left "idle in transaction": ${left}`);
      if (left) res.notes.push('  a path returns without COMMIT/ROLLBACK: release() alone gives the connection back STILL in the transaction');
      const dead = await deadAfterVacuum();
      res.notes.push(`${dead < 50 ? '✓' : '✗'} 1,000 updates + VACUUM → ${dead} dead left (want about 0)`);
      if (!ok || !same || left !== 0 || dead >= 50) res.status = 'FAIL';
      await killLeaked();
    }
    results.push(res);
  }

  // ---- 4 the safety net: idle_in_transaction_session_timeout ----------------------------------------------
  {
    const res: Result = { name: '4        idle_in_transaction_session_timeout (data-source)', status: 'PASS', notes: [] };
    const t = await timeoutSetting();
    const ms = toMs(t);
    if (ms === 0) {
      res.status = 'TODO';
      res.notes.push(`currently ${t} (off). Set it in src/data-source.ts → extra`);
    } else if (ms > 60000) {
      res.status = 'FAIL';
      res.notes.push(`currently ${t}: too long for a web app, use a few seconds (e.g. 5000)`);
    } else {
      await get('/mvcc/reports/leaky');
      const before = await leaked();
      await sleep(ms + 1500);
      const after = await leaked();
      const health = await get(`/mvcc/row-versions/${W}`, 3000);
      const ok = before >= 1 && after === 0 && health.code === 200;
      res.notes.push(`setting = ${t}`);
      res.notes.push(`${ok ? '✓' : '✗'} leak one session → ${before} idle in transaction → after ${((ms + 1500) / 1000).toFixed(1)} s: ${after}; app still answers: HTTP ${health.code}`);
      if (before === 0) res.notes.push('(no leak seen: is the app using the same data-source settings? restart it after editing)');
      if (!ok) res.status = 'FAIL';
    }
    results.push(res);
  }

  await killLeaked();
  await ds.query(`DELETE FROM wallets WHERE id = $1`, [W]);
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  console.log('\nL10 · MVCC and transaction hygiene\n');
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/2 steps passing.${done === 2 ? ' L10 practice done 🎉' : ''}\n`);
  await ds.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
