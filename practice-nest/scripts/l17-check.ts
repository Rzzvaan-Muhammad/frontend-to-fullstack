/**
 * L17: check that CPU work and independent awaits don't block the event loop.
 *
 *   npm run start:dev    (terminal 1)
 *   npm run l17:check    (terminal 2, after every change)
 */
import "dotenv/config";
const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(method: string, path: string, body?: unknown) {
  const t0 = Date.now();
  try {
    const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60000) });
    const text = await res.text();
    let b: any = text;
    try { b = JSON.parse(text); } catch {}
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
  const quiet = await call('GET', '/loop/ping');

  // 4 hashes at once, and a ping 50 ms later: how long does the ping wait?
  const storm = async (path: string) => {
    const t0 = Date.now();
    const hashes = Promise.all(Array.from({ length: 4 }, (_, i) => call('POST', path, { password: 'pw' + i })));
    await sleep(50);
    const ping = await call('GET', '/loop/ping');
    const rs = await hashes;
    return { ping, rs, total: Date.now() - t0 };
  };

  const one = await call('POST', '/loop/hash-sync', { password: 'pw0' });
  {
    const s = await storm('/loop/hash-sync');
    results.push({ name: '2 buggy  POST /loop/hash-sync (pbkdf2Sync on the event loop)', status: 'DEMO', notes: [
      `one hash takes ${one.body?.ms} ms of CPU; a ping with nothing else running: ${quiet.ms} ms`,
      `4 hashes at once → all done after ${s.total} ms; a ping sent 50 ms in waited ${s.ping.ms} ms`,
      `   the hashes ran one after another on the ONLY JavaScript thread (${s.total} ms ≈ 4 × one); the ping had to wait for the hash that was running`,
    ] });
  }
  {
    const res: Result = { name: '3        POST /loop/hash (async pbkdf2 on the thread pool)', status: 'PASS', notes: [] };
    const probe = await call('POST', '/loop/hash', { password: 'pw0' });
    if (probe.code === 501) res.status = 'TODO';
    else {
      const same = probe.body?.hash === one.body?.hash;
      res.notes.push(`${same ? '✓' : '✗'} same hash as hash-sync for the same password (${probe.body?.hash} vs ${one.body?.hash})`);
      const s = await storm('/loop/hash');
      const fast = s.ping.ms < Math.max(60, (one.body?.ms ?? 100) / 2);
      res.notes.push(`${fast ? '✓' : '✗'} a ping during 4 hashes waited ${s.ping.ms} ms (want < ${Math.max(60, Math.round((one.body?.ms ?? 100) / 2))})`);
      if (!fast) res.notes.push('  the loop is still blocked: is it still pbkdf2Sync (or another *Sync call)?');
      const ok = s.rs.every((r) => r.code === 200 || r.code === 201);
      res.notes.push(`· 4 hashes at once took ${s.total} ms (the thread pool has 4 threads by default; your CPU cores set the real limit)`);
      if (!(same && fast && ok)) res.status = 'FAIL';
    }
    results.push(res);
  }
  const buggy = await call('GET', '/loop/dashboard-buggy');
  results.push({ name: '4 buggy  GET /loop/dashboard-buggy (4 awaits in a row)', status: 'DEMO', notes: [
    `4 independent queries of 200 ms, awaited one by one → ${buggy.ms} ms`,
  ] });
  {
    const res: Result = { name: '5        GET /loop/dashboard (Promise.all)', status: 'PASS', notes: [] };
    const r = await call('GET', '/loop/dashboard');
    if (r.code === 501) res.status = 'TODO';
    else {
      const keys = ['pending', 'customers', 'revenueFirst1000', 'cancelled'];
      const same = keys.every((k) => r.body?.[k] === buggy.body?.[k]);
      res.notes.push(`${same ? '✓' : '✗'} same numbers as the buggy dashboard${same ? '' : `: ${JSON.stringify(r.body)}`}`);
      const fast = r.ms < 450;
      res.notes.push(`${fast ? '✓' : '✗'} ${r.ms} ms (want < 450: about one query's time, not four)`);
      if (!fast) res.notes.push('  the queries still wait for each other: start all 4, then await Promise.all once');
      if (!(same && fast)) res.status = 'FAIL';
    }
    results.push(res);
  }

  console.log('\nL17 · The event loop\n');
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/2 steps passing (3, 5).${done === 2 ? ' L17 practice done 🎉' : ''}\n`);
}

main().catch((e) => { console.error(e); process.exit(1); });
