import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDistanceKm,
  estimateDeliveryMinutes,
  interpolateRoutePoint,
  isWithinDeliveryZone,
} from './geo';

test('calculateDistanceKm computes Haversine distance accurately for Sanaa coordinates', () => {
  const tahrir = { lat: 15.3547, lng: 44.2067 };
  const hadda = { lat: 15.3204, lng: 44.1912 };
  const km = calculateDistanceKm(tahrir, hadda);
  assert.ok(km > 3.5 && km < 5.5, `Expected ~4.1 km, got ${km}`);
});

test('isWithinDeliveryZone validates branch coverage radius', () => {
  const branch = { lat: 15.3694, lng: 44.191 };
  const nearby = { lat: 15.382, lng: 44.205 };
  const far = { lat: 12.7855, lng: 45.0187 }; // Aden
  assert.equal(isWithinDeliveryZone(branch, nearby, 10), true);
  assert.equal(isWithinDeliveryZone(branch, far, 10), false);
  assert.equal(isWithinDeliveryZone(branch, nearby, 0), false);
});

test('estimateDeliveryMinutes combines prep time and travel time', () => {
  assert.equal(estimateDeliveryMinutes(5, 20), 30);
  assert.equal(estimateDeliveryMinutes(1, 5), 11);
});

test('interpolateRoutePoint clamps progress between 0 and 1', () => {
  const start = { lat: 15.3, lng: 44.1 };
  const end = { lat: 15.4, lng: 44.3 };
  assert.deepEqual(interpolateRoutePoint(start, end, 0.5), { lat: 15.35, lng: 44.2 });
  assert.deepEqual(interpolateRoutePoint(start, end, -1), { lat: 15.3, lng: 44.1 });
  assert.deepEqual(interpolateRoutePoint(start, end, 2), { lat: 15.4, lng: 44.3 });
});
