/**
 * L16: check a safe migration of a big table.
 *
 *   npm run l16:check          (no app needed: this one only talks to Postgres and reads your files)
 *
 * Step 1 builds a demo table (l16_demo, 200k rows) to show the lock queue, then drops it.
 * Steps 2–4 read your migration files and check the real orders table.
 */
import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const timed = async <T>(f: () => Promise<T>) => { const t0 = Date.now(); try { await f(); return { ms: Date.now() - t0, err: null as string | null }; } catch (e: any) { return { ms: Date.now() - t0, err: e.message as string }; } };

async function main() {
  const mk = () => new DataSource({ ...dataSourceOptions, logging: false, extra: { max: 1 } });
  const [admin, reader, migrator, client] = [mk(), mk(), mk(), mk()];
  await Promise.all([admin, reader, migrator, client].map((d) => d.initialize()));
  const results: Result[] = [];

  // ---- 1 demo: the lock queue -------------------------------------------------------------------
  {
    await admin.query(`DROP TABLE IF EXISTS l16_demo`);
    await admin.query(`CREATE TABLE l16_demo AS SELECT g AS id, 'x' AS v FROM generate_series(1, 200000) g`);
    await admin.query(`ALTER TABLE l16_demo ADD PRIMARY KEY (id)`);
    const scenario = async (lockTimeout: string | null) => {
      const r = reader.createQueryRunner();
      await r.connect();
      await r.startTransaction();
      await r.query(`SELECT count(*) FROM l16_demo WHERE id = 1`); // a reader in an open transaction: holds ACCESS SHARE
      const holding = sleep(3000).then(() => r.commitTransaction()).then(() => r.release());
      await sleep(200);
      const alter = timed(async () => {
        const m = migrator.createQueryRunner();
        await m.connect();
        try {
          await m.startTransaction();
          if (lockTimeout) await m.query(`SET LOCAL lock_timeout = '${lockTimeout}'`);
          await m.query(`ALTER TABLE l16_demo ADD COLUMN extra int`);
          await m.rollbackTransaction();
        } catch (e) { await m.rollbackTransaction().catch(() => {}); throw e; } finally { await m.release(); }
      });
      await sleep(200);
      const select = await timed(() => client.query(`SELECT v FROM l16_demo WHERE id = 5`)); // a 0.1 ms query from the app
      const a = await alter;
      await holding;
      return { select, a };
    };
    const plain = await scenario(null);
    const safe = await scenario('1s');
    await admin.query(`DROP TABLE IF EXISTS l16_demo`);
    results.push({ name: '1 demo   the lock queue (an ALTER waiting behind a 3 s reader)', status: 'DEMO', notes: [
      `no lock_timeout: the ALTER waited ${plain.a.ms} ms, and a 0.1 ms SELECT that came after it waited ${plain.select.ms} ms`,
      `   the ALTER needs ACCESS EXCLUSIVE; while it waits in the lock queue, every new query on the table queues BEHIND it`,
      `lock_timeout '1s': the ALTER gave up after ${safe.a.ms} ms (${safe.a.err ? 'canceling statement due to lock timeout' : 'no error?'}), the SELECT waited ${safe.select.ms} ms`,
      `   a migration that gives up and is retried later is far better than an outage`,
    ] });
  }

  // ---- read the migrations ------------------------------------------------------------------------
  const dir = path.join(__dirname, '..', 'src', 'migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.ts'));
  const mine = files.map((f) => ({ f, src: fs.readFileSync(path.join(dir, f), 'utf8') })).filter((x) => /channel/i.test(x.src));
  const all = mine.map((x) => x.src).join('\n');
  const col = await admin.query(`SELECT is_nullable, column_default FROM information_schema.columns WHERE table_name = 'orders' AND column_name = 'channel'`);
  const ran: { name: string }[] = await admin.query(`SELECT name FROM migrations ORDER BY id`);

  // ---- 2 expand: add the column safely --------------------------------------------------------------
  {
    const res: Result = { name: '2        migration: add orders.channel (expand)', status: 'PASS', notes: [] };
    if (!mine.length) res.status = 'TODO';
    else {
      res.notes.push(`found ${mine.length} migration(s) mentioning channel: ${mine.map((m) => m.f).join(', ')}`);
      const a = /lock_timeout/i.test(all);
      res.notes.push(`${a ? '✓' : '✗'} sets lock_timeout (SET LOCAL lock_timeout = '3s') so it can't start an outage`);
      const addLine = (all.match(/ADD COLUMN[^`]*channel[^`]*/i) ?? [''])[0];
      const b = !!addLine && !/NOT NULL/i.test(addLine);
      res.notes.push(`${b ? '✓' : '✗'} adds channel as a nullable column first: ${addLine.trim().slice(0, 70) || '(no ADD COLUMN found)'}`);
      if (/NOT NULL/i.test(addLine)) res.notes.push('  ADD COLUMN … NOT NULL with no default fails on a table with rows; add it nullable, backfill, then enforce');
      const c = col.length === 1;
      res.notes.push(`${c ? '✓' : '✗'} orders.channel exists in the database${c ? '' : ' (run npm run migration:run)'}`);
      const noTxFalse = !/transaction\s*=\s*false/.test(all);
      res.notes.push(`${noTxFalse ? '✓' : '·'} ${noTxFalse ? 'stays transactional (no transaction = false)' : 'uses transaction = false: fine only if every statement is safe alone (your L2/L5 habit: check it)'}`);
      if (!(a && b && c)) res.status = 'FAIL';
    }
    results.push(res);
  }

  // ---- 3 backfill ------------------------------------------------------------------------------------
  {
    const res: Result = { name: '3        npm run l16:backfill (fill old orders in batches)', status: 'PASS', notes: [] };
    const src = fs.readFileSync(path.join(__dirname, 'l16-backfill.ts'), 'utf8');
    if (/TODO L16 step 3: write the batch loop/.test(src)) res.status = 'TODO';
    else if (!col.length) { res.status = 'FAIL'; res.notes.push('✗ orders.channel doesn\'t exist yet: step 2 first'); }
    else {
      const [{ nulls, total }] = await admin.query(`SELECT count(*) FILTER (WHERE channel IS NULL)::int AS nulls, count(*)::int AS total FROM orders`);
      const a = nulls === 0;
      res.notes.push(`${a ? '✓' : '✗'} orders with channel NULL: ${nulls} of ${total} (want 0)`);
      const [{ legacy }] = await admin.query(`SELECT count(*)::int AS legacy FROM orders WHERE channel = 'legacy'`);
      res.notes.push(`· orders marked 'legacy': ${legacy}`);
      const b = (/LIMIT/i.test(src) || /id\s*>\s*\$1/i.test(src)) && !/startTransaction|\.transaction\(/.test(src);
      res.notes.push(`${b ? '✓' : '✗'} the script updates in batches (id ranges or LIMIT), each its own statement (no transaction around the loop)`);
      if (/\.transaction\(|startTransaction/.test(src)) res.notes.push('  a transaction around the loop turns the batches back into one huge transaction');
      if (!(a && b)) res.status = 'FAIL';
    }
    results.push(res);
  }

  // ---- 4 contract: enforce NOT NULL without a long lock ---------------------------------------------
  {
    const res: Result = { name: '4        migration: channel NOT NULL, the safe way (contract)', status: 'PASS', notes: [] };
    const notNull = col.length === 1 && col[0].is_nullable === 'NO';
    if (!/NOT VALID|SET NOT NULL/i.test(all)) res.status = 'TODO';
    else {
      const a = /NOT VALID/i.test(all) && /VALIDATE CONSTRAINT/i.test(all);
      res.notes.push(`${a ? '✓' : '✗'} adds CHECK (channel IS NOT NULL) NOT VALID, then VALIDATE CONSTRAINT`);
      if (!a) res.notes.push('  a bare SET NOT NULL scans the whole table under ACCESS EXCLUSIVE (blocks reads and writes)');
      const upOf = (src: string) => (src.match(/async\s+up\s*\([\s\S]*?(?=async\s+down\s*\()/) ?? [src])[0];
      const sameFile = mine.some((m) => /NOT VALID/i.test(upOf(m.src)) && /VALIDATE CONSTRAINT/i.test(upOf(m.src)) && !/transaction\s*=\s*false/.test(m.src));
      res.notes.push(`${!sameFile ? '✓' : '·'} ${!sameFile ? 'NOT VALID and VALIDATE run in different transactions' : 'NOT VALID and VALIDATE are in ONE transaction: the ADD CONSTRAINT lock is then held through the whole VALIDATE. Split them into 2 migrations'}`);
      const b = notNull;
      res.notes.push(`${b ? '✓' : '✗'} orders.channel is NOT NULL in the database`);
      const c = col.length === 1 && /legacy|web/.test(String(col[0].column_default ?? ''));
      res.notes.push(`${c ? '✓' : '✗'} it has a DEFAULT for new rows (${col[0]?.column_default ?? 'none'}): old code that doesn't send channel keeps working`);
      if (!c) res.notes.push("  your L5 createOrder and the seed script don't know about channel: ALTER COLUMN channel SET DEFAULT 'web'");
      const left = await admin.query(`SELECT conname FROM pg_constraint WHERE conrelid = 'orders'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%channel IS NOT NULL%'`);
      res.notes.push(`${left.length ? '·' : '✓'} ${left.length ? `the helper CHECK ${left[0].conname} is still there (fine; you may DROP it once SET NOT NULL is in place)` : 'the helper CHECK was dropped after SET NOT NULL'}`);
      const inserted = await admin.query(`INSERT INTO orders (customer_id, status, total) VALUES (1, 'PENDING', 100) RETURNING id, channel`).catch((e) => [{ err: e.message }]);
      const d = inserted[0]?.channel === 'web' || inserted[0]?.channel === 'legacy';
      res.notes.push(`${d ? '✓' : '✗'} an INSERT without channel → ${inserted[0]?.err ?? `channel '${inserted[0]?.channel}'`}`);
      if (inserted[0]?.id) await admin.query(`DELETE FROM orders WHERE id = $1`, [inserted[0].id]);
      if (!(a && b && c && d)) res.status = 'FAIL';
    }
    results.push(res);
  }

  console.log('\nL16 · Safe migrations\n');
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  console.log(`\nmigrations applied: ${ran.length} (latest: ${ran[ran.length - 1]?.name ?? 'none'})`);
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`${done}/3 steps passing (2, 3, 4).${done === 3 ? ' L16 practice done 🎉' : ''}\n`);
  await Promise.all([admin, reader, migrator, client].map((d) => d.destroy()));
}

main().catch((e) => { console.error(e); process.exit(1); });
