import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Wallet } from '../wallets/wallet.entity';
import { TransfersController } from './transfers.controller';
import { TransfersService } from './transfers.service';

/** L7 · ACID practice: money transfers between wallets. */
@Module({
  imports: [TypeOrmModule.forFeature([Wallet])],
  controllers: [TransfersController],
  providers: [TransfersService],
})
export class TransfersModule {}
