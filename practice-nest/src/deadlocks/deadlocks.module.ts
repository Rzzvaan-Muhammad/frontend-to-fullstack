import { Module } from '@nestjs/common';
import { DeadlocksController } from './deadlocks.controller';
import { DeadlocksService } from './deadlocks.service';

/** L9 · Deadlocks practice. */
@Module({
  controllers: [DeadlocksController],
  providers: [DeadlocksService],
})
export class DeadlocksModule {}
