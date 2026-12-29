import { BadRequestException, Injectable, NotFoundException, NotImplementedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Wallet } from '../wallets/wallet.entity';

export type FailPoint = 'afterDebit' | 'afterCredit' | undefined;
export type TransferInput = { from: number; to: number; amount: number; failAt?: FailPoint };

/**
 * L7 · ACID. A transfer = 2 steps: debit `from`, credit `to`.
 * The rule: money is never created or destroyed, so the TOTAL of all wallets never changes.
 *
 * `failAt` lets the check script simulate a crash at an exact point (given, don't change it):
 *   'afterDebit'  → throw right after step 1
 *   'afterCredit' → throw right after step 2 (before the transaction commits)
 */
@Injectable()
export class TransfersService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Wallet) private readonly walletRepo: Repository<Wallet>,
  ) {}

  /** Simulated crash. Given. Call it at both points in your transfer. */
  private maybeFail(point: FailPoint, input: TransferInput) {
    if (input.failAt === point) throw new Error(`simulated crash ${point}`);
  }

  /**
   * 1 (BUGGY, ready-made): two separate statements, no transaction.
   *
   * Without BEGIN, every statement is its own transaction (autocommit):
   * step 1 commits the moment it finishes. If anything fails before step 2,
   * the debit is already permanent → money vanishes.
   */
  async transferBuggy(input: TransferInput) {
    await this.walletRepo.decrement({ id: input.from }, 'balance', input.amount);
    this.maybeFail('afterDebit', input);
    await this.walletRepo.increment({ id: input.to }, 'balance', input.amount);
    this.maybeFail('afterCredit', input);
    return { from: input.from, to: input.to, amount: input.amount };
  }

  /**
   * 3 (BUGGY, ready-made: YOU fix this one): the "wrong repository" trap.
   *
   * It IS inside ds.transaction, but one line doesn't use the transaction's manager `m`.
   * With failAt = 'afterCredit', l7:check shows money being CREATED.
   *
   * Your job: find the line that escapes the transaction and fix it.
   * Explain in one sentence why it escaped (hint: which connection does it use?).
   */
  async transferTrap(input: TransferInput) {
    await this.ds.transaction(async (m) => {
      await m.decrement(Wallet, { id: input.from }, 'balance', input.amount);
      this.maybeFail('afterDebit', input);
      await this.walletRepo.increment({ id: input.to }, 'balance', input.amount);
      this.maybeFail('afterCredit', input);
    });
    return { from: input.from, to: input.to, amount: input.amount };
  }

  /**
   * 2 + 4 (TODO): the correct transfer.
   *
   * Requirements (checked by `npm run l7:check`):
   *  - both steps in ONE transaction: any failure → nothing changed, total unchanged
   *  - call this.maybeFail('afterDebit', input) after step 1 and
   *         this.maybeFail('afterCredit', input) after step 2 (inside the transaction)
   *  - not enough money → 400 BadRequestException('Insufficient funds')
   *      (your L1 CHECK ck_wallets_balance_non_negative raises code '23514')
   *  - a wallet that doesn't exist → 404 NotFoundException('Wallet not found'), total unchanged
   *  - success → { from, to, amount }
   *
   * Hints:
   *  - await this.ds.transaction(async (m) => { ... })   and use ONLY `m` inside
   *      m.decrement(Wallet, { id: input.from }, 'balance', input.amount)
   *      m.increment(Wallet, { id: input.to },   'balance', input.amount)
   *  - a missing wallet is NOT an error for Postgres: the UPDATE just changes 0 rows.
   *    decrement/increment return an UpdateResult: check `result.affected`.
   *    If it's 0, THROW inside the transaction, so the other step is rolled back too.
   *    (Why inside? Think: what happens to the debit if the credit hit 0 rows and you return normally?)
   *  - map 23514 → 400 by wrapping the whole ds.transaction(...) call in try/catch
   *    (code: (e as any).driverError?.code). Rethrow everything else, including your own 404.
   */
    async transfer(input: TransferInput): Promise<{ from: number; to: number; amount: number }> {
      throw new NotImplementedException('TODO L7 step 2 + 4: see the hints above');
    }
}

// Imported so they're ready for your TODO:
void BadRequestException;
void NotFoundException;
