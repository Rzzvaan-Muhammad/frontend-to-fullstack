import { Body, Controller, Post } from '@nestjs/common';
import { CreateOrderDto, SignupDto } from './constraints.dto';
import { ConstraintsService } from './constraints.service';

@Controller()
export class ConstraintsController {
  constructor(private readonly svc: ConstraintsService) {}

  /**
   * 1 buggy. curl -X POST localhost:3040/customers/buggy \
   *   -H 'content-type: application/json' -d '{"email":"ali@example.com"}'
   */
  @Post('customers/buggy')
  signupBuggy(@Body() dto: SignupDto) {
    return this.svc.signupBuggy(dto.email);
  }

  /** 3 (TODO). Same body as above. */
  @Post('customers')
  signup(@Body() dto: SignupDto) {
    return this.svc.signup(dto.email);
  }

  /**
   * 4 (TODO). curl -X POST localhost:3040/orders \
   *   -H 'content-type: application/json' -d '{"customerId":777,"total":500,"status":"PENDING"}'
   */
  @Post('orders')
  createOrder(@Body() dto: CreateOrderDto) {
    return this.svc.createOrder({
      customerId: dto.customerId,
      total: dto.total,
      status: dto.status ?? 'PENDING',
    });
  }
}
