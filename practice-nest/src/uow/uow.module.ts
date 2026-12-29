import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Account } from './account.entity';
import { UowController } from './uow.controller';
import { UowService } from './uow.service';

/** L13 · Unit of work / identity map practice. */
@Module({
  imports: [TypeOrmModule.forFeature([Account])],
  controllers: [UowController],
  providers: [UowService],
})
export class UowModule {}
