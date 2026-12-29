import { Controller, DefaultValuePipe, Get, ParseIntPipe, Query, Res } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { N1Service, CustomerWithOrders } from './n1.service';
import { countQueries, requestBox } from './query-counter';

/**
 * L12 · N+1 hands-on.
 *   curl -i 'localhost:3040/n1/customers-buggy?limit=5'      ← look at the X-Query-Count header
 */
@Controller('n1')
export class N1Controller {
  constructor(
    private readonly svc: N1Service,
    ds: DataSource,
  ) {
    countQueries(ds);
  }

  private async counted(res: { setHeader(k: string, v: string): unknown }, run: () => Promise<CustomerWithOrders[]>) {
    const box = { queries: 0 };
    const t0 = Date.now();
    const body = await requestBox.run(box, run);
    res.setHeader('X-Query-Count', String(box.queries));
    res.setHeader('X-Time-Ms', String(Date.now() - t0));
    return body;
  }

  @Get('customers-buggy')
  buggy(@Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number, @Res({ passthrough: true }) res: any) {
    return this.counted(res, () => this.svc.customersBuggy(Math.min(limit, 500)));
  }

  @Get('customers-join')
  join(@Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number, @Res({ passthrough: true }) res: any) {
    return this.counted(res, () => this.svc.customersJoin(Math.min(limit, 500)));
  }

  @Get('customers-batch')
  batch(@Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number, @Res({ passthrough: true }) res: any) {
    return this.counted(res, () => this.svc.customersBatch(Math.min(limit, 500)));
  }

  @Get('feed')
  feed(@Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number, @Res({ passthrough: true }) res: any) {
    return this.counted(res, () => this.svc.feed(Math.min(limit, 500)));
  }
}
