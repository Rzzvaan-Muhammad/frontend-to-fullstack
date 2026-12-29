import { ConflictException, Injectable, NotImplementedException , BadRequestException} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager } from 'typeorm';
import { Wallet } from '../wallets/wallet.entity';
import { withRetry } from './with-retry';

/**
 * L8 · Isolation levels. Three exercises:
 *   A  a money report (two-moment reads)          → REPEATABLE READ
 *   B  read-then-write withdraw                   → REPEATABLE READ + retry on 40001
 *   C  "at least one doctor on call" (write skew) → SERIALIZABLE + retry on 40001
 */
@Injectable()
export class IsolationService {
  private readonly delayMs: number;

  constructor(
    private readonly ds: DataSource,
    config: ConfigService,
  ) {
    // Stands in for real work between reads (formatting, a slow query, another service…).
    this.delayMs = Math.min(Number(config.get('RACE_DELAY_MS') ?? 200), 200);
  }

  private pause(ms = this.delayMs) {
    return new Promise((r) => setTimeout(r, ms));
  }

  /** Given: reads the wallets ONE BY ONE (one SELECT each), with a pause between reads. */
  private async readOneByOne(m: EntityManager, ids: number[]) {
    const balances: Record<number, number> = {};
    for (const id of ids) {
      const w = await m.findOneBy(Wallet, { id });
      balances[id] = w?.balance ?? 0;
      await this.pause(this.delayMs / 4);
    }
    const total = Object.values(balances).reduce((a, b) => a + b, 0);
    return { total, balances };
  }

  // ---------------------------------------------------------------- A: the report

  /**
   * A (BUGGY, ready): a transaction at the DEFAULT level (READ COMMITTED).
   * Every SELECT takes a NEW snapshot, so if a transfer commits between two reads,
   * one wallet is read "before" and another "after": money counted twice or missing.
   */
  async totalMoneyBuggy(ids: number[]) {
    return this.ds.transaction(async (m) => this.readOneByOne(m, ids));
  }

  /**
   * A (TODO): same report, always correct while transfers run.
   *
   * Hint: one word. ds.transaction accepts an isolation level as its FIRST argument:
   *   this.ds.transaction('REPEATABLE READ', async (m) => ...)
   * Then every SELECT inside uses the transaction's ONE snapshot.
   * (No retry needed: a read-only transaction never gets 40001 at REPEATABLE READ.)
   */
  async totalMoney(ids: number[]): Promise<{ total: number; balances: Record<number, number> }> {
    throw new NotImplementedException('TODO L8 A: see the hints above');
  }

  // ---------------------------------------------------------------- B: withdraw

  /**
   * B (READY, shows 40001): read-then-write at REPEATABLE READ, no retry.
   * Two at once: Postgres refuses the second ("could not serialize access due to
   * concurrent update", 40001) instead of losing an update like L1 did.
   * Nobody catches it → 500.
   */
async withdrawRR(id: number, amount: number) {
  return this.ds.transaction('REPEATABLE READ', async (m) => {
    const w = await m.findOneByOrFail(Wallet, { id });
    await this.pause();
    await m.update(Wallet, { id }, { balance: w.balance - amount });
    return { id, balance: w.balance - amount };
  });
}

  /**
   * B (TODO): the same withdraw, but every request succeeds (when money is enough).
   *
   * Hint: wrap the WHOLE ds.transaction(...) call from withdrawRR in withRetry(() => ...).
   * The loser of a collision gets 40001, withRetry runs it again with a fresh snapshot,
   * and this time it reads the new balance.
   */
  async withdrawSafe(id: number, amount: number): Promise<{ id: number; balance: number }> {
    throw new NotImplementedException('TODO L8 B: see the hints above');
  }

  // ---------------------------------------------------------------- C: doctors

  /**
   * C (BUGGY, ready): the write-skew bug. REPEATABLE READ is NOT enough here.
   * Each request checks "are at least 2 on call in my shift?", then sets ITSELF off call.
   * Two doctors at once: both see 2, both go off call, nobody is left.
   * (They update DIFFERENT rows, so there's no update conflict for REPEATABLE READ to catch.)
   */
  async offCallBuggy(doctorId: number) {
    return this.ds.transaction('REPEATABLE READ', async (m) => this.offCallSteps(m, doctorId));
  }

  /** Given: the business logic (check the rule, then act). Used by both versions. */
  private async offCallSteps(m: EntityManager, doctorId: number) {
    const [doc] = await m.query(`SELECT "shift" FROM "doctors" WHERE "id" = $1`, [doctorId]);
    if (!doc) throw new ConflictException('Doctor not found');
    const [{ n }] = await m.query(
      `SELECT count(*)::int AS n FROM "doctors" WHERE "shift" = $1 AND "on_call"`,
      [doc.shift],
    );
    if (n < 2) throw new ConflictException('Last doctor on call in this shift');
    await this.pause();
    await m.query(`UPDATE "doctors" SET "on_call" = false WHERE "id" = $1`, [doctorId]);
    return { doctorId, onCallLeft: n - 1 };
  }

  /**
   * C (TODO): keep the rule even when two doctors ask at the same moment.
   *
   * Requirements: two at once → one gets 201, the other 409 "Last doctor on call",
   * and at least one doctor is ALWAYS left on call.
   *
   * Hint: SERIALIZABLE + withRetry:
   *   withRetry(() => this.ds.transaction('SERIALIZABLE', async (m) => this.offCallSteps(m, doctorId)))
   * The loser gets 40001; on retry it takes a NEW snapshot, sees only 1 on call → 409.
   * Make sure your withRetry does NOT retry that 409 (it's not a 40001).
   */
  async offCallSafe(doctorId: number): Promise<{ doctorId: number; onCallLeft: number }> {
    throw new NotImplementedException('TODO L8 C: see the hints above');
  }
}

// Imported so they're ready for your TODOs:
void withRetry;
