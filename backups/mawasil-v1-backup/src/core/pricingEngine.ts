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
  commissionRateBps: number;
  coupon?: CouponRule | null;
  now?: Date;
}

export interface OrderPricingOutput {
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

export function calculateDeliveryFee(baseFee: number, distanceKm: number): number {
  const extraKm = Math.max(0, distanceKm - 3);
  return roundMoney(baseFee + extraKm * 1.5);
}

export function calculateOrderPricing(input: OrderPricingInput): OrderPricingOutput {
  const subtotal = roundMoney(
    input.items.reduce((sum, item) => {
      const qty = Math.max(1, Math.floor(item.quantity));
      const unitWithOptions = Math.max(0, item.unitPrice + item.optionsDeltaSum);
      return sum + unitWithOptions * qty;
    }, 0),
  );

  const deliveryFee = calculateDeliveryFee(input.baseDeliveryFee, input.distanceKm);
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
      couponMessageAr = `الحد الأدنى للطلب لاستخدام الكود هو ${input.coupon.minOrderAmount} ر.س`;
      couponMessageEn = `Minimum order for this coupon is ${input.coupon.minOrderAmount} SAR`;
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
  const courierEarning = roundMoney(Math.max(5, deliveryFee * 0.8));

  return {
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

export function validateRefundAmount(paidAmount: number, alreadyRefunded: number, requestedAmount: number): {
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
    return {
      valid: false,
      reasonAr: `المبلغ المطلوب يتجاوز الرصيد القابل للاسترداد (${remaining} ر.س)`,
      reasonEn: `Requested refund exceeds remaining refundable balance (${remaining} SAR)`,
    };
  }
  return { valid: true };
}
