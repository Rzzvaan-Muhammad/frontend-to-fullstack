import { Injectable, NotImplementedException , UnprocessableEntityException, BadRequestException} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createHash } from 'crypto';
import { ChargeDto } from './charge.dto';
import { FakeStripe } from './fake-stripe';

/** What every charge method returns: the controller sends `status` and `body`. */
export type ChargeResult = { status: number; body: any };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** sha256 of the request body: same key + different body = a client bug → 422. */
export const hashBody = (dto: ChargeDto) =>
  createHash('sha256').update(JSON.stringify({ userId: dto.userId, amount: dto.amount })).digest('hex');

/**
 * L11 · Idempotency keys.
 *  1  chargeBuggy      (ready)    SELECT the key, then charge: 5 requests at once → 5 charges
 *  3  chargeOnce       (TODO)     claim the key with a UNIQUE insert, in the same transaction as the charge
 *  4  chargeOnce       (TODO)     no key → 400, same key + different body → 422
 *  5  chargeViaStripe  (optional) the charge happens OUTSIDE the DB: claim → commit → call → save
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly ds: DataSource,
    private readonly stripe: FakeStripe,
  ) {}

  /**
   * 1 (BUGGY, ready): check-then-act.
   *
   * 5 requests with the same key arrive at the same moment:
   *   all 5 run the SELECT before any INSERT has committed → all 5 see "no key" → all 5 charge.
   * The 100 ms sleep just makes the window wide enough to see every time (a real network
   * call or a slow query does the same thing).
   */
  async chargeBuggy(key: string | undefined, dto: ChargeDto): Promise<ChargeResult> {
    const [seen] = await this.ds.query(
      `SELECT id, amount FROM charges WHERE user_id = $1 AND idempotency_key = $2`,
      [dto.userId, key ?? null],
    );
    if (seen) return { status: 201, body: { chargeId: Number(seen.id), amount: Number(seen.amount) } };

    await sleep(100); // ← the race window

    const [c] = await this.ds.query(
      `INSERT INTO charges (user_id, amount, idempotency_key) VALUES ($1, $2, $3) RETURNING id, amount`,
      [dto.userId, dto.amount, key ?? null],
    );
    return { status: 201, body: { chargeId: Number(c.id), amount: Number(c.amount) } };
  }

  /**
   * 3 + 4 (TODO): charge at most once per (userId, key).
   *
   * Needs your step-2 migration: table idempotency_keys with PRIMARY KEY (user_id, key),
   * columns request_hash text NOT NULL, status_code int, response jsonb, created_at timestamptz.
   *
   * Plan (all inside ONE this.ds.transaction(async (m) => { ... })):
   *  a. no key?                        → throw new BadRequestException('Idempotency-Key header is required')   (step 4)
   *  b. hash = hashBody(dto)
   *  c. CLAIM: INSERT INTO idempotency_keys (user_id, key, request_hash) VALUES ($1, $2, $3)
   *            ON CONFLICT (user_id, key) DO NOTHING RETURNING key
   *     m.query(...) gives back an ARRAY of the rows it really inserted:
   *       1 row  → you're first: go to d
   *       0 rows → a repeat: SELECT request_hash, status_code, response for that (user_id, key)
   *                 hash differs → throw new UnprocessableEntityException('...')   (step 4)
   *                 else         → return { status: row.status_code, body: row.response }   (replay)
   *  d. INSERT INTO charges (user_id, amount) VALUES ($1, $2) RETURNING id, amount
   *     body = { chargeId: Number(c.id), amount: Number(c.amount) }      ← bigint comes back as a string (L4)
   *  e. UPDATE idempotency_keys SET status_code = 201, response = $3 WHERE user_id = $1 AND key = $2
   *  f. return { status: 201, body }
   *
   * Why one transaction: a second request's INSERT with the same key WAITS on your uncommitted row
   * (writer vs writer, L10), then gets 0 rows and replays your saved response. And if anything throws,
   * the ROLLBACK removes the claim too, so a retry can run again (no stuck key).
   *
   * Use `m.query`, never `this.ds.query`, inside the transaction (L7 trap).
   */
  async chargeOnce(key: string | undefined, dto: ChargeDto): Promise<ChargeResult> {
    throw new NotImplementedException('TODO L11 step 3 + 4: see the hints above');
  }

  /**
   * 5 (OPTIONAL TODO): the money is taken by FakeStripe (slow, outside your DB).
   *
   * Don't keep a transaction open during the 1 s Stripe call (L10: idle in transaction holds a pool
   * connection and a snapshot), and a ROLLBACK can't undo a Stripe charge anyway. So:
   *  a. no key → 400.  hash = hashBody(dto)
   *  b. CLAIM in its own short statement (autocommit), with a lease:
   *       INSERT INTO idempotency_keys (user_id, key, request_hash, locked_until)
   *       VALUES ($1, $2, $3, now() + interval '3 seconds')
   *       ON CONFLICT (user_id, key) DO UPDATE SET locked_until = now() + interval '3 seconds'
   *         WHERE idempotency_keys.status_code IS NULL AND idempotency_keys.locked_until < now()
   *       RETURNING key
   *     (needs a locked_until timestamptz column: add it in your step-2 migration or a new one)
   *     1 row  → you own the key (new, or an expired lease left by a crash): go to c
   *     0 rows → SELECT it: hash differs → 422; status_code set → replay; still processing → 409
   *  c. s = await this.stripe.charge({ userId, amount, idempotencyKey: `${userId}:${key}` })   ← pass a key DOWNSTREAM
   *  d. if (crash) throw new Error('simulated crash after Stripe, before saving')   ← leaves the key "processing"
   *  e. UPDATE idempotency_keys SET status_code = 201, response = $3 ... ; return { status: 201, body }
   *     body = { stripeChargeId: s.id, amount: s.amount }
   */
  async chargeViaStripe(key: string | undefined, dto: ChargeDto, crash: boolean): Promise<ChargeResult> {
    throw new NotImplementedException('Optional L11 step 5: claim → commit → Stripe → save');
  }
}
