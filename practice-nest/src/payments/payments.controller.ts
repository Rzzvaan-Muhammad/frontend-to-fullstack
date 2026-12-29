import { Body, Controller, Get, Headers, Param, ParseIntPipe, Post, Query, Res } from '@nestjs/common';
import { ChargeDto } from './charge.dto';
import { PaymentsService } from './payments.service';
import { FakeStripe } from './fake-stripe';

/**
 * L11 · Idempotency keys.
 *
 * Every charge endpoint returns { status, body } from the service, and this controller sends
 * that status. A replay must send the SAME status and the SAME body as the first answer.
 *
 *   curl -i -X POST localhost:3040/payments/charge-buggy \
 *        -H 'Content-Type: application/json' -H 'Idempotency-Key: k1' \
 *        -d '{"userId": 7, "amount": 500}'
 */
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly svc: PaymentsService,
    private readonly stripe: FakeStripe,
  ) {}

  /** 1 (ready, BUGGY): SELECT the key → charge → remember the key. Races. */
  @Post('charge-buggy')
  async buggy(
    @Headers('idempotency-key') key: string | undefined,
    @Body() dto: ChargeDto,
    @Res({ passthrough: true }) res: { status(code: number): unknown },
  ) {
    const r = await this.svc.chargeBuggy(key, dto);
    res.status(r.status);
    return r.body;
  }

  /** 3 + 4 (TODO): charge at most once per (userId, key). */
  @Post('charge')
  async charge(
    @Headers('idempotency-key') key: string | undefined,
    @Body() dto: ChargeDto,
    @Res({ passthrough: true }) res: { status(code: number): unknown },
  ) {
    const r = await this.svc.chargeOnce(key, dto);
    res.status(r.status);
    return r.body;
  }

  /** 5 (optional TODO): the same, but the money is taken by FakeStripe (outside the DB). */
  @Post('charge-stripe')
  async chargeStripe(
    @Headers('idempotency-key') key: string | undefined,
    @Body() dto: ChargeDto,
    @Query('crash') crash: string | undefined,
    @Res({ passthrough: true }) res: { status(code: number): unknown },
  ) {
    const r = await this.svc.chargeViaStripe(key, dto, crash === 'true');
    res.status(r.status);
    return r.body;
  }

  /** For the check script: how many times FakeStripe really took money from this user. */
  @Get('stripe-charges/:userId')
  stripeCharges(@Param('userId', ParseIntPipe) userId: number) {
    return { realCharges: this.stripe.realCharges(userId) };
  }
}
