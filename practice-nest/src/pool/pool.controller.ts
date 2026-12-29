import { Controller, Get, Post } from '@nestjs/common';
import { PoolService } from './pool.service';

/**
 * L15 · Connection pooling.
 *   curl localhost:3040/pool/ping
 *   for i in $(seq 30); do curl -s -X POST localhost:3040/pool/report-buggy & done; curl localhost:3040/pool/ping
 */
@Controller('pool')
export class PoolController {
  constructor(private readonly svc: PoolService) {}

  @Get('ping')
  ping() {
    return this.svc.ping();
  }

  @Post('report-buggy')
  reportBuggy() {
    return this.svc.reportBuggy();
  }

  @Post('report')
  report() {
    return this.svc.report();
  }
}
