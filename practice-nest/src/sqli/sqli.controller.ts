import { Controller, Get, Query } from '@nestjs/common';
import { SqliService } from './sqli.service';

/**
 * L20 · SQL injection.
 *   curl -G localhost:3040/sqli-buggy/customers --data-urlencode "email=' OR '1'='1"
 */
@Controller()
export class SqliController {
  constructor(private readonly svc: SqliService) {}

  @Get('sqli-buggy/customers') findBuggy(@Query('email') email = '') { return this.svc.findBuggy(email); }
  @Get('sqli-buggy/orders') sortBuggy(@Query('sort') sort = 'id', @Query('dir') dir = 'asc') { return this.svc.sortBuggy(sort, dir); }
  @Get('sqli-buggy/search') searchBuggy(@Query('q') q = '') { return this.svc.searchBuggy(q); }

  @Get('sqli/customers') find(@Query('email') email = '') { return this.svc.find(email); }
  @Get('sqli/orders') sort(@Query('sort') sort = 'id', @Query('dir') dir = 'asc') { return this.svc.sort(sort, dir); }
  @Get('sqli/search') search(@Query('q') q = '') { return this.svc.search(q); }
}
