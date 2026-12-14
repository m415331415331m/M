import test from 'node:test';
import assert from 'node:assert/strict';
import { getNextAllowedStatuses, validateOrderTransition } from './orderEngine';

test('validates full sequential order lifecycle transitions with authorized roles', () => {
  assert.equal(validateOrderTransition('PENDING', 'ACCEPTED', 'MERCHANT').valid, true);
  assert.equal(validateOrderTransition('PENDING', 'REJECTED', 'MERCHANT').valid, true);
  assert.equal(validateOrderTransition('ACCEPTED', 'PREPARING', 'MERCHANT_STAFF').valid, true);
  assert.equal(validateOrderTransition('PREPARING', 'READY_FOR_PICKUP', 'MERCHANT').valid, true);
  assert.equal(validateOrderTransition('READY_FOR_PICKUP', 'COURIER_ASSIGNED', 'DRIVER').valid, true);
  assert.equal(validateOrderTransition('COURIER_ASSIGNED', 'PICKED_UP', 'DRIVER').valid, true);
  assert.equal(validateOrderTransition('PICKED_UP', 'ON_THE_WAY', 'DRIVER').valid, true);
  assert.equal(validateOrderTransition('ON_THE_WAY', 'DELIVERED', 'DRIVER').valid, true);
});

test('rejects invalid state jumps and unauthorized roles', () => {
  const jump = validateOrderTransition('PENDING', 'DELIVERED', 'SUPER_ADMIN');
  assert.equal(jump.valid, false);
  assert.equal(jump.errorCode, 'INVALID_TRANSITION');

  const unauth = validateOrderTransition('PENDING', 'ACCEPTED', 'CUSTOMER');
  assert.equal(unauth.valid, false);
  assert.equal(unauth.errorCode, 'UNAUTHORIZED_ROLE');

  const driverAccept = validateOrderTransition('PENDING', 'ACCEPTED', 'DRIVER');
  assert.equal(driverAccept.valid, false);
  assert.equal(driverAccept.errorCode, 'UNAUTHORIZED_ROLE');
});

test('getNextAllowedStatuses returns role-filtered transitions', () => {
  assert.deepEqual(getNextAllowedStatuses('PENDING', 'CUSTOMER'), ['CANCELLED']);
  assert.deepEqual(getNextAllowedStatuses('PENDING', 'MERCHANT'), ['ACCEPTED', 'REJECTED', 'CANCELLED']);
  assert.deepEqual(getNextAllowedStatuses('READY_FOR_PICKUP', 'DRIVER'), ['COURIER_ASSIGNED']);
  assert.deepEqual(getNextAllowedStatuses('DELIVERED', 'SUPER_ADMIN'), []);
});
