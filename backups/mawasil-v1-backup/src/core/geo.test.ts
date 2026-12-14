import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDistanceKm,
  estimateDeliveryMinutes,
  interpolateRoutePoint,
  isWithinDeliveryZone,
} from './geo';

test('calculateDistanceKm computes Haversine distance accurately for Riyadh coordinates', () => {
  const olaya = { lat: 24.7136, lng: 46.6753 };
  const malaz = { lat: 24.6716, lng: 46.7272 };
  const km = calculateDistanceKm(olaya, malaz);
  assert.ok(km > 6 && km < 8, `Expected ~7 km, got ${km}`);
});

test('isWithinDeliveryZone validates branch coverage radius', () => {
  const branch = { lat: 24.7136, lng: 46.6753 };
  const nearby = { lat: 24.73, lng: 46.69 };
  const far = { lat: 25.2, lng: 47.2 };
  assert.equal(isWithinDeliveryZone(branch, nearby, 10), true);
  assert.equal(isWithinDeliveryZone(branch, far, 10), false);
  assert.equal(isWithinDeliveryZone(branch, nearby, 0), false);
});

test('estimateDeliveryMinutes combines prep time and travel time', () => {
  assert.equal(estimateDeliveryMinutes(5, 20), 30);
  assert.equal(estimateDeliveryMinutes(1, 5), 11);
});

test('interpolateRoutePoint clamps progress between 0 and 1', () => {
  const start = { lat: 24.7, lng: 46.6 };
  const end = { lat: 24.8, lng: 46.8 };
  assert.deepEqual(interpolateRoutePoint(start, end, 0.5), { lat: 24.75, lng: 46.7 });
  assert.deepEqual(interpolateRoutePoint(start, end, -1), { lat: 24.7, lng: 46.6 });
  assert.deepEqual(interpolateRoutePoint(start, end, 2), { lat: 24.8, lng: 46.8 });
});
