import {
  buildNetworkProfile,
  canRetryRequest,
  clearSwrCache,
  computeRetryDelayMs,
  isRetryableHttpStatus,
  readSwrCache,
  WS_FALLBACK_AFTER_MS,
  WS_POLLING_INTERVAL_MS,
  writeSwrCache,
  type NetworkConnectionSnapshot,
  type NetworkProfile,
} from '../core/networkResilience';
import {
  persistPortalToken,
  readPersistedPortalToken,
  resolvePortalScope,
} from '../core/portalStatePersistence';
import { formatFriendlyHttpError } from '../core/runtimeEnv';

function getBrowserStores() {
  if (typeof window === 'undefined') {
    return { sessionStore: null, localStore: null, scope: 'customer' as const };
  }
  return {
    sessionStore: (() => {
      try {
        return window.sessionStorage;
      } catch {
        return null;
      }
    })(),
    localStore: (() => {
      try {
        return window.localStorage;
      } catch {
        return null;
      }
    })(),
    scope: resolvePortalScope(window.location.pathname),
  };
}

let inMemoryBearerToken: string | null = (() => {
  const { scope, sessionStore, localStore } = getBrowserStores();
  return readPersistedPortalToken(scope, sessionStore, localStore);
})();
const inFlightGets = new Map<string, Promise<unknown>>();

export class ApiHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function setInMemoryToken(token: string | null): void {
  const changed = inMemoryBearerToken !== token;
  inMemoryBearerToken = token;
  if (changed) {
    inFlightGets.clear();
    clearSwrCache();
  }
  const { scope, sessionStore, localStore } = getBrowserStores();
  persistPortalToken(scope, token, sessionStore, localStore);
  if (changed && wsListeners.size > 0 && typeof window !== 'undefined') {
    ensureSharedWsConnected();
  }
}

export function getInMemoryToken(): string | null {
  if (inMemoryBearerToken) return inMemoryBearerToken;
  const { scope, sessionStore, localStore } = getBrowserStores();
  const restored = readPersistedPortalToken(scope, sessionStore, localStore);
  if (restored) {
    inMemoryBearerToken = restored;
  }
  return inMemoryBearerToken;
}

interface BrowserConnectionLike {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function getBrowserConnection(): BrowserConnectionLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const nav = navigator as Navigator & { connection?: BrowserConnectionLike };
  return nav.connection;
}

export function readNetworkProfile(): NetworkProfile {
  if (typeof navigator === 'undefined') {
    return buildNetworkProfile({ online: true });
  }
  const conn = getBrowserConnection();
  const snapshot: NetworkConnectionSnapshot = {
    online: navigator.onLine !== false,
    effectiveType: conn?.effectiveType,
    downlinkMbps: conn?.downlink,
    rttMs: conn?.rtt,
    saveData: conn?.saveData,
  };
  return buildNetworkProfile(snapshot);
}

