// One picture per lesson, shown on its first idea. Numbers come from the lessons' own measurements.
type Step = { text: string; kind: 'read' | 'write' | 'wait' | 'ok' | 'fail'; offset?: number };
type Common = { alt: string; caption?: string };
export type TimelineSpec = { cols: string[]; dbLabel: string; steps: { t: string; cells: string[]; db: string; note: string; bad?: boolean }[]; verdict?: string };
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
  | ({ kind: 'timeline' } & TimelineSpec)
);

export const VISUALS: Record<string, VisualSpec> = {
  L1: { kind: 'timeline', alt: 'Two withdrawals of 100 from a balance of 150, step by step', cols: ['Request A (withdraw 100)', 'Request B (withdraw 100)'], dbLabel: 'balance', steps: [
    { t: 't1', cells: ['SELECT balance → 150', ''], db: '150', note: 'A reads the balance: 150. Enough for 100.' },
    { t: 't2', cells: ['', 'SELECT balance → 150'], db: '150', note: 'B reads too, before A has written anything. B also sees 150.' },
    { t: 't3', cells: ['UPDATE balance = 50', ''], db: '50', note: 'A writes 150 − 100 = 50, computed from its own copy.' },
    { t: 't4', cells: ['', 'UPDATE balance = 50'], db: '50 ❌', note: 'B writes 150 − 100 = 50 from ITS copy. 200 was paid out, but the balance only dropped by 100: one update is lost.', bad: true },
  ], verdict: 'Fix: one statement, UPDATE … SET balance = balance − 100 WHERE balance >= 100. B waits for A’s row lock, re-checks, and gets 0 rows.' },
  L2: { kind: 'tree', alt: 'A B-tree lookup reads a few pages', note: 'Index Scan: a few pages, 0.12 ms (Seq Scan: 38 ms)', caption: 'Jump down the sorted tree instead of reading every page.' },
  L3: { kind: 'bars', alt: 'Stale statistics made the plan slow', unit: 'ms', rows: [{ label: 'Nested Loop (stale stats, guessed 1 row)', value: 449 }, { label: 'Hash Join after ANALYZE', value: 149, good: true }], caption: 'Wrong row estimate → wrong join type.' },
  L5: { kind: 'timeline', alt: 'Two signups with the same email, step by step', cols: ['Signup A', 'Signup B'], dbLabel: 'rows with ali@x.com', steps: [
    { t: 't1', cells: ['SELECT … WHERE email = ali@x.com → none', ''], db: '0', note: 'A checks: the email is free.' },
    { t: 't2', cells: ['', 'SELECT … → none'], db: '0', note: 'B checks before A inserts: still free.' },
    { t: 't3', cells: ['INSERT ali@x.com', ''], db: '1', note: 'A inserts.' },
    { t: 't4', cells: ['', 'INSERT ali@x.com'], db: '2 ❌', note: 'B inserts too. Its check happened before A’s insert, so nothing stopped it: two accounts, one email.', bad: true },
  ], verdict: 'Fix: a UNIQUE index on lower(email). The database checks inside the INSERT: B fails with 23505 → return 409.' },
  L6: { kind: 'bars', alt: 'OFFSET reads and throws away rows; keyset jumps', unit: 'ms', rows: [{ label: 'OFFSET 900000', value: 801 }, { label: 'Keyset (cursor)', value: 0.15, good: true }], caption: 'OFFSET walks past every skipped row; keyset seeks straight there.' },
  L7: { kind: 'bars', alt: 'Total money with and without a transaction', unit: 'total', rows: [{ label: 'No transaction, credit fails', value: 1500 }, { label: 'One transaction, credit fails', value: 2000, good: true }], caption: 'Started with 2,000. Without a transaction, 500 vanished.' },
  L8: { kind: 'timeline', alt: 'A report and a transfer running at the same time, step by step', cols: ['Report (READ COMMITTED)', 'Transfer Ali → Sara 500'], dbLabel: 'Ali · Sara', steps: [
    { t: 't1', cells: ['SELECT Ali → 1,000', ''], db: '1,000 · 1,000', note: 'The report reads Ali: 1,000.' },
    { t: 't2', cells: ['', 'Ali −500, Sara +500, COMMIT'], db: '500 · 1,500', note: 'The transfer moves 500 and commits. Total money is still 2,000.' },
    { t: 't3', cells: ['SELECT Sara → 1,500', ''], db: '500 · 1,500', note: 'The report reads Sara. Each statement takes a NEW snapshot, so it sees the committed transfer: 1,500.' },
    { t: 't4', cells: ['total = 2,500', ''], db: '500 · 1,500', note: 'The report adds 1,000 (old Ali) + 1,500 (new Sara) = 2,500. The 500 was counted twice.', bad: true },
  ], verdict: 'Fix: one REPEATABLE READ transaction (one snapshot for all its statements), or one SUM query.' },
  L9: { kind: 'timeline', alt: 'Two transfers locking rows in opposite order, step by step', cols: ['A: Ali → Sara', 'B: Sara → Ali'], dbLabel: 'row locks', steps: [
    { t: 't1', cells: ['UPDATE Ali (locks Ali)', ''], db: 'Ali: A', note: 'A locks Ali’s row.' },
    { t: 't2', cells: ['', 'UPDATE Sara (locks Sara)'], db: 'Ali: A · Sara: B', note: 'B locks Sara’s row.' },
    { t: 't3', cells: ['UPDATE Sara → waits for B', ''], db: 'Ali: A · Sara: B', note: 'A needs Sara, but B holds it. A waits.' },
    { t: 't4', cells: ['', 'UPDATE Ali → waits for A'], db: 'cycle ❌', note: 'B needs Ali, but A holds it. Each waits for the other: a deadlock. Neither can ever finish.', bad: true },
    { t: 't5', cells: ['continues, COMMIT', 'aborted: 40P01'], db: 'Ali: A · Sara: A', note: 'After deadlock_timeout (1 s) Postgres aborts one (B) and releases its locks. A finishes; B must be retried.' },
  ], verdict: 'Fix: always lock rows in the same order (smallest id first), and retry the victim on 40P01.' },
  L10: { kind: 'versions', alt: 'A reader sees the old row version while a writer works', old: 'balance 1,000', neu: 'balance 500', reader: 'B reader', note: 'no wait', caption: 'Readers use the last committed version; writers make a new one.' },
  L11: { kind: 'timeline', alt: 'Two retries with the same idempotency key, step by step', cols: ['Retry 1 (key k1)', 'Retry 2 (key k1)'], dbLabel: 'charges', steps: [
    { t: 't1', cells: ['SELECT key k1 → none', ''], db: '0', note: 'Retry 1 checks: this key was never seen.' },
    { t: 't2', cells: ['', 'SELECT key k1 → none'], db: '0', note: 'Retry 2 checks before retry 1 saves the key: also "never seen".' },
    { t: 't3', cells: ['charge 500, save key', ''], db: '1', note: 'Retry 1 charges and saves the key.' },
    { t: 't4', cells: ['', 'charge 500, save key'], db: '2 ❌', note: 'Retry 2 charges too. A SELECT can’t stop two requests that check at the same moment.', bad: true },
  ], verdict: 'Fix: claim the key FIRST with INSERT … ON CONFLICT DO NOTHING on a UNIQUE index. Only one request gets the row; the other replays the saved response.' },
  L12: { kind: 'counter', alt: 'A loop sends 101 queries, a batch sends 2', rows: [{ label: 'loop', n: 101 }, { label: 'batch', n: 2, good: true }], caption: 'Count the trips to the database, not the lines of code.' },
  L13: { kind: 'timeline', alt: 'A rename with save() during a deposit, step by step', cols: ['Rename request', 'Deposit request'], dbLabel: 'balance in DB', steps: [
    { t: 't1', cells: ['findOneBy → your copy says 1000', ''], db: '1000', note: 'You load Sara’s account. Your object is a COPY: balance 1000.' },
    { t: 't2', cells: ['slow work (300 ms)…', 'UPDATE balance = balance + 500'], db: '1500', note: 'While you wait, a deposit lands. The database says 1500; your copy still says 1000.' },
    { t: 't3', cells: ['name = "Sara Khan"; save() → SELECT: 1500 ≠ your 1000', ''], db: '1500', note: 'save() re-reads the row and compares EVERY column with your copy. Balance “differs” (1500 vs 1000), so save() decides to write it.' },
    { t: 't4', cells: ['UPDATE owner_name = …, balance = 1000', ''], db: '1000 ❌', note: 'save() writes your old 1000 back. The deposit of 500 is gone, and you never touched the balance.', bad: true },
  ], verdict: 'Fix: update({ id }, { ownerName }) sends UPDATE … SET owner_name = $1: balance is never written.' },
  L14: { kind: 'timeline', alt: 'A row lock held while a transaction waits for an email provider', cols: ['Order A (in a transaction)', 'Order B (same mug)'], dbLabel: 'mug stock row', steps: [
    { t: 't1', cells: ['BEGIN; UPDATE stock −1', ''], db: 'locked by A', note: 'A changes the mug’s stock inside a transaction. The row stays locked until A commits.' },
    { t: 't2', cells: ['send email… (500 ms)', 'UPDATE stock −1 → waits'], db: 'locked by A', note: 'A waits 500 ms for the email provider while still holding the lock. B needs the same row, so B waits the whole time.', bad: true },
    { t: 't3', cells: ['COMMIT', ''], db: 'free', note: 'Only now is the lock released.' },
    { t: 't4', cells: ['', 'runs, COMMIT'], db: 'locked by B → free', note: 'B finally runs. 20 orders at once queue up one by one: 10,058 ms, against 549 ms with the email sent after the commit.', bad: true },
  ], verdict: 'Fix: send the email after COMMIT (or from a job). Keep only database work inside the transaction.' },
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
