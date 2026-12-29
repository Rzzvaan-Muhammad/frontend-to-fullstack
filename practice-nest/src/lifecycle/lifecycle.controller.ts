import { Body, Controller, Post } from '@nestjs/common';
import { LifecycleService } from './lifecycle.service';

type CheckoutBody = { productId: number; qty?: number; email: string };

/**
 * L14 · Session lifecycle.
 *   curl -X POST localhost:3040/lifecycle/checkout-buggy -H 'Content-Type: application/json' \
 *        -d '{"productId":1,"qty":999,"email":"ali@example.com"}'
 */
@Controller('lifecycle')
export class LifecycleController {
  constructor(private readonly svc: LifecycleService) {}

  @Post('checkout-buggy')
  checkoutBuggy(@Body() b: CheckoutBody) {
    return this.svc.checkoutBuggy(Number(b.productId), Number(b.qty ?? 1), String(b.email));
  }

  @Post('checkout')
  checkout(@Body() b: CheckoutBody) {
    return this.svc.checkout(Number(b.productId), Number(b.qty ?? 1), String(b.email));
  }

  @Post('receipt-buggy')
  receiptBuggy(@Body() b: CheckoutBody) {
    return this.svc.receiptBuggy(Number(b.productId), String(b.email));
  }

  @Post('receipt')
  receipt(@Body() b: CheckoutBody) {
    return this.svc.receipt(Number(b.productId), String(b.email));
  }
}
