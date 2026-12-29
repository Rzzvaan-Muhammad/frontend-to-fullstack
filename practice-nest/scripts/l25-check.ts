/**
 * L25: check request ids, structured logs, metrics and the slow-query log.
 *
 *   npm run start:dev    (terminal 1)
 *   npm run l25:check    (terminal 2, after every change)
 */
import 'dotenv/config';
import { readFileSync } from 'fs';
import { join } from 'path';
const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };
const run = Date.now().toString(36).slice(-5);
const src = (f: string) => readFileSync(join(__dirname, '..', 'src', 'obs', f), 'utf8');

async function call(path: string, headers: Record<string, string> = {}) {
  try {
    const res = await fetch(BASE + path, { headers, signal: AbortSignal.timeout(20000) });
    const raw = await res.text();
    let body: any = raw;
    try { body = JSON.parse(raw); } catch {}
    return { code: res.status as number | 'ERR', body, raw, rid: res.headers.get('x-request-id') };
  } catch (e) {
    return { code: 'ERR' as const, body: String(e), raw: String(e), rid: null };
  }
}
const logsFor = async (id: string) => ((await call(`/obs/logs?requestId=${encodeURIComponent(id)}&last=200`)).body as any[]) ?? [];

/** parse Prometheus text into { 'name{labels}': value } */
function parseMetrics(text: string) {
  const m = new Map<string, number>();
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const i = line.lastIndexOf(' ');
    m.set(line.slice(0, i), Number(line.slice(i + 1)));
  }
  return m;
}

