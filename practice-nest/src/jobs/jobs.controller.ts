import { Body, Controller, Post, Query } from '@nestjs/common';
import { JobsService } from './jobs.service';

/**
 * L22 · Background jobs.
 *   curl -X POST localhost:3040/jobs/signup -H 'Content-Type: application/json' -d '{"email":"ali@example.com"}'
 *   curl -X POST localhost:3040/jobs/work-once        ← one worker round (run it in a loop, or several at once)
 */
@Controller()
export class JobsController {
  constructor(private readonly svc: JobsService) {}

  @Post('jobs-buggy/signup') signupBuggy(@Body() b: { email: string }) { return this.svc.signupBuggy(String(b?.email)); }
  @Post('jobs/signup') signup(@Body() b: { email: string }) { return this.svc.signup(String(b?.email)); }
  @Post('jobs/work-once') workOnce(@Query('batch') batch?: string) { return this.svc.workOnce(Number(batch ?? 5)); }
}
