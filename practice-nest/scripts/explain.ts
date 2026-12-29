/**
 * Runs EXPLAIN (ANALYZE, BUFFERS) on a set of queries and prints a summary table.
 *
 *   npm run explain                         L2 queries (indexes)
 *   npm run explain -- --set=l3             L3 queries (joins, sorts, stale statistics)
 *   npm run explain -- --set=l3 --full      also print every full plan
 *   npm run explain -- --set=l3 --work-mem=4MB   run with a smaller work_mem (sort/hash memory)
 *
 * The SQL comes from src/orders/orders.queries.ts, the same builders the endpoints use,
 * so you measure exactly what the API runs.
 *
 * Reading the table:
 *   Plan       the steps Postgres chose, top-down (joins, scans, sorts). Read the full plan bottom-up.
 *   Est rows   the planner's GUESS for the top step (from table statistics)
 *   Act rows   what REALLY came out of the top step
 *   Max loops  the most times any single step ran (a huge number inside a Nested Loop = trouble)
 *   Pages      8 KB pages touched (Buffers: shared hit + read). Fewer is better.
 *   Time       real execution time in ms (ANALYZE really runs the query)
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';
import { ExplainQuery, L2_QUERIES, L3_QUERIES } from '../src/orders/orders.queries';

type PlanNode = {
  'Node Type': string;
  'Relation Name'?: string;
  'Index Name'?: string;
  'Plan Rows': number;
  'Actual Rows': number;
  'Actual Loops': number;
  'Shared Hit Blocks'?: number;
  'Shared Read Blocks'?: number;
  'Sort Method'?: string;
  'Sort Space Type'?: string;
  'Hash Batches'?: number;
  Plans?: PlanNode[];
};

/** Describe the steps that matter: joins, scans, sorts, hashes. */
function steps(node: PlanNode, out: string[] = []): string[] {
  const t = node['Node Type'];
  if (t.includes('Join') || t === 'Nested Loop') {
    out.push(t);
  } else if (t.includes('Scan')) {
    const on = node['Index Name'] ?? node['Relation Name'] ?? '';
    out.push(on ? `${t} (${on})` : t);
  } else if (t === 'Sort') {
    out.push(`Sort [${node['Sort Method'] ?? '?'}, ${node['Sort Space Type'] ?? '?'}]`);
  } else if (t === 'Hash' && (node['Hash Batches'] ?? 1) > 1) {
    out.push(`Hash [${node['Hash Batches']} batches]`);
  }
  for (const child of node.Plans ?? []) steps(child, out);
  return out;
}

function maxLoops(node: PlanNode): number {
  return Math.max(node['Actual Loops'], ...(node.Plans ?? []).map(maxLoops));
}

async function main() {
  const args = process.argv.slice(2);
  const full = args.includes('--full');
  const set = (args.find((a) => a.startsWith('--set=')) ?? '--set=l2').split('=')[1];
  const workMem = args.find((a) => a.startsWith('--work-mem='))?.split('=')[1];
  const queries: ExplainQuery[] = set === 'l3' ? L3_QUERIES : L2_QUERIES;

  const ds = new DataSource({ ...dataSourceOptions, logging: false });
  await ds.initialize();
  // One connection for everything, so a SET (like work_mem) applies to every EXPLAIN below.
  const qr = ds.createQueryRunner();
  await qr.connect();
  if (workMem) {
    if (!/^\d+(kB|MB|GB)$/.test(workMem)) throw new Error(`--work-mem must look like 4MB, got ${workMem}`);
    await qr.query(`SET work_mem = '${workMem}'`);
  }
  const [{ work_mem }] = await qr.query('SHOW work_mem');

  const rows: { query: string; plan: string; est: number; act: number; loops: number; pages: number; ms: number }[] = [];

  for (const q of queries) {
    const [sql, params] = q.build(ds).getQueryAndParameters();

    // Run once untimed so the data is in memory, making timings fair between attempts.
    // (Skipped for queries that return huge results.)
    if (q.warmup !== false) await qr.query(sql, params);

    const res = await qr.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`, params);
    const raw = res[0]['QUERY PLAN'];
    const doc = (typeof raw === 'string' ? JSON.parse(raw) : raw)[0];
    const root: PlanNode = doc.Plan;

    rows.push({
      query: q.name,
      plan: steps(root).join(' + '),
      est: Math.round(root['Plan Rows']),
      act: root['Actual Rows'] * root['Actual Loops'],
      loops: maxLoops(root),
      pages: (root['Shared Hit Blocks'] ?? 0) + (root['Shared Read Blocks'] ?? 0),
      ms: doc['Execution Time'],
    });

    if (full) {
      const text = await qr.query(`EXPLAIN (ANALYZE, BUFFERS) ${sql}`, params);
      console.log(`\n===== ${q.name}\n${sql}\n`);
      console.log(text.map((r: Record<string, string>) => r['QUERY PLAN']).join('\n'));
    }
  }

  const qw = Math.max(...rows.map((r) => r.query.length), 5);
  const pw = Math.max(...rows.map((r) => r.plan.length), 4);
  const num = (n: number) => n.toLocaleString('en-US');
  console.log(`\nwork_mem = ${work_mem}\n`);
  console.log(
    `${'Query'.padEnd(qw)}  ${'Plan'.padEnd(pw)}  ${'Est rows'.padStart(9)}  ${'Act rows'.padStart(9)}  ${'Max loops'.padStart(9)}  ${'Pages'.padStart(7)}  ${'Time ms'.padStart(9)}`,
  );
  console.log('-'.repeat(qw + pw + 58));
  for (const r of rows) {
    const off = r.act > 0 && (r.est / r.act > 10 || r.act / Math.max(r.est, 1) > 10) ? '  ⚠ estimate off >10×' : '';
    console.log(
      `${r.query.padEnd(qw)}  ${r.plan.padEnd(pw)}  ${num(r.est).padStart(9)}  ${num(r.act).padStart(9)}  ${num(r.loops).padStart(9)}  ${num(r.pages).padStart(7)}  ${r.ms.toFixed(2).padStart(9)}${off}`,
    );
  }

  const idx = await qr.query(
    `SELECT indexrelname AS name, pg_size_pretty(pg_relation_size(indexrelid)) AS size
       FROM pg_stat_user_indexes WHERE relname IN ('orders', 'customers') ORDER BY 1`,
  );
  console.log(`\nIndexes on orders/customers: ${idx.map((i: any) => `${i.name} (${i.size})`).join(', ')}`);
  await qr.release();
  await ds.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
