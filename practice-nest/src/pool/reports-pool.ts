import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../data-source';

/**
 * L15 step 3 (TODO): a SEPARATE, small pool just for slow reports (the "bulkhead" pattern).
 *
 * Today reports share the app's main pool (max 10). Thirty slow reports take all 10 connections, and a
 * 1 ms request (login, health check) waits behind them for seconds. A second pool puts a wall between them:
 * reports can only ever use their own few connections, and the main pool stays free for everything else.
 *
 * Build it in get():
 *   - create it once and keep it (lazy: the first call creates and initializes it)
 *       new DataSource({
 *         ...dataSourceOptions,
 *         migrations: [], migrationsRun: false,   // this pool runs no migrations
 *         logging: false,
 *         extra: {
 *           max: 3,                               // at most 3 report queries at once
 *           connectionTimeoutMillis: 1000,        // a 4th report waits at most 1 s for a connection, then errors
 *           application_name: 'practice-reports', // so you (and the check) can see these in pg_stat_activity
 *         },
 *       })
 *   - await ds.initialize() the first time, then return the same DataSource every time
 * Careful: two requests arriving together must not create two pools: keep the Promise, not just the result.
 *
 * Total connections now: 10 (main) + 3 (reports) per app instance. Count that against max_connections (100).
 */
@Injectable()
export class ReportsPool implements OnModuleDestroy {
  private ds?: Promise<DataSource>;

  async get(): Promise<DataSource> {
    throw new Error('TODO L15 step 3: create the reports pool (max 3, connectionTimeoutMillis 1000)');
  }

  async onModuleDestroy() {
    if (this.ds) await (await this.ds).destroy();
  }
}

void DataSource;
void dataSourceOptions;
