import { Module } from '@nestjs/common';
import { IsolationController } from './isolation.controller';
import { IsolationService } from './isolation.service';

/** L8 · Isolation levels practice. */
@Module({
  controllers: [IsolationController],
  providers: [IsolationService],
})
export class IsolationModule {}
