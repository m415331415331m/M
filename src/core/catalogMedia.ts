export function isSafeMediaScheme(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  return /^https?:\/\//i.test(trimmed);
}

/**
 * Resolves relative server media URLs (such as `/api/uploads/<uuid>.jpg` or `/assets/catalog/...`)
 * against the configured API base URL while preserving absolute HTTP(S) URLs.
 */
export function resolveAbsoluteMediaUrl(
  rawUrl?: string | null,
  apiBaseUrl = '',
): string {
  const url = String(rawUrl || '').trim();
  if (!url || !isSafeMediaScheme(url)) return '';
  if (/^https?:\/\//i.test(url)) return url;
  const base = String(apiBaseUrl || '').trim().replace(/\/+$/, '');
  if (!base) return url;
  return `${base}${url}`;
}

export interface MerchantMenuHealth {
  status: 'EMPTY' | 'READY';
  count: number;
  labelAr: string;
  labelEn: string;
}

export function getMerchantMenuHealth(productsCount?: number | null): MerchantMenuHealth {
  const count = Math.max(0, Math.floor(Number(productsCount ?? 0) || 0));
  if (count === 0) {
    return {
      status: 'EMPTY',
      count: 0,
      labelAr: 'قائمة فارغة (0 وجبات)',
      labelEn: 'Empty menu (0 items)',
    };
  }
  return {
    status: 'READY',
    count,
    labelAr: count === 1 ? 'وجبة/منتج واحد' : `${count} وجبات/منتجات`,
    labelEn: count === 1 ? '1 item' : `${count} items`,
  };
}
