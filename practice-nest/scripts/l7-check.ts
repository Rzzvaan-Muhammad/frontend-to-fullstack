/**
 * L7: check transfers against the real database.
 *
 *   npm run start:dev    (terminal 1)
 *   npm run l7:check     (terminal 2, after every change)
 *
 * Uses 4 test wallets (9001–9004, 1,000 each) and removes them at the end.
 * The rule it checks everywhere: the TOTAL of the 4 wallets must stay 4,000.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
const IDS = [9001, 9002, 9003, 9004];
const START = 1000;
const TOTAL = START * IDS.length;
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };

async function post(path: string, body: unknown): Promise<{ code: number; body: any }> {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {}
  return { code: res.status, body: parsed };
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
    await ds.query(`DELETE FROM "wallets" WHERE "id" = ANY($1)`, [IDS]);
    await ds.query(`INSERT INTO "wallets" ("id","balance") SELECT unnest($1::int[]), $2`, [IDS, START]);
  };
  const balances = async (): Promise<Record<number, number>> => {
    const rows = await ds.query(`SELECT "id","balance" FROM "wallets" WHERE "id" = ANY($1)`, [IDS]);
    return Object.fromEntries(rows.map((r: any) => [r.id, Number(r.balance)]));
  };
  const total = async () => Object.values(await balances()).reduce((a, b) => a + b, 0);
  const fmt = (b: Record<number, number>) => `A=${b[9001]} B=${b[9002]}`;

  /** run one transfer on a fresh set of wallets, report HTTP code + balances */
  const one = async (path: string, body: any) => {
    await reset();
    const r = await post(path, body);
    const b = await balances();
    return { code: r.code, msg: r.body?.message, b, total: Object.values(b).reduce((x, y) => x + y, 0) };
  };
  const results: Result[] = [];

  // ---- 1 buggy (demo) ---------------------------------------------------------------
  {
    const r = await one('/transfers/buggy', { from: 9001, to: 9002, amount: 300, failAt: 'afterDebit' });
    results.push({
      name: '1 buggy  POST /transfers/buggy (no transaction)',
      status: 'DEMO',
      notes: [
        `A→B 300, crash after the debit → HTTP ${r.code}, ${fmt(r.b)}, total ${r.total} (should be ${TOTAL})`,
        r.total !== TOTAL ? `${TOTAL - r.total} vanished: the debit had already committed on its own (autocommit)` : 'total kept?!',
      ],
    });
  }

  // ---- 2 the correct transfer --------------------------------------------------------------
  {
    const res: Result = { name: '2        POST /transfers (one transaction)', status: 'PASS', notes: [] };
    const probe = await one('/transfers', { from: 9001, to: 9002, amount: 300 });
    if (probe.code === 501) res.status = 'TODO';
    else {
      const check = (label: string, r: any, want: number, wantA: number, wantB: number) => {
        const ok = r.code === want && r.total === TOTAL && r.b[9001] === wantA && r.b[9002] === wantB;
        res.notes.push(`${ok ? '✓' : '✗'} ${label} → HTTP ${r.code}${r.code !== want ? ` (want ${want})` : ''}, ${fmt(r.b)}, total ${r.total}`);
        if (!ok) res.status = 'FAIL';
      };
      check('A→B 300', probe, 201, 700, 1300);
      check('A→B 300, crash after debit', await one('/transfers', { from: 9001, to: 9002, amount: 300, failAt: 'afterDebit' }), 500, 1000, 1000);
      check('A→B 300, crash after credit', await one('/transfers', { from: 9001, to: 9002, amount: 300, failAt: 'afterCredit' }), 500, 1000, 1000);

      // 50 transfers at the same time, random wallets, random amounts, 1 in 4 crashes
      await reset();
      const jobs = Array.from({ length: 50 }, (_, i) => {
        const from = IDS[Math.floor(Math.random() * 4)];
        let to = IDS[Math.floor(Math.random() * 4)];
        if (to === from) to = IDS[(IDS.indexOf(from) + 1) % 4];
        const failAt = i % 4 === 0 ? (i % 8 === 0 ? 'afterDebit' : 'afterCredit') : undefined;
        return post('/transfers', { from, to, amount: 1 + Math.floor(Math.random() * 400), failAt });
      });
      const codes = (await Promise.all(jobs)).map((r) => r.code);
      const t = await total();
      const neg = Object.values(await balances()).some((v) => v < 0);
      const count = (c: number) => codes.filter((x) => x === c).length;
      const ok = t === TOTAL && !neg;
      res.notes.push(
        `${ok ? '✓' : '✗'} 50 transfers at once (some crash, some overspend): ${count(201)} ok, ${count(400)} insufficient, ${count(500)} crashed/other → total ${t}${neg ? ', a NEGATIVE balance!' : ''}`,
      );
      if (!ok) res.status = 'FAIL';
    }
    results.push(res);
  }

  // ---- 3 the trap ---------------------------------------------------------------------------------
  {
    const res: Result = { name: '3        POST /transfers/trap (fix the wrong repository)', status: 'PASS', notes: [] };
    const okRun = await one('/transfers/trap', { from: 9001, to: 9002, amount: 300 });
    const crash = await one('/transfers/trap', { from: 9001, to: 9002, amount: 300, failAt: 'afterCredit' });
    res.notes.push(`A→B 300 → HTTP ${okRun.code}, ${fmt(okRun.b)}, total ${okRun.total}`);
    res.notes.push(`A→B 300, crash after credit → HTTP ${crash.code}, ${fmt(crash.b)}, total ${crash.total}`);
    if (okRun.code !== 201 || okRun.total !== TOTAL || okRun.b[9002] !== 1300) res.status = 'FAIL';
    if (crash.total !== TOTAL) {
      res.status = 'TODO';
      res.notes.push(
        `${crash.total - TOTAL} created: the debit was rolled back, but the credit had already committed on ANOTHER connection`,
      );
    }
    results.push(res);
  }

  // ---- 4 errors: 400 / 404, and nothing changes ------------------------------------------------------
  {
    const res: Result = { name: '4        errors: 400 insufficient, 404 missing wallet', status: 'PASS', notes: [] };
    const probe = await one('/transfers', { from: 9001, to: 9002, amount: 1 });
    if (probe.code === 501) res.status = 'TODO';
    else {
      const cases = [
        { label: 'A→B 5,000 (A has 1,000)', body: { from: 9001, to: 9002, amount: 5000 }, want: 400 },
        { label: 'A→wallet 99999 (missing)', body: { from: 9001, to: 99999, amount: 300 }, want: 404 },
        { label: 'wallet 99999 (missing)→B', body: { from: 99999, to: 9002, amount: 300 }, want: 404 },
      ];
      for (const c of cases) {
        const r = await one('/transfers', c.body);
        const ok = r.code === c.want && r.total === TOTAL;
        res.notes.push(
          `${ok ? '✓' : '✗'} ${c.label} → HTTP ${r.code}${r.code !== c.want ? ` (want ${c.want})` : ''}${r.msg ? ` "${r.msg}"` : ''}, total ${r.total}${r.total !== TOTAL ? ` (${r.total > TOTAL ? 'created ' + (r.total - TOTAL) : 'lost ' + (TOTAL - r.total)})` : ''}`,
        );
        if (!ok) res.status = 'FAIL';
      }
    }
    results.push(res);
  }

  await ds.query(`DELETE FROM "wallets" WHERE "id" = ANY($1)`, [IDS]);
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  console.log(`\nL7 · ACID   (4 test wallets × ${START.toLocaleString()} = total ${TOTAL.toLocaleString()}; it must never change)\n`);
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/3 steps passing.${done === 3 ? ' L7 practice done 🎉' : ''}\n`);
  await ds.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
