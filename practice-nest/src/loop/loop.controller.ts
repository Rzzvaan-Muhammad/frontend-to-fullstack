import { Body, Controller, Get, Post } from '@nestjs/common';
import { LoopService } from './loop.service';

/**
 * L17 · The event loop.
 *   curl -X POST localhost:3040/loop/hash-sync -H 'Content-Type: application/json' -d '{"password":"pw"}' &
 *   curl localhost:3040/loop/ping      ← waits for the hash
 */
@Controller('loop')
export class LoopController {
  constructor(private readonly svc: LoopService) {}

  @Get('ping')
  ping() { return this.svc.ping(); }

  @Post('hash-sync')
  hashSync(@Body() b: { password?: string }) { return this.svc.hashSync(String(b?.password ?? 'pw')); }

  @Post('hash')
  hash(@Body() b: { password?: string }) { return this.svc.hash(String(b?.password ?? 'pw')); }

  @Get('dashboard-buggy')
  dashboardBuggy() { return this.svc.dashboardBuggy(); }

  @Get('dashboard')
  dashboard() { return this.svc.dashboard(); }
}
