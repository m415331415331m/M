import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSilentRefreshState,
  mergeActiveStores,
  resolveDrawerGeometry,
  shouldRunPeriodicSync,
} from './syncHelpers';

test('shouldRunPeriodicSync permits unauthenticated foreground updates and skips background/in-flight', () => {
  assert.equal(shouldRunPeriodicSync({ isForeground: true, isHidden: false, hasInFlightRequest: false }), true);
  assert.equal(shouldRunPeriodicSync({ isForeground: false, isHidden: false, hasInFlightRequest: false }), false);
  assert.equal(shouldRunPeriodicSync({ isForeground: true, isHidden: true, hasInFlightRequest: false }), false);
  assert.equal(shouldRunPeriodicSync({ isForeground: true, isHidden: false, hasInFlightRequest: true }), false);
});

test('computeSilentRefreshState never flashes blocking loader when items are already rendered', () => {
  assert.deepEqual(computeSilentRefreshState(4, false), {
    showBlockingLoader: false,
    showInlineSpinner: true,
  });
  assert.deepEqual(computeSilentRefreshState(4, true), {
    showBlockingLoader: false,
    showInlineSpinner: true,
  });
  assert.deepEqual(computeSilentRefreshState(0, true), {
    showBlockingLoader: true,
    showInlineSpinner: false,
  });
});

test('mergeActiveStores deduplicates store ids cleanly while preserving server order', () => {
  const merged = mergeActiveStores([
    { id: 12, name: 'Al-Sham' },
    { id: 15, name: 'Al-Quds' },
    { id: 12, name: 'Al-Sham Dup' },
  ]);
  assert.equal(merged.length, 2);
  assert.deepEqual(merged.map((s) => s.id), [12, 15]);
});

test('resolveDrawerGeometry clamps drawer width to 75% (max 278px) and ensures status-bar clearance', () => {
  const arGeom = resolveDrawerGeometry(390, 28, true);
  assert.equal(arGeom.drawerWidth, 278);
  assert.equal(arGeom.offscreenX, 278);
  assert.equal(arGeom.heroPaddingTop, 38);

  const narrowEn = resolveDrawerGeometry(320, 0, false);
  assert.equal(narrowEn.drawerWidth, 240);
  assert.equal(narrowEn.offscreenX, -240);
  assert.equal(narrowEn.heroPaddingTop, 16);
});
