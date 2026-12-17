export const COLORS = {
  obsidian: '#0D0E11',
  charcoal: '#16181D',
  panel: '#1D2028',
  borderDark: '#2E323D',
  surfaceLight: '#FAF9F7',
  white: '#FFFFFF',
  gold: '#C59B27',
  goldBright: '#D4AF37',
  ink: '#FAF9F7',
  muted: '#A8A29E',
  success: '#22C55E',
  successBg: 'rgba(34,197,94,0.14)',
  danger: '#F87171',
  dangerBg: 'rgba(239,68,68,0.14)',
  warning: '#FBBF24',
  warningBg: 'rgba(251,191,36,0.15)',
};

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
