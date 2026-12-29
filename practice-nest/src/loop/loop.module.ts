import { Module } from '@nestjs/common';
import { LoopController } from './loop.controller';
import { LoopService } from './loop.service';

/** L17 · The event loop practice. */
@Module({ controllers: [LoopController], providers: [LoopService] })
export class LoopModule {}
