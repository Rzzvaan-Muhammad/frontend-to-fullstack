import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post } from '@nestjs/common';
import { ResetDto, WithdrawDto } from './dto/withdraw.dto';
import { WalletsService } from './wallets.service';

@Controller('wallets')
export class WalletsController {
  constructor(private readonly wallets: WalletsService) {}

  @Post(':id/reset')
  @HttpCode(200)
  reset(@Param('id', ParseIntPipe) id: number, @Body() body: ResetDto) {
    return this.wallets.reset(id, body.balance);
  }

  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number) {
    return this.wallets.get(id);
  }

  @Post(':id/withdraw/buggy')
  @HttpCode(200)
  buggy(@Param('id', ParseIntPipe) id: number, @Body() body: WithdrawDto) {
    return this.wallets.withdrawBuggy(id, body.amount);
  }

  @Post(':id/withdraw/atomic')
  @HttpCode(200)
  atomic(@Param('id', ParseIntPipe) id: number, @Body() body: WithdrawDto) {
    return this.wallets.withdrawAtomic(id, body.amount);
  }

  @Post(':id/withdraw/pessimistic')
  @HttpCode(200)
  pessimistic(@Param('id', ParseIntPipe) id: number, @Body() body: WithdrawDto) {
    return this.wallets.withdrawPessimistic(id, body.amount);
  }

  @Post(':id/withdraw/optimistic')
  @HttpCode(200)
  optimistic(@Param('id', ParseIntPipe) id: number, @Body() body: WithdrawDto) {
    return this.wallets.withdrawOptimistic(id, body.amount);
  }
}
