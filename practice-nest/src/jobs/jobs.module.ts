import { Module } from '@nestjs/common';
import { FakeMailer } from './fake-mailer';
import { JobsController } from './jobs.controller';
import { JobsService } from './jobs.service';

/** L22 · Background jobs and the outbox. */
@Module({ controllers: [JobsController], providers: [JobsService, FakeMailer] })
export class JobsModule {}
