import test from 'node:test';
import assert from 'node:assert/strict';
import { isTransientPgError } from './index.ts';

test('isTransientPgError detects expected idle disconnect errors', () => {
  assert.equal(isTransientPgError(new Error('Connection terminated unexpectedly')), true);
  assert.equal(isTransientPgError(Object.assign(new Error('reset'), { code: 'ECONNRESET' })), true);
  assert.equal(isTransientPgError(Object.assign(new Error('shutdown'), { code: '57P01' })), true);
  assert.equal(isTransientPgError(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), true);
  assert.equal(isTransientPgError(new Error('terminating connection due to administrator command')), true);
});

test('isTransientPgError ignores non-transient SQL errors', () => {
  assert.equal(isTransientPgError(Object.assign(new Error('duplicate key'), { code: '23505' })), false);
  assert.equal(isTransientPgError(new Error('syntax error at or near SELECT')), false);
  assert.equal(isTransientPgError(null), false);
  assert.equal(isTransientPgError('plain string'), false);
});
