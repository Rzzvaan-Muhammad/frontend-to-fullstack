/**
 * L23 step 3 (TODO): tests for YOUR L19 AuthService, against the real database, each rolled back.
 *   npm run test:l23
 *
 * Write at least these 4 with dbTest(...) from ./harness (replace the test.todo lines):
 *
 *  1. 'register stores a salted scrypt hash, not the password'
 *       const auth = new AuthService(testDs); await auth.register('ali@l23.test', 'password123');
 *       read password_hash with testDs.query(...); assert it starts with 'scrypt$' and doesn't contain the password;
 *       register 'sara@l23.test' with the same password and assert the two hashes differ
 *  2. 'register rejects a duplicate email, case-insensitively'
 *       await assert.rejects(() => auth.register('ALI@l23.test', 'password123'), ConflictException)
 *  3. 'login: right password gives tokens, wrong password gives 401'
 *       const t = await auth.login(...); assert.ok(t.accessToken && t.refreshToken)
 *       await assert.rejects(() => auth.login('ali@l23.test', 'nope-nope'), UnauthorizedException)
 *  4. 'refresh: a reused refresh token is rejected and kills the family'
 *       const a = await auth.login(...); const b = await auth.refresh(a.refreshToken);
 *       await assert.rejects(() => auth.refresh(a.refreshToken), UnauthorizedException)   // reuse
 *       await assert.rejects(() => auth.refresh(b.refreshToken), UnauthorizedException)   // family revoked
 *
 * Use emails ending in @l23.test. Each test starts from a clean state (rollback), so test 2 must register
 * Ali itself first: tests never depend on each other or on their order.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { dbTest } from './harness';
import { testDs } from './db';
import { AuthService } from '../src/auth/auth.service';

test.todo('register stores a salted scrypt hash, not the password');
test.todo('register rejects a duplicate email, case-insensitively');
test.todo('login: right password gives tokens, wrong password gives 401');
test.todo('refresh: a reused refresh token is rejected and kills the family');

void assert; void ConflictException; void UnauthorizedException; void dbTest; void testDs; void AuthService;
