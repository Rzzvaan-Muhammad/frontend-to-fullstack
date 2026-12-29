import { MiddlewareConsumer, Module, NestModule, OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ObsController } from './obs.controller';
import { RequestIdMiddleware } from './request-id.middleware';
import { installSlowQueryLog } from './slow-query';

/** L25 · Observability practice. The middleware runs for every route in the app. */
@Module({ controllers: [ObsController] })
export class ObsModule implements NestModule, OnModuleInit {
  constructor(private readonly ds: DataSource) {}

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }

  onModuleInit() {
    installSlowQueryLog(this.ds);
  }
}
