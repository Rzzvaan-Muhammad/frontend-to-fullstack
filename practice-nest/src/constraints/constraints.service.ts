import { ConflictException, Injectable, NotFoundException,BadRequestException, NotImplementedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, QueryFailedError } from 'typeorm';
import { Customer } from '../orders/customer.entity';
import { Order } from '../orders/order.entity';

/**
 * L5 · Constraints as correctness.
 *
 * Postgres error codes you will meet (read them from `(e as any).driverError?.code`):
 *   23505  unique_violation       → 409 Conflict
 *   23503  foreign_key_violation  → 404 Not Found (the customer doesn't exist)
 *   23514  check_violation        → 400 Bad Request
 *   23502  not_null_violation     → 400 Bad Request
 *
 * Always match on the CODE, never on the message text.
 */
@Injectable()
export class ConstraintsService {
  private readonly raceDelayMs: number;

  constructor(
    private readonly ds: DataSource,
    config: ConfigService,
  ) {
    this.raceDelayMs = Number(config.get('RACE_DELAY_MS') ?? 200);
  }

  /**
   * customers.id has no auto-increment (the seed set the ids). To create new customers
   * we pick a random id far above the seeded ones. Given, not part of the exercise.
   */
  private newCustomerId(): number {
    return 1_000_000 + Math.floor(Math.random() * 2_000_000_000 - 1_000_000);
  }

  /**
   * 1 (BUGGY, ready-made): signup that trusts an app-level check.
   *
   *   1. SELECT: is this email (any case) already taken?  → if yes, 409
   *   2. wait RACE_DELAY_MS (stands in for real work: hashing a password, calling an API…)
   *   3. INSERT
   *
   * Bug: two signups at the same moment both run step 1 before either reaches step 3,
   * so both see "free" and both insert → two customers, same email.
   * (After your migration adds the UNIQUE index, the second INSERT fails with 23505,
   *  and because nothing catches it here, the client gets a 500.)
   */
  async signupBuggy(email: string) {
    const [{ taken }] = await this.ds.query(
      `SELECT EXISTS (SELECT 1 FROM "customers" WHERE lower("email") = lower($1)) AS taken`,
      [email],
    );
    if (taken) throw new ConflictException('Email already registered');

    await new Promise((r) => setTimeout(r, this.raceDelayMs));

    const id = this.newCustomerId();
    await this.ds.getRepository(Customer).insert({ id, email });
    return { id, email };
  }

  /**
   * 3 (TODO): signup that lets the DATABASE enforce uniqueness.
   *
   * Requirements:
   *  - two signups with the same email at the same moment → exactly one 201, one 409
   *  - 'Ali@X.com' then 'ali@x.com' → the second gets 409 (case-insensitive)
   *  - return { id, email } on success
   *
   * This only works after YOUR migration (step 2) adds a UNIQUE index on lower(email).
   *
   * Hints:
   *  - just INSERT (use this.newCustomerId() for the id). Keeping the early SELECT check is
   *    allowed (nicer error, saves an insert), but it is NOT the protection.
   *  - wrap the insert in try/catch:
   *      if (e instanceof QueryFailedError && (e as any).driverError?.code === '23505')
   *        throw new ConflictException('Email already registered');
   *      throw e;   // anything else is a real 500, don't hide it
   */
    async signup(email: string): Promise<{ id: number; email: string }> {
      throw new NotImplementedException('TODO L5 step 3: see the hints above');
    }

  /**
   * 4 (TODO): create an order, and turn each rule violation into the right HTTP answer.
   *
   * Requirements:
   *  - valid order                         → 201 { id, customerId, status, total }
   *  - customer doesn't exist (23503)      → 404 NotFoundException('Customer not found')
   *  - total < 0 or bad status (23514)     → 400 BadRequestException(...)
   *  - anything else                       → rethrow (real 500)
   *
   * The DTO deliberately does NOT validate total ≥ 0 or the status list, so that the
   * DATABASE rule is what you're testing. (In a real app you'd validate in the DTO too,
   * for a friendly message, and still keep the constraint as the guarantee.)
   *
   * 23514 only happens after your migration adds the two CHECK constraints.
   *
   * Hints:
   *  - const repo = this.ds.getRepository(Order);
   *    const res = await repo.insert({ customerId, status, total });
   *    res.identifiers[0].id is the new order id
   *  - in the catch: read the code once:  const code = (e as any).driverError?.code;
   *  - bonus: (e as any).driverError?.constraint tells you WHICH rule fired
   *    (e.g. 'ck_orders_status'); put it in the 400 message
   */
  async createOrder(input: {
    customerId: number;
    total: number;
    status: string;
  }): Promise<any> {
    throw new NotImplementedException('TODO L5 step 4: see the hints above');
  }
    
}

