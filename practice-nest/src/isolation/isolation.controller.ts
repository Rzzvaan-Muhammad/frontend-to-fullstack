import { BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { IsInt, Min } from 'class-validator';
import { IsolationService } from './isolation.service';

class AmountDto {
  @IsInt()
  @Min(1)
  amount: number;
}

function parseIds(raw?: string): number[] {
  const ids = (raw ?? '').split(',').filter(Boolean).map(Number);
  if (!ids.length || ids.length > 50 || ids.some((n) => !Number.isInteger(n) || n < 1))
    throw new BadRequestException('ids must be 1–50 comma-separated integers, e.g. ?ids=9101,9102');
  return ids;
}

@Controller()
export class IsolationController {
  constructor(private readonly svc: IsolationService) {}

  /** A buggy. curl 'localhost:3040/reports/total-money/buggy?ids=9101,9102,9103,9104' */
  @Get('reports/total-money/buggy')
  totalBuggy(@Query('ids') ids: string) {
    return this.svc.totalMoneyBuggy(parseIds(ids));
  }

  /** A (TODO). Same query string. */
  @Get('reports/total-money')
  total(@Query('ids') ids: string) {
    return this.svc.totalMoney(parseIds(ids));
  }

  /** B ready (40001 → 500). curl -X POST localhost:3040/wallets/9101/withdraw/rr -H 'content-type: application/json' -d '{"amount":100}' */
  @Post('wallets/:id/withdraw/rr')
  withdrawRR(@Param('id', ParseIntPipe) id: number, @Body() dto: AmountDto) {
    return this.svc.withdrawRR(id, dto.amount);
  }

  /** B (TODO). Same body. */
  @Post('wallets/:id/withdraw/safe')
  withdrawSafe(@Param('id', ParseIntPipe) id: number, @Body() dto: AmountDto) {
    return this.svc.withdrawSafe(id, dto.amount);
  }

  /** C buggy. curl -X POST localhost:3040/doctors/9201/off-call/buggy */
  @Post('doctors/:id/off-call/buggy')
  offCallBuggy(@Param('id', ParseIntPipe) id: number) {
    return this.svc.offCallBuggy(id);
  }

  /** C (TODO). */
  @Post('doctors/:id/off-call')
  offCall(@Param('id', ParseIntPipe) id: number) {
    return this.svc.offCallSafe(id);
  }
}
