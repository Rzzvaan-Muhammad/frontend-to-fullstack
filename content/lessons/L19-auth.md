---
id: L19
title: "Auth: passwords, tokens, and whose data is it?"
tier: 4
tierName: Runtime and API design
minutes: 180
practice: practice-nest/src/auth
check: npm run l19:check
remember: "Hash passwords slowly with a random salt. Short access tokens, rotating refresh tokens stored hashed, and a reused refresh token kills its family. Logged in is not allowed: scope every query by owner."
---

## The picture first

A hotel.
- **Password** = how you prove who you are at the front desk. The hotel never writes your password in its book; it writes a **fingerprint** of it that's slow to fake.
- **Access token** = the room key card: works for a short time, the door checks it without phoning the desk.
- **Refresh token** = the voucher you trade at the desk for a new key card. Each voucher works **once**; if a voucher comes back a second time, someone copied it, so the desk cancels every voucher from that stay.
- **IDOR** = a key card that opens *every* room because the door only checks "is this a hotel key?", not "is this **your** room?".

## Idea 1: storing passwords

| Stored | Same password for 2 users | Cost to guess | Verdict |
|---|---|---|---|
| plain text | identical | zero | never |
| `sha256(pw)` | **identical** (measured) | billions of guesses per second on a GPU, precomputed tables | never |
| `scrypt(pw, random salt)` / bcrypt / argon2id | **different** (measured) | deliberately slow and memory-hard | ✅ |

**Storing and checking a password:**

1. Signup: make a random **salt**, hash password + salt with **scrypt** (slow on purpose), store salt + hash.
2. Login: hash the typed password with the **stored** salt.
3. Compare with `timingSafeEqual`, which takes the same time whether 1 or 60 characters match.
4. Never store, log or return the password itself.

Store the salt **with** the hash: `scrypt$<salt>$<key>`. To verify: recompute with the stored salt and compare with `timingSafeEqual`.

> **Remember in one line:** a password is stored as a slow, salted hash, never as itself or as a fast hash.

## Idea 2: access + refresh tokens

| | Access token | Refresh token |
|---|---|---|
| looks like | a signed JWT: `header.payload.signature` | a random 32-byte string |
| lives | short (15 min) | long (30 days) |
| checked by | signature + expiry, **no database hit** | a database lookup |
| stored on the server | nothing | `sha256(token)` only |
| sent | every request: `Authorization: Bearer …` | only to `/auth/refresh` |

**The token dance:**

1. Login returns a short **access token** (JWT, ~15 min) and a long **refresh token** (random, stored as sha256).
2. Each API call sends the access token; the server checks its **signature**, with no database lookup.
3. When it expires, the client sends the refresh token: the server checks it, **revokes it** and issues a new pair (rotation).
4. An old refresh token used again means it was stolen, so **revoke the whole family**.

Why two: a stolen access token works for at most 15 minutes and can't be revoked cheaply (nobody looks it up); the refresh token can be revoked, because it's checked in the database.

**Rotation + reuse detection**: every refresh returns a **new** refresh token and marks the old one used. If a used one comes back, either the user or a thief has the newer one, and you can't tell who, so revoke the **whole family** (every token from that login). Measured: old token → 401, then the new one → 401 too.

> **Remember in one line:** short access tokens, one-time refresh tokens, and a replayed refresh token revokes the whole login.

## Idea 3: authentication ≠ authorization (IDOR)

- **Authentication**: who are you? (the guard verified the token)
- **Authorization**: may **you** do **this** to **that**?

Measured on the buggy route: Sara, logged in, read Ali's note just by changing the id in the URL. Fix: put the owner **into the query** (`WHERE id = $1 AND user_id = $2`), and answer **404** for other people's data (403 would confirm it exists).

> **Remember in one line:** every query for user data says whose data it is.

## 1. Definition (for interviews)

**Authentication** proves identity (salted slow password hashes, then signed short-lived access tokens and rotating refresh tokens); **authorization** decides access to each resource, and the classic failure, IDOR, is checking that a user is logged in without checking that the object belongs to them.

## 2. Mechanism

