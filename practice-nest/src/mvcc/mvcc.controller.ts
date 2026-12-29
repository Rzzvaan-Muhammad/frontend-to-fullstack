import { Controller, Get, Param, ParseBoolPipe, ParseIntPipe, DefaultValuePipe, Query } from '@nestjs/common';
import { MvccService } from './mvcc.service';

@Controller('mvcc')
export class MvccController {
  constructor(private readonly svc: MvccService) {}

  /** 1 (ready). curl localhost:3040/mvcc/row-versions/1 */
  @Get('row-versions/:id')
  rowVersions(@Param('id', ParseIntPipe) id: number) {
    return this.svc.rowVersions(id);
  }

  /** 2 (ready, LEAKS). curl localhost:3040/mvcc/reports/leaky   (add ?details=true for the path that commits) */
  @Get('reports/leaky')
  leaky(@Query('details', new DefaultValuePipe(false), ParseBoolPipe) details: boolean) {
    return this.svc.reportLeaky(details);
  }

  /** 3 (TODO). curl localhost:3040/mvcc/reports/safe */
  @Get('reports/safe')
  safe(@Query('details', new DefaultValuePipe(false), ParseBoolPipe) details: boolean) {
    return this.svc.reportSafe(details);
  }
}
