/**
 * L8 · 4 (TODO): retry a whole transaction when Postgres says "please retry".
 *
 * At REPEATABLE READ and SERIALIZABLE, Postgres doesn't wait or silently do the wrong thing:
 * it aborts one transaction with SQLSTATE 40001 (serialization_failure).
 * The fix is to run the WHOLE transaction again: new snapshot, re-read, re-decide.
 *
 * Contract (checked by `npm run l8:check`, which calls this function directly):
 *  - call fn(); if it succeeds, return its result
 *  - if it throws an error whose code is '40001', wait a little and call fn() AGAIN,
 *    up to `attempts` calls in total; if the last one also fails, throw that error
 *  - ANY other error (23514, your own 404/409, a bug…) → throw it immediately, NO retry
 *
 * Hints:
 *  - a loop: for (let attempt = 1; ; attempt++) { try { return await fn(); } catch (e) { ... } }
 *  - the code: (e as any).driverError?.code ?? (e as any).code
 *  - wait with jitter, so two retrying requests don't collide again at the same moment:
 *      await new Promise((r) => setTimeout(r, 10 + Math.random() * 40));
 *  - the function you pass in must START the transaction, e.g.
 *      withRetry(() => this.ds.transaction('SERIALIZABLE', async (m) => { ... }))
 *    (retrying only the failed statement is useless: after 40001 the transaction is dead)
 */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 5): Promise<T> {
  // TODO L8 step 4: run fn(); on Postgres code 40001 or 40P01 run it again (up to `attempts` times,
  // with a short random wait); any other error, or no tries left → rethrow the same error.
  void fn; void attempts;
  throw new Error('TODO L8-4: write withRetry (see the hints above)');
}