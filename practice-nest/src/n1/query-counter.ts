import { AsyncLocalStorage } from 'async_hooks';
import { DataSource, Logger, QueryRunner } from 'typeorm';

/**
 * L12 (given): counts the SQL statements ONE request sends, and returns the number in the
 * `X-Query-Count` response header. This is how the check script (and you, with curl -i) see an N+1.
 *
 * How it works: every request runs inside its own AsyncLocalStorage "box" (see n1.controller.ts);
 * TypeORM calls logger.logQuery() for every statement it sends, and we add 1 to the box that the
 * statement belongs to. Requests running at the same time each count only their own queries.
 */
export const requestBox = new AsyncLocalStorage<{ queries: number }>();

export function countQueries(ds: DataSource) {
  const inner = ds.logger as Logger;
  if ((inner as any).__counting) return;
  const counting: Logger & { __counting: true } = {
    __counting: true,
    logQuery(q: string, p?: any[], qr?: QueryRunner) {
      const box = requestBox.getStore();
      if (box && !/^(START TRANSACTION|BEGIN|COMMIT|ROLLBACK)/i.test(q.trim())) box.queries++;
      return inner.logQuery(q, p, qr);
    },
    logQueryError: (...a: any[]) => (inner.logQueryError as any)(...a),
    logQuerySlow: (...a: any[]) => (inner.logQuerySlow as any)(...a),
    logSchemaBuild: (...a: any[]) => (inner.logSchemaBuild as any)(...a),
    logMigration: (...a: any[]) => (inner.logMigration as any)(...a),
    log: (...a: any[]) => (inner.log as any)(...a),
  };
  (ds as any).logger = counting;
}
