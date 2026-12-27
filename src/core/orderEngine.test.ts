import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getNextAllowedStatuses,
  ORDER_STATUS_LABELS,
  ORDER_TERMINAL_OR_EXCEPTION_STATES,
  resolveMerchantRecordForStore,
  shouldProceedAfterAtomicOrderUpdate,
  validateOrderTransition,
} from './orderEngine';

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

test('validates failure and refund lifecycle states with proper roles', () => {
  assert.equal(validateOrderTransition('ON_THE_WAY', 'FAILED', 'DRIVER').valid, true);
  assert.equal(validateOrderTransition('FAILED', 'REFUND_PENDING', 'ADMIN').valid, true);
  assert.equal(validateOrderTransition('REFUND_PENDING', 'REFUNDED', 'ADMIN').valid, true);
  assert.equal(validateOrderTransition('FAILED', 'REFUND_PENDING', 'DRIVER').valid, false);
  assert.equal(validateOrderTransition('REFUNDED', 'PENDING', 'SUPER_ADMIN').valid, false);
  assert.ok(ORDER_TERMINAL_OR_EXCEPTION_STATES.includes('FAILED'));
  assert.ok(ORDER_TERMINAL_OR_EXCEPTION_STATES.includes('REFUND_PENDING'));
  assert.ok(ORDER_TERMINAL_OR_EXCEPTION_STATES.includes('REFUNDED'));
  assert.ok(ORDER_STATUS_LABELS.FAILED.ar && ORDER_STATUS_LABELS.REFUND_PENDING.en && ORDER_STATUS_LABELS.REFUNDED.ar);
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
  assert.deepEqual(getNextAllowedStatuses('DELIVERED', 'SUPER_ADMIN'), ['REFUND_PENDING']);
  assert.deepEqual(getNextAllowedStatuses('REFUNDED', 'SUPER_ADMIN'), []);
});

test('shouldProceedAfterAtomicOrderUpdate prevents duplicate refunds/restocks on empty CAS update', () => {
  assert.equal(shouldProceedAfterAtomicOrderUpdate([]), false);
  assert.equal(shouldProceedAfterAtomicOrderUpdate([{ id: 42, status: 'CANCELLED' }]), true);
});

test('resolveMerchantRecordForStore resolves merchant for both owners and MERCHANT_STAFF/ADMIN contexts', () => {
  const owned = [{ id: 10, slug: 'owned-merchant' }];
  const storeList = [{ id: 25, slug: 'staff-merchant' }];

  assert.equal(resolveMerchantRecordForStore(10, owned, storeList)?.id, 10);
  // Staff/admin managing store whose merchant is not in ownedMerchants must still get the store's merchant
  assert.equal(resolveMerchantRecordForStore(25, [], storeList)?.id, 25);
  assert.equal(resolveMerchantRecordForStore(25, owned, storeList)?.id, 25);
  assert.equal(resolveMerchantRecordForStore(undefined, [], []), null);
});
