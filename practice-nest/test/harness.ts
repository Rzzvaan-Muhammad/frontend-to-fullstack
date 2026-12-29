import { test } from 'node:test';
import { testDs } from './db';

/**
 * L23 step 2 (TODO): run a test inside a transaction that is always rolled back.
 *
 *   export function dbTest(name: string, fn: () => Promise<void>) {
 *     test(name, async () => {
 *       await testDs.query('BEGIN');
 *       try { await fn(); }
 *       finally { await testDs.query('ROLLBACK'); }      ← even when the test fails or throws
 *     });
 *   }
 *
 * Also open and close the connection once per file:
 *   before(async () => { if (!testDs.isInitialized) await testDs.initialize(); });
 *   after(async () => { await testDs.destroy(); });
 * (import before/after from 'node:test' too)
 *
 * Why it works: testDs has ONE connection, so the code under test runs on the same connection as the BEGIN.
 * Caveat: code that opens its own ds.transaction() inside would send BEGIN again (Postgres warns
 * "there is already a transaction in progress", and its COMMIT would end YOUR transaction). For such code,
 * use SAVEPOINTs, or a fresh database per test run (testcontainers) and TRUNCATE between tests.
 */
export function dbTest(name: string, fn: () => Promise<void>) {
  test(name, async () => {
    throw new Error('TODO L23 step 2: wrap fn in BEGIN … ROLLBACK');
  });
}

void testDs;
