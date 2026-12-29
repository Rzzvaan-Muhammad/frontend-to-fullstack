import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException, NotImplementedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Wallet } from './wallet.entity';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

@Injectable()
export class WalletsService {
  private readonly raceDelayMs: number;

  constructor(
    @InjectRepository(Wallet) private readonly repo: Repository<Wallet>,
    private readonly dataSource: DataSource,
    config: ConfigService,
  ) {
    this.raceDelayMs = Number(config.get('RACE_DELAY_MS') ?? 200);
  }

  // ------------------------------------------------------------ helpers

  /** Create or overwrite the wallet so every race run starts from the same state. */
  async reset(id: number, balance: number): Promise<Wallet> {
    await this.repo.upsert({ id, balance, version: 1 }, ['id']);
    return this.get(id);
  }

  async get(id: number): Promise<Wallet> {
    const wallet = await this.repo.findOneBy({ id });
    if (!wallet) throw new NotFoundException('Wallet not found');
    return wallet;
  }

  // ------------------------------------------------------------ ❌ the bug

  /** Read -> check -> modify -> write. Two concurrent calls cause a LOST UPDATE. */
  async withdrawBuggy(id: number, amount: number): Promise<Wallet> {
    const wallet = await this.get(id);

    if (wallet.balance < amount) throw new BadRequestException('Insufficient funds');

      // Widen the race window. The await hands control back to the event loop,
    // so the other request runs its SELECT here and also reads the old balance.
    await sleep(this.raceDelayMs);

    wallet.balance -= amount; // new value calculated from a possibly stale read
    return this.repo.save(wallet);
  }

  // ------------------------------------------------------------ ✅ your fixes

  /**
   * Fix A: one conditional UPDATE ... WHERE balance >= :amount.
   * Hints: this.repo.createQueryBuilder().update(Wallet)
   *          .set({ balance: () => 'balance - :amount' })
   *          .where(...).andWhere('balance >= :amount', { amount })
   *          .returning('*').execute()
   *        result.affected === 0 -> 400 (or 404 if the wallet doesn't exist).
   *        Gotcha: result.raw[0] is a RAW row, so the entity transformer doesn't run and
   *        balance comes back as the string "50". Convert it, or re-read with this.get(id).
   */
  async withdrawAtomic(id: number, amount: number): Promise<Wallet> {
    throw new NotImplementedException('TODO L1 Fix A: atomic conditional UPDATE');
  }

  /**
   * Fix B: SELECT ... FOR UPDATE inside a transaction, then check and write.
   * Hints: this.dataSource.transaction(async (manager) => { ... })
   *        manager.findOne(Wallet, { where: { id }, lock: { mode: 'pessimistic_write' } })
   *        Use `manager` for every query inside. `this.repo` would run on a different connection!
   *        Keep the sleep in here so you can see the second request WAIT.
   */
  async withdrawPessimistic(id: number, amount: number): Promise<Wallet> {
    throw new NotImplementedException('TODO L1 Fix B: SELECT … FOR UPDATE in a transaction');
  }

  /**
   * Fix C: version column. UPDATE ... WHERE id = :id AND version = :readVersion.
   * TypeORM will NOT add that WHERE for you on save(), so write the UPDATE yourself:
   *   read wallet -> check -> sleep -> update with .where('version = :v', { v: wallet.version })
   *   and .set({ balance: ..., version: () => 'version + 1' })
   *   affected === 0 -> 409 ConflictException.
   */
  async withdrawOptimistic(id: number, amount: number): Promise<Wallet> {
    throw new NotImplementedException('TODO L1 Fix C: version in the WHERE clause');
  }
}
