import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateDeliveryFee, calculateOrderPricing, validateRefundAmount } from './pricingEngine';

test('calculateDeliveryFee scales above 3 km baseline', () => {
  assert.equal(calculateDeliveryFee(9, 2.5), 9);
  assert.equal(calculateDeliveryFee(9, 7), 15);
});

test('calculateOrderPricing applies percentage coupon capped by maxDiscount and computes commission', () => {
  const result = calculateOrderPricing({
    items: [
      { unitPrice: 45, quantity: 2, optionsDeltaSum: 5 }, // (45+5)*2 = 100
      { unitPrice: 20, quantity: 1, optionsDeltaSum: 0 }, // 20 => subtotal 120
    ],
    baseDeliveryFee: 9,
    distanceKm: 5, // deliveryFee = 9 + 2*1.5 = 12
    commissionRateBps: 1500, // 15% of 120 = 18
    coupon: {
      code: 'MAWASIL20',
      discountType: 'PERCENT',
      discountValue: 20, // 20% of 120 = 24
      minOrderAmount: 50,
      maxDiscount: 30,
      isActive: true,
      usedCount: 5,
      usageLimit: 100,
      expiresAt: new Date('2028-01-01T00:00:00Z'),
    },
    now: new Date('2026-12-01T00:00:00Z'),
  });

  assert.equal(result.subtotal, 120);
  assert.equal(result.deliveryFee, 12);
  assert.equal(result.discountAmount, 24);
  assert.equal(result.totalAmount, 108);
  assert.equal(result.commissionAmount, 18);
  assert.equal(result.merchantNetAmount, 102);
  assert.equal(result.courierEarning, 9.6);
  assert.equal(result.couponApplied, true);
});

test('calculateOrderPricing rejects expired or below-minimum coupon cleanly', () => {
  const result = calculateOrderPricing({
    items: [{ unitPrice: 30, quantity: 1, optionsDeltaSum: 0 }],
    baseDeliveryFee: 9,
    distanceKm: 2,
    commissionRateBps: 1500,
    coupon: {
      code: 'MIN50',
      discountType: 'FIXED',
      discountValue: 15,
      minOrderAmount: 50,
      maxDiscount: 15,
      isActive: true,
      usedCount: 0,
      usageLimit: 10,
      expiresAt: new Date('2028-01-01T00:00:00Z'),
    },
    now: new Date('2026-12-01T00:00:00Z'),
  });

  assert.equal(result.couponApplied, false);
  assert.equal(result.discountAmount, 0);
  assert.equal(result.totalAmount, 39);
});

test('validateRefundAmount blocks overdraft and negative refunds', () => {
  assert.equal(validateRefundAmount(100, 0, 40).valid, true);
  assert.equal(validateRefundAmount(100, 80, 25).valid, false);
  assert.equal(validateRefundAmount(100, 0, 0).valid, false);
});
