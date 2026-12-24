import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimatePickupEtaMinutes,
  evaluateDispatchCandidates,
  selectBestDriverForOrder,
  shouldWarnSlowDriverOffer,
} from './dispatchEngine';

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
        lastLocationAt: now,
        activeOrderCount: 0,
      },
      {
        id: 2,
        isOnline: true,
        verificationStatus: 'APPROVED',
        zoneId: 10,
        currentLat: 24.74,
        currentLng: 46.69,
        lastLocationAt: now,
        activeOrderCount: 0,
      },
      {
        id: 3,
        isOnline: true,
        verificationStatus: 'APPROVED',
        zoneId: 10,
        currentLat: 24.713,
        currentLng: 46.676,
        lastLocationAt: now,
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
  assert.ok(candidate.etaMinutes >= 2);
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

test('evaluateDispatchCandidates excludes stale GPS drivers and records accurate rejection reasons', () => {
  const now = new Date('2026-12-19T12:00:00Z');
  const staleAt = new Date('2026-12-19T11:30:00Z'); // 30 minutes old (> 15m default)
  const freshAt = new Date('2026-12-19T11:57:00Z'); // 3 minutes old

  const evalRes = evaluateDispatchCandidates(
    store,
    [
      {
        id: 10,
        isOnline: true,
        verificationStatus: 'APPROVED',
        zoneId: 10,
        currentLat: 24.7116,
        currentLng: 46.6746,
        lastLocationAt: staleAt,
        vehicleType: 'MOTORCYCLE',
        activeOrderCount: 0,
      },
      {
        id: 11,
        isOnline: true,
        verificationStatus: 'PENDING',
        zoneId: 10,
        currentLat: 24.7118,
        currentLng: 46.6748,
        lastLocationAt: freshAt,
        vehicleType: 'CAR',
        activeOrderCount: 0,
      },
      {
        id: 12,
        isOnline: true,
        verificationStatus: 'APPROVED',
        zoneId: 10,
        currentLat: 24.725,
        currentLng: 46.685,
        lastLocationAt: freshAt,
        vehicleType: 'MOTORCYCLE',
        activeOrderCount: 0,
      },
    ],
    [],
    { now, maxLocationAgeMinutes: 15, requireLocationTimestamp: true },
  );

  assert.equal(evalRes.best?.driverId, 12);
  assert.equal(evalRes.eligible.length, 1);
  assert.equal(evalRes.excluded.find((d) => d.driverId === 10)?.reasonCode, 'STALE_GPS');
  assert.equal(evalRes.excluded.find((d) => d.driverId === 11)?.reasonCode, 'NOT_VERIFIED');
});

test('evaluateDispatchCandidates prefers fewer active tasks then faster ETA', () => {
  const now = new Date('2026-12-19T12:00:00Z');
  const evalRes = evaluateDispatchCandidates(
    store,
    [
      {
        id: 21,
        isOnline: true,
        verificationStatus: 'APPROVED',
        zoneId: 10,
        currentLat: 24.7116,
        currentLng: 46.6746,
        lastLocationAt: now,
        vehicleType: 'CAR',
        activeOrderCount: 1,
      },
      {
        id: 22,
        isOnline: true,
        verificationStatus: 'APPROVED',
        zoneId: 10,
        currentLat: 24.722,
        currentLng: 46.682,
        lastLocationAt: now,
        vehicleType: 'MOTORCYCLE',
        activeOrderCount: 0,
      },
    ],
    [],
    { now, requireLocationTimestamp: true },
  );

  assert.equal(evalRes.best?.driverId, 22);
  assert.ok(estimatePickupEtaMinutes(4, 'MOTORCYCLE') < estimatePickupEtaMinutes(4, 'CAR'));
});

test('shouldWarnSlowDriverOffer triggers proactive alert before offer expires', () => {
  const createdAt = new Date('2026-12-24T12:00:00Z');
  const expiresAt = new Date('2026-12-24T12:01:30Z'); // 90s offer

  const early = shouldWarnSlowDriverOffer(createdAt, expiresAt, new Date('2026-12-24T12:00:15Z'));
  assert.equal(early.shouldWarn, false);

  const slow = shouldWarnSlowDriverOffer(createdAt, expiresAt, new Date('2026-12-24T12:00:35Z'));
  assert.equal(slow.shouldWarn, true);
  assert.equal(slow.remainingSec, 55);

  const expired = shouldWarnSlowDriverOffer(createdAt, expiresAt, new Date('2026-12-24T12:01:29Z'));
  assert.equal(expired.shouldWarn, false);
});

