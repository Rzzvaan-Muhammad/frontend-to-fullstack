import { Body, Controller, Post } from '@nestjs/common';
import { IsInt, Min } from 'class-validator';
import { DeadlocksService } from './deadlocks.service';

class TransferBody {
  @IsInt()
  from: number;

  @IsInt()
  to: number;

  @IsInt()
  @Min(1)
  amount: number;
}

class FeeBody {
  @IsInt()
  walletId: number;

  @IsInt()
  @Min(1)
  amount: number;
}

@Controller()
export class DeadlocksController {
  constructor(private readonly svc: DeadlocksService) {}

  /** 1 (ready, buggy). curl -X POST localhost:3040/transfers/deadlock-prone -H 'content-type: application/json' -d '{"from":9301,"to":9302,"amount":10}' */
  @Post('transfers/deadlock-prone')
  prone(@Body() b: TransferBody) {
    return this.svc.transferDeadlockProne(b.from, b.to, b.amount);
  }

  /** 2 + 3 (TODO). Same body. */
  @Post('transfers/ordered')
  ordered(@Body() b: TransferBody) {
    return this.svc.transferOrdered(b.from, b.to, b.amount);
  }

  /** 4 (ready, buggy). curl -X POST localhost:3040/fees/buggy -H 'content-type: application/json' -d '{"walletId":9301,"amount":1}' */
  @Post('fees/buggy')
  feeBuggy(@Body() b: FeeBody) {
    return this.svc.chargeFeeBuggy(b.walletId, b.amount);
  }

  /** 4 (TODO). Same body. */
  @Post('fees')
  fee(@Body() b: FeeBody) {
    return this.svc.chargeFee(b.walletId, b.amount);
  }
}
