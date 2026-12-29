import { Body, Controller, Get, Headers, Param, ParseIntPipe, Put, Res } from '@nestjs/common';
import { ReplicaService } from './replica.service';

/**
 * L24 · Read replicas. The X-Read-From response header says which database answered.
 *   curl -X PUT localhost:3040/replica-buggy/profiles/1 -H 'Content-Type: application/json' -d '{"name":"Ali Khan"}'
 *   curl -i localhost:3040/replica-buggy/profiles/1        ← still "Ali" for ~2 s
 */
@Controller()
export class ReplicaController {
  constructor(private readonly svc: ReplicaService) {}

  @Put('replica-buggy/profiles/:id')
  updateBuggy(@Param('id', ParseIntPipe) id: number, @Body() b: { name: string }) { return this.svc.updateBuggy(id, String(b?.name)); }

  @Get('replica-buggy/profiles/:id')
  async getBuggy(@Param('id', ParseIntPipe) id: number, @Res({ passthrough: true }) res: any) {
    const r = await this.svc.getBuggy(id);
    res.setHeader('X-Read-From', r.readFrom);
    return r.profile;
  }

  @Put('replica/profiles/:id')
  update(@Param('id', ParseIntPipe) id: number, @Body() b: { name: string }, @Headers('x-user') user = 'anonymous') {
    return this.svc.update(id, String(b?.name), user);
  }

  @Get('replica/profiles/:id')
  async get(@Param('id', ParseIntPipe) id: number, @Headers('x-user') user = 'anonymous', @Res({ passthrough: true }) res: any) {
    const r = await this.svc.get(id, user);
    res.setHeader('X-Read-From', r.readFrom);
    return r.profile;
  }

  @Get('replica/lag')
  lag() { return this.svc.lag(); }
}
