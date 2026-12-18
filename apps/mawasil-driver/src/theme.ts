export type ThemeMode = 'light' | 'dark';

export interface DriverThemeColors {
  mode: ThemeMode;
  headerBg: string;
  bg: string;
  panel: string;
  panelAlt: string;
  inputBg: string;
  border: string;
  borderStrong: string;
  obsidian: string;
  white: string;
  gold: string;
  goldBright: string;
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
}

export const DARK_THEME: DriverThemeColors = {
  mode: 'dark',
  headerBg: '#14171F',
  bg: '#161A24',
  panel: '#1D222D',
  panelAlt: '#242A38',
  inputBg: '#14171F',
  border: '#2D3445',
  borderStrong: '#3B4459',
  obsidian: '#14171F',
  white: '#FFFFFF',
  gold: '#C59B27',
  goldBright: '#E5C358',
  goldTextOnBg: '#E5C358',
  ink: '#F4F3EF',
  muted: '#A3A8B4',
  success: '#4ADE80',
  successBg: 'rgba(34,197,94,0.15)',
  danger: '#F87171',
  dangerBg: 'rgba(239,68,68,0.16)',
  warning: '#FBBF24',
  warningBg: 'rgba(251,191,36,0.15)',
  tabBg: '#14171F',
};

export const LIGHT_THEME: DriverThemeColors = {
  mode: 'light',
  headerBg: '#14171F',
  bg: '#F8F7F4',
  panel: '#FFFFFF',
  panelAlt: '#F3F1EC',
  inputBg: '#FFFFFF',
  border: '#E5E2DC',
  borderStrong: '#D2CDC3',
  obsidian: '#14171F',
  white: '#FFFFFF',
  gold: '#C59B27',
  goldBright: '#D4AF37',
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
};

export function getThemeColors(mode: ThemeMode): DriverThemeColors {
  return mode === 'light' ? LIGHT_THEME : DARK_THEME;
}

export const COLORS = DARK_THEME;

export const SUPPORT_PHONE = '+967 771 540 727';
export const SUPPORT_TEL = 'tel:+967771540727';
export const SUPPORT_WHATSAPP = 'https://wa.me/967771540727';
export const SUPPORT_ATTRIBUTION_AR = 'فريق الدعم الفني: أُنشئ بواسطة شركة معمري تيك البرمجيات للمهندس محمود المعمري.';
export const SUPPORT_ATTRIBUTION_EN = 'Technical Support Team: Built by Mamari Tech Software — Eng. Mahmoud Al-Mamari.';

export const UI_IMAGES = {
  cockpit: require('../assets/ui/courier-cockpit.jpg'),
};

export function formatYER(value: string | number | undefined | null, lang: 'ar' | 'en' = 'ar'): string {
  const num = Math.round(Number(value ?? 0));
  const safeNum = Number.isFinite(num) ? num : 0;
  try {
    return `${safeNum.toLocaleString('en-US')} ${lang === 'ar' ? 'ر.ي' : 'YER'}`;
  } catch {
    return `${safeNum} ${lang === 'ar' ? 'ر.ي' : 'YER'}`;
  }
}
