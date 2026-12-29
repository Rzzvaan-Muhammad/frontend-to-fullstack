import { DataSource, Logger } from 'typeorm';
import { log } from './log';

/**
 * L25 step 4 (TODO): log slow SQL as structured warnings, tied to the request that sent it.
 *
 * TypeORM already measures every query: with `maxQueryExecutionTime: 100` (data-source.ts) it calls
 * logger.logQuerySlow(ms, sql, params) for anything slower than 100 ms. installSlowQueryLog (given, below)
 * routes that call to onSlowQuery.
 *
 *  - log('warn', 'slow query', { durationMs: ms, sql: sql.slice(0, 300) })
 *    The requestId comes for free: TypeORM calls this inside the request's async chain, so obsContext still has it.
 *  - NEVER log `params`: they hold emails, names, tokens, passwords (PII + secrets in your log system forever).
 *    The SQL text with $1, $2 is enough to find the query; the request id tells you which request it was.
 */
export function onSlowQuery(ms: number, sql: string, params?: unknown[]): void {
  // TODO L25 step 4: log('warn', 'slow query', …) without the params
}

/** given: wrap the DataSource's logger so slow queries reach onSlowQuery (keeps the L12 counter working) */
export function installSlowQueryLog(ds: DataSource) {
  const inner = ds.logger as Logger & { __slowLog?: true };
  if (inner.__slowLog) return;
  const wrapped = Object.create(inner) as Logger & { __slowLog: true };
  wrapped.__slowLog = true;
  wrapped.logQuerySlow = (ms: number, sql: string, params?: any[], qr?: any) => {
    onSlowQuery(ms, sql, params);
    return inner.logQuerySlow(ms, sql, params, qr);
  };
  (ds as any).logger = wrapped;
}
