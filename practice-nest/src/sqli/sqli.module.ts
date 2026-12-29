import { Module } from '@nestjs/common';
import { SqliController } from './sqli.controller';
import { SqliService } from './sqli.service';

/** L20 · SQL injection practice. */
@Module({ controllers: [SqliController], providers: [SqliService] })
export class SqliModule {}
