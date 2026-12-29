/**
 * L15: check the connection-pool bulkhead.
 *
 *   npm run start:dev    (terminal 1)
 *   npm run l15:check    (terminal 2, after every change)
 *
 * Read-only. Takes about 15 seconds: it really fills the pools.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(method: string, path: string) {
  const t0 = Date.now();
  try {
    const res = await fetch(BASE + path, { method, signal: AbortSignal.timeout(30000) });
    const text = await res.text();
    let body: any = text;
    try { body = JSON.parse(text); } catch {}
    return { code: res.status as number | 'ERR', body, ms: Date.now() - t0 };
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
  const results: Result[] = [];
  const busyReports = async () => Number((await ds.query(`SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND query LIKE '%pg_sleep(1)%' AND state = 'active' AND pid <> pg_backend_pid()`))[0].n);

  // run 30 reports at once, ping the main pool while they run, watch how many reports run at a time
  const storm = async (path: string) => {
    let maxBusy = 0, watching = true;
    const watcher = (async () => { while (watching) { maxBusy = Math.max(maxBusy, await busyReports()); await sleep(100); } })();
    const t0 = Date.now();
    const reports = Promise.all(Array.from({ length: 30 }, () => call('POST', path)));
    await sleep(300);
    const ping = await call('GET', '/pool/ping');
    const rs = await reports;
    watching = false;
    await watcher;
    return { rs, ping, maxBusy, total: Date.now() - t0 };
  };

  // ---- 2 demo ----------------------------------------------------------------------------------
  {
    const s = await storm('/pool/report-buggy');
    results.push({ name: '2 buggy  POST /pool/report-buggy (1 s reports on the MAIN pool of 10)', status: 'DEMO', notes: [
      `30 reports at once → all done after ${s.total} ms, up to ${s.maxBusy} running at a time`,
      `a 1 ms GET /pool/ping sent meanwhile waited ${s.ping.ms} ms: no free connection in the main pool`,
    ] });
  }

  // ---- 3 + 4 -----------------------------------------------------------------------------------
  {
    const res: Result = { name: '3+4      POST /pool/report (own pool of 3, 503 when busy)', status: 'PASS', notes: [] };
    const probe = await call('POST', '/pool/report');
    if (probe.code === 501 || (probe.code === 500 && /TODO L15/.test(JSON.stringify(probe.body)))) {
      res.status = 'TODO';
      if (probe.code === 500) res.notes.push('step 3 (reports-pool.ts) is still the TODO');
    } else {
      const s = await storm('/pool/report');
      const ok = s.rs.filter((r) => r.code === 200 || r.code === 201);
      const busy = s.rs.filter((r) => r.code === 503);
      const other = s.rs.filter((r) => ![200, 201, 503].includes(r.code as number));
      const a = s.maxBusy <= 3 && s.maxBusy >= 1;
      res.notes.push(`${a ? '✓' : '✗'} reports running at the same time: up to ${s.maxBusy} (want ≤ 3)`);
      if (s.maxBusy > 3) res.notes.push('  reports still run on the main pool, or the reports pool has max > 3');
      const b = s.ping.ms < 200 && s.ping.code === 200;
      res.notes.push(`${b ? '✓' : '✗'} GET /pool/ping during the storm waited ${s.ping.ms} ms (want < 200)`);
      const c = ok.length >= 3 && busy.length >= 1 && other.length === 0;
      res.notes.push(`${c ? '✓' : '✗'} answers: ${ok.length} × 200, ${busy.length} × 503, ${other.length} other${other.length ? ' (' + [...new Set(other.map((o) => o.code))].join(', ') + ')' : ''}`);
      if (other.some((o) => o.code === 500)) res.notes.push('  500s: turn only the "timeout exceeded when trying to connect" error into ServiceUnavailableException');
      const slow503 = busy.length ? Math.max(...busy.map((r) => r.ms)) : 0;
      const d = !busy.length || slow503 < 2500;
      res.notes.push(`${d ? '✓' : '✗'} the slowest 503 came after ${slow503} ms (want < 2500: fail fast, don't hang)`);
      const shape = ok.length > 0 && typeof ok[0].body?.customers === 'number';
      res.notes.push(`${shape ? '✓' : '✗'} a 200 returns { customers }: ${JSON.stringify(ok[0]?.body)}`);
      const [{ n }] = await ds.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name = 'practice-reports'`);
      const e = n >= 1 && n <= 3;
      res.notes.push(`${e ? '✓' : '✗'} connections named practice-reports: ${n} (want 1–3: the pool is reused, not created per request)`);
      if (n > 3) res.notes.push('  a new pool per request? keep ONE pool (store the Promise) and reuse it');
      if (!(a && b && c && d && shape && e)) res.status = 'FAIL';
    }
    results.push(res);
  }

  console.log('\nL15 · Connection pooling\n');
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/1 step passing (3+4).${done === 1 ? ' L15 practice done 🎉' : ''}\n`);
  await ds.destroy();
}

main().catch((e) => { console.error(e); process.exit(1); });
