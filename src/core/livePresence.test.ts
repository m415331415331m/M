import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPresenceSummary,
  shouldFallbackToOfflineCache,
  TokenReconnectCoordinator,
} from './livePresence';

test('buildPresenceSummary deduplicates multi-socket users and groups customers & drivers accurately', () => {
  const summary = buildPresenceSummary([
    {
      userId: 0,
      fullName: 'Guest',
      email: '',
      phone: '',
      roleCode: 'GUEST',
      driverId: null,
      storeIds: [],
      portal: 'customer-web',
      connectedAt: '2026-12-24T10:00:00.000Z',
      isOpen: true,
    },
    {
      userId: 30,
      fullName: 'محمود سعيد المعمري',
      email: 'cust@wesal.ye',
      phone: '771540727',
      roleCode: 'CUSTOMER',
      driverId: null,
      storeIds: [],
      portal: 'customer-app',
      connectedAt: '2026-12-24T10:01:00.000Z',
      isOpen: true,
    },
    {
      userId: 30,
      fullName: 'محمود سعيد المعمري',
      email: 'cust@wesal.ye',
      phone: '771540727',
      roleCode: 'CUSTOMER',
      driverId: null,
      storeIds: [],
      portal: 'customer-web',
      connectedAt: '2026-12-24T10:02:00.000Z',
      isOpen: true,
    },
    {
      userId: 55,
      fullName: 'كابتن علي',
      email: 'drv@wesal.ye',
      phone: '770001122',
      roleCode: 'COURIER',
      driverId: 9,
      storeIds: [],
      portal: 'driver-app',
      connectedAt: '2026-12-24T10:03:00.000Z',
      isOpen: true,
    },
    {
      userId: 99,
      fullName: 'Closed Driver',
      email: 'closed@wesal.ye',
      phone: '',
      roleCode: 'DRIVER',
      driverId: 12,
      storeIds: [],
      portal: 'driver-app',
      connectedAt: '2026-12-24T09:50:00.000Z',
      isOpen: false,
    },
  ]);

  assert.equal(summary.totalSockets, 4);
  assert.equal(summary.uniqueUsers, 2);
  assert.equal(summary.customers, 1);
  assert.equal(summary.drivers, 1);
  assert.deepEqual(summary.connectedUserIds, [55, 30]);
  assert.deepEqual(summary.connectedDriverIds, [9]);
  assert.equal(summary.connectedCustomers[0].socketCount, 2);
  assert.equal(summary.connectedCustomers[0].portal, 'customer-app, customer-web');
  assert.equal(summary.connectedDrivers[0].roleCode, 'DRIVER');
});

test('TokenReconnectCoordinator notifies active subscribers only on real token transitions', () => {
  const coord = new TokenReconnectCoordinator();
  const seen: Array<string | null> = [];
  const unsub = coord.subscribe((tok) => seen.push(tok));

  assert.equal(coord.setToken('tok-1'), true);
  assert.equal(coord.setToken('tok-1'), false);
  assert.equal(coord.setToken('tok-2'), true);
  assert.equal(coord.setToken(null), true);

  assert.deepEqual(seen, ['tok-1', 'tok-2', null]);
  unsub();
  assert.equal(coord.getSubscriberCount(), 0);
  assert.equal(coord.setToken('tok-3'), true);
  assert.deepEqual(seen, ['tok-1', 'tok-2', null]);
});

test('shouldFallbackToOfflineCache prevents live swr=false fetches from silently serving stale empty cache', () => {
  assert.equal(shouldFallbackToOfflineCache({ method: 'GET', swr: false }), false);
  assert.equal(shouldFallbackToOfflineCache({ method: 'GET', swr: true, useCacheOnOffline: false }), false);
  assert.equal(shouldFallbackToOfflineCache({ method: 'POST', swr: true }), false);
  assert.equal(shouldFallbackToOfflineCache({ method: 'GET', swr: true }), true);
});
