---
id: L19
title: "Answers: auth"
---

## Fill-in table

| Request | Stored state before | Response | Stored state after |
|---|---|---|---|
| refresh with T1 (first time) | T1 active | 200, new pair (T2) | T1 revoked, T2 active |
| refresh with T1 again (thief) | T1 revoked, T2 active | 401 | every token in F revoked (T2 too) |
| refresh with T2 (real user) | T2 revoked | 401 → logs in again | |

## Q1 · model answer (5 points)

With `sha256(password)`: equal passwords have equal hashes, so the attacker immediately sees which users share a password, and can look hashes up in precomputed tables (rainbow tables) or brute-force them: sha256 is designed to be fast, so a GPU tries billions of guesses per second, and common passwords fall in seconds. With `scrypt(password, salt)`: the **salt** (random per user, stored next to the hash) makes every hash unique even for equal passwords, so precomputed tables are useless and each user must be attacked separately; the **slowness** (scrypt is deliberately CPU- and memory-hard) makes each guess cost thousands of times more, so brute force becomes impractical for decent passwords. Both are needed: a salt without slowness is still fast to brute-force; slowness without a salt still allows table lookups and shows duplicates.

**Marking guide**
- 2 pts: sha256 weaknesses: duplicates visible, tables, fast GPU guessing
- 1.5 pts: the salt's role (unique hashes, no precomputed tables, one user at a time)
- 1.5 pts: slowness' role (cost per guess, memory-hard)

## Q2 · model answer (5 points)

An access token is checked without a database lookup (signature + expiry), which is fast but means it **can't be revoked**; keeping it short (15 min) limits the damage if it's stolen. The refresh token lives long but is checked in the database on every use, so it can be revoked. Stolen refresh token, used by the attacker first: the attacker refreshes with T1 → gets T2 (T1 revoked). Later the real user refreshes with T1 → T1 is already revoked = **reuse detected** → the server revokes the whole family (including the attacker's T2) and returns 401. The user logs in again with their password; the attacker is locked out. (If the user refreshes first, the attacker's replay is the reuse, with the same result.)

**Marking guide**
- 2 pts: why two tokens: no-lookup access tokens can't be revoked → keep them short; refresh tokens are looked up → revocable
- 2 pts: the reuse sequence: one-time tokens, a second use of T1 triggers the family revocation
- 1 pt: outcome: the attacker's token dies, the user re-authenticates

## Q3 · model answer (5 points)

IDOR (Insecure Direct Object Reference / broken object-level authorization): the endpoint checks **authentication** (a valid token) but not **authorization** (does this invoice belong to this user?). An attacker logs in with their own account, sees their invoice at `/invoices/1042`, and simply tries `/invoices/1041`, `/1040`… (sequential ids make it trivial) to read other customers' invoices. Fix: scope the query by the owner: `SELECT … FROM invoices WHERE id = $1 AND customer_id = $2` with the id from the token, and return 404 when no row comes back. 404 rather than 403: 403 says "it exists, but not for you", which confirms valid ids (and lets attackers enumerate them); 404 reveals nothing. Extra: random/UUID ids make guessing harder but are not a fix on their own.

**Marking guide**
- 1 pt: names it (IDOR / missing authorization; authentication ≠ authorization)
- 1 pt: how it's found (change the id in the URL, sequential ids)
- 2 pts: the fix inside the query (owner from the token, AND customer_id = $2)
- 1 pt: 404 vs 403 (don't confirm existence)
