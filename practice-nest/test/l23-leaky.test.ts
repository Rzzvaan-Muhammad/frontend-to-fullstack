/**
 * L23 step 1 (ready, BUGGY): a test that writes real rows and never cleans up.
 * Run it twice:  npm run test:leaky   → the 2nd run fails ("email already registered"),
 * because the first run's user is still in the database. Tests that pass only on a clean database,
 * or only in a certain order, are "flaky" and teams stop trusting them.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { testDs } from './db';
import { AuthService } from '../src/auth/auth.service';

before(async () => { await testDs.initialize(); });
after(async () => { await testDs.destroy(); });

test('registerBuggy creates a user', async () => {
  const auth = new AuthService(testDs);
  const u = await auth.registerBuggy('leaky@l23.test', 'password123');
  assert.equal(u.email, 'leaky@l23.test');
});
