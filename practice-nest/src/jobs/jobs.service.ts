import { ConflictException, Injectable, NotImplementedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { FakeMailer } from './fake-mailer';

export const MAX_ATTEMPTS = 5;
/** backoff base: retry n waits BACKOFF_MS × 2^(n-1). Short here so the check finishes quickly; minutes in real life */
export const BACKOFF_MS = Number(process.env.L22_BACKOFF_MS ?? 200);
const isUnique = (e: any) => (e?.driverError?.code ?? e?.code) === '23505';

/**
 * L22 · Background jobs and the outbox.
 *
 *  1  signupBuggy  (ready)  creates the user, then sends the email INSIDE the request: slow, and a mail failure
 *                           answers 500 although the user was created (and the email is never retried)
 *  2  signup       (TODO)   user + a job row in ONE transaction (the outbox), answer 201 right away
 *  3  workOnce     (TODO)   claim ready jobs with FOR UPDATE SKIP LOCKED, send, mark done or retry with backoff
 */
@Injectable()
export class JobsService {
  constructor(
    private readonly ds: DataSource,
    private readonly mailer: FakeMailer,
  ) {}

  /** 1 (BUGGY, ready) */
  async signupBuggy(email: string) {
    let user;
    try {
      [user] = await this.ds.query(`INSERT INTO jobs_users (email) VALUES ($1) RETURNING id, email`, [email]);
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('email already registered');
      throw e;
    }
    await this.mailer.sendWelcome(email, null); // 300 ms in the request; a failure → 500, and nothing retries it
    return user;
  }

  /**
   * 2 (TODO): the outbox pattern.
   *   this.ds.transaction(async (m) => {
   *     const [user] = await m.query(`INSERT INTO jobs_users (email) VALUES ($1) RETURNING id, email`, [email]);
   *     await m.query(`INSERT INTO jobs (type, payload) VALUES ('welcome_email', $1)`, [JSON.stringify({ email })]);
   *     return user;
   *   })
   * Both rows commit together, or neither does: no user without an email job, no email for a user that
   * doesn't exist. The email itself happens later, in a worker. 409 on a duplicate email. Return the user.
   */
  async signup(email: string) {
    throw new NotImplementedException('TODO L22 step 2: user + job in one transaction');
  }

  /**
   * 3 (TODO): one round of a worker. Several workers call this at the same time (the check runs 3).
   *
   *  a. CLAIM up to `batch` jobs, atomically, so two workers never get the same job:
   *       UPDATE jobs SET status = 'running', attempts = attempts + 1, locked_until = now() + interval '30 seconds'
   *        WHERE id IN (
   *          SELECT id FROM jobs
   *           WHERE (status = 'queued' AND run_at <= now())
   *              OR (status = 'running' AND locked_until < now())      ← a worker crashed holding it: take it over
   *           ORDER BY id LIMIT $1
   *           FOR UPDATE SKIP LOCKED                                     ← rows another worker is claiming are skipped, not waited for
   *        )
   *       RETURNING id, type, payload, attempts
   *     (m.query/ds.query gives [rows, affected] for an UPDATE … RETURNING)
   *  b. for each claimed job: await this.mailer.sendWelcome(job.payload.email, job.id)
   *       success → UPDATE jobs SET status = 'done', locked_until = NULL WHERE id = $1
   *       failure → attempts >= MAX_ATTEMPTS ? status 'dead' : back to 'queued' with
   *                 run_at = now() + (BACKOFF_MS × 2^(attempts-1)) milliseconds, last_error = e.message
   *                 (in SQL: now() + make_interval(secs => $2 / 1000.0))
   *  c. return { claimed, done, retried, dead }
   * The send happens OUTSIDE any transaction (it's an external call, L14). That makes delivery
   * "at least once": a crash between send and "done" sends again. Consumers must be idempotent (L11).
   */
  async workOnce(batch = 5) {
    throw new NotImplementedException('TODO L22 step 3: claim with SKIP LOCKED, send, done or retry');
  }
}

void MAX_ATTEMPTS; void BACKOFF_MS;
