// One picture per lesson, shown on its first idea. Numbers come from the lessons' own measurements.
type Step = { text: string; kind: 'read' | 'write' | 'wait' | 'ok' | 'fail'; offset?: number };
type Common = { alt: string; caption?: string };
export type VisualSpec = Common & (
  | { kind: 'race'; lanes: { label: string; steps: Step[] }[]; verdict?: string; good?: boolean }
  | { kind: 'lock'; resource: string; holder: string; waiting: string[]; note?: string }
  | { kind: 'versions'; old: string; neu: string; reader: string; note: string }
  | { kind: 'counter'; rows: { label: string; n: number; good?: boolean }[] }
  | { kind: 'pool'; size: number; waiting: number; wait: string }
  | { kind: 'loop'; blocker: string; stuck: string[] }
  | { kind: 'tree'; note: string }
  | { kind: 'bars'; rows: { label: string; value: number; good?: boolean }[]; unit: string }
  | { kind: 'queue'; jobs: { text: string; state: 'done' | 'run' | 'wait' | 'retry' }[]; note: string }
  | { kind: 'trace'; lines: { id?: string; text: string; bad?: boolean; good?: boolean }[] }
  | { kind: 'replication'; lag: string; primary: string; replica: string }
);

export const VISUALS: Record<string, VisualSpec> = {
  L1: { kind: 'race', alt: 'Two withdrawals both read 150 before either writes', lanes: [
    { label: 'Request A', steps: [{ text: 'read 150', kind: 'read' }, { text: 'write 50', kind: 'write', offset: 2 }] },
    { label: 'Request B', steps: [{ text: 'read 150', kind: 'read', offset: 1 }, { text: 'write 50', kind: 'write', offset: 2 }] },
  ], verdict: '200 paid out of 150', caption: 'Both read before either writes: one update is lost.' },
  L2: { kind: 'tree', alt: 'A B-tree lookup reads a few pages', note: 'Index Scan: a few pages, 0.12 ms (Seq Scan: 38 ms)', caption: 'Jump down the sorted tree instead of reading every page.' },
  L3: { kind: 'bars', alt: 'Stale statistics made the plan slow', unit: 'ms', rows: [{ label: 'Nested Loop (stale stats, guessed 1 row)', value: 449 }, { label: 'Hash Join after ANALYZE', value: 149, good: true }], caption: 'Wrong row estimate → wrong join type.' },
  L5: { kind: 'race', alt: 'Two signups pass the app check at once', lanes: [
    { label: 'Signup A', steps: [{ text: 'email free?', kind: 'read' }, { text: 'INSERT', kind: 'write', offset: 1 }] },
    { label: 'Signup B', steps: [{ text: 'email free?', kind: 'read', offset: 1 }, { text: 'INSERT', kind: 'write' }] },
  ], verdict: 'Two accounts, same email', caption: 'A UNIQUE index checks inside the INSERT, so the second fails.' },
  L6: { kind: 'bars', alt: 'OFFSET reads and throws away rows; keyset jumps', unit: 'ms', rows: [{ label: 'OFFSET 900000', value: 801 }, { label: 'Keyset (cursor)', value: 0.15, good: true }], caption: 'OFFSET walks past every skipped row; keyset seeks straight there.' },
  L7: { kind: 'bars', alt: 'Total money with and without a transaction', unit: 'total', rows: [{ label: 'No transaction, credit fails', value: 1500 }, { label: 'One transaction, credit fails', value: 2000, good: true }], caption: 'Started with 2,000. Without a transaction, 500 vanished.' },
  L8: { kind: 'race', alt: 'A report reads two balances at different moments', lanes: [
    { label: 'Report', steps: [{ text: 'Ali 1,000', kind: 'read' }, { text: 'Sara 1,500', kind: 'read', offset: 3 }] },
    { label: 'Transfer', steps: [{ text: 'move 500 · COMMIT', kind: 'write', offset: 2 }] },
  ], verdict: 'Total 2,500 (should be 2,000)', caption: 'READ COMMITTED: each statement sees a new snapshot.' },
  L9: { kind: 'race', alt: 'Two transfers lock rows in opposite order', lanes: [
    { label: 'A: Ali→Sara', steps: [{ text: 'lock Ali', kind: 'write' }, { text: 'wait Sara…', kind: 'wait' }] },
    { label: 'B: Sara→Ali', steps: [{ text: 'lock Sara', kind: 'write' }, { text: 'wait Ali…', kind: 'wait' }] },
  ], verdict: 'Deadlock (40P01): one is aborted', caption: 'Each holds what the other needs. Lock rows in one order.' },
  L10: { kind: 'versions', alt: 'A reader sees the old row version while a writer works', old: 'balance 1,000', neu: 'balance 500', reader: 'B reader', note: 'no wait', caption: 'Readers use the last committed version; writers make a new one.' },
  L11: { kind: 'race', alt: 'Two retries with the same key both charge', lanes: [
    { label: 'Retry 1', steps: [{ text: 'key seen? no', kind: 'read' }, { text: 'charge 500', kind: 'write', offset: 1 }] },
    { label: 'Retry 2', steps: [{ text: 'key seen? no', kind: 'read', offset: 1 }, { text: 'charge 500', kind: 'write' }] },
  ], verdict: 'Charged twice', caption: 'Claim the key with a UNIQUE insert before charging.' },
  L12: { kind: 'counter', alt: 'A loop sends 101 queries, a batch sends 2', rows: [{ label: 'loop', n: 101 }, { label: 'batch', n: 2, good: true }], caption: 'Count the trips to the database, not the lines of code.' },
  L13: { kind: 'race', alt: 'A stale save overwrites a deposit', lanes: [
    { label: 'Rename', steps: [{ text: 'find (1,000)', kind: 'read' }, { text: 'save() all columns', kind: 'write', offset: 3 }] },
    { label: 'Deposit', steps: [{ text: '+500 → 1,500', kind: 'write', offset: 2 }] },
  ], verdict: 'Deposit lost: balance back to 1,000', caption: 'save() writes what you loaded, even what you didn’t change.' },
  L14: { kind: 'lock', alt: 'A row lock held during a network call', resource: 'order row', holder: 'tx calling Stripe', waiting: ['T2', 'T3', 'T4'], note: '20 orders: 10 s (549 ms without the call inside)', caption: 'Never make a network call inside a transaction.' },
  L15: { kind: 'pool', alt: 'A full connection pool with requests waiting', size: 10, waiting: 3, wait: '2.7 s', caption: 'Slow requests hold every connection; even /ping waits.' },
  L16: { kind: 'lock', alt: 'An ALTER waits for a lock and blocks reads behind it', resource: 'customers', holder: 'a long SELECT', waiting: ['ALTER', 'SELECT', 'SELECT'], note: 'A plain SELECT waited 2.6 s', caption: 'Set lock_timeout so a migration gives up instead of blocking everyone.' },
  L17: { kind: 'loop', alt: 'A synchronous hash blocks the event loop', blocker: 'pbkdf2 Sync', stuck: ['GET /ping · 159 ms', '(5 ms with the async version)'], caption: 'One thread: a slow sync call blocks every request.' },
  L18: { kind: 'trace', alt: 'Requests and their status codes', lines: [
    { text: 'POST /notes → 201 Created · Location: /notes/7', good: true },
    { text: 'PUT /notes/7 with an old ETag → 412', bad: true },
    { text: 'GET /notes/99 → 404 problem+json' },
  ], caption: 'The status code is part of your API contract.' },
  L19: { kind: 'trace', alt: 'One user reads another user’s note', lines: [
    { id: 'sara', text: 'GET /notes/7 (Ali’s note) → 200', bad: true },
    { id: 'sara', text: '…WHERE id = $1 AND user_id = $2 → 404', good: true },
  ], caption: 'Logged in is not the same as allowed: scope every query to the user.' },
  L20: { kind: 'trace', alt: 'A search string changes the query', lines: [
    { text: "q = ' OR 1=1 --   glued into SQL → every row", bad: true },
    { text: 'q passed as $1 → 0 rows', good: true },
  ], caption: 'Parameters are data, never SQL.' },
  L21: { kind: 'bars', alt: 'Fifty cold requests with and without single-flight', unit: 'ms', rows: [{ label: '50 computations (no single-flight)', value: 1551 }, { label: '1 computation (single-flight)', value: 316, good: true }], caption: 'When the cache is empty, let one request fill it.' },
  L22: { kind: 'queue', alt: 'Workers take different jobs', jobs: [{ text: 'job 1 · done', state: 'done' }, { text: 'job 2 · worker 1', state: 'run' }, { text: 'job 3 · worker 2', state: 'run' }, { text: 'job 4 · retry in 2 s', state: 'retry' }], note: 'SKIP LOCKED: 0 duplicates (9 without)', caption: 'Each worker takes a different ticket.' },
  L23: { kind: 'trace', alt: 'A leaky test fails the second time', lines: [
    { text: 'run 1 · register ali@example.com ✓', good: true },
    { text: 'run 2 · duplicate email ✗ (run 1 left its row)', bad: true },
    { text: 'BEGIN … ROLLBACK per test · run 2 ✓', good: true },
  ], caption: 'Every test cleans up after itself.' },
  L24: { kind: 'replication', alt: 'The replica copies changes about 2 seconds late', lag: '2,068 ms', primary: 'Ali Khan', replica: 'Ali (old)', caption: 'Lag is normal; reading your own write from the replica is the bug.' },
  L25: { kind: 'trace', alt: 'Log lines tied together by request id', lines: [
    { id: 'a1f', text: 'GET /checkout · 200 · 41 ms' },
    { id: '7c2', text: 'GET /orders · 200 · 12 ms' },
    { id: 'a1f', text: 'slow query · 254 ms', bad: true },
    { id: 'a1f', text: 'POST /pay · 500', bad: true },
  ], caption: 'Filter by one request id and read its whole story.' },
};
