import test from 'node:test';
import assert from 'node:assert/strict';
import { isWebSystemPortalsEnabled, resolveWebPortalEntryMode } from './webPortalMode';

test('resolveWebPortalEntryMode handles explicit testing, development, and production modes', () => {
  assert.equal(resolveWebPortalEntryMode('development', false), 'development');
  assert.equal(resolveWebPortalEntryMode('dev', true), 'development');
  assert.equal(resolveWebPortalEntryMode('testing', true), 'testing');
  assert.equal(resolveWebPortalEntryMode('test', true), 'testing');
  assert.equal(resolveWebPortalEntryMode('production', false), 'production');
  assert.equal(resolveWebPortalEntryMode('prod', false), 'production');
});

test('resolveWebPortalEntryMode falls back safely based on build environment', () => {
  assert.equal(resolveWebPortalEntryMode(undefined, false), 'development');
  assert.equal(resolveWebPortalEntryMode('', true), 'production');
  assert.equal(resolveWebPortalEntryMode('unknown-value', true), 'production');
});

test('isWebSystemPortalsEnabled enables web portal entry ONLY in development and testing', () => {
  assert.equal(isWebSystemPortalsEnabled('development'), true);
  assert.equal(isWebSystemPortalsEnabled('testing'), true);
  assert.equal(isWebSystemPortalsEnabled('production'), false);
});