- **Hash**: `scrypt(password, salt16, 64)` costs memory and CPU on purpose; run it async (L17) or it blocks the event loop.
- **JWT (HS256)**: `base64url(header).base64url(payload).HMAC-SHA256(secret, those two)`. Anyone can **read** the payload; only the secret holder can **sign** it. Verify the signature, pin the algorithm (reject `alg: none`), check `exp`.
- **Refresh**: look up `sha256(token)`; expired or unknown → 401; already revoked → revoke the family, 401; otherwise revoke it with `WHERE id = $1 AND revoked_at IS NULL` (check `affected === 1`, so two racing refreshes can't both win: L1) and issue a new pair with the same `family_id`.
- **Login errors**: one message for "no such email" and "wrong password". Even better, also spend the same time (verify against a dummy hash), or attackers can tell by speed which emails exist.
- **Where tokens live in a browser**: refresh token in an `httpOnly; Secure; SameSite` cookie (JavaScript can't read it, so XSS can't steal it); access token in memory.

## 3. Plain SQL

```sql
-- authorization in the query
SELECT id, text FROM auth_notes WHERE id = $1 AND user_id = $2;

-- one-time use of a refresh token (race-safe)
UPDATE auth_refresh_tokens SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL;  -- 1 row = you won

-- reuse detected: kill the family
UPDATE auth_refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL;
```

## 4. NestJS: the bug, then the fix

```ts
// BUG: unsalted fast hash
password_hash = createHash('sha256').update(pw).digest('hex');

// FIX
async hashPassword(pw: string) {
  const salt = randomBytes(16);
  const key = await scryptAsync(pw, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
async verifyPassword(pw: string, stored: string) {
  const [alg, s, k] = stored.split('$');
  if (alg !== 'scrypt' || !s || !k) return false;
  const want = Buffer.from(k, 'base64');
  const got = await scryptAsync(pw, Buffer.from(s, 'base64'), want.length);
  return timingSafeEqual(got, want);
}

// BUG: IDOR
@Get('notes/:id') get(@Param('id') id: number) { return this.ds.query(`SELECT … WHERE id = $1`, [id]); }
// FIX
@UseGuards(JwtGuard) @Get('notes/:id')
async get(@Req() req, @Param('id', ParseIntPipe) id: number) {
  const [n] = await this.ds.query(`SELECT id, text FROM auth_notes WHERE id = $1 AND user_id = $2`, [id, req.user.id]);
  if (!n) throw new NotFoundException();
  return n;
}
```

## 5. FastAPI (optional)

```python
from passlib.hash import argon2           # or bcrypt
hash = argon2.hash(password); argon2.verify(password, hash)

async def current_user(token: str = Depends(oauth2_scheme)) -> User: ...   # verify JWT → user
@app.get("/notes/{id}")
async def get_note(id: int, user: User = Depends(current_user), s: AsyncSession = Depends(get_session)):
    note = await s.scalar(select(Note).where(Note.id == id, Note.user_id == user.id))
    if not note: raise HTTPException(404)
```

## 6. Gotchas

| Gotcha | What happens | Do instead |
|---|---|---|
| sha256/md5 for passwords | equal passwords show; GPUs crack them fast | scrypt / bcrypt / argon2id with a salt |
| `===` to compare hashes or signatures | timing can leak how much matched | `timingSafeEqual` |
| "user not found" vs "wrong password" | attackers learn which emails exist | one message (and similar timing) |
| long-lived access tokens | a stolen token works for days, can't be revoked | 15 min + refresh |
| refresh tokens stored as-is | a DB leak = everyone's sessions | store `sha256(token)` |
| refresh tokens reusable | a stolen one works forever | rotate; reuse → revoke the family |
| JWT `alg: none` / no `exp` check | forged or eternal tokens | pin HS256/RS256, check exp |
| a secret in code | anyone with the repo can mint tokens | env var / secret manager |
| checking ownership "later" in JS | one forgotten route leaks data | scope every query by user |
| `403` for others' objects | confirms the id exists | `404` |
| `hashSync` in the request | blocks the event loop (L17) | async hashing |

**Say it in an interview:** "Passwords are stored as slow salted hashes: scrypt, bcrypt or argon2, compared in constant time. Login returns a 15-minute access JWT and a random refresh token that I store only hashed. Each refresh rotates it; if an old one is replayed, I revoke the whole token family, because it means it was copied. And authentication isn't authorization: every query for user data is scoped by the owner, returning 404 otherwise, which closes IDOR, one of the most common API vulnerabilities."

## 7. Practice

Code: `practice-nest/src/auth/auth.service.ts` and `notes.controller.ts` (`jwt.ts` and `jwt.guard.ts` are given). Run `npm run migration:run` once, then `npm run l19:check`.

1. **See it.** `auth-buggy/register`: Ali and Sara with the same password → **identical sha256 hashes**. `auth-buggy/notes/:id`: Sara reads Ali's note.
2. **TODO `hashPassword` / `verifyPassword`**: scrypt + random salt, `timingSafeEqual`.
3. **TODO `register` / `login`**: 409 on a duplicate (case-insensitive), the same 401 message for both failures.
4. **TODO `refresh`**: rotate, reuse → revoke the family, race-safe revoke.
5. **TODO `get` note**: `AND user_id = $2`, 404 otherwise.

Done = `3/3 steps passing (2+3, 4, 5)`.

| When the check says | It means |
|---|---|
| `different stored hashes ✗` | no random salt |
| `same message for both ✗` | different texts for unknown email vs wrong password |
| `then the NEW token → 200` | reuse doesn't revoke the family |
| `2 succeeded (want exactly 1)` | revoke without `AND revoked_at IS NULL` / no affected check |
| `Sara asks for Ali's note → 200` | the query isn't scoped by user_id |

## 8. Check questions

Fill in first (refresh token family F, tokens T1 → T2 after one refresh):

| Request | Stored state before | Response | Stored state after |
|---|---|---|---|
| refresh with T1 (first time) | T1 active | ___ | ___ |
| refresh with T1 again (thief) | T1 revoked, T2 active | ___ | ___ |
| refresh with T2 (real user) | ___ | ___ | |

**Q1.** Your user table leaks. Compare what an attacker can do if passwords were stored as `sha256(password)` versus `scrypt(password, random salt)`. Explain the role of the salt and of the slowness separately.

**Q2.** Why use a short-lived access token **and** a refresh token instead of one long-lived token? Walk through what happens when a refresh token is stolen and used by the attacker before the real user.

**Q3.** `GET /invoices/:id` checks the JWT and returns the invoice. Describe the vulnerability, how an attacker finds it, the fix in the query, and why the answer should be 404 rather than 403.

Answers and marking guide: [answers/L19](../answers/L19-auth.md).
