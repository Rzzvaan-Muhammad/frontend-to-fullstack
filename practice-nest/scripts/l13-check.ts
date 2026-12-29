/**
 * L13: check save() vs update() against the real database.
 *
 *   npm run migration:run   (once: the given CreateAccounts migration)
 *   npm run start:dev       (terminal 1)
 *   npm run l13:check       (terminal 2, after every change)
 *
 * Uses its own rows (branch 'l13-check') and deletes them at the start and at the end.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
const BRANCH = 'l13-check';
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };
type Got = { code: number | 'ERR'; body: any; queries: number; ms: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function call(method: string, path: string, body?: unknown): Promise<Got> {
  try {
    const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    const text = await res.text();
    let parsed: any = text;
    try { parsed = JSON.parse(text); } catch {}
    return { code: res.status, body: parsed, queries: Number(res.headers.get('x-query-count') ?? NaN), ms: Number(res.headers.get('x-time-ms') ?? NaN) };
  } catch (e) {
    return { code: 'ERR', body: String(e), queries: NaN, ms: NaN };
  }
}

async function main() {
  const ds = new DataSource({ ...dataSourceOptions, logging: false, extra: { ...(dataSourceOptions as any).extra, max: 2 } });
  await ds.initialize();
  try { await fetch(BASE + '/health'); } catch {
    console.error(`Can't reach ${BASE}. Start the app first: npm run start:dev`);
    process.exit(1);
  }
  const [{ ok }] = await ds.query(`SELECT to_regclass('public.accounts') IS NOT NULL AS ok`);
  if (!ok) {
    console.error('Table "accounts" is missing. Run the given migration first: npm run migration:run');
    process.exit(1);
  }
  const cleanup = () => ds.query(`DELETE FROM accounts WHERE branch = $1`, [BRANCH]);
  await cleanup();
  const one = async (name: string, balance: number) => (await ds.query(`INSERT INTO accounts (owner_name, branch, balance) VALUES ($1, $2, $3) RETURNING id`, [name, BRANCH, balance]))[0].id as number;
  const row = async (id: number) => (await ds.query(`SELECT owner_name, balance::int AS balance FROM accounts WHERE id = $1`, [id]))[0];
  const results: Result[] = [];

  // ---- 1 identity map (demo) -----------------------------------------------------------------
  {
    const id = await one('Ali', 1000);
    const r = await call('GET', `/uow/accounts/${id}/identity`);
    results.push({ name: '1 demo   GET /uow/accounts/:id/identity', status: 'DEMO', notes: [
      `two findOneBy() of the same row → sameObject: ${r.body?.sameObject}, b sees a's change: ${r.body?.bSeesTheChange}`,
      `TypeORM has no identity map: every find() builds a new object (SQLAlchemy's Session would hand back the same one)`,
    ] });
  }

  // ---- 2 the stale save (demo) ---------------------------------------------------------------
  const renameRace = async (path: string) => {
    const id = await one('Sara', 1000);
    const renaming = call('POST', `/uow/accounts/${id}/${path}`, { ownerName: 'Sara Khan' });
    await sleep(100); // the rename is now in its 300 ms of slow work
    const dep = await call('POST', `/uow/accounts/${id}/deposit`, { amount: 500 });
    const r = await renaming;
    return { id, r, dep, after: await row(id) };
  };
  {
    const { r, dep, after } = await renameRace('rename-buggy');
    results.push({ name: '2 buggy  POST /uow/accounts/:id/rename-buggy (find → slow work → save)', status: 'DEMO', notes: [
      `deposit of 500 landed during the rename → HTTP ${dep.code}, balance then ${dep.body?.balance}`,
      `rename finished → ${r.queries} statements; final row: name "${after.owner_name}", balance ${after.balance} (want 1500)`,
      after.balance === 1000 ? `the deposit is GONE: save() re-read the row, saw balance 1500 ≠ the object's 1000, and wrote 1000 back` : `(the race window was missed this time: run again)`,
    ] });
  }

  // ---- 3 rename --------------------------------------------------------------------------------
  {
    const res: Result = { name: '3        POST /uow/accounts/:id/rename (update only owner_name)', status: 'PASS', notes: [] };
    const probe = await call('POST', `/uow/accounts/999999999/rename`, { ownerName: 'x' });
    if (probe.code === 501) res.status = 'TODO';
    else {
      const { r, dep, after } = await renameRace('rename');
      const kept = after.balance === 1500 && after.owner_name === 'Sara Khan';
      res.notes.push(`${kept ? '✓' : '✗'} rename during a deposit of 500 → name "${after.owner_name}", balance ${after.balance} (want "Sara Khan", 1500)`);
      if (after.balance === 1000) res.notes.push('  the deposit was overwritten: something still writes balance. Write ONLY owner_name with update()');
      if (dep.code !== 201 && dep.code !== 200) res.notes.push(`  (the deposit itself answered HTTP ${dep.code})`);
      const fewQ = r.queries <= 3;
      res.notes.push(`${fewQ ? '✓' : '✗'} ${r.queries} statements (want ≤ 3: check, write, read back)`);
      const shape = r.body?.ownerName === 'Sara Khan' && r.body?.balance === 1500;
      res.notes.push(`${shape ? '✓' : '✗'} it returns the row as it is now: ${JSON.stringify(r.body)}`);
      const nf = probe.code === 404;
      res.notes.push(`${nf ? '✓' : '✗'} a missing id → HTTP ${probe.code} (want 404)`);
      if (!(kept && fewQ && shape && nf)) res.status = 'FAIL';
    }
    results.push(res);
  }

  // ---- 4 + 5 interest ------------------------------------------------------------------------
  const seedBranch = async () => {
    await ds.query(`DELETE FROM accounts WHERE branch = $1`, [BRANCH]);
    await ds.query(`INSERT INTO accounts (owner_name, branch, balance) SELECT 'acc' || g, $1, (g * 137) % 100000 FROM generate_series(1, 1000) g`, [BRANCH]);
  };
  const expected = async () => (await ds.query(`SELECT count(*)::int AS n, sum(b + b / 100)::bigint AS total FROM (SELECT (g * 137) % 100000 AS b FROM generate_series(1, 1000) g) x`))[0];
  const actual = async () => (await ds.query(`SELECT count(*)::int AS n, sum(balance)::bigint AS total FROM accounts WHERE branch = $1`, [BRANCH]))[0];
  {
    await seedBranch();
    const r = await call('POST', `/uow/interest-buggy?branch=${BRANCH}`);
    const want = await expected(), got = await actual();
    results.push({ name: '4 buggy  POST /uow/interest-buggy (load all, add 1% in JS, save(all))', status: 'DEMO', notes: [
      `1,000 accounts → ${r.queries} statements, ${r.ms} ms   (one SELECT + an UPDATE per row)`,
      `total after: ${got.total} (want ${want.total}): right answer, very wrong cost`,
    ] });
  }
  {
    const res: Result = { name: '5        POST /uow/interest (one UPDATE)', status: 'PASS', notes: [] };
    await seedBranch();
    const r = await call('POST', `/uow/interest?branch=${BRANCH}`);
    if (r.code === 501) res.status = 'TODO';
    else {
      const want = await expected(), got = await actual();
      const right = String(got.total) === String(want.total);
      res.notes.push(`${right ? '✓' : '✗'} total after: ${got.total} (want ${want.total})${right ? '' : ': 1% rounded down per account, balance + balance / 100'}`);
      const oneQ = r.queries === 1;
      res.notes.push(`${oneQ ? '✓' : '✗'} ${r.queries} statement(s), ${r.ms} ms (want 1)`);
      if (!oneQ && r.queries > 2) res.notes.push('  rows are still loaded into JavaScript: do the math in SQL with set({ balance: () => \'balance + balance / 100\' })');
      const cnt = r.body?.updated === 1000;
      res.notes.push(`${cnt ? '✓' : '✗'} it reports updated: ${r.body?.updated} (want 1000, from result.affected)`);
      const other = (await ds.query(`SELECT count(*)::int AS n FROM accounts WHERE branch <> $1 AND balance <> balance`, [BRANCH]))[0].n === 0;
      if (!(right && oneQ && cnt && other)) res.status = 'FAIL';
    }
    results.push(res);
  }

  await cleanup();
  console.log('\nL13 · Unit of work: save() vs update()\n');
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/2 steps passing (3, 5).${done === 2 ? ' L13 practice done 🎉' : ''}\n`);
  await ds.destroy();
}

main().catch((e) => { console.error(e); process.exit(1); });
