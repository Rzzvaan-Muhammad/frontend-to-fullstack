import { Injectable, NotFoundException, NotImplementedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Account } from './account.entity';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const view = (a: Account) => ({ id: a.id, ownerName: a.ownerName, branch: a.branch, balance: Number(a.balance) });

/**
 * L13 · What the ORM does underneath: unit of work, identity map, save() vs update().
 *
 *  1  identity       (ready)  two finds of the same row → two different objects (no identity map)
 *  2  renameBuggy    (ready)  find → slow work → change the name → save(): wipes out a deposit made meanwhile
 *  3  rename         (TODO)   change ONLY the name: update(), 1 write, the deposit survives
 *  4  interestBuggy  (ready)  load a branch, add 1% in JavaScript, save(all): 1,000 accounts → ~1,003 statements
 *  5  interest       (TODO)   ONE UPDATE that does the math in SQL: 1 statement
 *
 * `curl -i` shows `X-Query-Count` on every /uow endpoint.
 */
@Injectable()
export class UowService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Account) private readonly accounts: Repository<Account>,
  ) {}

  /** used by the check script, and by you with curl: an atomic deposit (L1), like a payment landing */
  async deposit(id: number, amount: number) {
    const r = await this.accounts.createQueryBuilder().update(Account).set({ balance: () => 'balance + :amount' }).setParameter('amount', amount).where('id = :id', { id }).returning(['id', 'balance']).execute();
    if (!r.affected) throw new NotFoundException(`account ${id} not found`);
    return { id, balance: Number(r.raw[0].balance) };
  }

  /** 1 (ready): TypeORM has NO identity map. Each find() builds a NEW object from the row. */
  async identity(id: number) {
    const a = await this.accounts.findOneBy({ id });
    const b = await this.accounts.findOneBy({ id });
    if (!a || !b) throw new NotFoundException(`account ${id} not found`);
    a.ownerName = 'changed in memory only';
    return { sameObject: a === b, bSeesTheChange: b.ownerName === a.ownerName, a: view(a), b: view(b) };
  }

  /**
   * 2 (BUGGY, ready). The 300 ms sleep stands for slow work between reading and writing
   * (a call to another service, a big validation).
   *
   * save() does NOT remember which fields you changed. It SELECTs the row again, compares EVERY column
   * with your object, and writes every column that differs. Your object still holds the OLD balance,
   * so a deposit made during the sleep "differs" and gets written back over:
   *   UPDATE accounts SET owner_name = $1, balance = $2 WHERE id IN ($3)   ← balance = the old value
   */
  async renameBuggy(id: number, ownerName: string) {
    const acc = await this.accounts.findOneBy({ id });
    if (!acc) throw new NotFoundException(`account ${id} not found`);
    await sleep(300);
    acc.ownerName = ownerName;
    await this.accounts.save(acc);
    return view(acc);
  }

  /**
   * 3 (TODO): rename without touching anything else.
   *  - keep the existence check (404 for a missing id) and keep the `await sleep(300)`: the fix must work
   *    even when the work in between is slow
   *  - write only the column you change:  this.accounts.update({ id }, { ownerName })
   *    → UPDATE accounts SET owner_name = $1 WHERE id = $2   (1 statement, no SELECT, no balance)
   *  - return the row as it is NOW (read it again, or return what update() + a findOneBy give you)
   * Target: X-Query-Count ≤ 3 (check, write, read back) and the deposit made during the sleep survives.
   */
  async rename(id: number, ownerName: string) {
    throw new NotImplementedException('TODO L13 step 3: update only owner_name');
  }

  /**
   * 4 (BUGGY, ready): monthly interest, 1% rounded down, for every account of a branch.
   * Loads every row into JavaScript, changes them, and save(all) sends a SELECT + one UPDATE per row.
   */
  async interestBuggy(branch: string) {
    const all = await this.accounts.find({ where: { branch } });
    for (const a of all) a.balance = a.balance + Math.floor(a.balance / 100);
    await this.accounts.save(all);
    return { branch, updated: all.length };
  }

  /**
   * 5 (TODO): the same interest in ONE statement: let Postgres do the math on every row.
   *   UPDATE accounts SET balance = balance + balance / 100 WHERE branch = $1
   * bigint / 100 is integer division in Postgres, so it rounds down like Math.floor for these values.
   * With TypeORM: createQueryBuilder().update(Account).set({ balance: () => 'balance + balance / 100' }).where(...).execute()
   * Return { branch, updated: result.affected }.  Target: X-Query-Count 1, the same balances as the buggy one.
   */
  async interest(branch: string) {
    throw new NotImplementedException('TODO L13 step 5: one UPDATE');
  }
}
