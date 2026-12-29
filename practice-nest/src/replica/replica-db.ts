import { Injectable, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../data-source';

/**
 * L24 (given): a connection pool to the READ REPLICA (a second Postgres that copies the primary through
 * streaming replication, here on port 5434, applying changes 2 s late so lag is easy to see).
 * Start it with:  docker compose up -d replica   (see docs/lessons/L24-read-replicas.md)
 * Writes on it fail: "cannot execute UPDATE in a read-only transaction".
 */
@Injectable()
export class ReplicaDb implements OnModuleDestroy {
  private ds?: Promise<DataSource>;

  async get(): Promise<DataSource> {
    this.ds ??= new DataSource({
      ...dataSourceOptions,
      // same database and user as the primary, on the replica's port (or REPLICA_URL if you set one)
      url: process.env.REPLICA_URL ?? String((dataSourceOptions as any).url).replace(/:(\d+)\//, `:${process.env.REPLICA_PORT ?? 5434}/`),
      migrations: [], migrationsRun: false, logging: false,
      extra: { max: 5, connectionTimeoutMillis: 2000, application_name: 'practice-replica-reads' },
    } as any).initialize().catch((e) => {
      this.ds = undefined;
      throw new ServiceUnavailableException(`replica not reachable on port ${process.env.REPLICA_PORT ?? 5434}: start it with "docker compose up -d replica" (${e.message})`);
    });
    return this.ds;
  }

  async onModuleDestroy() {
    if (this.ds) await (await this.ds.catch(() => null))?.destroy();
  }
}
