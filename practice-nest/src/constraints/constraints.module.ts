import { Module } from '@nestjs/common';
import { ConstraintsController } from './constraints.controller';
import { ConstraintsService } from './constraints.service';

/** L5 · Constraints as correctness practice. */
@Module({
  controllers: [ConstraintsController],
  providers: [ConstraintsService],
})
export class ConstraintsModule {}
