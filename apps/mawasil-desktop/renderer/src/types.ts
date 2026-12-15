export type Lang = 'ar' | 'en';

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

export async function exportDesktopCsv(filename: string, csvText: string): Promise<{ saved: boolean; filePath?: string }> {
  if (window.mawasilDesktop?.saveExport) {
    return window.mawasilDesktop.saveExport(filename, csvText);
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

declare global {
  interface Window {
    mawasilDesktop?: {
      getConfig: () => Promise<{ serverUrl: string }>;
      setServerUrl: (url: string) => Promise<{ serverUrl: string }>;
      saveExport: (filename: string, content: string) => Promise<{ saved: boolean; filePath?: string }>;
      notify: (title: string, body: string) => Promise<{ ok: boolean }>;
      print: () => Promise<{ ok: boolean }>;
    };
  }
}