export function subscribeNetworkStatus(onChange: (profile: NetworkProfile) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const emit = () => onChange(readNetworkProfile());
  window.addEventListener('online', emit);
  window.addEventListener('offline', emit);
  const conn = getBrowserConnection();
  conn?.addEventListener?.('change', emit);
  return () => {
    window.removeEventListener('online', emit);
    window.removeEventListener('offline', emit);
    conn?.removeEventListener?.('change', emit);
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    idempotencyKey?: string;
    swrCacheKey?: string;
    swrMaxAgeMs?: number;
    bypassCache?: boolean;
    timeoutMs?: number;
    retries?: number;
  } = {},
): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const profile = readNetworkProfile();

  if (method === 'GET' && !options.body && !options.bypassCache) {
    const existing = inFlightGets.get(path);
    if (existing) {
      return existing as Promise<T>;
    }
  }

  const run = async (): Promise<T> => {
    const headers: Record<string, string> = {
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const activeToken = getInMemoryToken();
    if (activeToken) {
      headers['Authorization'] = `Bearer ${activeToken}`;
    }
    if (options.idempotencyKey) {
      headers['X-Idempotency-Key'] = options.idempotencyKey;
    }

    const shouldBypassHttpCache =
      Boolean(options.bypassCache) ||
      (method === 'GET' &&
        (path.startsWith('/api/public/') ||
          path.startsWith('/api/customer/') ||
          path.startsWith('/api/driver/') ||
          path.startsWith('/api/merchant/') ||
          path.startsWith('/api/admin/') ||
          path.startsWith('/api/notifications') ||
          path.startsWith('/api/orders/')));
    if (shouldBypassHttpCache) {
      headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
      headers['Pragma'] = 'no-cache';
      headers['Expires'] = '0';
    }
    const canRetry = canRetryRequest(method, Boolean(options.idempotencyKey));
    const maxRetries = canRetry ? Math.min(3, Math.max(0, options.retries ?? Math.max(2, profile.maxGetRetries))) : 0;
    const timeoutMs = options.timeoutMs ?? Math.max(15_000, profile.timeoutMs);

    if (!options.bypassCache && profile.quality === 'offline' && options.swrCacheKey && method === 'GET') {
      const cached = readSwrCache<T>(options.swrCacheKey, options.swrMaxAgeMs);
      if (cached) return cached.data;
    }

    let lastError: Error | null = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(path, {
          method,
          headers,
          cache: shouldBypassHttpCache ? 'no-store' : 'default',
          credentials: 'include',
          signal: controller.signal,
          body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        });
        clearTimeout(timer);

        const data = (await response.json().catch(() => ({}))) as T & { error?: string; errorAr?: string };
        if (!response.ok) {
          if (attempt < maxRetries && isRetryableHttpStatus(response.status)) {
            if (response.status === 429) {
              const retryAfterSec = Number(response.headers.get('Retry-After') || 0);
              if (Number.isFinite(retryAfterSec) && retryAfterSec <= 2 && retryAfterSec > 0) {
                await sleep(Math.max(retryAfterSec * 1000, computeRetryDelayMs(attempt)));
                continue;
              }
            } else {
              await sleep(computeRetryDelayMs(attempt));
              continue;
            }
          }
          if (
            response.status === 401 &&
            !path.startsWith('/api/auth/login') &&
            !path.startsWith('/api/auth/register') &&
            !path.startsWith('/api/auth/firebase') &&
            !path.startsWith('/api/auth/admin/claim')
          ) {
            setInMemoryToken(null);
          }
          const docLang =
            typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'ar';
          throw new ApiHttpError(
            formatFriendlyHttpError(response.status, data.errorAr, data.error, docLang),
            response.status,
          );
        }
        if (method === 'GET' && options.swrCacheKey) {
          writeSwrCache(options.swrCacheKey, data);
        }
        return data;
      } catch (err) {
        clearTimeout(timer);
        lastError = err as Error;
        const isAbort = lastError.name === 'AbortError';
        const isNetworkFail = isAbort || err instanceof TypeError;
        if (isNetworkFail && attempt < maxRetries) {
          await sleep(computeRetryDelayMs(attempt));
          continue;
        }
        if (!options.bypassCache && isNetworkFail && method === 'GET' && options.swrCacheKey) {
          const cached = readSwrCache<T>(options.swrCacheKey, options.swrMaxAgeMs);
          if (cached) return cached.data;
        }
        if (isAbort) {
          throw new Error('انتهت مهلة الاتصال بسبب بطء الشبكة، يرجى المحاولة مجدداً.');
        }
        throw lastError;
      }
    }
    throw lastError ?? new Error('تعذر الاتصال بالخادم');
  };

  if (method === 'GET' && !options.body) {
    let promise!: Promise<T>;
    promise = run().finally(() => {
      if (inFlightGets.get(path) === promise) {
        inFlightGets.delete(path);
      }
    });
    inFlightGets.set(path, promise);
    return promise;
  }
  return run();
}

