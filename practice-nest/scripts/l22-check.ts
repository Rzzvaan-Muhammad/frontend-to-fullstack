/**
 * L22: check the outbox and the job worker.
 *
 *   npm run migration:run   (once: the given CreateJobs migration)
 *   npm run start:dev       (terminal 1)
 *   npm run l22:check       (terminal 2, after every change)
 *
 * Uses emails ending in @l22.test and deletes their users, jobs and mail log at the start and at the end.
 * Restart the app between runs: the fake mailer remembers which "flaky" addresses it already failed once.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const run = Date.now().toString(36);

async function post(path: string, body?: unknown) {
  const t0 = Date.now();
  try {
    const res = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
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
  const [{ ok }] = await ds.query(`SELECT to_regclass('public.jobs') IS NOT NULL AS ok`);
  if (!ok) { console.error('Table "jobs" is missing. Run: npm run migration:run'); process.exit(1); }
  const cleanup = async () => {
    await ds.query(`DELETE FROM jobs WHERE payload->>'email' LIKE '%@l22.test'`);
    await ds.query(`DELETE FROM jobs_users WHERE email LIKE '%@l22.test'`);
    await ds.query(`DELETE FROM l22_mail_log WHERE email LIKE '%@l22.test'`);
  };
  await cleanup();
  const results: Result[] = [];
  const line = (res: Result, good: boolean, text: string, hint?: string) => { res.notes.push(`${good ? '✓' : '✗'} ${text}`); if (!good) { res.status = 'FAIL'; if (hint) res.notes.push(`  ${hint}`); } };

  // ---- 1 demo ---------------------------------------------------------------------------------------
  {
    const a = await post('/jobs-buggy/signup', { email: `ali-${run}@l22.test` });
    const b = await post('/jobs-buggy/signup', { email: `flaky-b-${run}@l22.test` });
    const [{ n }] = await ds.query(`SELECT count(*)::int AS n FROM jobs_users WHERE email = $1`, [`flaky-b-${run}@l22.test`]);
    const [{ m }] = await ds.query(`SELECT count(*)::int AS m FROM l22_mail_log WHERE email = $1`, [`flaky-b-${run}@l22.test`]);
    results.push({ name: '1 buggy  POST /jobs-buggy/signup (email sent inside the request)', status: 'DEMO', notes: [
      `a normal signup → HTTP ${a.code} after ${a.ms} ms (the user waits for the mail provider)`,
      `a signup whose mail fails → HTTP ${b.code}, yet the user exists: ${n === 1}, emails sent: ${m}; and nothing will ever retry it`,
      `   the client sees an error, retries, and gets "email already registered"`,
    ] });
  }

  const probe = await post('/jobs/signup', { email: `probe-${run}@l22.test` });
  if (probe.code === 501) {
    results.push({ name: '2        POST /jobs/signup (user + job in one transaction)', status: 'TODO', notes: [] });
    results.push({ name: '3        POST /jobs/work-once (SKIP LOCKED, retries, crash recovery)', status: 'TODO', notes: [] });
  } else {
    // ---- 2 outbox -----------------------------------------------------------------------------------
    const r2: Result = { name: '2        POST /jobs/signup (user + job in one transaction)', status: 'PASS', notes: [] };
    const emails = Array.from({ length: 20 }, (_, i) => (i % 5 === 0 ? `flaky-${i}-${run}@l22.test` : `user-${i}-${run}@l22.test`));
    const rs = await Promise.all(emails.map((email) => post('/jobs/signup', { email })));
    const slow = Math.max(...rs.map((r) => r.ms));
    line(r2, rs.every((r) => r.code === 201 || r.code === 200), `20 signups (4 with flaky mail) → ${rs.filter((r) => r.code === 201 || r.code === 200).length} × 201`);
    line(r2, slow < 250, `slowest answer ${slow} ms (want < 250: no mail inside the request)`, 'the request must only insert rows; the email happens in the worker');
    const [{ users }] = await ds.query(`SELECT count(*)::int AS users FROM jobs_users WHERE email = ANY($1)`, [emails]);
    const [{ jobs }] = await ds.query(`SELECT count(*)::int AS jobs FROM jobs WHERE type = 'welcome_email' AND payload->>'email' = ANY($1)`, [emails]);
    line(r2, users === 20 && jobs === 20, `rows: ${users} users, ${jobs} welcome_email jobs (want 20 and 20)`);
    const dup = await post('/jobs/signup', { email: emails[1] });
    const [{ jobs2 }] = await ds.query(`SELECT count(*)::int AS jobs2 FROM jobs WHERE payload->>'email' = $1`, [emails[1]]);
    line(r2, dup.code === 409 && jobs2 === 1, `the same email again → HTTP ${dup.code}, jobs for it: ${jobs2} (want 409 and still 1: the job rolled back with the user)`, 'INSERT the user and the job on the same m inside ds.transaction');
    results.push(r2);

    // ---- 3 workers ----------------------------------------------------------------------------------
    const r3: Result = { name: '3        POST /jobs/work-once (SKIP LOCKED, retries, crash recovery)', status: 'PASS', notes: [] };
    // a job "stuck" in running from a crashed worker
    const stuckEmail = `stuck-${run}@l22.test`;
    await ds.query(`INSERT INTO jobs_users (email) VALUES ($1)`, [stuckEmail]);
    await ds.query(`INSERT INTO jobs (type, payload, status, attempts, locked_until) VALUES ('welcome_email', $1, 'running', 1, now() - interval '1 minute')`, [JSON.stringify({ email: stuckEmail })]);
    const all = [...emails, stuckEmail, `probe-${run}@l22.test`];
    const first = await post('/jobs/work-once');
    if (first.code === 501) r3.status = 'TODO';
    else {
      const t0 = Date.now();
      let rounds = 1;
      const worker = async () => {
        while (Date.now() - t0 < 20000) {
          const [{ left }] = await ds.query(`SELECT count(*)::int AS left FROM jobs WHERE payload->>'email' = ANY($1) AND status IN ('queued', 'running')`, [all]);
          if (left === 0) return;
          const r = await post('/jobs/work-once');
          rounds++;
          if (r.code !== 200 && r.code !== 201) { r3.notes.push(`  work-once answered HTTP ${r.code}: ${JSON.stringify(r.body).slice(0, 120)}`); return; }
          if (!r.body?.claimed) await sleep(100);
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      const took = Date.now() - t0;
      const sent: { email: string; n: number }[] = await ds.query(`SELECT email, count(*)::int AS n FROM l22_mail_log WHERE email = ANY($1) GROUP BY email`, [all]);
      const per = new Map(sent.map((s) => [s.email, s.n]));
      const missing = all.filter((e) => !per.get(e));
      const doubled = sent.filter((s) => s.n > 1);
      line(r3, missing.length === 0, `every user got the welcome email: ${all.length - missing.length}/${all.length}${missing.length ? ' (missing: ' + missing.slice(0, 3).join(', ') + ')' : ''} after ${rounds} rounds by 3 workers, ${took} ms`);
      line(r3, doubled.length === 0, `nobody got it twice: ${doubled.length} duplicates${doubled.length ? ' (' + doubled.slice(0, 2).map((d) => `${d.email} ×${d.n}`).join(', ') + ')' : ''}`, 'two workers claimed the same job: claim with UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED)');
      const flaky: { attempts: number; status: string }[] = await ds.query(`SELECT attempts, status FROM jobs WHERE payload->>'email' LIKE 'flaky-%' AND payload->>'email' = ANY($1)`, [all]);
      line(r3, flaky.length === 4 && flaky.every((f) => f.status === 'done' && f.attempts >= 2), `the 4 flaky emails failed once, then were retried: attempts ${flaky.map((f) => f.attempts).join(', ')}, status ${[...new Set(flaky.map((f) => f.status))].join('/')}`, 'on failure: back to queued with a later run_at (and attempts counted)');
      const [stuck] = await ds.query(`SELECT status FROM jobs WHERE payload->>'email' = $1`, [stuckEmail]);
      line(r3, stuck?.status === 'done', `a job left "running" by a crashed worker was taken over: ${stuck?.status}`, "also claim rows with status = 'running' AND locked_until < now()");
      const [{ dead }] = await ds.query(`SELECT count(*)::int AS dead FROM jobs WHERE payload->>'email' = ANY($1) AND status = 'dead'`, [all]);
      line(r3, dead === 0, `dead jobs: ${dead} (want 0)`);
    }
    results.push(r3);
  }

  await cleanup();
  console.log('\nL22 · Background jobs and the outbox\n');
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/2 steps passing (2, 3).${done === 2 ? ' L22 practice done 🎉' : ''}\n`);
  await ds.destroy();
}

main().catch((e) => { console.error(e); process.exit(1); });
