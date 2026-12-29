import { createHmac, timingSafeEqual } from 'crypto';

/**
 * L19 (given): a minimal HS256 JWT, so you can SEE what a token is: base64url(header).base64url(payload).signature.
 * In a real app use a maintained library (jose, @nestjs/jwt) and a secret from the environment, never from code.
 */
export const JWT_SECRET = process.env.JWT_SECRET ?? 'dev-only-secret-change-me';
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64url');

export type AccessClaims = { sub: number; email: string; iat: number; exp: number };

export function signAccessToken(user: { id: number; email: string }, ttlSeconds = 15 * 60): string {
  const now = Math.floor(Date.now() / 1000);
  const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64(JSON.stringify({ sub: user.id, email: user.email, iat: now, exp: now + ttlSeconds }));
  const sig = createHmac('sha256', JWT_SECRET).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

/** returns the claims, or null for a bad signature, a wrong algorithm or an expired token */
export function verifyAccessToken(token: string): AccessClaims | null {
  const [head, body, sig] = token.split('.');
  if (!head || !body || !sig) return null;
  try {
    if (JSON.parse(Buffer.from(head, 'base64url').toString()).alg !== 'HS256') return null; // never accept "none"
    const want = createHmac('sha256', JWT_SECRET).update(`${head}.${body}`).digest();
    const got = Buffer.from(sig, 'base64url');
    if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString()) as AccessClaims;
    if (claims.exp <= Math.floor(Date.now() / 1000)) return null;
    return claims;
  } catch {
    return null;
  }
}