export async function downloadAuthenticatedCsv(url: string, fallbackFilename: string): Promise<void> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  const activeToken = getInMemoryToken();
  if (activeToken) {
    headers['Authorization'] = `Bearer ${activeToken}`;
  }
  const response = await fetch(url, {
    method: 'GET',
    headers,
    credentials: 'include',
    cache: 'no-store',
  });
  if (!response.ok) {
    const errPayload = (await response.json().catch(() => ({}))) as { error?: string; errorAr?: string };
    const docLang = typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'ar';
    throw new ApiHttpError(
      formatFriendlyHttpError(response.status, errPayload.errorAr, errPayload.error, docLang),
      response.status,
    );
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = objectUrl;
    const disp = response.headers.get('Content-Disposition') || '';
    const match = disp.match(/filename="?([^"]+)"?/i);
    a.download = match?.[1] || fallbackFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function uploadFileToApi(file: File, entityType = 'GENERAL'): Promise<{ fileUrl: string }> {
  const dataBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file'));
    reader.readAsDataURL(file);
  });

  return apiRequest<{ fileUrl: string }>('/api/uploads', {
    method: 'POST',
    body: {
      filename: file.name,
      dataBase64,
      entityType,
    },
    timeoutMs: 30_000,
  });
}

interface WsListenerEntry {
  onEvent: (eventName: string, payload: Record<string, unknown>) => void;
  onResync?: () => void;
}

const wsListeners = new Set<WsListenerEntry>();
let activeWs: WebSocket | null = null;
let activeWsToken: string | null = null;
let wsRetryTimer: ReturnType<typeof setTimeout> | null = null;
let wsPingTimer: ReturnType<typeof setInterval> | null = null;
let wsPollGraceTimer: ReturnType<typeof setTimeout> | null = null;
let wsPollIntervalTimer: ReturnType<typeof setInterval> | null = null;
let wsAttempt = 0;
let wsHasConnectedOnce = false;
const wsSeenEventIds = new Set<string>();
const wsSeenOrder: string[] = [];

function clearSharedPollingFallback(): void {
  if (wsPollGraceTimer) {
    clearTimeout(wsPollGraceTimer);
    wsPollGraceTimer = null;
  }
  if (wsPollIntervalTimer) {
    clearInterval(wsPollIntervalTimer);
    wsPollIntervalTimer = null;
  }
}

function scheduleSharedPollingFallback(): void {
  if (wsListeners.size === 0 || wsPollGraceTimer || wsPollIntervalTimer) return;
  wsPollGraceTimer = setTimeout(() => {
    wsPollGraceTimer = null;
    if (wsListeners.size === 0 || (activeWs && activeWs.readyState === WebSocket.OPEN)) return;
    for (const listener of wsListeners) {
      listener.onResync?.();
    }
    if (!wsPollIntervalTimer && wsListeners.size > 0) {
      wsPollIntervalTimer = setInterval(() => {
        if (wsListeners.size === 0 || (activeWs && activeWs.readyState === WebSocket.OPEN)) {
          clearSharedPollingFallback();
          return;
        }
        for (const listener of wsListeners) {
          listener.onResync?.();
        }
      }, WS_POLLING_INTERVAL_MS);
    }
  }, WS_FALLBACK_AFTER_MS);
}

function markSharedEventSeen(id?: string): boolean {
  if (!id) return false;
  if (wsSeenEventIds.has(id)) return true;
  wsSeenEventIds.add(id);
  wsSeenOrder.push(id);
  if (wsSeenOrder.length > 350) {
    const oldest = wsSeenOrder.shift();
    if (oldest) wsSeenEventIds.delete(oldest);
  }
  return false;
}

function closeSharedWs(): void {
  clearSharedPollingFallback();
  if (wsRetryTimer) {
    clearTimeout(wsRetryTimer);
    wsRetryTimer = null;
  }
  if (wsPingTimer) {
    clearInterval(wsPingTimer);
    wsPingTimer = null;
  }
  if (activeWs) {
    const s = activeWs;
    activeWs = null;
    s.onclose = null;
    s.onerror = null;
    s.close();
  }
}

