import { ConflictException, Injectable, NotImplementedException, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'crypto';
import { promisify } from 'util';
import { DataSource } from 'typeorm';
import { signAccessToken } from './jwt';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const REFRESH_TTL_DAYS = 30;
/** what login and refresh return */
export type Tokens = { accessToken: string; refreshToken: string; tokenType: string; expiresIn: number };
const isUnique = (e: any) => (e?.driverError?.code ?? e?.code) === '23505';

/**
 * L19 · Auth.
 *
 *  1  registerBuggy  (ready)  stores sha256(password): no salt → the same password gives the same hash
 *  2  hashPassword / verifyPassword (TODO)  scrypt with a random salt per user; constant-time compare
 *  3  register / login (TODO)  same 401 for "no such user" and "wrong password"; access + refresh tokens
 *  4  refresh       (TODO)    rotate the refresh token; a REUSED old token revokes the whole family
 * (5, the IDOR fix, is in notes.controller.ts)
 */
@Injectable()
export class AuthService {
  constructor(private readonly ds: DataSource) {}

  /** 1 (BUGGY, ready): fast, unsalted hash. Two users with "password123" get the SAME hash, and a GPU guesses billions of sha256 per second. */
  async registerBuggy(email: string, password: string) {
    try {
      const [u] = await this.ds.query(`INSERT INTO auth_users (email, password_hash) VALUES ($1, $2) RETURNING id, email`, [email, sha256(password)]);
      return u;
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('email already registered');
      throw e;
    }
  }

  /**
   * 2 (TODO): a slow, salted hash.
   *   const salt = randomBytes(16);  const key = await scryptAsync(password, salt, 64);
   *   return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`      ← store salt WITH the hash
   * Why: a random salt makes equal passwords hash differently (no rainbow tables, no "these two users share a
   * password"); scrypt is deliberately slow and memory-hard, so guessing costs far more than sha256.
   * (bcrypt and argon2id are the other good choices; they need a package. Never sha256/md5 for passwords.)
   */
  async hashPassword(password: string): Promise<string> {
    throw new NotImplementedException('TODO L19 step 2: scrypt + random salt');
  }

  /**
   * 2 (TODO): split stored into ['scrypt', salt, key], recompute scryptAsync(password, salt, key.length),
   * and compare with timingSafeEqual (not ===, which can leak how many bytes matched through timing).
   * Return false (don't throw) for anything malformed.
   */
  async verifyPassword(password: string, stored: string): Promise<boolean> {
    throw new NotImplementedException('TODO L19 step 2: verify');
  }

  /** 3 (TODO): like registerBuggy, but store await this.hashPassword(password). 409 on a duplicate email. */
  async register(email: string, password: string): Promise<{ id: number; email: string }> {
    throw new NotImplementedException('TODO L19 step 3: register');
  }

  /**
   * 3 (TODO): login.
   *  - find the user by lower(email). Not found OR wrong password → throw new UnauthorizedException('invalid email or password')
   *    (the SAME message for both, so attackers can't test which emails exist)
   *  - return this.issueTokens(user)
   */
  async login(email: string, password: string): Promise<Tokens> {
    throw new NotImplementedException('TODO L19 step 3: login');
  }

  /**
   * (given) a new access token (15 min JWT) + a new refresh token (random, 30 days).
   * The refresh token is stored as sha256(token) only, so a database leak doesn't hand out sessions.
   * familyId ties every token that came from one login together (for reuse detection).
   */
  async issueTokens(user: { id: number; email: string }, familyId = randomUUID()): Promise<Tokens> {
    const refreshToken = randomBytes(32).toString('base64url');
    await this.ds.query(
      `INSERT INTO auth_refresh_tokens (user_id, token_hash, family_id, expires_at) VALUES ($1, $2, $3, now() + interval '${REFRESH_TTL_DAYS} days')`,
      [user.id, sha256(refreshToken), familyId],
    );
    return { accessToken: signAccessToken(user), refreshToken, tokenType: 'Bearer', expiresIn: 900 };
  }

  /**
   * 4 (TODO): rotate.
   *  - look up the row by sha256(refreshToken), joined to its user. Not found or expired → 401
   *  - if revoked_at IS NOT NULL: this token was ALREADY used once. Either the user or a thief has the newer one,
   *    and you can't tell who. Revoke the WHOLE family (UPDATE … SET revoked_at = now() WHERE family_id = $1
   *    AND revoked_at IS NULL) and → 401. The real user just logs in again; the thief's token is dead too.
   *  - otherwise: mark this row revoked (one-time use) and return this.issueTokens(user, row.family_id)
   *  - do the revoke with a WHERE revoked_at IS NULL and check affected === 1, so two refreshes racing with the
   *    same token can't BOTH succeed (L1 again)
   */
  async refresh(refreshToken: string): Promise<Tokens> {
    throw new NotImplementedException('TODO L19 step 4: rotate + reuse detection');
  }
}

void scryptAsync; void timingSafeEqual; void randomBytes; void UnauthorizedException;
