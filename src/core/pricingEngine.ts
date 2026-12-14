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
  totalAmount: number;
  commissionAmount: number;
  merchantNetAmount: number;
  courierEarning: number;
  couponApplied: boolean;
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
  let discountAmount = 0;
  let couponApplied = false;
  let couponMessageAr: string | undefined;
  let couponMessageEn: string | undefined;

  if (input.coupon) {
    const now = input.now ?? new Date();
    if (!input.coupon.isActive) {
      couponMessageAr = 'كود الخصم غير مفعل حالياً';
      couponMessageEn = 'Coupon code is inactive';
    } else if (input.coupon.expiresAt.getTime() < now.getTime()) {
      couponMessageAr = 'انتهت صلاحية كود الخصم';
      couponMessageEn = 'Coupon code has expired';
    } else if (input.coupon.usedCount >= input.coupon.usageLimit) {
      couponMessageAr = 'تم استهلاك الحد الأقصى لاستخدام الكود';
      couponMessageEn = 'Coupon usage limit reached';
    } else if (subtotal < input.coupon.minOrderAmount) {
      couponMessageAr = `الحد الأدنى للطلب لاستخدام الكود هو ${input.coupon.minOrderAmount} ${symAr}`;
      couponMessageEn = `Minimum order for this coupon is ${input.coupon.minOrderAmount} ${currencyCode}`;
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

  const totalAmount = roundMoney(Math.max(0, subtotal + deliveryFee - discountAmount));
  const commissionAmount = roundMoney((subtotal * input.commissionRateBps) / 10000);
  const merchantNetAmount = roundMoney(Math.max(0, subtotal - commissionAmount));
  const minDriverFloor =
    typeof input.minDriverEarning === 'number'
      ? input.minDriverEarning
      : currencyCode === 'YER'
        ? 500
        : 5;
  const courierEarning = roundMoney(Math.max(minDriverFloor, deliveryFee * 0.8));

  return {
    currencyCode,
    subtotal,
    deliveryFee,
    discountAmount,
    totalAmount,
    commissionAmount,
    merchantNetAmount,
    courierEarning,
    couponApplied,
    couponMessageAr,
    couponMessageEn,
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
