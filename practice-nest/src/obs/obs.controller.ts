import { Controller, Get, Header, Param, ParseIntPipe, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { legacyLog, log, recentLogs } from './log';
import { metrics } from './metrics';

/**
 * L25 · Observability. All given; your work is in request-id.middleware.ts, metrics.ts and slow-query.ts.
 *   curl -i localhost:3040/obs/customers/7 -H 'X-Request-Id: my-test-1'
 *   curl localhost:3040/metrics
 *   curl 'localhost:3040/obs/logs?requestId=my-test-1'
 */
@Controller()
export class ObsController {
  constructor(private readonly ds: DataSource) {}

  /** BUGGY (ready): the "before" logging. Free text, no request id, no timing, nothing to count. */
  @Get('obs-buggy/report/:customerId')
  async buggyReport(@Param('customerId', ParseIntPipe) customerId: number) {
    legacyLog(`starting report for customer ${customerId}`);
    await new Promise((r) => setTimeout(r, Math.random() * 40)); // requests overlap, like in production
    const [row] = await this.ds.query(`SELECT count(*)::int AS orders FROM orders WHERE customer_id = $1`, [customerId]);
    legacyLog(`report done, ${row.orders} orders`);
    return row;
  }

  /** a normal fast endpoint that logs from inside the handler */
  @Get('obs/customers/:id')
  async customer(@Param('id', ParseIntPipe) id: number) {
    await new Promise((r) => setTimeout(r, Math.random() * 30));
    const [row] = await this.ds.query(`SELECT id, (SELECT count(*)::int FROM orders WHERE customer_id = $1) AS orders FROM customers WHERE id = $1`, [id]);
    log('info', 'customer loaded', { customerId: id, orders: row?.orders ?? null });
    return row ?? { id, orders: null };
  }

  /** slow on purpose (pg_sleep), with a private value in the parameters */
  @Get('obs/slow-report')
  async slowReport() {
    const [row] = await this.ds.query(`SELECT pg_sleep($1), count(*)::int AS customers FROM customers WHERE email <> $2`, [0.25, 'secret-ali@example.com']);
    return { customers: row.customers };
  }

  /** fails on purpose: a 500 */
  @Get('obs/boom')
  boom() {
    throw new Error('boom: payment provider config missing');
  }

  /** for the check script (and you): the last log lines kept in memory */
  @Get('obs/logs')
  logs(@Query('requestId') requestId?: string, @Query('legacy') legacy?: string, @Query('last') last?: string) {
    return recentLogs({ requestId, legacy: legacy === '1', last: last ? Number(last) : undefined });
  }

  /** Prometheus scrapes this. (In production: not public; restrict it to your network.) */
  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4')
  metrics() {
    return metrics.render();
  }
}
