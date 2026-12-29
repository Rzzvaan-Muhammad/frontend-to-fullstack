/**
 * L18: check REST semantics: status codes, headers, error format, PUT vs PATCH, ETag/If-Match.
 *
 *   npm run migration:run   (once: the given CreateRestNotes migration)
 *   npm run start:dev       (terminal 1)
 *   npm run l18:check       (terminal 2, after every change)
 *
 * Creates notes titled 'l18-…' and deletes them at the end.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
type Status = 'PASS' | 'FAIL' | 'TODO' | 'DEMO';
type Result = { name: string; status: Status; notes: string[] };
type Got = { code: number | 'ERR'; body: any; headers: Headers | null; raw: string };

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Got> {
  try {
    const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    const raw = await res.text();
    let b: any = raw;
    try { b = JSON.parse(raw); } catch {}
    return { code: res.status, body: b, headers: res.headers, raw };
  } catch (e) {
    return { code: 'ERR', body: String(e), headers: null, raw: '' };
  }
}
const isProblem = (g: Got) => /application\/problem\+json/.test(g.headers?.get('content-type') ?? '') && g.body?.status === g.code && typeof g.body?.title === 'string';

async function main() {
  const ds = new DataSource({ ...dataSourceOptions, logging: false, extra: { max: 2 } });
  await ds.initialize();
  try { await fetch(BASE + '/health'); } catch {
    console.error(`Can't reach ${BASE}. Start the app first: npm run start:dev`);
    process.exit(1);
  }
  const [{ ok }] = await ds.query(`SELECT to_regclass('public.rest_notes') IS NOT NULL AS ok`);
  if (!ok) { console.error('Table "rest_notes" is missing. Run: npm run migration:run'); process.exit(1); }
  const cleanup = () => ds.query(`DELETE FROM rest_notes WHERE title LIKE 'l18-%'`);
  await cleanup();
  const results: Result[] = [];
  const line = (res: Result, good: boolean, text: string, hint?: string) => { res.notes.push(`${good ? '✓' : '✗'} ${text}`); if (!good) { res.status = 'FAIL'; if (hint) res.notes.push(`  ${hint}`); } };

  // ---- 1 demo -------------------------------------------------------------------------------------
  {
    const a = await call('POST', '/rest-buggy/notes', { body: 'no title' });
    const b = await call('GET', '/rest-buggy/notes/999999999');
    const c = await call('POST', '/rest-buggy/notes', { title: 'l18-demo' });
    const d = await call('DELETE', '/rest-buggy/notes/999999999');
    results.push({ name: '1 buggy  /rest-buggy/notes', status: 'DEMO', notes: [
      `POST without a title → HTTP ${a.code} (a crash, not "you forgot the title")`,
      `GET a note that doesn't exist → HTTP ${b.code} ${JSON.stringify(b.body)}: caches, retries and monitoring all think it worked`,
      `POST that works → HTTP ${c.code}, Location: ${c.headers?.get('location') ?? 'none'}; DELETE of nothing → HTTP ${d.code}`,
    ] });
  }

  // ---- 2 + 3 + 4 ------------------------------------------------------------------------------------
  const probe = await call('POST', '/rest/notes', { title: 'l18-probe' });
  if (probe.code === 501) {
    for (const n of ['2        problem+json errors (problem.filter.ts)', '3        POST → 201 + Location', '4        GET → 200 + ETag | 404', '5        PUT replaces, PATCH changes, If-Match → 412', '6        DELETE → 204 | 404'])
      results.push({ name: n, status: 'TODO', notes: [] });
  } else {
    // 3 create
    const r3: Result = { name: '3        POST /rest/notes → 201 + Location', status: 'PASS', notes: [] };
    const c = await call('POST', '/rest/notes', { title: 'l18-first', body: 'hello' });
    line(r3, c.code === 201, `create → HTTP ${c.code} (want 201)`);
    const loc = c.headers?.get('location') ?? '';
    line(r3, new RegExp(`/rest/notes/${c.body?.id}$`).test(loc), `Location: ${loc || 'none'} (want /rest/notes/${c.body?.id})`, "res.location(`/rest/notes/${note.id}`)");
    line(r3, c.body?.title === 'l18-first' && typeof c.body?.id === 'number' && !('success' in (c.body ?? {})), `body is the note itself: ${JSON.stringify(c.body)?.slice(0, 80)}`, 'return the note, not { success, data }');
    const id = c.body?.id;
    results.push(r3);

    // 4 get
    const r4: Result = { name: '4        GET /rest/notes/:id → 200 + ETag | 404', status: 'PASS', notes: [] };
    const g = await call('GET', `/rest/notes/${id}`);
    line(r4, g.code === 200 && g.body?.id === id, `existing note → HTTP ${g.code}`);
    line(r4, g.headers?.get('etag') === `"v${g.body?.version}"`, `ETag: ${g.headers?.get('etag') ?? 'none'} (want "v${g.body?.version}")`, "res.setHeader('ETag', etagOf(note.version))");
    const nf = await call('GET', '/rest/notes/999999999');
    line(r4, nf.code === 404, `missing note → HTTP ${nf.code} (want 404)`);
    results.push(r4);

    // 2 problem details
    const r2: Result = { name: '2        errors are application/problem+json (problem.filter.ts)', status: 'PASS', notes: [] };
    line(r2, isProblem(nf), `404 → content-type ${nf.headers?.get('content-type')}, body ${nf.raw.slice(0, 90)}`, 'send { type, title, status, detail } with type application/problem+json');
    const bad = await call('POST', '/rest/notes', { title: 'x'.repeat(101) });
    line(r2, bad.code === 400, `title of 101 chars → HTTP ${bad.code} (want 400)`);
    line(r2, isProblem(bad) && Array.isArray(bad.body?.errors) && bad.body.errors.some((e: string) => /title/.test(e)), `400 lists the field errors: ${JSON.stringify(bad.body?.errors ?? null)}`, 'put the ValidationPipe message array into "errors"');
    const none = await call('POST', '/rest/notes', { body: 'no title' });
    line(r2, none.code === 400 && isProblem(none), `no title → HTTP ${none.code} as problem+json (the buggy API crashed with a 500)`);
    results.push(r2);

    // 5 put / patch / if-match
    const r5: Result = { name: '5        PUT replaces, PATCH changes, If-Match → 412', status: 'PASS', notes: [] };
    const p1 = await call('PATCH', `/rest/notes/${id}`, { title: 'l18-renamed' });
    line(r5, p1.code === 200 && p1.body?.title === 'l18-renamed' && p1.body?.body === 'hello', `PATCH { title } → HTTP ${p1.code}, title "${p1.body?.title}", body kept: "${p1.body?.body}"`);
    const v = p1.body?.version;
    const stale = await call('PATCH', `/rest/notes/${id}`, { body: 'from an old tab' }, { 'If-Match': '"v1"' });
    line(r5, stale.code === 412, `PATCH with If-Match "v1" after the note moved to v${v} → HTTP ${stale.code} (want 412)`, 'pass versionFrom(ifMatch) to store.update; "stale" → PreconditionFailedException');
    const fresh = await call('PATCH', `/rest/notes/${id}`, { body: 'from the current tab' }, { 'If-Match': `"v${v}"` });
    line(r5, fresh.code === 200 && fresh.headers?.get('etag') === `"v${(v ?? 0) + 1}"`, `PATCH with the current If-Match → HTTP ${fresh.code}, new ETag ${fresh.headers?.get('etag')}`);
    const put = await call('PUT', `/rest/notes/${id}`, { title: 'l18-replaced' });
    line(r5, put.code === 200 && put.body?.title === 'l18-replaced' && put.body?.body === null, `PUT { title } → HTTP ${put.code}, body now ${JSON.stringify(put.body?.body)} (want null: PUT replaces the whole note)`, 'PUT sends the whole resource: a missing body means null');
    const putBad = await call('PUT', `/rest/notes/${id}`, { body: 'no title' });
    line(r5, putBad.code === 400, `PUT without title → HTTP ${putBad.code} (want 400)`);
    const pnf = await call('PATCH', '/rest/notes/999999999', { title: 'l18-x' });
    line(r5, pnf.code === 404, `PATCH a missing note → HTTP ${pnf.code} (want 404)`);
    results.push(r5);

    // 6 delete
    const r6: Result = { name: '6        DELETE → 204 | 404', status: 'PASS', notes: [] };
    const d1 = await call('DELETE', `/rest/notes/${id}`);
    line(r6, d1.code === 204 && d1.raw === '', `DELETE → HTTP ${d1.code}, body ${d1.raw ? JSON.stringify(d1.raw.slice(0, 40)) : 'empty'} (want 204, empty)`, '@HttpCode(204) and return nothing');
    const d2 = await call('DELETE', `/rest/notes/${id}`);
    line(r6, d2.code === 404 || d2.code === 204, `DELETE again → HTTP ${d2.code} (404 or 204: the state is the same either way, that's what idempotent means)`);
    const gone = await call('GET', `/rest/notes/${id}`);
    line(r6, gone.code === 404, `GET after DELETE → HTTP ${gone.code} (want 404)`);
    results.push(r6);
  }

  await cleanup();
  console.log('\nL18 · REST semantics\n');
  const icon: Record<Status, string> = { PASS: '✅ PASS', FAIL: '❌ FAIL', TODO: '⬜ TODO', DEMO: '🐞 DEMO' };
  for (const r of results) {
    console.log(`${icon[r.status]}  ${r.name}`);
    for (const n of r.notes) console.log(`          ${n}`);
  }
  const done = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n${done}/5 steps passing (2–6).${done === 5 ? ' L18 practice done 🎉' : ''}\n`);
  await ds.destroy();
}

main().catch((e) => { console.error(e); process.exit(1); });
