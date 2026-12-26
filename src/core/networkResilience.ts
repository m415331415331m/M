export type NetworkQuality = 'offline' | 'slow' | 'fair' | 'fast';

export interface NetworkConnectionSnapshot {
  online: boolean;
  effectiveType?: string;
  downlinkMbps?: number;
  rttMs?: number;
  saveData?: boolean;
}

export interface NetworkProfile {
  quality: NetworkQuality;
  timeoutMs: number;
  maxGetRetries: number;
  wsBaseRetryMs: number;
  wsMaxRetryMs: number;
  preferCacheFirst: boolean;
  labelAr: string;
  labelEn: string;
}

export function classifyNetworkQuality(snapshot: NetworkConnectionSnapshot): NetworkQuality {
  if (!snapshot.online) return 'offline';
  const eff = (snapshot.effectiveType || '').toLowerCase();
  if (
    snapshot.saveData ||
    eff === 'slow-2g' ||
    eff === '2g' ||
    (typeof snapshot.rttMs === 'number' && snapshot.rttMs >= 450) ||
    (typeof snapshot.downlinkMbps === 'number' && snapshot.downlinkMbps > 0 && snapshot.downlinkMbps <= 0.7)
  ) {
    return 'slow';
  }
  if (eff === '3g' || (typeof snapshot.rttMs === 'number' && snapshot.rttMs >= 200)) {
    return 'fair';
  }
  return 'fast';
}

export function buildNetworkProfile(snapshot: NetworkConnectionSnapshot): NetworkProfile {
  const quality = classifyNetworkQuality(snapshot);
  if (quality === 'offline') {
    return {
      quality,
      timeoutMs: 6_000,
      maxGetRetries: 0,
      wsBaseRetryMs: 4_000,
      wsMaxRetryMs: 25_000,
      preferCacheFirst: true,
      labelAr: 'أنت غير متصل — نعرض آخر بيانات محفوظة محلياً',
      labelEn: 'You are offline — showing saved catalog data',
    };
  }
  if (quality === 'slow') {
    return {
      quality,
      timeoutMs: 18_000,
      maxGetRetries: 2,
      wsBaseRetryMs: 3_000,
      wsMaxRetryMs: 20_000,
      preferCacheFirst: true,
      labelAr: 'اتصال بطيء — تم تفعيل الوضع الخفيف والذاكرة السريعة',
      labelEn: 'Slow connection — fast cache & light mode enabled',
    };
  }
  if (quality === 'fair') {
    return {
      quality,
      timeoutMs: 12_000,
      maxGetRetries: 2,
      wsBaseRetryMs: 2_000,
      wsMaxRetryMs: 15_000,
      preferCacheFirst: false,
      labelAr: 'اتصال متوسط',
      labelEn: 'Fair connection',
    };
  }
  return {
    quality,
    timeoutMs: 8_000,
    maxGetRetries: 1,
    wsBaseRetryMs: 1_500,
    wsMaxRetryMs: 12_000,
    preferCacheFirst: false,
    labelAr: 'اتصال سريع',
    labelEn: 'Fast connection',
  };
}

export function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
}

export function canRetryRequest(method: string, hasIdempotencyKey: boolean): boolean {
  const upper = method.toUpperCase();
  return upper === 'GET' || upper === 'HEAD' || hasIdempotencyKey;
}

export function computeRetryDelayMs(attempt: number, baseMs = 350, jitterRatio = 0.25, randomUnit = Math.random()): number {
  const clampedAttempt = Math.max(0, Math.min(6, Math.floor(attempt)));
  const exp = baseMs * Math.pow(2, clampedAttempt);
  const clampedRand = Math.max(0, Math.min(1, randomUnit));
  const jitter = Math.round(exp * jitterRatio * clampedRand);
  return Math.round(exp + jitter);
}

export type RealtimeConnectionState = 'connecting' | 'connected' | 'polling' | 'offline';

export const WS_FALLBACK_AFTER_MS = 5_000;
export const WS_POLLING_INTERVAL_MS = 12_000;

export function resolveRealtimeConnectionState(input: {
  online: boolean;
  wsOpen: boolean;
  disconnectedMs: number;
  fallbackAfterMs?: number;
}): RealtimeConnectionState {
  if (input.wsOpen) return 'connected';
  if (!input.online) return 'offline';
  const threshold = input.fallbackAfterMs ?? WS_FALLBACK_AFTER_MS;
  return input.disconnectedMs >= threshold ? 'polling' : 'connecting';
}

export interface CacheEnvelope<T> {
  savedAt: number;
  data: T;
}

export function formatCacheAgeLabel(savedAtMs: number, nowMs: number, lang: 'ar' | 'en'): string {
  const diffSec = Math.max(0, Math.floor((nowMs - savedAtMs) / 1000));
  if (diffSec < 60) {
    return lang === 'ar' ? 'منذ لحظات' : 'just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return lang === 'ar' ? `منذ ${diffMin} دقيقة` : `${diffMin}m ago`;
  }
  const diffHours = Math.floor(diffMin / 60);
  return lang === 'ar' ? `منذ ${diffHours} ساعة` : `${diffHours}h ago`;
}

export function readSwrCache<T>(key: string, maxAgeMs = 1000 * 60 * 60 * 6): CacheEnvelope<T> | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(`wesal_swr_v1:${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CacheEnvelope<T>>;
    if (typeof parsed.savedAt !== 'number' || !('data' in parsed)) return null;
    if (Date.now() - parsed.savedAt > maxAgeMs) return null;
    return { savedAt: parsed.savedAt, data: parsed.data as T };
  } catch {
    return null;
  }
}

export function writeSwrCache<T>(key: string, data: T): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const envelope: CacheEnvelope<T> = { savedAt: Date.now(), data };
    localStorage.setItem(`wesal_swr_v1:${key}`, JSON.stringify(envelope));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function clearSwrCache(prefix?: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const fullPrefix = `wesal_swr_v1:${prefix ?? ''}`;
    const keysToDelete: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(fullPrefix)) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage access errors cleanly
  }
}

