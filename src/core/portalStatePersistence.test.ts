import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isUnauthorizedHttpError,
  persistActiveTab,
  persistPortalToken,
  readPersistedPortalToken,
  readPersistedTab,
  resolvePortalScope,
  type StorageLike,
} from './portalStatePersistence';
import { CacheEpochTracker, shouldHydrateFromFrameZeroCache } from './catalogCacheEpoch';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, val) => {
      map.set(key, val);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('portal scopes isolate tokens across admin, merchant, sysadmin, and customer', () => {
  assert.equal(resolvePortalScope('/admin'), 'admin');
  assert.equal(resolvePortalScope('/merchant/orders'), 'merchant');
  assert.equal(resolvePortalScope('/kds'), 'merchant');
  assert.equal(resolvePortalScope('/sysadmin'), 'sysadmin');
  assert.equal(resolvePortalScope('/stores'), 'customer');

  const sessionStore = createMemoryStorage();
  const localStore = createMemoryStorage();

  persistPortalToken('admin', 'admin-jwt-123', sessionStore, localStore);
  persistPortalToken('customer', 'cust-jwt-456', sessionStore, localStore);

  assert.equal(readPersistedPortalToken('admin', sessionStore, localStore), 'admin-jwt-123');
  assert.equal(readPersistedPortalToken('customer', sessionStore, localStore), 'cust-jwt-456');

  // Logging out Customer must NOT affect Admin session on /admin reload
  persistPortalToken('customer', null, sessionStore, localStore);
  assert.equal(readPersistedPortalToken('customer', sessionStore, localStore), null);
  assert.equal(readPersistedPortalToken('admin', sessionStore, localStore), 'admin-jwt-123');
});

test('active tab persists across browser reload via sessionStorage and hash', () => {
  const sessionStore = createMemoryStorage();
  const localStore = createMemoryStorage();
  const allowedTabs = ['overview', 'drivers', 'merchants', 'customers', 'orders'] as const;

  persistActiveTab('admin', 'drivers', sessionStore, localStore);
  assert.equal(
    readPersistedTab('admin', allowedTabs, 'overview', '', sessionStore, localStore),
    'drivers',
  );
  assert.equal(
    readPersistedTab('admin', allowedTabs, 'overview', '#tab=customers', sessionStore, localStore),
    'customers',
  );
  // Invalid hash safely falls back to persisted tab
  assert.equal(
    readPersistedTab('admin', allowedTabs, 'overview', '#tab=nonexistent', sessionStore, localStore),
    'drivers',
  );
});

test('only HTTP 401/403 counts as unauthorized vs transient server errors', () => {
  assert.equal(isUnauthorizedHttpError({ status: 401 }), true);
  assert.equal(isUnauthorizedHttpError({ status: 403 }), true);
  assert.equal(isUnauthorizedHttpError({ status: 503 }), false);
  assert.equal(isUnauthorizedHttpError(new Error('network fail')), false);
});

test('catalog cache epoch tracker rejects stale Frame-0 AsyncStorage hydration after fresh fetch or invalidation', () => {
  const tracker = new CacheEpochTracker();
  const initialEpoch = tracker.current();

  assert.equal(shouldHydrateFromFrameZeroCache(false, initialEpoch, tracker.current(), 0), true);
  assert.equal(shouldHydrateFromFrameZeroCache(true, initialEpoch, tracker.current(), 0), false);

  tracker.bump();
  assert.equal(tracker.isFresh(initialEpoch), false);
  assert.equal(shouldHydrateFromFrameZeroCache(false, initialEpoch, tracker.current(), 0), false);
  assert.equal(shouldHydrateFromFrameZeroCache(false, tracker.current(), tracker.current(), 2), false);
});
