import 'reflect-metadata';
import 'dotenv/config';
import { DataSource, DataSourceOptions } from 'typeorm';
import { Wallet } from './wallets/wallet.entity';
import { Customer } from './orders/customer.entity';
import { Order } from './orders/order.entity';

// Shared by the Nest app (app.module.ts) and the TypeORM migration CLI (npm run migration:run).
export const dataSourceOptions: DataSourceOptions = {
  type: 'postgres',
  url: process.env.DATABASE_URL ?? 'postgres://practice:practice@localhost:5433/practice_nest',
  entities: [Wallet, Customer, Order],
  migrations: [__dirname + '/migrations/*.{ts,js}'],
  // Each migration runs in its own transaction, so one migration can opt out with
  // `transaction = false` (needed for CREATE INDEX CONCURRENTLY). TypeORM's default, 'all',
  // wraps every pending migration in ONE transaction and forbids that opt-out.
  migrationsTransactionMode: 'each',
  synchronize: false, // never true: the schema changes only through migrations
  logging: ['query', 'error'], // print every SQL statement while learning
  maxQueryExecutionTime: 100,
  extra: { max: 10 }, // connection pool size, same as the FastAPI app
};

export default new DataSource(dataSourceOptions);