async function main() {
  try { await fetch(BASE + '/health'); } catch {
    console.error(`Can't reach ${BASE}. Start the app first: npm run start:dev`);
    process.exit(1);
  }
  const results: Result[] = [];
  const line = (res: Result, good: boolean, text: string, hint?: string) => { res.notes.push(`${good ? '✓' : '✗'} ${text}`); if (!good) { res.status = 'FAIL'; if (hint) res.notes.push(`  ${hint}`); } };

  // ---- 1 demo -------------------------------------------------------------------------------------
  {
    await Promise.all([3, 7, 11, 19].map((id) => call(`/obs-buggy/report/${id}`)));
    const lines = (await call('/obs/logs?legacy=1&last=8')).body as string[];
    results.push({ name: '1 buggy  GET /obs-buggy/report/:id ×4 at the same time (free-text logs)', status: 'DEMO', notes: [
      'the last log lines, as they came out:',
      ...lines.map((l) => `   │ ${l}`),
      'which "report done" belongs to which customer? Which request was slow? Which one failed? No way to tell.',
    ] });
  }

  // ---- 2 request id + access log ------------------------------------------------------------------
  {
    const res: Result = { name: '2        request id + one JSON access-log line per request', status: 'PASS', notes: [] };
    if (/TODO L25 step 2/.test(src('request-id.middleware.ts'))) res.status = 'TODO';
    else {
      const id = `l25-${run}-a`;
      const a = await call('/obs/customers/1', { 'X-Request-Id': id });
      line(res, a.rid === id, `sent X-Request-Id: ${id} → response header: ${a.rid}`, 'reuse a safe incoming id and set it on the response');
      const [b1, b2] = await Promise.all([call('/obs/customers/2'), call('/obs/customers/2')]);
      line(res, !!b1.rid && !!b2.rid && b1.rid !== b2.rid, `no header → generated ids: ${b1.rid?.slice(0, 13)}… and ${b2.rid?.slice(0, 13)}… (want two different ones)`, 'randomUUID() when the client sends none');
      const evil = 'x'.repeat(100) + '<script>';
      const c = await call('/obs/customers/3', { 'X-Request-Id': evil });
      line(res, !!c.rid && c.rid !== evil && c.rid.length <= 64, `a 108-character id with <script> → replaced (${c.rid?.slice(0, 13)}…)`, 'only accept /^[A-Za-z0-9_-]{1,64}$/');

      const mine = await logsFor(id);
      const access = mine.filter((l) => l.msg === 'request');
      const al = access[0] ?? {};
      line(res, access.length === 1, `log lines with requestId ${id}: ${mine.length}, access lines ("request"): ${access.length} (want exactly 1)`, 'log once, in res.on("finish"), with requestId passed explicitly');
      if (access.length) {
        line(res, al.method === 'GET' && al.status === 200 && al.path === '/obs/customers/1' && typeof al.durationMs === 'number',
          `access line: method ${al.method}, path ${al.path}, status ${al.status}, durationMs ${typeof al.durationMs === 'number' ? al.durationMs.toFixed(1) : al.durationMs}`,
          'fields: method, path (req.originalUrl), route, status (res.statusCode), durationMs (a number)');
        line(res, al.route === '/obs/customers/:id', `route: ${al.route} (want the pattern /obs/customers/:id)`, 'req.route?.path inside the finish handler');
      }

      // 20 overlapping requests: each "customer loaded" line must carry ITS request's id
      const ids = Array.from({ length: 20 }, (_, i) => i + 100);
      await Promise.all(ids.map((cid) => call(`/obs/customers/${cid}`, { 'X-Request-Id': `l25-${run}-c${cid}` })));
      let right = 0;
      for (const cid of ids) {
        const ls = await logsFor(`l25-${run}-c${cid}`);
        if (ls.some((l) => l.msg === 'customer loaded' && l.customerId === cid)) right++;
      }
      line(res, right === 20, `20 overlapping requests: ${right}/20 handler log lines carry their own request's id`, 'run next() inside obsContext.run({ requestId: id }, …) so the handler\'s log() sees it');

      const boomId = `l25-${run}-boom`;
      const boom = await call('/obs/boom', { 'X-Request-Id': boomId });
      const bl = (await logsFor(boomId)).find((l) => l.msg === 'request');
      line(res, boom.code === 500 && bl?.status === 500 && bl?.level === 'error', `GET /obs/boom → HTTP ${boom.code}, access line: status ${bl?.status}, level ${bl?.level} (want 500, error)`, "level 'error' when status >= 500");
    }
    results.push(res);
  }

  // ---- 3 metrics ----------------------------------------------------------------------------------
  {
    const res: Result = { name: '3        GET /metrics (Prometheus counters + latency histogram)', status: 'PASS', notes: [] };
    const before = await call('/metrics');
    if (before.code === 501) res.status = 'TODO';
    else if (before.code !== 200) line(res, false, `GET /metrics → HTTP ${before.code}: ${before.raw.slice(0, 150)}`);
    else {
      const m0 = parseMetrics(before.raw);
      for (const id of [1, 2, 3, 4, 5]) await call(`/obs/customers/${id}`);
      await call('/obs/slow-report');
      const after = await call('/metrics');
      const m1 = parseMetrics(after.raw);
      const d = (k: string) => (m1.get(k) ?? 0) - (m0.get(k) ?? 0);
      const L = 'method="GET",route="/obs/customers/:id"';
      const cnt = d(`http_requests_total{${L},status="200"}`);
      line(res, cnt === 5, `5 requests to /obs/customers/1…5 → http_requests_total{${L},status="200"} went up by ${cnt}`, 'one counter per method + route pattern + status');
      const raw = [...m1.keys()].filter((k) => /route="\/obs\/customers\/\d/.test(k));
      line(res, raw.length === 0, `series labelled with a raw path (/obs/customers/7): ${raw.length} (want 0: high cardinality)`, 'label with req.route.path, not req.url');
      const inf = d(`http_request_duration_seconds_bucket{${L},le="+Inf"}`), count = d(`http_request_duration_seconds_count{${L}}`), sum = d(`http_request_duration_seconds_sum{${L}}`);
      line(res, inf === 5 && count === 5 && sum > 0 && sum < 2, `histogram: +Inf ${inf}, _count ${count}, _sum ${sum.toFixed(3)} s (want 5, 5, a small positive number of seconds)`, 'durations in SECONDS; +Inf = count');
      const les = ['0.005', '0.01', '0.025', '0.05', '0.1', '0.25', '0.5', '1', '2.5', '+Inf'];
      const vals = les.map((le) => m1.get(`http_request_duration_seconds_bucket{${L},le="${le}"}`) ?? NaN);
      const cumulative = vals.every((v, i) => !isNaN(v) && (i === 0 || v >= vals[i - 1]));
      line(res, cumulative, `buckets ${vals.join(', ')} are cumulative (never go down)`, 'le="0.1" counts everything ≤ 0.1 s, including the faster ones');
      const S = 'method="GET",route="/obs/slow-report"';
      const s25 = d(`http_request_duration_seconds_bucket{${S},le="0.25"}`), s05 = d(`http_request_duration_seconds_bucket{${S},le="0.5"}`);
      line(res, s25 === 0 && s05 === 1, `one /obs/slow-report (~0.26 s) → bucket le="0.25" +${s25}, le="0.5" +${s05} (want +0, +1)`, 'put each duration in every bucket with le >= seconds');
      line(res, /# TYPE http_requests_total counter/.test(after.raw) && /# TYPE http_request_duration_seconds histogram/.test(after.raw), '# TYPE lines for the counter and the histogram');
    }
    results.push(res);
  }

  // ---- 4 slow query log ---------------------------------------------------------------------------
  {
    const res: Result = { name: '4        slow-query log (structured, tied to the request, no parameters)', status: 'PASS', notes: [] };
    if (/TODO L25 step 4/.test(src('slow-query.ts'))) res.status = 'TODO';
    else if (/TODO L25 step 2/.test(src('request-id.middleware.ts'))) { res.status = 'TODO'; res.notes.push('needs step 2 first (the request id)'); }
    else {
      const id = `l25-${run}-slow`;
      await call('/obs/slow-report', { 'X-Request-Id': id });
      const ls = await logsFor(id);
      const sl = ls.find((l) => l.msg === 'slow query');
      line(res, !!sl, `slow query lines for request ${id}: ${ls.filter((l) => l.msg === 'slow query').length} (want 1)`, "log('warn', 'slow query', …) in onSlowQuery: the request id comes from obsContext");
      if (sl) {
        line(res, sl.level === 'warn' && typeof sl.durationMs === 'number' && sl.durationMs >= 200, `level ${sl.level}, durationMs ${sl.durationMs} (want warn, ≥ 200)`);
        line(res, typeof sl.sql === 'string' && /pg_sleep/.test(sl.sql), `sql: ${String(sl.sql).slice(0, 70)}…`);
        line(res, !JSON.stringify(sl).includes('secret-ali'), `parameter values in the line: ${JSON.stringify(sl).includes('secret-ali') ? 'yes, "secret-ali@example.com" leaked' : 'none'}`, 'never log params: PII and secrets');
      }
      const fid = `l25-${run}-fast`;
      await call('/obs/customers/1', { 'X-Request-Id': fid });
      const fast = (await logsFor(fid)).filter((l) => l.msg === 'slow query').length;
      line(res, fast === 0, `a fast request → slow query lines: ${fast} (want 0)`);
    }
    results.push(res);
  }

  console.log('\nL25 · Observability\n');
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/3 steps passing (2, 3, 4).${done === 3 ? ' L25 practice done 🎉 That was the last lesson.' : ''}\n`);
}

main().catch((e) => { console.error(e); process.exit(1); });
