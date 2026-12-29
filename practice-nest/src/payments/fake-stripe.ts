import { Injectable } from '@nestjs/common';

/**
 * L11 step 5 (optional, given): a pretend payment provider that lives OUTSIDE your database.
 *
 * Like the real Stripe API:
 *  - every call is slow (STRIPE_DELAY_MS, default 1000 ms): it's a network call
 *  - it accepts its OWN idempotency key: the same key twice returns the ORIGINAL charge, no new money taken
 *  - a ROLLBACK in your database can't undo it
 *
 * `realCharges(userId)` counts how many times money was really taken (the check script reads it).
 */
@Injectable()
export class FakeStripe {
  private byKey = new Map<string, { id: string; amount: number; userId: number }>();
  private taken: { userId: number; amount: number }[] = [];
  private seq = 0;

  async charge(params: { userId: number; amount: number; idempotencyKey: string }) {
    await new Promise((r) => setTimeout(r, Number(process.env.STRIPE_DELAY_MS ?? 1000)));
    const seen = this.byKey.get(params.idempotencyKey);
    if (seen) return { ...seen, replayed: true };
    const ch = { id: `ch_${++this.seq}`, amount: params.amount, userId: params.userId };
    this.byKey.set(params.idempotencyKey, ch);
    this.taken.push({ userId: params.userId, amount: params.amount });
    return { ...ch, replayed: false };
  }

  realCharges(userId: number) {
    return this.taken.filter((t) => t.userId === userId).length;
  }
}
