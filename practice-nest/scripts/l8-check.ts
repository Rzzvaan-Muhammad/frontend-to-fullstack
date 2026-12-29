/**
 * L8: check isolation levels against the real database.
 *
 *   npm run migration:run   (once: creates the doctors table)
 *   npm run start:dev       (terminal 1)
 *   npm run l8:check        (terminal 2, after every change)
 *
 * Uses test wallets 9101–9104 (1,000 each) and doctors 9201–9202, and removes them at the end.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';
import { withRetry } from '../src/isolation/with-retry';

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
const WALLETS = [9101, 9102, 9103, 9104];
const TOTAL = 4000;
const DOCTORS = [9201, 9202];
const SHIFT = 'l8-check';
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };

async function call(method: 'GET' | 'POST', path: string, body?: unknown) {
  const res = await fetch(BASE + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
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
  const resetWallets = async () => {
    await ds.query(`DELETE FROM "wallets" WHERE "id" = ANY($1)`, [WALLETS]);
    await ds.query(`INSERT INTO "wallets" ("id","balance") SELECT unnest($1::int[]), 1000`, [WALLETS]);
  };
  const [{ exists: hasDoctors }] = await ds.query(`SELECT to_regclass('public.doctors') IS NOT NULL AS exists`);
  const resetDoctors = async () => {
    await ds.query(`DELETE FROM "doctors" WHERE "id" = ANY($1)`, [DOCTORS]);
    await ds.query(
      `INSERT INTO "doctors" ("id","name","shift","on_call") VALUES ($1,'Ali',$3,true), ($2,'Sara',$3,true)`,
      [DOCTORS[0], DOCTORS[1], SHIFT],
    );
  };
  const onCall = async () =>
    (await ds.query(`SELECT count(*)::int AS n FROM "doctors" WHERE "id" = ANY($1) AND "on_call"`, [DOCTORS]))[0].n;

  /** small transfers in the background, until stop() */
  const backgroundTransfers = () => {
    let running = true;
    const loop = async () => {
      while (running) {
        // always first → last wallet: the report reads the first one early and the last one late,
        // so at READ COMMITTED the moved money is seen in BOTH (counted twice, like Ali → Sara)
        const a = WALLETS[0];
        const b = WALLETS[WALLETS.length - 1];
        try {
          await ds.transaction(async (m) => {
            await m.query(`UPDATE "wallets" SET "balance" = "balance" - 1 WHERE "id" = $1`, [a]);
            await m.query(`UPDATE "wallets" SET "balance" = "balance" + 1 WHERE "id" = $1`, [b]);
          });
        } catch {}
        await new Promise((r) => setTimeout(r, 5));
      }
    };
    const loops = [loop(), loop()];
    return async () => {
      running = false;
      await Promise.all(loops);
    };
  };
  const reports = async (path: string) => {
    await resetWallets();
    const stop = backgroundTransfers();
    const rs = await Promise.all(Array.from({ length: 6 }, () => call('GET', `${path}?ids=${WALLETS.join(',')}`)));
    await stop();
    return rs;
  };
  const results: Result[] = [];

  // ---- 1 report, buggy (demo) ------------------------------------------------------
  {
    const rs = await reports('/reports/total-money/buggy');
    const totals = rs.map((r) => r.body?.total);
    const wrong = totals.filter((t) => t !== TOTAL).length;
    results.push({
      name: '1 buggy  GET /reports/total-money/buggy (READ COMMITTED)',
      status: 'DEMO',
      notes: [`6 reports while transfers run → totals ${totals.join(', ')} (truth: ${TOTAL}) → ${wrong} wrong`],
    });
  }

  // ---- 2 report, fixed --------------------------------------------------------------------
  {
    const res: Result = { name: '2        GET /reports/total-money (REPEATABLE READ)', status: 'PASS', notes: [] };
    const rs = await reports('/reports/total-money');
    if (rs.every((r) => r.code === 501)) res.status = 'TODO';
    else {
      const totals = rs.map((r) => (r.code === 200 ? r.body?.total : `HTTP ${r.code}`));
      const wrong = totals.filter((t) => t !== TOTAL).length;
      res.notes.push(`6 reports while transfers run → totals ${totals.join(', ')} → ${wrong} wrong`);
      if (wrong) res.status = 'FAIL';
    }
    results.push(res);
  }

  // ---- 3 withdraw at RR, no retry (demo) ----------------------------------------------------
  {
    await resetWallets();
    const rs = await Promise.all(Array.from({ length: 4 }, () => call('POST', '/wallets/9101/withdraw/rr', { amount: 100 })));
    const [{ balance }] = await ds.query(`SELECT "balance" FROM "wallets" WHERE "id" = 9101`);
    const failed = rs.filter((r) => r.code === 500).length;
    const ok = rs.filter((r) => r.code === 201).length;
    const lost = (1000 - ok * 100 - Number(balance)) / -100; // withdrawals reported as 201 but not applied
    const notes = [`4 withdrawals of 100 at once → HTTP ${rs.map((r) => r.code).join(', ')}, balance ${balance}`];
    if (Number(balance) !== 1000 - ok * 100)
      notes.push(
        `❗ ${ok} said "success" but only ${(1000 - Number(balance)) / 100} were applied → ${Math.abs(lost)} withdrawal(s) LOST (L1 lost update). Is withdrawRR still REPEATABLE READ?`,
      );
    else if (failed) notes.push(`${failed} lost the race: 40001 "could not serialize access", nothing lost, but the user got a 500`);
    else notes.push('no collision this time (run again)');
    results.push({ name: '3 ready  POST /wallets/:id/withdraw/rr (no retry)', status: 'DEMO', notes });
  }

  // ---- 4 withRetry + withdraw/safe ----------------------------------------------------------
  {
    const res: Result = { name: '4        withRetry + POST /wallets/:id/withdraw/safe', status: 'PASS', notes: [] };
    const err = (code: string) => Object.assign(new Error('code ' + code), { driverError: { code } });
    let todo = false;
    // a) two 40001s, then success
    let calls = 0;
    try {
      const v = await withRetry(async () => {
        calls++;
        if (calls < 3) throw err('40001');
        return 'ok';
      });
      const ok = v === 'ok' && calls === 3;
      res.notes.push(`${ok ? '✓' : '✗'} 40001, 40001, then success → ${calls} call(s), returned ${JSON.stringify(v)} (want 3, "ok")`);
      if (!ok) res.status = 'FAIL';
    } catch (e: any) {
      if (/TODO L8-4/.test(e.message)) todo = true;
      else {
        res.notes.push(`✗ 40001, 40001, then success → threw "${e.message}" after ${calls} call(s)`);
        res.status = 'FAIL';
      }
    }
    if (!todo) {
      // b) a different error: no retry, same error out
      calls = 0;
      const other = err('23514');
      try {
        await withRetry(async () => {
          calls++;
          throw other;
        });
        res.notes.push('✗ error 23514 → no error thrown');
        res.status = 'FAIL';
      } catch (e) {
        const ok = calls === 1 && e === other;
        res.notes.push(`${ok ? '✓' : '✗'} error 23514 → ${calls} call(s), ${e === other ? 'same error rethrown' : 'a DIFFERENT error thrown'} (want 1, same error)`);
        if (!ok) res.status = 'FAIL';
      }
      // c) 40001 every time: give up after `attempts`
      calls = 0;
      try {
        await withRetry(async () => {
          calls++;
          throw err('40001');
        }, 3);
        res.notes.push('✗ always 40001 → no error thrown');
        res.status = 'FAIL';
      } catch {
        const ok = calls === 3;
        res.notes.push(`${ok ? '✓' : '✗'} always 40001 (attempts = 3) → ${calls} call(s), then threw (want 3)`);
        if (!ok) res.status = 'FAIL';
      }
      // d) the endpoint
      await resetWallets();
      const rs = await Promise.all(Array.from({ length: 4 }, () => call('POST', '/wallets/9101/withdraw/safe', { amount: 100 })));
      if (rs.every((r) => r.code === 501)) res.notes.push('⬜ endpoint not written yet (withdrawSafe)');
      else {
        const [{ balance }] = await ds.query(`SELECT "balance" FROM "wallets" WHERE "id" = 9101`);
        const ok = rs.every((r) => r.code === 201) && Number(balance) === 600;
        res.notes.push(`${ok ? '✓' : '✗'} 4 withdrawals of 100 at once → HTTP ${rs.map((r) => r.code).join(', ')}, balance ${balance} (want all 201, 600)`);
        if (!ok) res.status = 'FAIL';
      }
      if (res.notes.some((n) => n.startsWith('⬜')) && res.status === 'PASS') res.status = 'TODO';
    } else res.status = 'TODO';
    results.push(res);
  }

  // ---- 5 + 6 doctors ---------------------------------------------------------------------------
  if (!hasDoctors) {
    results.push({ name: '5/6      doctors', status: 'TODO', notes: ['no doctors table yet: run npm run migration:run'] });
  } else {
    const rounds = async (path: (id: number) => string) => {
      const out: { codes: number[]; left: number }[] = [];
      for (let i = 0; i < 10; i++) {
        await resetDoctors();
        const rs = await Promise.all(DOCTORS.map((id) => call('POST', path(id))));
        out.push({ codes: rs.map((r) => r.code).sort(), left: await onCall() });
      }
      return out;
    };
    const buggy = await rounds((id) => `/doctors/${id}/off-call/buggy`);
    const empty = buggy.filter((r) => r.left === 0).length;
    results.push({
      name: '5 buggy  POST /doctors/:id/off-call/buggy (REPEATABLE READ)',
      status: 'DEMO',
      notes: [`10 rounds, Ali and Sara ask at once → ${empty} round(s) with NOBODY on call (write skew)`],
    });

    const res: Result = { name: '6        POST /doctors/:id/off-call (SERIALIZABLE + retry)', status: 'PASS', notes: [] };
    const safe = await rounds((id) => `/doctors/${id}/off-call`);
    if (safe.every((r) => r.codes.every((c) => c === 501))) res.status = 'TODO';
    else {
      const emptyRounds = safe.filter((r) => r.left === 0).length;
      const good = safe.filter((r) => r.left === 1 && r.codes.join() === '201,409').length;
      res.notes.push(`10 rounds → ${good} correct (one 201, one 409, 1 left on call), ${emptyRounds} with nobody on call`);
      const bad = safe.find((r) => !(r.left === 1 && r.codes.join() === '201,409'));
      if (bad) {
        res.status = 'FAIL';
        res.notes.push(`e.g. a round gave HTTP ${bad.codes.join(' + ')}, ${bad.left} left on call`);
      }
    }
    results.push(res);
    await ds.query(`DELETE FROM "doctors" WHERE "id" = ANY($1)`, [DOCTORS]);
  }

  await ds.query(`DELETE FROM "wallets" WHERE "id" = ANY($1)`, [WALLETS]);
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  console.log('\nL8 · Isolation levels\n');
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/3 steps passing.${done === 3 ? ' L8 practice done 🎉' : ''}\n`);
  await ds.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
