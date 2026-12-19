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
  headerBg: '#171B21',
  bg: '#101216',
  panel: '#1C2128',
  panelAlt: '#252C35',
  inputBg: '#171B21',
  border: '#2A313C',
  borderStrong: '#384150',
  obsidian: '#101216',
  white: '#FFFFFF',
  gold: '#D4AF37',
  goldBright: '#E6C65A',
  goldTextOnBg: '#E6C65A',
  ink: '#F8FAFC',
  muted: '#A7B0BE',
  success: '#16A34A',
  successBg: 'rgba(22,163,74,0.18)',
  danger: '#DC2626',
  dangerBg: 'rgba(220,38,38,0.18)',
  warning: '#D97706',
  warningBg: 'rgba(217,119,6,0.18)',
  tabBg: '#171B21',
};

export const LIGHT_THEME: DriverThemeColors = {
  mode: 'light',
  headerBg: '#101216',
  bg: '#F6F7F9',
  panel: '#FFFFFF',
  panelAlt: '#F0F2F5',
  inputBg: '#FFFFFF',
  border: '#E5E7EB',
  borderStrong: '#D1D5DB',
  obsidian: '#101216',
  white: '#FFFFFF',
  gold: '#B8860B',
  goldBright: '#E6C65A',
  goldTextOnBg: '#B8860B',
  ink: '#20242B',
  muted: '#697386',
  success: '#16A34A',
  successBg: '#DCFCE7',
  danger: '#DC2626',
  dangerBg: '#FEE2E2',
  warning: '#D97706',
  warningBg: '#FEF3C7',
  tabBg: '#FFFFFF',
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  section: 32,
} as const;

export const RADII = {
  smBtn: 8,
  input: 12,
  card: 16,
  cardLg: 20,
  dialog: 20,
  sheet: 24,
  pill: 999,
} as const;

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
