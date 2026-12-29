import { Module } from '@nestjs/common';
import { LifecycleController } from './lifecycle.controller';
import { LifecycleService } from './lifecycle.service';
import { OrdersL14Service, StockService } from './shop.services';

/** L14 · Session lifecycle per request. */
@Module({
  controllers: [LifecycleController],
  providers: [LifecycleService, OrdersL14Service, StockService],
})
export class LifecycleModule {}
