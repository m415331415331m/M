export type Lang = 'ar' | 'en';
export type ThemeMode = 'dark' | 'light';

export interface DesktopTheme {
  mode: ThemeMode;
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  accentHover: string;
  accentText: string;
  accentSoft: string;
  dangerBg: string;
  dangerText: string;
  successBg: string;
  successText: string;
  warnBg: string;
  warnText: string;
}

export const DESKTOP_THEMES: Record<ThemeMode, DesktopTheme> = {
  dark: {
    mode: 'dark',
    bg: '#0D0E11',
    surface: '#16181D',
    surfaceAlt: '#1F232B',
    border: '#2A2D37',
    text: '#FAF9F7',
    textMuted: '#9CA3AF',
    accent: '#D4AF37',
    accentHover: '#C59B27',
    accentText: '#0D0E11',
    accentSoft: '#1B1A14',
    dangerBg: '#7F1D1D',
    dangerText: '#FEF2F2',
    successBg: '#064E3B',
    successText: '#ECFDF5',
    warnBg: '#78350F',
    warnText: '#FEF3C7',
  },
  light: {
    mode: 'light',
    bg: '#F4F5F7',
    surface: '#FFFFFF',
    surfaceAlt: '#EEF0F4',
    border: '#D5DAE3',
    text: '#111827',
    textMuted: '#4B5563',
    accent: '#B88918',
    accentHover: '#A17512',
    accentText: '#FFFFFF',
    accentSoft: '#FEF9E7',
    dangerBg: '#FEE2E2',
    dangerText: '#991B1B',
    successBg: '#D1FAE5',
    successText: '#065F46',
    warnBg: '#FEF3C7',
    warnText: '#92400E',
  },
};

export const MAMARI_SUPPORT = {
  creditAr: 'فريق الدعم الفني: أُنشئ بواسطة شركة معمري تيك البرمجيات للمهندس محمود المعمري.',
  creditEn: 'Technical Support Team: Built by Mamari Tech Software for Eng. Mahmoud Al-Mamari.',
  phoneDisplay: '+967 771 540 727',
  telUrl: 'tel:+967771540727',
  whatsappUrl: 'https://wa.me/967771540727',
};

export interface DesktopAuthUser {
  id: number;
  email: string;
  fullName: string;
  phone: string;
  roleCode: 'MERCHANT' | 'MERCHANT_STAFF' | 'ADMIN' | 'SUPER_ADMIN' | string;
  preferredLang?: Lang;
}

export interface SiteConfigDto {
  deliveryDefaults: {
    countryCode: string;
    countryNameAr: string;
    countryNameEn: string;
    defaultCity: string;
    defaultLat: number;
    defaultLng: number;
    currencyCode: string;
    currencySymbolAr: string;
    currencySymbolEn: string;
    currencyDecimals: number;
    phonePrefix: string;
    baseDeliveryFee: number;
    extraPerKmFee: number;
    minDriverEarning: number;
    defaultCommissionBps: number;
    driverOfferTimeoutSec: number;
    deliveryOtpRequired?: boolean;
  };
  companyProfile?: Record<string, string>;
  maintenanceMode?: { enabled?: boolean; messageAr?: string; messageEn?: string };
}

export function formatMoneyDesktop(
  amount: number | string | null | undefined,
  lang: Lang,
  currencyCode = 'YER',
): string {
  const n = Number(amount ?? 0);
  const code = (currencyCode || 'YER').toUpperCase();
  const dec = code === 'YER' ? 0 : 2;
  const lbl = code === 'YER' ? (lang === 'ar' ? 'ر.ي' : 'YER') : code;
  return `${(Number.isFinite(n) ? n : 0).toFixed(dec)} ${lbl}`;
}

export function openDesktopExternal(url: string): void {
  if (window.wesalDesktop?.openExternal) {
    void window.wesalDesktop.openExternal(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function exportDesktopCsv(filename: string, csvText: string): Promise<{ saved: boolean; filePath?: string }> {
  const bridge = window.wesalDesktop || window.mawasilDesktop;
  if (bridge?.saveExport) {
    return bridge.saveExport(filename, csvText);
  }
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return { saved: true, filePath: filename };
}

export type ApiCallFn = <T>(path: string, method?: string, body?: unknown) => Promise<T>;

export interface DesktopBridge {
  getConfig: () => Promise<{ serverUrl: string }>;
  setServerUrl: (url: string) => Promise<{ serverUrl: string }>;
  saveExport: (filename: string, content: string) => Promise<{ saved: boolean; filePath?: string }>;
  notify: (title: string, body: string) => Promise<{ ok: boolean }>;
  print: () => Promise<{ ok: boolean }>;
  openExternal?: (url: string) => Promise<{ ok: boolean }>;
}

declare global {
  interface Window {
    wesalDesktop?: DesktopBridge;
    mawasilDesktop?: DesktopBridge;
  }
}
