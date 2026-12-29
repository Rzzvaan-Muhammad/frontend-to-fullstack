import { Injectable, NotImplementedException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { Wallet } from '../wallets/wallet.entity';
import { withRetry } from '../isolation/with-retry';

/** The bank's own wallet: every fee goes here. Its id is the SMALLEST (9300), customers are 9301–9304. */
export const BANK_WALLET = 9300;

/**
 * L9 · Deadlocks. Three operations that each touch TWO wallet rows:
 *   transfer          customer ↔ customer, or bank ↔ customer
 *   fee               customer → bank
 * A plain UPDATE locks its row until COMMIT, so the ORDER in which the two rows are
 * updated is the order in which they're locked.
 */
@Injectable()
export class DeadlocksService {
  constructor(private readonly ds: DataSource) {}

  /** Stands in for real work between the two steps (checks, logging…): makes collisions likely. */
  private pause() {
    return new Promise((r) => setTimeout(r, 30));
  }

  // ------------------------------------------------------------------ 1: the bug

  /**
   * 1 (BUGGY, ready): debit `from`, then credit `to`.
   * The lock order follows the MONEY direction:
   *   Ali→Sara locks Ali then Sara;  Sara→Ali locks Sara then Ali  → opposite orders → deadlock.
   * Postgres kills one after deadlock_timeout (1 s) with 40P01 → that request gets a 500.
   */
  async transferDeadlockProne(from: number, to: number, amount: number) {
    return this.ds.transaction(async (m) => {
      await m.decrement(Wallet, { id: from }, 'balance', amount);
      await this.pause();
      await m.increment(Wallet, { id: to }, 'balance', amount);
      return { from, to, amount };
    });
  }

  // ------------------------------------------------------------------ 2 + 3: the fix

  /**
   * 2 (TODO): a helper that locks the given wallet rows in ONE fixed order (smallest id first).
   * You'll use it in BOTH transferOrdered and chargeFee (step 4): one rule, used everywhere.
   *
   * Plain SQL to translate:
   *   SELECT id FROM wallets WHERE id IN ($1, $2) ORDER BY id FOR UPDATE;
   *
   * Hints:
   *  - m.createQueryBuilder(Wallet, 'w')
   *      .setLock('pessimistic_write')            // = FOR UPDATE
   *      .where('w.id IN (:...ids)', { ids })
   *      .orderBy('w.id')                         // = the fixed order
   *      .getMany();
   *  - it must use `m` (the transaction's manager), or the locks are taken on another
   *    connection and released immediately (L7's trap)
   */
  async lockInOrder(m: EntityManager, ids: number[]): Promise<void> {
    throw new NotImplementedException('TODO L9 step 2: see the hints above');
  }

  /**
   * 2 + 3 (TODO): the same transfer, deadlock-free.
   *
   * Requirements (checked by `npm run l9:check`):
   *  - 40 random transfers at once → 0 deadlocks, all 201, total unchanged
   *  - FIRST lock both wallets with this.lockInOrder(m, [from, to]), THEN debit / credit
   *    (keep this.pause() between debit and credit, so the test is fair)
   *  - wrap the whole ds.transaction(...) in withRetry(...) as a safety net
   *  - step 3: make withRetry (src/isolation/with-retry.ts) ALSO retry '40P01'
   *    (deadlock_detected), not only '40001'
   */
async transferOrdered(from: number, to: number, amount: number) {
  throw new NotImplementedException('TODO L9 step 2 + 3: see the hints above');
}

  // ------------------------------------------------------------------ 4: a second endpoint

  /**
   * 4 (BUGGY, ready): charge a fee: customer → bank.
   * It debits the CUSTOMER first, then credits the BANK. The bank has the SMALLEST id (9300),
   * so this locks in DESCENDING order, the opposite of your ordered transfers.
   * Run together with transfers that involve the bank → they deadlock EACH OTHER,
   * even though your transfer endpoint is "fixed".
   */
  async chargeFeeBuggy(walletId: number, amount: number) {
    return this.ds.transaction(async (m) => {
      await m.decrement(Wallet, { id: walletId }, 'balance', amount);
      await this.pause();
      await m.increment(Wallet, { id: BANK_WALLET }, 'balance', amount);
      return { walletId, fee: amount };
    });
  }

  /**
   * 4 (TODO): the fee, following the SAME global rule as transferOrdered.
   *
   * Requirements: 30 ordered transfers + 30 fees at once → 0 deadlocks, all 201, total unchanged.
   * Hint: the same three moves as transferOrdered: withRetry, then lockInOrder(m, [walletId, BANK_WALLET]),
   * then debit the customer and credit the bank (keep the pause in between).
   */
  async chargeFee(walletId: number, amount: number): Promise<{ walletId: number; fee: number }> {
    throw new NotImplementedException('TODO L9 step 4: see the hints above');
  }
}

// Imported so it's ready for your TODOs:
void withRetry;
