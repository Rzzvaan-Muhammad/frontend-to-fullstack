import { Body, Controller, Post } from '@nestjs/common';
import { IsIn, IsInt, IsOptional, Min } from 'class-validator';
import { TransfersService, FailPoint } from './transfers.service';

export class TransferDto {
  @IsInt()
  from: number;

  @IsInt()
  to: number;

  @IsInt()
  @Min(1)
  amount: number;

  /** Only for the check script: simulate a crash at this point. */
  @IsOptional()
  @IsIn(['afterDebit', 'afterCredit'])
  failAt?: FailPoint;
}

@Controller('transfers')
export class TransfersController {
  constructor(private readonly svc: TransfersService) {}

  /**
   * 1 (ready, buggy). curl -X POST localhost:3040/transfers/buggy \
   *   -H 'content-type: application/json' -d '{"from":9001,"to":9002,"amount":300,"failAt":"afterDebit"}'
   */
  @Post('buggy')
  buggy(@Body() dto: TransferDto) {
    return this.svc.transferBuggy(dto);
  }

  /** 3 (ready, buggy: you fix it in the service). Same body. */
  @Post('trap')
  trap(@Body() dto: TransferDto) {
    return this.svc.transferTrap(dto);
  }

  /** 2 + 4 (TODO). Same body. */
  @Post()
  transfer(@Body() dto: TransferDto) {
    return this.svc.transfer(dto);
  }
}
