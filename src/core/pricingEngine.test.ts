import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDeliveryFee,
  calculateOrderPricing,
  computeDriverDailyMission,
  computeOnTimeGuarantee,
  validateRefundAmount,
} from './pricingEngine';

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
  assert.equal(result.tipAmount, 0);
  assert.equal(result.totalAmount, 9600);
  assert.equal(result.commissionAmount, 1500);
  assert.equal(result.merchantNetAmount, 8500);
  assert.equal(result.courierEarning, 1280);
  assert.equal(result.couponApplied, true);
});

test('calculateOrderPricing forwards 100% of tipAmount directly to courier and customer total', () => {
  const result = calculateOrderPricing({
    currencyCode: 'YER',
    items: [{ unitPrice: 3000, quantity: 1, optionsDeltaSum: 0 }],
    baseDeliveryFee: 1000,
    extraPerKmFee: 300,
    distanceKm: 2,
    tipAmount: 500,
    commissionRateBps: 1500,
  });
  assert.equal(result.tipAmount, 500);
  assert.equal(result.totalAmount, 4500);
  assert.equal(result.courierEarning, 1300); // 800 base courier earning + 500 tip
  assert.equal(result.merchantNetAmount, 2550);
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
  assert.ok(result.couponError);
});

test('computeOnTimeGuarantee marks late deliveries eligible for compensation voucher', () => {
  const created = new Date('2026-12-21T10:00:00Z');
  const onTime = computeOnTimeGuarantee({
    createdAt: created,
    prepMinutes: 20,
    distanceKm: 3, // promised = 20 + 9 + 10 = 39 mins
    status: 'ON_THE_WAY',
    now: new Date('2026-12-21T10:25:00Z'),
  });
  assert.equal(onTime.promisedMinutes, 39);
  assert.equal(onTime.isLate, false);
  assert.equal(onTime.guaranteeEligible, false);

  const late = computeOnTimeGuarantee({
    createdAt: created,
    prepMinutes: 20,
    distanceKm: 3,
    status: 'DELIVERED',
    updatedAt: new Date('2026-12-21T10:50:00Z'), // 11 mins late
  });
  assert.equal(late.isLate, true);
  assert.equal(late.lateMinutes, 11);
  assert.equal(late.guaranteeEligible, true);
  assert.equal(late.compensationAmount, 500);
});

test('computeDriverDailyMission computes progressive tier bonus accurately', () => {
  const m2 = computeDriverDailyMission(2);
  assert.equal(m2.currentTarget, 3);
  assert.equal(m2.unlockedBonusAmount, 0);
  assert.equal(m2.progressPct, 67);

  const m6 = computeDriverDailyMission(6);
  assert.equal(m6.currentTarget, 10);
  assert.equal(m6.unlockedBonusAmount, 1500);
  assert.equal(m6.completedAllTiers, false);

  const m12 = computeDriverDailyMission(12);
  assert.equal(m12.unlockedBonusAmount, 3000);
  assert.equal(m12.completedAllTiers, true);
});

test('validateRefundAmount blocks overdraft and negative refunds', () => {
  assert.equal(validateRefundAmount(10000, 0, 4000, 'YER').valid, true);
  assert.equal(validateRefundAmount(10000, 8000, 2500, 'YER').valid, false);
  assert.equal(validateRefundAmount(10000, 0, 0, 'YER').valid, false);
});
