import { ImageSourcePropType } from 'react-native';
import { resolveApiBaseUrl } from './api/client';
import { Lang } from './types';

export const PALETTE = {
  obsidian: '#0D0E11',
  obsidianSurface: '#15171D',
  obsidianElevated: '#1D2028',
  obsidianBorder: '#2A2E38',
  gold: '#D4AF37',
  goldBtn: '#C59B27',
  goldDeep: '#926A12',
  goldSoft: '#FEF9EC',
  cream: '#FAF9F7',
  white: '#FFFFFF',
  ink: '#111827',
  inkSecondary: '#4B5563',
  inkMuted: '#6B7280',
  hairline: '#E5E7EB',
  emerald: '#059669',
  emeraldSoft: '#ECFDF5',
  amber: '#D97706',
  amberSoft: '#FFFBEB',
  crimson: '#DC2626',
  crimsonSoft: '#FEF2F2',
};

export const UI_IMAGES = {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  customerHero: require('../assets/ui/customer-hero.jpg') as ImageSourcePropType,
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  courierCockpit: require('../assets/ui/courier-cockpit.jpg') as ImageSourcePropType,
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  yemeniCuisine: require('../assets/ui/yemeni-cuisine.jpg') as ImageSourcePropType,
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  coffeeRetail: require('../assets/ui/coffee-retail.jpg') as ImageSourcePropType,
};

export function getStoreFallbackImage(storeType?: string): ImageSourcePropType {
  if (storeType === 'restaurant') return UI_IMAGES.yemeniCuisine;
  if (storeType === 'grocery' || storeType === 'retail') return UI_IMAGES.coffeeRetail;
  return UI_IMAGES.customerHero;
}

export function getImageSource(
  remoteUrl: string | null | undefined,
  fallback: ImageSourcePropType = UI_IMAGES.customerHero,
): ImageSourcePropType {
  const raw = (remoteUrl || '').trim();
  if (!raw) return fallback;
  if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('data:')) {
    return { uri: raw };
  }
  if (raw.startsWith('/')) {
    return { uri: `${resolveApiBaseUrl()}${raw}` };
  }
  return fallback;
}

export const ORDER_STATUS_LABELS: Record<string, { ar: string; en: string; stepIndex: number }> = {
  PENDING: { ar: 'بانتظار موافقة المتجر', en: 'Awaiting Store', stepIndex: 0 },
  ACCEPTED: { ar: 'تم قبول الطلب', en: 'Accepted', stepIndex: 1 },
  PREPARING: { ar: 'جاري تجهيز الطلب', en: 'Preparing', stepIndex: 1 },
  READY_FOR_PICKUP: { ar: 'جاهز لاستلام المندوب', en: 'Ready for Pickup', stepIndex: 2 },
  COURIER_ASSIGNED: { ar: 'تم تعيين المندوب', en: 'Courier Assigned', stepIndex: 2 },
  PICKED_UP: { ar: 'تم استلام الطلب من المتجر', en: 'Picked Up', stepIndex: 3 },
  ON_THE_WAY: { ar: 'المندوب في الطريق إليك', en: 'On the Way', stepIndex: 3 },
  DELIVERED: { ar: 'تم التسليم بنجاح', en: 'Delivered', stepIndex: 4 },
  CANCELLED: { ar: 'ملغي', en: 'Cancelled', stepIndex: -1 },
};

export function getOrderStatusLabel(status: string, lang: Lang): string {
  const found = ORDER_STATUS_LABELS[status];
  if (!found) return status;
  return lang === 'ar' ? found.ar : found.en;
}
