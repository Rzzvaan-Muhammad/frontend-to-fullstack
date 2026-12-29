import { obsContext } from './context';

/**
 * L25 (given): a tiny structured logger. One JSON object per line, so a log system (Loki, CloudWatch,
 * Datadog, `jq` on your laptop) can filter by field: level="error", requestId="…", durationMs > 500.
 *
 *   log('info', 'customer loaded', { customerId: 7 })
 *   → {"time":"2026-12-30T10:00:00.000Z","level":"info","msg":"customer loaded","requestId":"9f1c…","customerId":7}
 *
 * The requestId is added from obsContext automatically (if the request runs inside it: that's your L25 step 2).
 * Lines are also kept in memory (last 2,000) so the check script can read them: GET /obs/logs?requestId=…
 */
export type Level = 'debug' | 'info' | 'warn' | 'error';
export type Line = { time: string; level: Level; msg: string; requestId?: string; [k: string]: unknown };

const ring: (Line | string)[] = [];
function keep(entry: Line | string) {
  ring.push(entry);
  if (ring.length > 2000) ring.shift();
}

export function log(level: Level, msg: string, fields: Record<string, unknown> = {}) {
  const line: Line = { time: new Date().toISOString(), level, msg, requestId: obsContext.getStore()?.requestId, ...fields };
  keep(line);
  process.stdout.write(JSON.stringify(line) + '\n');
}

/** The "before" style, used only by the buggy endpoint: free text, no fields, no request id. */
export function legacyLog(text: string) {
  keep(text);
  console.log(text);
}

export function recentLogs(opts: { requestId?: string; legacy?: boolean; last?: number }) {
  let rows = ring.filter((e) => (opts.legacy ? typeof e === 'string' : typeof e !== 'string'));
  if (opts.requestId) rows = rows.filter((e) => typeof e !== 'string' && e.requestId === opts.requestId);
  return rows.slice(-(opts.last ?? 50));
}
