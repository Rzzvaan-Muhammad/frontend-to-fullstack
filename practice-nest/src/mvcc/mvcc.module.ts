import { Module } from '@nestjs/common';
import { MvccController } from './mvcc.controller';
import { MvccService } from './mvcc.service';

/** L10 · MVCC practice. */
@Module({
  controllers: [MvccController],
  providers: [MvccService],
})
export class MvccModule {}
