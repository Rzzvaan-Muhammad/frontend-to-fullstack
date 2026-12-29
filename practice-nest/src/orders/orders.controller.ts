import { Controller, DefaultValuePipe, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { OrdersService } from './orders.service';

const clamp = (n: number, max: number) => Math.min(Math.max(n, 1), max);

@Controller()
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  /** curl 'localhost:3000/customers/by-email?email=user777@example.com' */
  @Get('customers/by-email')
  byEmail(@Query('email') email: string) {
    return this.orders.byEmail(email ?? '');
  }

  /** curl localhost:3000/customers/777/orders */
  @Get('customers/:id/orders')
  latestForCustomer(
    @Param('id', ParseIntPipe) id: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
  ) {
    return this.orders.latestForCustomer(id, clamp(limit, 100));
  }

  /** L3 join. curl 'localhost:3000/orders/with-email?status=PENDING&limit=5' */
  @Get('orders/with-email')
  withEmail(
    @Query('status', new DefaultValuePipe('PENDING')) status: string,
    @Query('limit', new DefaultValuePipe(100), ParseIntPipe) limit: number,
  ) {
    return this.orders.withEmail(status.toUpperCase(), clamp(limit, 500));
  }

  /** curl localhost:3000/orders/pending */
  @Get('orders/pending')
  pending(@Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number) {
    return this.orders.pending(clamp(limit, 200));
  }
}
