import {
  BadRequestException,
  Controller,
  DefaultValuePipe,
  Get,
  Param,
  ParseIntPipe,
  Query,
} from '@nestjs/common';
import { ReportsService } from './reports.service';

/** '777,50001' → [777, 50001]. Rejects anything that isn't a list of positive integers. */
function parseIds(raw: string | undefined): number[] {
  const ids = (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number);
  if (ids.length === 0 || ids.length > 100 || ids.some((n) => !Number.isInteger(n) || n < 1)) {
    throw new BadRequestException('ids must be 1–100 comma-separated positive integers, e.g. ?ids=777,50001');
  }
  return ids;
}

@Controller()
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** A buggy. curl 'localhost:3000/reports/pending-per-customer/buggy?ids=777,50001,50002' */
  @Get('reports/pending-per-customer/buggy')
  pendingBuggy(@Query('ids') ids: string) {
    return this.reports.pendingPerCustomerBuggy(parseIds(ids));
  }

  /** A fix (TODO). curl 'localhost:3000/reports/pending-per-customer?ids=777,50001,50002' */
  @Get('reports/pending-per-customer')
  pending(@Query('ids') ids: string) {
    return this.reports.pendingPerCustomer(parseIds(ids));
  }

  /** B (TODO). curl 'localhost:3000/reports/top-spenders?limit=5' */
  @Get('reports/top-spenders')
  topSpenders(@Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number) {
    return this.reports.topSpenders(Math.min(Math.max(limit, 1), 100));
  }

  /** C (TODO). curl 'localhost:3000/reports/latest-order-per-customer?ids=777,778' */
  @Get('reports/latest-order-per-customer')
  latest(@Query('ids') ids: string) {
    return this.reports.latestOrderPerCustomer(parseIds(ids));
  }

  /** D (TODO). curl localhost:3000/customers/777/orders/running-total */
  @Get('customers/:id/orders/running-total')
  runningTotal(@Param('id', ParseIntPipe) id: number) {
    return this.reports.runningTotal(id);
  }
}
