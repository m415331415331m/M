import type { ImageSourcePropType } from 'react-native';

export const COLORS = {
  obsidian: '#0D0E11',
  charcoal: '#191B20',
  surfaceLight: '#FAF9F7',
  white: '#FFFFFF',
  borderLight: '#E7E5E4',
  borderMuted: '#D6D3D1',
  gold: '#C59B27',
  goldBright: '#D4AF37',
  goldSoft: '#FEF3C7',
  ink: '#141519',
  muted: '#57534E',
  success: '#15803D',
  successBg: '#DCFCE7',
  danger: '#B91C1C',
  dangerBg: '#FEE2E2',
};

export const UI_IMAGES = {
  hero: require('../assets/ui/customer-hero.jpg'),
  restaurant: require('../assets/ui/yemeni-cuisine.jpg'),
  grocery: require('../assets/ui/grocery-market.jpg'),
  pharmacy: require('../assets/ui/pharmacy-care.jpg'),
  retail: require('../assets/ui/coffee-retail.jpg'),
};

export function resolveCatalogImage(
  imageUrl?: string | null,
  fallbackType: 'restaurant' | 'grocery' | 'pharmacy' | 'retail' | string = 'restaurant',
): ImageSourcePropType {
  const url = String(imageUrl || '').trim();
  if (url.includes('yemeni-cuisine')) return UI_IMAGES.restaurant;
  if (url.includes('grocery-market')) return UI_IMAGES.grocery;
  if (url.includes('pharmacy-care')) return UI_IMAGES.pharmacy;
  if (url.includes('coffee-retail')) return UI_IMAGES.retail;
  if (url.includes('customer-hero')) return UI_IMAGES.hero;
  if (url.startsWith('https://') || url.startsWith('http://')) {
    return { uri: url };
  }
  switch (fallbackType) {
    case 'grocery':
      return UI_IMAGES.grocery;
    case 'pharmacy':
      return UI_IMAGES.pharmacy;
    case 'retail':
      return UI_IMAGES.retail;
    default:
      return UI_IMAGES.restaurant;
  }
}

export function formatYER(value: string | number | undefined | null, lang: 'ar' | 'en' = 'ar'): string {
  const num = Math.round(Number(value ?? 0));
  const safeNum = Number.isFinite(num) ? num : 0;
  try {
    return `${safeNum.toLocaleString('en-US')} ${lang === 'ar' ? 'ر.ي' : 'YER'}`;
  } catch {
    return `${safeNum} ${lang === 'ar' ? 'ر.ي' : 'YER'}`;
  }
}
