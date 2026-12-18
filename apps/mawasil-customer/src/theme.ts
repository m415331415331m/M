import type { ImageSourcePropType } from 'react-native';

export type ThemeMode = 'light' | 'dark';

export interface ThemeColors {
  mode: ThemeMode;
  headerBg: string;
  bg: string;
  card: string;
  cardAlt: string;
  inputBg: string;
  border: string;
  borderStrong: string;
  gold: string;
  goldBright: string;
  goldSoft: string;
  goldTextOnBg: string;
  ink: string;
  muted: string;
  success: string;
  successBg: string;
  danger: string;
  dangerBg: string;
  warning: string;
  warningBg: string;
  tabBg: string;
  obsidian: string;
  white: string;
}

export const LIGHT_THEME: ThemeColors = {
  mode: 'light',
  headerBg: '#14171F',
  bg: '#F8F7F4',
  card: '#FFFFFF',
  cardAlt: '#F3F1EC',
  inputBg: '#FFFFFF',
  border: '#E5E2DC',
  borderStrong: '#D2CDC3',
  gold: '#C59B27',
  goldBright: '#D4AF37',
  goldSoft: '#FEF3C7',
  goldTextOnBg: '#926F10',
  ink: '#17191E',
  muted: '#5C5852',
  success: '#15803D',
  successBg: '#DCFCE7',
  danger: '#B91C1C',
  dangerBg: '#FEE2E2',
  warning: '#B45309',
  warningBg: '#FEF3C7',
  tabBg: '#FFFFFF',
  obsidian: '#14171F',
  white: '#FFFFFF',
};

export const DARK_THEME: ThemeColors = {
  mode: 'dark',
  headerBg: '#14171F',
  bg: '#14171F',
  card: '#1D222D',
  cardAlt: '#242A38',
  inputBg: '#171B24',
  border: '#2D3445',
  borderStrong: '#3B4459',
  gold: '#D4AF37',
  goldBright: '#E5C358',
  goldSoft: 'rgba(212,175,55,0.16)',
  goldTextOnBg: '#E5C358',
  ink: '#F4F3EF',
  muted: '#A3A8B4',
  success: '#4ADE80',
  successBg: 'rgba(34,197,94,0.16)',
  danger: '#F87171',
  dangerBg: 'rgba(239,68,68,0.16)',
  warning: '#FBBF24',
  warningBg: 'rgba(251,191,36,0.16)',
  tabBg: '#191D26',
  obsidian: '#14171F',
  white: '#FFFFFF',
};

export function getThemeColors(mode: ThemeMode): ThemeColors {
  return mode === 'dark' ? DARK_THEME : LIGHT_THEME;
}

export const COLORS = LIGHT_THEME;

export const SUPPORT_PHONE = '+967 771 540 727';
export const SUPPORT_TEL = 'tel:+967771540727';
export const SUPPORT_WHATSAPP = 'https://wa.me/967771540727';
export const SUPPORT_ATTRIBUTION_AR = 'فريق الدعم الفني: أُنشئ بواسطة شركة معمري تيك البرمجيات للمهندس محمود المعمري.';
export const SUPPORT_ATTRIBUTION_EN = 'Technical Support Team: Built by Mamari Tech Software — Eng. Mahmoud Al-Mamari.';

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
