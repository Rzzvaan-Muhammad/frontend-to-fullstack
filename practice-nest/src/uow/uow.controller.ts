import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Res } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { countQueries, requestBox } from '../n1/query-counter';
import { UowService } from './uow.service';

/**
 * L13 · Unit of work.  Every response has X-Query-Count (statements, not counting BEGIN/COMMIT).
 *   curl -i localhost:3040/uow/accounts/1/identity
 *   curl -i -X POST localhost:3040/uow/accounts/1/rename-buggy -H 'Content-Type: application/json' -d '{"ownerName":"Ali"}'
 */
@Controller('uow')
export class UowController {
  constructor(private readonly svc: UowService, ds: DataSource) {
    countQueries(ds);
  }

  private async counted<T>(res: any, run: () => Promise<T>) {
    const box = { queries: 0 };
    const t0 = Date.now();
    try {
      return await requestBox.run(box, run);
    } finally {
      res.setHeader('X-Query-Count', String(box.queries));
      res.setHeader('X-Time-Ms', String(Date.now() - t0));
    }
  }

  @Get('accounts/:id/identity')
  identity(@Param('id', ParseIntPipe) id: number, @Res({ passthrough: true }) res: any) {
    return this.counted(res, () => this.svc.identity(id));
  }

  @Post('accounts/:id/deposit')
  deposit(@Param('id', ParseIntPipe) id: number, @Body() b: { amount: number }, @Res({ passthrough: true }) res: any) {
    return this.counted(res, () => this.svc.deposit(id, Number(b?.amount)));
  }

  @Post('accounts/:id/rename-buggy')
  renameBuggy(@Param('id', ParseIntPipe) id: number, @Body() b: { ownerName: string }, @Res({ passthrough: true }) res: any) {
    return this.counted(res, () => this.svc.renameBuggy(id, String(b?.ownerName ?? '')));
  }

  @Post('accounts/:id/rename')
  rename(@Param('id', ParseIntPipe) id: number, @Body() b: { ownerName: string }, @Res({ passthrough: true }) res: any) {
    return this.counted(res, () => this.svc.rename(id, String(b?.ownerName ?? '')));
  }

  @Post('interest-buggy')
  interestBuggy(@Query('branch') branch: string, @Res({ passthrough: true }) res: any) {
    return this.counted(res, () => this.svc.interestBuggy(branch ?? 'main'));
  }

  @Post('interest')
  interest(@Query('branch') branch: string, @Res({ passthrough: true }) res: any) {
    return this.counted(res, () => this.svc.interest(branch ?? 'main'));
  }
}
