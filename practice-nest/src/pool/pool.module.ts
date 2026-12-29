import { Module } from '@nestjs/common';
import { PoolController } from './pool.controller';
import { PoolService } from './pool.service';
import { ReportsPool } from './reports-pool';

/** L15 · Connection pooling practice. */
@Module({
  controllers: [PoolController],
  providers: [PoolService, ReportsPool],
})
export class PoolModule {}
