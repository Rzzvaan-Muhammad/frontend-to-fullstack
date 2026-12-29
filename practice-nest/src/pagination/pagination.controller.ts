import { Controller, DefaultValuePipe, Get, ParseIntPipe, Query } from '@nestjs/common';
import { PaginationService } from './pagination.service';

const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max);

@Controller('orders/feed')
export class PaginationController {
  constructor(private readonly svc: PaginationService) {}

  /** 1 (ready). curl 'localhost:3040/orders/feed/offset?page=45000' */
  @Get('offset')
  offset(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
  ) {
    return this.svc.feedOffset(clamp(page, 1, 10_000_000), clamp(limit, 1, 100));
  }

  /**
   * 3 (TODO). curl 'localhost:3040/orders/feed'
   *           curl 'localhost:3040/orders/feed?cursor=<nextCursor from the previous response>'
   */
  @Get()
  feed(
    @Query('cursor') cursor: string | undefined,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
  ) {
    return this.svc.feed(cursor || undefined, clamp(limit, 1, 100));
  }
}
