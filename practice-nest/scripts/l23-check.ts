/**
 * L23: check that the auth tests run against the real database and leave nothing behind.
 *
 *   npm run l23:check      (no app needed: it runs the tests itself, twice)
 *
 * Needs your L19 AuthService: the tests test YOUR code. If L19 isn't finished, the tests will say what fails.
 */
import 'reflect-metadata';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };
const root = path.join(__dirname, '..');
const runTests = (file: string) => {
  const r = spawnSync(process.execPath, ['--require', 'ts-node/register', '--test', file], { cwd: root, encoding: 'utf8', timeout: 120000 });
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  const num = (k: string) => Number((out.match(new RegExp(`^# ${k} (\\d+)`, 'm')) ?? [])[1] ?? 0);
  const failed = [...out.matchAll(/^not ok \d+ - (.+)$/gm)].map((m) => m[1]);
  const why = (out.match(/error: '([^']+)'/) ?? out.match(/(AssertionError[^\n]*)/) ?? [])[1];
  return { tests: num('tests'), pass: num('pass'), fail: num('fail'), todo: num('todo'), failed, why, out };
};

async function main() {
  const ds = new DataSource({ ...dataSourceOptions, logging: false, extra: { max: 1 } });
  await ds.initialize();
  const [{ ok }] = await ds.query(`SELECT to_regclass('public.auth_users') IS NOT NULL AS ok`);
  if (!ok) { console.error('Auth tables are missing (L19). Run: npm run migration:run'); process.exit(1); }
  const counts = async () => (await ds.query(`SELECT (SELECT count(*) FROM auth_users)::int AS users, (SELECT count(*) FROM auth_refresh_tokens)::int AS tokens`))[0];
  const results: Result[] = [];
  const line = (res: Result, good: boolean, text: string, hint?: string) => { res.notes.push(`${good ? '✓' : '✗'} ${text}`); if (!good) { res.status = 'FAIL'; if (hint) res.notes.push(`  ${hint}`); } };

  // ---- 1 demo -------------------------------------------------------------------------------------
  {
    await ds.query(`DELETE FROM auth_users WHERE email LIKE '%@l23.test'`);
    const a = runTests('test/l23-leaky.test.ts'), b = runTests('test/l23-leaky.test.ts');
    const [{ left }] = await ds.query(`SELECT count(*)::int AS left FROM auth_users WHERE email = 'leaky@l23.test'`);
    await ds.query(`DELETE FROM auth_users WHERE email LIKE '%@l23.test'`);
    results.push({ name: '1 buggy  test/l23-leaky.test.ts (writes rows, never cleans up)', status: 'DEMO', notes: [
      `run 1 → ${a.pass} passed, ${a.fail} failed; run 2 → ${b.pass} passed, ${b.fail} failed${b.why ? ` ("${b.why}")` : ''}`,
      `rows it left behind: ${left}: the second run fails only because the first run's data is still there`,
    ] });
  }

  // ---- 2 harness ----------------------------------------------------------------------------------
  const harness = fs.readFileSync(path.join(root, 'test', 'harness.ts'), 'utf8');
  const harnessTodo = /TODO L23 step 2: wrap fn/.test(harness);
  {
    const res: Result = { name: '2        test/harness.ts (BEGIN … ROLLBACK around each test)', status: 'PASS', notes: [] };
    if (harnessTodo) res.status = 'TODO';
    else {
      line(res, /BEGIN/i.test(harness) && /ROLLBACK/i.test(harness), 'sends BEGIN before and ROLLBACK after each test');
      line(res, /finally/.test(harness), 'the ROLLBACK is in a finally (it runs even when the test fails)', 'try { await fn(); } finally { await testDs.query(\'ROLLBACK\'); }');
      line(res, /initialize/.test(harness) && /destroy/.test(harness), 'opens the connection once and closes it after the file (before/after)');
    }
    results.push(res);
  }

  // ---- 3 the tests --------------------------------------------------------------------------------
  {
    const res: Result = { name: '3        test/auth.test.ts (your AuthService, real DB, rolled back)', status: 'PASS', notes: [] };
    const src = fs.readFileSync(path.join(root, 'test', 'auth.test.ts'), 'utf8');
    const written = (src.match(/^dbTest\(/gm) ?? []).length;
    if (written === 0) res.status = 'TODO';
    else {
      const before = await counts();
      const r1 = runTests('test/auth.test.ts');
      const r2 = runTests('test/auth.test.ts');
      const after = await counts();
      line(res, r1.pass >= 4 && r1.fail === 0 && r1.todo === 0, `run 1 → ${r1.pass} passed, ${r1.fail} failed, ${r1.todo} todo (want ≥ 4 passed, 0 failed, 0 todo)`);
      if (r1.failed.length) res.notes.push(`  failing: ${r1.failed.join(' | ')}${r1.why ? ` → "${r1.why}"` : ''}`);
      const tsErr = (r1.out.match(/error TS\d+: [^\n]+/) ?? [])[0];
      if (tsErr) res.notes.push(`  the test file doesn't compile: ${tsErr}`);
      if (/NotImplemented|TODO L19/.test(r1.out)) res.notes.push('  your L19 AuthService still has TODOs: the tests are right to fail. Finish L19 first');
      line(res, r2.pass === r1.pass && r2.fail === 0, `run 2 → ${r2.pass} passed, ${r2.fail} failed (want the same as run 1: no leftovers between runs)`, r2.pass < r1.pass ? 'run 2 did worse than run 1: a test depends on data from a previous run. Is every test inside dbTest?' : undefined);
      line(res, before.users === after.users && before.tokens === after.tokens, `database after 2 runs: users ${before.users} → ${after.users}, refresh tokens ${before.tokens} → ${after.tokens} (want unchanged)`, 'something committed: is the ROLLBACK reached, and does all the code use testDs?');
      const covers = ['scrypt', 'Conflict', 'Unauthorized', 'refresh'].filter((k) => src.includes(k));
      line(res, covers.length === 4, `covers hashing, duplicates, login and refresh reuse: ${covers.join(', ')}`);
    }
    results.push(res);
  }

  console.log('\nL23 · Testing against a real database\n');
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/2 steps passing (2, 3).${done === 2 ? ' L23 practice done 🎉' : ''}\n`);
  await ds.destroy();
}

main().catch((e) => { console.error(e); process.exit(1); });
