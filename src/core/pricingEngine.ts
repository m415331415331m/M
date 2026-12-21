export interface PricedLineItem {
  unitPrice: number;
  quantity: number;
  optionsDeltaSum: number;
}

export interface CouponRule {
  code: string;
  discountType: 'PERCENT' | 'FIXED';
  discountValue: number;
  minOrderAmount: number;
  maxDiscount: number;
  isActive: boolean;
  usedCount: number;
  usageLimit: number;
  expiresAt: Date;
}

export interface OrderPricingInput {
  items: PricedLineItem[];
  baseDeliveryFee: number;
  distanceKm: number;
  extraPerKmFee?: number;
  minDriverEarning?: number;
  tipAmount?: number;
  commissionRateBps: number;
  currencyCode?: string;
  coupon?: CouponRule | null;
  now?: Date;
}

export interface OrderPricingOutput {
  currencyCode: string;
  subtotal: number;
  deliveryFee: number;
  discountAmount: number;
  tipAmount: number;
  totalAmount: number;
  commissionAmount: number;
  merchantNetAmount: number;
  courierEarning: number;
  couponApplied: boolean;
  couponError?: string;
  couponMessageAr?: string;
  couponMessageEn?: string;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function currencySymbolAr(code: string): string {
  if (code === 'YER') return 'ر.ي';
  if (code === 'SAR') return 'ر.س';
  if (code === 'USD') return '$';
  return code;
}

export function calculateDeliveryFee(
  baseFee: number,
  distanceKm: number,
  extraPerKmFee = 300,
): number {
  const extraKm = Math.max(0, distanceKm - 3);
  return roundMoney(baseFee + extraKm * extraPerKmFee);
}

export function calculateOrderPricing(input: OrderPricingInput): OrderPricingOutput {
  const currencyCode = (input.currencyCode || 'YER').toUpperCase();
  const symAr = currencySymbolAr(currencyCode);

  const subtotal = roundMoney(
    input.items.reduce((sum, item) => {
      const qty = Math.max(1, Math.floor(item.quantity));
      const unitWithOptions = Math.max(0, item.unitPrice + item.optionsDeltaSum);
      return sum + unitWithOptions * qty;
    }, 0),
  );

  const extraPerKm =
    typeof input.extraPerKmFee === 'number'
      ? input.extraPerKmFee
      : currencyCode === 'YER'
        ? 300
        : 1.5;

  const deliveryFee = calculateDeliveryFee(input.baseDeliveryFee, input.distanceKm, extraPerKm);
  const tipAmount = roundMoney(Math.max(0, Math.min(20000, Number(input.tipAmount || 0))));
  let discountAmount = 0;
  let couponApplied = false;
  let couponError: string | undefined;
  let couponMessageAr: string | undefined;
  let couponMessageEn: string | undefined;

  if (input.coupon) {
    const now = input.now ?? new Date();
    if (!input.coupon.isActive) {
      couponMessageAr = 'كود الخصم غير مفعل حالياً';
      couponMessageEn = 'Coupon code is inactive';
      couponError = couponMessageAr;
    } else if (input.coupon.expiresAt.getTime() < now.getTime()) {
      couponMessageAr = 'انتهت صلاحية كود الخصم';
      couponMessageEn = 'Coupon code has expired';
      couponError = couponMessageAr;
    } else if (input.coupon.usedCount >= input.coupon.usageLimit) {
      couponMessageAr = 'تم استهلاك الحد الأقصى لاستخدام الكود';
      couponMessageEn = 'Coupon usage limit reached';
      couponError = couponMessageAr;
    } else if (subtotal < input.coupon.minOrderAmount) {
      couponMessageAr = `الحد الأدنى للطلب لاستخدام الكود هو ${input.coupon.minOrderAmount} ${symAr}`;
      couponMessageEn = `Minimum order for this coupon is ${input.coupon.minOrderAmount} ${currencyCode}`;
      couponError = couponMessageAr;
    } else {
      if (input.coupon.discountType === 'PERCENT') {
        const rawDiscount = (subtotal * input.coupon.discountValue) / 100;
        discountAmount = roundMoney(Math.min(rawDiscount, input.coupon.maxDiscount, subtotal));
      } else {
        discountAmount = roundMoney(Math.min(input.coupon.discountValue, input.coupon.maxDiscount, subtotal));
      }
      couponApplied = discountAmount > 0;
      couponMessageAr = 'تم تطبيق الخصم بنجاح';
      couponMessageEn = 'Coupon applied successfully';
    }
  }

  const totalAmount = roundMoney(Math.max(0, subtotal + deliveryFee - discountAmount + tipAmount));
  const commissionAmount = roundMoney((subtotal * input.commissionRateBps) / 10000);
  const merchantNetAmount = roundMoney(Math.max(0, subtotal - commissionAmount));
  const minDriverFloor =
    typeof input.minDriverEarning === 'number'
      ? input.minDriverEarning
      : currencyCode === 'YER'
        ? 500
        : 5;
  const courierEarning = roundMoney(Math.max(minDriverFloor, deliveryFee * 0.8) + tipAmount);

  return {
    currencyCode,
    subtotal,
    deliveryFee,
    discountAmount,
    tipAmount,
    totalAmount,
    commissionAmount,
    merchantNetAmount,
    courierEarning,
    couponApplied,
    couponError,
    couponMessageAr,
    couponMessageEn,
  };
}

export interface OnTimeGuaranteeResult {
  promisedMinutes: number;
  promisedAtIso: string;
  remainingMinutes: number;
  lateMinutes: number;
  isLate: boolean;
  guaranteeEligible: boolean;
  compensationAmount: number;
}

export function computeOnTimeGuarantee(params: {
  createdAt: Date;
  prepMinutes?: number | null;
  storePrepTimeMins?: number | null;
  distanceKm?: number;
  status: string;
  updatedAt?: Date;
  currencyCode?: string;
  now?: Date;
}): OnTimeGuaranteeResult {
  const prep = Number(params.prepMinutes ?? params.storePrepTimeMins ?? 20);
  const distMins = Math.round(Math.max(0, Number(params.distanceKm ?? 3)) * 3);
  // Promised window includes realistic kitchen prep + travel + 10m grace
  const promisedMinutes = Math.max(30, Math.min(180, prep + distMins + 10));
  const promisedAtMs = params.createdAt.getTime() + promisedMinutes * 60000;
  const refMs =
    params.status === 'DELIVERED' && params.updatedAt
      ? params.updatedAt.getTime()
      : (params.now ?? new Date()).getTime();
  const diffMins = Math.round((promisedAtMs - refMs) / 60000);
  const lateMinutes = diffMins < 0 ? Math.abs(diffMins) : 0;
  const isTerminalCancelled = ['CANCELLED', 'REJECTED', 'REFUNDED', 'FAILED'].includes(params.status);
  const isLate = !isTerminalCancelled && lateMinutes > 0;
  const guaranteeEligible = !isTerminalCancelled && lateMinutes >= 5;
  const code = (params.currencyCode || 'YER').toUpperCase();
  const compensationAmount = code === 'YER' ? 500 : code === 'SAR' ? 5 : 2;

  return {
    promisedMinutes,
    promisedAtIso: new Date(promisedAtMs).toISOString(),
    remainingMinutes: Math.max(0, diffMins),
    lateMinutes,
    isLate,
    guaranteeEligible,
    compensationAmount,
  };
}

export interface DriverDailyMissionTierItem {
  targetTrips: number;
  bonusAmount: number;
  completed: boolean;
  labelAr: string;
  labelEn: string;
}

export interface DriverDailyMissionStatus {
  todayTrips: number;
  currencyCode: string;
  currentTarget: number;
  nextTargetTrips: number | null;
  nextBonusAmount: number;
  unlockedBonusAmount: number;
  unlockedBonus: number;
  progressPct: number;
  progressPercent: number;
  tierLabelAr: string;
  tierLabelEn: string;
  completedAllTiers: boolean;
  tiers: DriverDailyMissionTierItem[];
}

export function computeDriverDailyMission(todayTrips: number, currencyCode = 'YER'): DriverDailyMissionStatus {
  const trips = Math.max(0, Math.floor(Number(todayTrips) || 0));
  const code = (currencyCode || 'YER').toUpperCase();
  const isYer = code === 'YER';
  const rawTiers = [
    { target: 3, bonus: isYer ? 500 : 5, ar: 'مكافأة البداية (3 توصيلات)', en: 'Starter Bonus (3 trips)' },
    { target: 6, bonus: isYer ? 1500 : 12, ar: 'مكافأة النخبة (6 توصيلات)', en: 'Pro Courier (6 trips)' },
    { target: 10, bonus: isYer ? 3000 : 25, ar: 'بطل التوصيل اليومي (10 توصيلات)', en: 'Daily Champion (10 trips)' },
  ];

  let unlockedBonusAmount = 0;
  let activeTier = rawTiers[0];
  let nextTargetTrips: number | null = rawTiers[0].target;
  for (const tier of rawTiers) {
    if (trips >= tier.target) {
      unlockedBonusAmount = tier.bonus;
      nextTargetTrips = null;
    } else {
      activeTier = tier;
      nextTargetTrips = tier.target;
      break;
    }
  }
  const completedAllTiers = trips >= rawTiers[rawTiers.length - 1].target;
  if (completedAllTiers) {
    activeTier = rawTiers[rawTiers.length - 1];
    nextTargetTrips = null;
  }
  const progressPct = Math.min(100, Math.round((trips / activeTier.target) * 100));

  return {
    todayTrips: trips,
    currencyCode: code,
    currentTarget: activeTier.target,
    nextTargetTrips,
    nextBonusAmount: activeTier.bonus,
    unlockedBonusAmount,
    unlockedBonus: unlockedBonusAmount,
    progressPct,
    progressPercent: progressPct,
    tierLabelAr: activeTier.ar,
    tierLabelEn: activeTier.en,
    completedAllTiers,
    tiers: rawTiers.map((tier) => ({
      targetTrips: tier.target,
      bonusAmount: tier.bonus,
      completed: trips >= tier.target,
      labelAr: tier.ar,
      labelEn: tier.en,
    })),
  };
}

export function validateRefundAmount(
  paidAmount: number,
  alreadyRefunded: number,
  requestedAmount: number,
  currencyCode = 'YER',
): {
  valid: boolean;
  reasonAr?: string;
  reasonEn?: string;
} {
  if (requestedAmount <= 0) {
    return {
      valid: false,
      reasonAr: 'مبلغ الاسترداد يجب أن يكون أكبر من صفر',
      reasonEn: 'Refund amount must be greater than zero',
    };
  }
  const remaining = roundMoney(paidAmount - alreadyRefunded);
  if (requestedAmount > remaining) {
    const symAr = currencySymbolAr(currencyCode);
    return {
      valid: false,
      reasonAr: `المبلغ المطلوب يتجاوز الرصيد القابل للاسترداد (${remaining} ${symAr})`,
      reasonEn: `Requested refund exceeds remaining refundable balance (${remaining} ${currencyCode})`,
    };
  }
  return { valid: true };
}
