import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateDeliveryFee, calculateOrderPricing, validateRefundAmount } from './pricingEngine';

test('calculateDeliveryFee scales above 3 km baseline for YER and custom rates', () => {
  assert.equal(calculateDeliveryFee(1000, 2.5, 300), 1000);
  assert.equal(calculateDeliveryFee(1000, 7, 300), 2200);
  assert.equal(calculateDeliveryFee(9, 7, 1.5), 15);
});

test('calculateOrderPricing applies percentage coupon capped by maxDiscount in YER', () => {
  const result = calculateOrderPricing({
    currencyCode: 'YER',
    items: [
      { unitPrice: 3500, quantity: 2, optionsDeltaSum: 500 }, // (3500+500)*2 = 8000
      { unitPrice: 2000, quantity: 1, optionsDeltaSum: 0 }, // 2000 => subtotal 10000
    ],
    baseDeliveryFee: 1000,
    extraPerKmFee: 300,
    distanceKm: 5, // deliveryFee = 1000 + 2*300 = 1600
    commissionRateBps: 1500, // 15% of 10000 = 1500
    coupon: {
      code: 'MAWASIL20',
      discountType: 'PERCENT',
      discountValue: 20, // 20% of 10000 = 2000
      minOrderAmount: 3000,
      maxDiscount: 3000,
      isActive: true,
      usedCount: 5,
      usageLimit: 100,
      expiresAt: new Date('2029-01-01T00:00:00Z'),
    },
    now: new Date('2026-12-01T00:00:00Z'),
  });

  assert.equal(result.currencyCode, 'YER');
  assert.equal(result.subtotal, 10000);
  assert.equal(result.deliveryFee, 1600);
  assert.equal(result.discountAmount, 2000);
  assert.equal(result.totalAmount, 9600);
  assert.equal(result.commissionAmount, 1500);
  assert.equal(result.merchantNetAmount, 8500);
  assert.equal(result.courierEarning, 1280);
  assert.equal(result.couponApplied, true);
});

test('calculateOrderPricing rejects expired or below-minimum coupon cleanly', () => {
  const result = calculateOrderPricing({
    currencyCode: 'YER',
    items: [{ unitPrice: 1500, quantity: 1, optionsDeltaSum: 0 }],
    baseDeliveryFee: 1000,
    extraPerKmFee: 300,
    distanceKm: 2,
    commissionRateBps: 1500,
    coupon: {
      code: 'MIN3000',
      discountType: 'FIXED',
      discountValue: 500,
      minOrderAmount: 3000,
      maxDiscount: 500,
      isActive: true,
      usedCount: 0,
      usageLimit: 10,
      expiresAt: new Date('2029-01-01T00:00:00Z'),
    },
    now: new Date('2026-12-01T00:00:00Z'),
  });

  assert.equal(result.couponApplied, false);
  assert.equal(result.discountAmount, 0);
  assert.equal(result.totalAmount, 2500);
});

test('validateRefundAmount blocks overdraft and negative refunds', () => {
  assert.equal(validateRefundAmount(10000, 0, 4000, 'YER').valid, true);
  assert.equal(validateRefundAmount(10000, 8000, 2500, 'YER').valid, false);
  assert.equal(validateRefundAmount(10000, 0, 0, 'YER').valid, false);
});
