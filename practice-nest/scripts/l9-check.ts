/**
 * L9: check deadlocks against the real database.
 *
 *   npm run start:dev    (terminal 1)
 *   npm run l9:check     (terminal 2, after every change)
 *
 * Uses wallets 9300 (the bank) and 9301–9304 (customers), 100,000 each, and removes them at the end.
 * Deadlocks are counted from Postgres's own counter (pg_stat_database.deadlocks), so the numbers are exact.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';
import { withRetry } from '../src/isolation/with-retry';

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
const BANK = 9300;
const CUSTOMERS = [9301, 9302, 9303, 9304];
const ALL = [BANK, ...CUSTOMERS];
const START = 100_000;
const TOTAL = START * ALL.length;
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };

async function post(path: string, body: unknown) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.status;
}

async function main() {
  const ds = new DataSource({ ...dataSourceOptions, logging: false });
  await ds.initialize();
  try {
    await fetch(BASE + '/health');
  } catch {
    console.error(`Can't reach ${BASE}. Start the app first: npm run start:dev`);
    process.exit(1);
  }
  const reset = async () => {
    await ds.query(`DELETE FROM "wallets" WHERE "id" = ANY($1)`, [ALL]);
    await ds.query(`INSERT INTO "wallets" ("id","balance") SELECT unnest($1::int[]), $2`, [ALL, START]);
  };
  const total = async () =>
    Number((await ds.query(`SELECT sum("balance") AS t FROM "wallets" WHERE "id" = ANY($1)`, [ALL]))[0].t);
  const deadlockCounter = async () =>
    Number((await ds.query(`SELECT deadlocks FROM pg_stat_database WHERE datname = current_database()`))[0].deadlocks);
  const pick = (from: number[]) => from[Math.floor(Math.random() * from.length)];
  const randomPair = () => {
    const a = pick(ALL);
    let b = pick(ALL);
    while (b === a) b = pick(ALL);
    return [a, b];
  };

  /** fire all requests at once; report HTTP codes, real deadlocks, total, time */
  const batch = async (requests: (() => Promise<number>)[]) => {
    await reset();
    await new Promise((r) => setTimeout(r, 600)); // let the stats counter settle
    const before = await deadlockCounter();
    const t0 = Date.now();
    const codes = await Promise.all(requests.map((f) => f()));
    const ms = Date.now() - t0;
    await new Promise((r) => setTimeout(r, 600));
    const deadlocks = (await deadlockCounter()) - before;
    const count = (c: number) => codes.filter((x) => x === c).length;
    return { ok: count(201), failed: codes.length - count(201), todo: count(501), deadlocks, total: await total(), ms, n: codes.length };
  };
  const line = (b: any) =>
    `${b.n} at once → ${b.ok} ok, ${b.failed} failed, ${b.deadlocks} deadlock(s), total ${b.total.toLocaleString()}${b.total !== TOTAL ? ' ❗' : ''}, ${(b.ms / 1000).toFixed(1)} s`;
  const transfers = (path: string, n: number) =>
    Array.from({ length: n }, () => {
      const [from, to] = randomPair();
      return () => post(path, { from, to, amount: 10 });
    });
  const fees = (path: string, n: number) =>
    Array.from({ length: n }, () => () => post(path, { walletId: pick(CUSTOMERS), amount: 1 }));
  const results: Result[] = [];

  // ---- 1 demo ---------------------------------------------------------------------------
  {
    const b = await batch(transfers('/transfers/deadlock-prone', 40));
    results.push({
      name: '1 buggy  POST /transfers/deadlock-prone (lock order = money direction)',
      status: 'DEMO',
      notes: [line(b), b.deadlocks ? 'each deadlock waited deadlock_timeout (1 s) before Postgres killed one side' : 'no deadlock this time (run again)'],
    });
  }

  // ---- 2 ordered transfers ---------------------------------------------------------------------
  {
    const res: Result = { name: '2        POST /transfers/ordered (lockInOrder, then debit/credit)', status: 'PASS', notes: [] };
    const b = await batch(transfers('/transfers/ordered', 40));
    if (b.todo === b.n) res.status = 'TODO';
    else {
      res.notes.push(line(b));
      if (b.deadlocks || b.ok !== b.n || b.total !== TOTAL) {
        res.status = 'FAIL';
        if (b.todo) res.notes.push('some requests still 501: lockInOrder not written yet?');
        else if (b.deadlocks) res.notes.push('still deadlocking: lock BOTH rows first, in id order, BEFORE the debit');
      }
    }
    results.push(res);
  }

  // ---- 3 withRetry knows 40P01 ------------------------------------------------------------------
  {
    const res: Result = { name: '3        withRetry also retries 40P01', status: 'PASS', notes: [] };
    const err = (code: string) => Object.assign(new Error('code ' + code), { driverError: { code } });
    const tryIt = async (codes: string[]) => {
      let calls = 0;
      try {
        await withRetry(async () => {
          const c = codes[calls++];
          if (c) throw err(c);
          return 'ok';
        });
        return { calls, ok: true };
      } catch {
        return { calls, ok: false };
      }
    };
    let l8Todo = false;
    try { await withRetry(async () => 'ok'); } catch (e: any) { l8Todo = /TODO L8-4/.test(e?.message ?? ''); }
    if (l8Todo) { res.status = 'TODO'; res.notes.push('withRetry is still the L8 step 4 TODO: write it there first'); results.push(res); }
    else {
    const a = await tryIt(['40P01', '40P01']);
    const b = await tryIt(['40001']);
    const c = await tryIt(['23514']);
    const check = (label: string, r: any, calls: number, ok: boolean) => {
      const good = r.calls === calls && r.ok === ok;
      res.notes.push(`${good ? '✓' : '✗'} ${label} → ${r.calls} call(s), ${r.ok ? 'succeeded' : 'threw'} (want ${calls}, ${ok ? 'succeeded' : 'threw'})`);
      if (!good) res.status = 'FAIL';
    };
    check('40P01, 40P01, then success', a, 3, true);
    check('40001, then success (still works)', b, 2, true);
    check('23514 (not retryable)', c, 1, false);
    results.push(res);
    }
  }

  // ---- 4 fees + transfers together -----------------------------------------------------------------
  {
    const res: Result = { name: '4        POST /fees: same lock order as transfers', status: 'PASS', notes: [] };
    const mixed = (feePath: string) => {
      const list = [...transfers('/transfers/ordered', 30), ...fees(feePath, 30)];
      return list.sort(() => Math.random() - 0.5);
    };
    const probe = await post('/transfers/ordered', { from: 9301, to: 9302, amount: 1 });
    if (probe === 501) {
      res.status = 'TODO';
      res.notes.push('needs step 2 first');
    } else {
      const buggy = await batch(mixed('/fees/buggy'));
      res.notes.push(`🐞 30 ordered transfers + 30 /fees/buggy → ${line(buggy).replace(/^\d+ at once → /, '')}`);
      const fixed = await batch(mixed('/fees'));
      if (fixed.todo) {
        res.status = 'TODO';
        res.notes.push('/fees not written yet (chargeFee)');
      } else {
        res.notes.push(`   30 ordered transfers + 30 /fees       → ${line(fixed).replace(/^\d+ at once → /, '')}`);
        if (fixed.deadlocks || fixed.ok !== fixed.n || fixed.total !== TOTAL) res.status = 'FAIL';
      }
    }
    results.push(res);
  }

  await ds.query(`DELETE FROM "wallets" WHERE "id" = ANY($1)`, [ALL]);
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  console.log(`\nL9 · Deadlocks   (bank 9300 + customers 9301–9304; total ${TOTAL.toLocaleString()} must never change)\n`);
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/3 steps passing.${done === 3 ? ' L9 practice done 🎉' : ''}\n`);
  await ds.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
