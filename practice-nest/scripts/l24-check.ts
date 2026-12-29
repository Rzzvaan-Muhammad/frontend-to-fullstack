/**
 * L24: check read-your-writes on a real read replica.
 *
 *   docker compose up -d replica   (once; see docs/lessons/L24-read-replicas.md)
 *   npm run migration:run          (once: the given CreateReplicaProfiles migration)
 *   npm run start:dev              (terminal 1)
 *   npm run l24:check              (terminal 2, after every change)
 */
import 'dotenv/config';
const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const run = Date.now().toString(36).slice(-4);

async function call(method: string, path: string, body?: unknown, user?: string) {
  const t0 = Date.now();
  try {
    const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(user ? { 'X-User': user } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    const raw = await res.text();
    let b: any = raw;
    try { b = JSON.parse(raw); } catch {}
    return { code: res.status as number | 'ERR', body: b, from: res.headers.get('x-read-from'), ms: Date.now() - t0 };
  } catch (e) {
    return { code: 'ERR' as const, body: String(e), from: null, ms: Date.now() - t0 };
  }
}

async function main() {
  try { await fetch(BASE + '/health'); } catch {
    console.error(`Can't reach ${BASE}. Start the app first: npm run start:dev`);
    process.exit(1);
  }
  const lag = await call('GET', '/replica/lag');
  if (lag.code !== 200) {
    console.error(`The replica isn't reachable (HTTP ${lag.code}): ${JSON.stringify(lag.body?.message ?? lag.body).slice(0, 200)}`);
    console.error('Start it:  docker compose up -d replica   then wait ~10 s and run this again.');
    process.exit(1);
  }
  const results: Result[] = [];
  const line = (res: Result, good: boolean, text: string, hint?: string) => { res.notes.push(`${good ? '✓' : '✗'} ${text}`); if (!good) { res.status = 'FAIL'; if (hint) res.notes.push(`  ${hint}`); } };

  // ---- 1 demo -------------------------------------------------------------------------------------
  {
    const name = `Ali ${run}-a`;
    await call('PUT', '/replica-buggy/profiles/1', { name });
    const t0 = Date.now();
    const right = await call('GET', '/replica-buggy/profiles/1');
    let seenAfter = -1;
    for (let i = 0; i < 40; i++) { const r = await call('GET', '/replica-buggy/profiles/1'); if (r.body?.name === name) { seenAfter = Date.now() - t0; break; } await sleep(100); }
    results.push({ name: '1 buggy  PUT then GET /replica-buggy/profiles/1 (every read on the replica)', status: 'DEMO', notes: [
      `the user saves "${name}" and the page reloads at once → shows "${right.body?.name}" (from ${right.from})`,
      `the replica showed the new name after ${seenAfter} ms: replication lag (here a deliberate 2 s apply delay)`,
      `isReplica: ${lag.body?.isReplica}; the replica is ${lag.body?.bytesBehind} bytes of WAL behind the primary right now`,
    ] });
  }

  // ---- 2 + 3 --------------------------------------------------------------------------------------
  const res: Result = { name: '2+3      PUT / GET /replica/profiles/:id (read-your-writes with LSNs)', status: 'PASS', notes: [] };
  const name = `Ali ${run}-b`;
  const w = await call('PUT', '/replica/profiles/1', { name }, 'ali');
  if (w.code === 501) res.status = 'TODO';
  else {
    line(res, (w.code === 200 || w.code === 201) && /^[0-9A-F]+\/[0-9A-F]+$/i.test(w.body?.lsn ?? ''), `ali saves "${name}" → HTTP ${w.code}, LSN to wait for: ${w.body?.lsn}`, "return { ok: true, lsn } with SELECT pg_current_wal_lsn()::text");
    const mine = await call('GET', '/replica/profiles/1', undefined, 'ali');
    if (mine.code === 501) { res.status = 'TODO'; res.notes = []; }
    else {
      line(res, mine.body?.name === name, `ali reloads at once → "${mine.body?.name}" from ${mine.from} (want the new name)`, 'the replica hasn\'t replayed that LSN yet: read the primary until it has');
      line(res, mine.from === 'primary', `…and it came from the primary (X-Read-From: ${mine.from})`);
      const other = await call('GET', '/replica/profiles/2', undefined, 'sara');
      line(res, other.from === 'replica', `sara, who wrote nothing, reads a profile → from ${other.from} (want replica: most reads should go there)`, 'only users with a recent write need the primary');
      await sleep(2600);
      const later = await call('GET', '/replica/profiles/1', undefined, 'ali');
      line(res, later.from === 'replica' && later.body?.name === name, `2.6 s later ali reads again → "${later.body?.name}" from ${later.from} (want replica: it has caught up)`, 'compare pg_last_wal_replay_lsn() >= the saved LSN on the replica');
      const nf = await call('PUT', '/replica/profiles/999999', { name: 'x' }, 'ali');
      line(res, nf.code === 404, `update a missing profile → HTTP ${nf.code} (want 404)`);
    }
  }
  results.push(res);

  console.log('\nL24 · Read replicas and replication lag\n');
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/1 step passing (2+3).${done === 1 ? ' L24 practice done 🎉' : ''}\n`);
}

main().catch((e) => { console.error(e); process.exit(1); });
