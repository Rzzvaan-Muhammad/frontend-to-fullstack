import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { FakeStripe } from './fake-stripe';

/** L11 · Idempotency keys practice. */
@Module({
  controllers: [PaymentsController],
  providers: [PaymentsService, FakeStripe],
})
export class PaymentsModule {}
