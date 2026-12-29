import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/data-source';

/**
 * L23 (given): ONE connection for the whole test file (max: 1).
 * Because every query goes through the same connection, a BEGIN at the start of a test and a ROLLBACK at
 * the end wrap EVERYTHING the code under test does: the database ends exactly as it started.
 */
export const testDs = new DataSource({ ...dataSourceOptions, logging: false, migrations: [], migrationsRun: false, extra: { max: 1 } });
