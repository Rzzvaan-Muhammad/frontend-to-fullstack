import { Controller, Get, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { dataSourceOptions } from './data-source';
import { WalletsModule } from './wallets/wallets.module';
import { OrdersModule } from './orders/orders.module';
import { ReportsModule } from './reports/reports.module';
import { ConstraintsModule } from './constraints/constraints.module';
import { PaginationModule } from './pagination/pagination.module';
import { TransfersModule } from './transfers/transfers.module';
import { IsolationModule } from './isolation/isolation.module';
import { DeadlocksModule } from './deadlocks/deadlocks.module';
import { MvccModule } from './mvcc/mvcc.module';
import { PaymentsModule } from './payments/payments.module';
import { N1Module } from './n1/n1.module';
import { UowModule } from './uow/uow.module';
import { LifecycleModule } from './lifecycle/lifecycle.module';
import { PoolModule } from './pool/pool.module';
import { LoopModule } from './loop/loop.module';
import { RestModule } from './rest/rest.module';
import { AuthModule } from './auth/auth.module';
import { SqliModule } from './sqli/sqli.module';
import { CacheModule } from './cache/cache.module';
import { JobsModule } from './jobs/jobs.module';
import { ReplicaModule } from './replica/replica.module';
import { ObsModule } from './obs/obs.module';

@Controller()
class HealthController {
  @Get('health')
  health() {
    return { status: 'ok' };
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRoot({ ...dataSourceOptions, autoLoadEntities: true }), // autoLoadEntities: entities from forFeature() (L13+) register themselves
    WalletsModule,
    OrdersModule,
    ReportsModule,
    ConstraintsModule,
    PaginationModule,
    TransfersModule,
    IsolationModule,
    DeadlocksModule,
    MvccModule,
    PaymentsModule,
    N1Module,
    UowModule,
    LifecycleModule,
    PoolModule,
    LoopModule,
    RestModule,
    AuthModule,
    SqliModule,
    CacheModule,
    JobsModule,
    ReplicaModule,
    ObsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
