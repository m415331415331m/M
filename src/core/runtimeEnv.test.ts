import test from 'node:test';
import assert from 'node:assert/strict';
import { formatFriendlyHttpError, resolveRuntimeEnvironment } from './runtimeEnv';

test('resolveRuntimeEnvironment resolves explicit WESAL_ENV, VITE_WESAL_ENV, and NODE_ENV accurately', () => {
  assert.equal(resolveRuntimeEnvironment({ WESAL_ENV: 'production' }), 'PRODUCTION');
  assert.equal(resolveRuntimeEnvironment({ WESAL_ENV: 'prod' }), 'PRODUCTION');
  assert.equal(resolveRuntimeEnvironment({ WESAL_ENV: 'staging' }), 'STAGING');
  assert.equal(resolveRuntimeEnvironment({ WESAL_ENV: 'dev' }), 'DEVELOPMENT');
  assert.equal(resolveRuntimeEnvironment({ VITE_WESAL_ENV: 'staging', NODE_ENV: 'development' }), 'STAGING');
  assert.equal(resolveRuntimeEnvironment({ NODE_ENV: 'production' }), 'PRODUCTION');
  assert.equal(resolveRuntimeEnvironment({}), 'DEVELOPMENT');
});

test('formatFriendlyHttpError returns server messages when non-generic and falls back to bilingual copy otherwise', () => {
  assert.equal(
    formatFriendlyHttpError(400, 'كلمة المرور خاطئة', 'Invalid password', 'ar'),
    'كلمة المرور خاطئة',
  );
  assert.equal(
    formatFriendlyHttpError(400, 'كلمة المرور خاطئة', 'Invalid password', 'en'),
    'Invalid password',
  );
  assert.equal(
    formatFriendlyHttpError(502, 'HTTP 502', 'HTTP 502', 'ar').includes('HTTP 502'),
    false,
  );
  assert.equal(
    formatFriendlyHttpError(429, undefined, undefined, 'en').includes('wait'),
    true,
  );
  assert.equal(
    formatFriendlyHttpError(403, undefined, undefined, 'ar').includes('صلاحية'),
    true,
  );
});
