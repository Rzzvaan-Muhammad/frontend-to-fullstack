/**
 * L19: check password hashing, login, refresh-token rotation and the IDOR fix.
 *
 *   npm run migration:run   (once: the given CreateAuth migration)
 *   npm run start:dev       (terminal 1)
 *   npm run l19:check       (terminal 2, after every change)
 *
 * Uses users whose email ends in @l19.test and deletes them at the start and at the end.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };

async function call(method: string, path: string, body?: unknown, token?: string) {
  const t0 = Date.now();
  try {
    const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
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
  const [{ ok }] = await ds.query(`SELECT to_regclass('public.auth_users') IS NOT NULL AS ok`);
  if (!ok) { console.error('Auth tables are missing. Run: npm run migration:run'); process.exit(1); }
  const cleanup = () => ds.query(`DELETE FROM auth_users WHERE email LIKE '%@l19.test'`);
  await cleanup();
  const hashOf = async (email: string) => (await ds.query(`SELECT password_hash FROM auth_users WHERE email = $1`, [email]))[0]?.password_hash as string | undefined;
  const results: Result[] = [];
  const line = (res: Result, good: boolean, text: string, hint?: string) => { res.notes.push(`${good ? '✓' : '✗'} ${text}`); if (!good) { res.status = 'FAIL'; if (hint) res.notes.push(`  ${hint}`); } };
  const PW = 'password123';

  // ---- 1 demo -------------------------------------------------------------------------------------
  {
    await call('POST', '/auth-buggy/register', { email: 'ali-b@l19.test', password: PW });
    await call('POST', '/auth-buggy/register', { email: 'sara-b@l19.test', password: PW });
    const a = await hashOf('ali-b@l19.test'), b = await hashOf('sara-b@l19.test');
    results.push({ name: '1 buggy  POST /auth-buggy/register (sha256, no salt)', status: 'DEMO', notes: [
      `Ali and Sara both chose "${PW}" → stored hashes: ${a?.slice(0, 16)}… and ${b?.slice(0, 16)}…  same: ${a === b}`,
      `anyone with the table sees who shares a password, and a precomputed table of sha256("password123") cracks it instantly`,
    ] });
  }

  const probe = await call('POST', '/auth/register', { email: 'probe@l19.test', password: PW });
  if (probe.code === 501) {
    for (const n of ['2+3      hashing, register, login', '4        refresh rotation + reuse detection', '5        GET /auth/notes/:id only for the owner (IDOR)'])
      results.push({ name: n, status: 'TODO', notes: [] });
    const r = await call('POST', '/auth/login', { email: 'x@l19.test', password: PW });
    if (r.code !== 501) results[1].notes.push('(register is still TODO)');
  } else {
    // ---- 2 + 3 --------------------------------------------------------------------------------------
    const r23: Result = { name: '2+3      hashing, register, login', status: 'PASS', notes: [] };
    const ra = await call('POST', '/auth/register', { email: 'ali@l19.test', password: PW });
    const rs = await call('POST', '/auth/register', { email: 'sara@l19.test', password: PW });
    line(r23, (ra.code === 201 || ra.code === 200) && (rs.code === 201 || rs.code === 200), `register Ali and Sara → HTTP ${ra.code}, ${rs.code}`);
    const ha = (await hashOf('ali@l19.test')) ?? '', hs = (await hashOf('sara@l19.test')) ?? '';
    line(r23, ha !== hs && ha.length > 40, `same password, different stored hashes: ${ha.slice(0, 24)}… vs ${hs.slice(0, 24)}…`, 'a random salt per user (randomBytes(16)), stored next to the hash');
    line(r23, !ha.includes(PW) && !/^[0-9a-f]{64}$/.test(ha), `not the password, not a bare sha256`);
    line(r23, /^scrypt\$/.test(ha), `format scrypt$<salt>$<key>: ${ha.split('$').slice(0, 1).join('')}$…`);
    const dup = await call('POST', '/auth/register', { email: 'ALI@l19.test', password: PW });
    line(r23, dup.code === 409, `register ALI@l19.test again → HTTP ${dup.code} (want 409: emails are case-insensitive)`);
    const good = await call('POST', '/auth/login', { email: 'ali@l19.test', password: PW });
    line(r23, good.code === 200 && typeof good.body?.accessToken === 'string' && typeof good.body?.refreshToken === 'string', `login with the right password → HTTP ${good.code}, tokens: ${good.body?.accessToken ? 'access ✓' : 'access ✗'} ${good.body?.refreshToken ? 'refresh ✓' : 'refresh ✗'}`);
    const wrong = await call('POST', '/auth/login', { email: 'ali@l19.test', password: 'wrong-password' });
    const nouser = await call('POST', '/auth/login', { email: 'nobody@l19.test', password: PW });
    line(r23, wrong.code === 401 && nouser.code === 401, `wrong password → ${wrong.code}, unknown email → ${nouser.code} (want 401 both)`);
    line(r23, JSON.stringify(wrong.body?.message) === JSON.stringify(nouser.body?.message), `same message for both: "${wrong.body?.message}" / "${nouser.body?.message}"`, "one message ('invalid email or password'), so attackers can't find out which emails exist");
    const stored = await ds.query(`SELECT token_hash FROM auth_refresh_tokens t JOIN auth_users u ON u.id = t.user_id WHERE u.email = 'ali@l19.test'`);
    line(r23, stored.length >= 1 && !stored.some((s: any) => s.token_hash === good.body?.refreshToken), `the refresh token is stored hashed, not as-is`);
    results.push(r23);

    // ---- 4 refresh ----------------------------------------------------------------------------------
    const r4: Result = { name: '4        POST /auth/refresh (rotation + reuse detection)', status: 'PASS', notes: [] };
    const first = good.body?.refreshToken as string;
    const r1 = await call('POST', '/auth/refresh', { refreshToken: first });
    if (r1.code === 501) r4.status = 'TODO';
    else {
      line(r4, r1.code === 200 && r1.body?.refreshToken && r1.body.refreshToken !== first, `refresh → HTTP ${r1.code}, a NEW refresh token (${r1.body?.refreshToken ? 'different ✓' : 'none'})`);
      const second = r1.body?.refreshToken as string;
      const reuse = await call('POST', '/auth/refresh', { refreshToken: first });
      line(r4, reuse.code === 401, `using the OLD token again (a thief replaying it) → HTTP ${reuse.code} (want 401)`);
      const after = await call('POST', '/auth/refresh', { refreshToken: second });
      line(r4, after.code === 401, `then the NEW token → HTTP ${after.code} (want 401: reuse revoked the whole family)`, 'on reuse, revoke every token with the same family_id');
      const junk = await call('POST', '/auth/refresh', { refreshToken: 'not-a-real-token' });
      line(r4, junk.code === 401, `an unknown token → HTTP ${junk.code} (want 401)`);
      // race: two refreshes with the same fresh token at once
      const login2 = await call('POST', '/auth/login', { email: 'sara@l19.test', password: PW });
      const t = login2.body?.refreshToken;
      const [x, y] = await Promise.all([call('POST', '/auth/refresh', { refreshToken: t }), call('POST', '/auth/refresh', { refreshToken: t })]);
      const wins = [x, y].filter((r) => r.code === 200).length;
      line(r4, wins === 1, `two refreshes racing with one token → ${wins} succeeded (want exactly 1)`, 'revoke with WHERE id = $1 AND revoked_at IS NULL and check affected === 1');
    }
    results.push(r4);

    // ---- 5 IDOR -------------------------------------------------------------------------------------
    const r5: Result = { name: '5        GET /auth/notes/:id only for the owner (IDOR)', status: 'PASS', notes: [] };
    const ali = (await call('POST', '/auth/login', { email: 'ali@l19.test', password: PW })).body?.accessToken;
    const sara = (await call('POST', '/auth/login', { email: 'sara@l19.test', password: PW })).body?.accessToken;
    const note = await call('POST', '/auth/notes', { text: "Ali's private note" }, ali);
    const buggy = await call('GET', `/auth-buggy/notes/${note.body?.id}`, undefined, sara);
    r5.notes.push(`· demo: Sara reads Ali's note on the buggy route → HTTP ${buggy.code} ${JSON.stringify(buggy.body?.text ?? '')}`);
    const mine = await call('GET', `/auth/notes/${note.body?.id}`, undefined, ali);
    if (mine.code === 501) r5.status = 'TODO';
    else {
      line(r5, mine.code === 200 && mine.body?.text === "Ali's private note", `Ali reads his own note → HTTP ${mine.code}`);
      const theirs = await call('GET', `/auth/notes/${note.body?.id}`, undefined, sara);
      line(r5, theirs.code === 404, `Sara asks for Ali's note → HTTP ${theirs.code} (want 404)`, 'AND user_id = $2 in the query');
      const anon = await call('GET', `/auth/notes/${note.body?.id}`);
      line(r5, anon.code === 401, `no token → HTTP ${anon.code} (want 401)`);
      const forged = ali ? ali.slice(0, -2) + (ali.endsWith('AA') ? 'BB' : 'AA') : 'x';
      const bad = await call('GET', `/auth/notes/${note.body?.id}`, undefined, forged);
      line(r5, bad.code === 401, `a tampered token → HTTP ${bad.code} (want 401)`);
    }
    results.push(r5);
  }

  await cleanup();
  console.log('\nL19 · Auth\n');
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/3 steps passing (2+3, 4, 5).${done === 3 ? ' L19 practice done 🎉' : ''}\n`);
  await ds.destroy();
}

main().catch((e) => { console.error(e); process.exit(1); });
