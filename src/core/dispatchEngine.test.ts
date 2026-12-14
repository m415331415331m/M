import test from 'node:test';
import assert from 'node:assert/strict';
import { selectBestDriverForOrder } from './dispatchEngine';

const store = {
  id: 1,
  zoneId: 10,
  location: { lat: 24.7115, lng: 46.6745 },
  deliveryRadiusKm: 15,
};

test('selectBestDriverForOrder picks closest online approved driver in matching zone', () => {
  const now = new Date('2026-12-13T12:00:00Z');
  const candidate = selectBestDriverForOrder(
    store,
    [
      {
        id: 1,
        isOnline: false,
        verificationStatus: 'APPROVED',
        zoneId: 10,
        currentLat: 24.712,
        currentLng: 46.675,
        activeOrderCount: 0,
      },
      {
        id: 2,
        isOnline: true,
        verificationStatus: 'APPROVED',
        zoneId: 10,
        currentLat: 24.74,
        currentLng: 46.69,
        activeOrderCount: 0,
      },
      {
        id: 3,
        isOnline: true,
        verificationStatus: 'APPROVED',
        zoneId: 10,
        currentLat: 24.713,
        currentLng: 46.676,
        activeOrderCount: 0,
      },
    ],
    [],
    90,
    now,
  );

  assert.ok(candidate);
  assert.equal(candidate.driverId, 3);
  assert.equal(candidate.expiresAt.toISOString(), '2026-12-13T12:01:30.000Z');
});

test('selectBestDriverForOrder skips excluded/rejected drivers during reassignment', () => {
  const candidate = selectBestDriverForOrder(
    store,
    [
      {
        id: 3,
        isOnline: true,
        verificationStatus: 'APPROVED',
        zoneId: 10,
        currentLat: 24.713,
        currentLng: 46.676,
        activeOrderCount: 0,
      },
      {
        id: 2,
        isOnline: true,
        verificationStatus: 'APPROVED',
        zoneId: 10,
        currentLat: 24.74,
        currentLng: 46.69,
        activeOrderCount: 0,
      },
    ],
    [3],
  );

  assert.ok(candidate);
  assert.equal(candidate.driverId, 2);
});

test('selectBestDriverForOrder ignores drivers without real GPS coordinates', () => {
  const candidate = selectBestDriverForOrder(
    store,
    [
      {
        id: 4,
        isOnline: true,
        verificationStatus: 'APPROVED',
        zoneId: 10,
        currentLat: null,
        currentLng: null,
        activeOrderCount: 0,
      },
    ],
    [],
  );

  assert.equal(candidate, null);
});