function ensureSharedWsConnected(): void {
  if (typeof window === 'undefined' || wsListeners.size === 0) return;
  if (activeWs && (activeWs.readyState === WebSocket.OPEN || activeWs.readyState === WebSocket.CONNECTING)) {
    if (activeWsToken === inMemoryBearerToken) return;
    closeSharedWs();
  }
  const profile = readNetworkProfile();
  if (profile.quality === 'offline') {
    scheduleSharedPollingFallback();
    if (!wsRetryTimer) {
      wsRetryTimer = setTimeout(() => {
        wsRetryTimer = null;
        ensureSharedWsConnected();
      }, 1_500);
    }
    return;
  }
  scheduleSharedPollingFallback();
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const { scope } = getBrowserStores();
  const tokenSnap = inMemoryBearerToken;
  const qs = new URLSearchParams();
  if (tokenSnap) qs.set('token', tokenSnap);
  qs.set('portal', `${scope}-web`);
  const wsUrl = `${protocol}//${window.location.host}/ws?${qs.toString()}`;

  try {
    const ws = new WebSocket(wsUrl);
    activeWs = ws;
    activeWsToken = tokenSnap;

    ws.onopen = () => {
      wsAttempt = 0;
      clearSharedPollingFallback();
      if (wsPingTimer) clearInterval(wsPingTimer);
      wsPingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 15_000);
      if (wsHasConnectedOnce) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'resync' }));
        }
        for (const listener of wsListeners) {
          listener.onResync?.();
        }
      }
      wsHasConnectedOnce = true;
    };

    ws.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data as string) as {
          event?: string;
          eventId?: string;
          payload?: Record<string, unknown>;
        };
        if (!parsed.event || parsed.event === 'connected' || parsed.event === 'pong' || parsed.event === 'resync:ack') {
          return;
        }
        if (parsed.event === 'session:revoked') {
          const payload = parsed.payload ?? {};
          setInMemoryToken(null);
          for (const listener of wsListeners) {
            listener.onEvent(parsed.event, payload);
          }
          return;
        }
        if (markSharedEventSeen(parsed.eventId)) return;
        const payload = parsed.payload ?? {};
        for (const listener of wsListeners) {
          listener.onEvent(parsed.event, payload);
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onerror = () => {
      scheduleSharedPollingFallback();
    };

    ws.onclose = (ev) => {
      if (activeWs === ws) activeWs = null;
      if (wsPingTimer) {
        clearInterval(wsPingTimer);
        wsPingTimer = null;
      }
      if (ev?.code === 4001) {
        clearSharedPollingFallback();
        setInMemoryToken(null);
        return;
      }
      if (wsListeners.size > 0) {
        scheduleSharedPollingFallback();
        const base = Math.min(350, profile.wsBaseRetryMs);
        const delay = Math.min(profile.wsMaxRetryMs, computeRetryDelayMs(wsAttempt, base));
        wsAttempt += 1;
        wsRetryTimer = setTimeout(() => {
          wsRetryTimer = null;
          ensureSharedWsConnected();
        }, delay);
      }
    };
  } catch {
    scheduleSharedPollingFallback();
    wsRetryTimer = setTimeout(() => {
      wsRetryTimer = null;
      ensureSharedWsConnected();
    }, 600);
  }
}

export function sendRealtimeFrame(frame: Record<string, unknown>): boolean {
  if (activeWs && activeWs.readyState === WebSocket.OPEN) {
    try {
      activeWs.send(JSON.stringify(frame));
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function subscribeRealtimeEvents(
  onEvent: (eventName: string, payload: Record<string, unknown>) => void,
  onResync?: () => void,
): () => void {
  const entry: WsListenerEntry = { onEvent, onResync };
  wsListeners.add(entry);
  ensureSharedWsConnected();

  return () => {
    wsListeners.delete(entry);
    if (wsListeners.size === 0) {
      closeSharedWs();
      wsHasConnectedOnce = false;
    }
  };
}

