import { Body, Controller, Get, Post } from '@nestjs/common';
import { CacheService } from './cache.service';

/** L21 · Caching.  curl localhost:3040/cache/stats-buggy  (300 ms every time) */
@Controller('cache')
export class CacheController {
  constructor(private readonly svc: CacheService) {}

  @Get('stats-buggy') statsBuggy() { return this.svc.statsBuggy(); }
  @Get('stats') stats() { return this.svc.stats(); }
  @Post('orders') addOrder(@Body() b: { status?: string; total?: number }) { return this.svc.addOrder(String(b?.status ?? 'PENDING'), Number(b?.total ?? 100)); }
  @Get('debug') debug() { return this.svc.debug(); }
  @Post('reset') reset() { return this.svc.reset(); }
}
