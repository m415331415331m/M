import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

export const PRODUCTION_API_URL = 'https://mawasil-ultimate-enterprise-ecosystem.ai.studio';

const TOKEN_KEY = 'wesal_driver_session_token';
const LEGACY_TOKEN_KEY = 'mawasil_driver_session_token';
const USER_CACHE_KEY = 'wesal_driver_user_cache';
const LEGACY_USER_CACHE_KEY = 'mawasil_driver_user_cache';
const DRIVER_PROFILE_CACHE_KEY = 'wesal_driver_profile_cache';
const GPS_QUEUE_KEY = 'wesal_driver_offline_gps_v1';
const ACTION_QUEUE_KEY = 'wesal_driver_offline_actions_v1';
const GET_CACHE_PREFIX = 'wesal_drv_get_cache_v1:';
const SWR_FRESH_MS = 10_000;

export type ApiErrorCode = 'OFFLINE' | 'TIMEOUT' | 'UNAUTHORIZED' | 'SERVER' | 'CLIENT';
export type RealtimeConnectionState = 'connecting' | 'connected' | 'polling' | 'offline';

const DEFAULT_TIMEOUT_MS = 15_000;
const WS_FALLBACK_AFTER_MS = 5_000;
const WS_POLLING_INTERVAL_MS = 12_000;

function isTransientHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
}

export class ApiError extends Error {
  code: ApiErrorCode;
  status?: number;
  constructor(message: string, code: ApiErrorCode, status?: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export interface QueuedDriverAction {
  id: string;
  path: string;
  method: string;
  body: unknown;
  idempotencyKey: string;
  queuedAt: string;
}

let memoryToken: string | null = null;
let SecureStoreModule: typeof import('expo-secure-store') | null = null;
const inFlightGets = new Map<string, Promise<unknown>>();
const memoryGetCache = new Map<string, { data: unknown; timestamp: number }>();
let activeCacheUserId: number | null = null;
let cacheGeneration = 0;
let pendingInvalidation: Promise<void> = Promise.resolve();
let onUnauthorizedHandler: (() => void) | null = null;
const tokenListeners = new Set<(token: string | null) => void>();
let currentConnectionState: RealtimeConnectionState = 'connecting';
const connectionStateListeners = new Set<(state: RealtimeConnectionState) => void>();

function isUserPrivatePath(path: string): boolean {
  return (
    path.startsWith('/api/driver/') ||
    path.startsWith('/api/notifications') ||
    path.startsWith('/api/support/') ||
    path.startsWith('/api/auth/sessions')
  );
}

function getScopedCacheKey(path: string, uidSnapshot = activeCacheUserId): string {
  if (!isUserPrivatePath(path)) return path;
  return `u:${uidSnapshot ?? 'anon'}:${path}`;
}

export function setActiveCacheUserId(uid: number | null): void {
  if (activeCacheUserId !== uid) {
    activeCacheUserId = uid;
    inFlightGets.clear();
  }
}

function setConnectionState(next: RealtimeConnectionState) {
  if (currentConnectionState === next) return;
  currentConnectionState = next;
  for (const cb of connectionStateListeners) {
    try {
      cb(next);
    } catch {
      // ignore listener errors
    }
  }
}

export function getRealtimeConnectionState(): RealtimeConnectionState {
  return currentConnectionState;
}

export function subscribeConnectionState(cb: (state: RealtimeConnectionState) => void): () => void {
  connectionStateListeners.add(cb);
  cb(currentConnectionState);
  return () => {
    connectionStateListeners.delete(cb);
  };
}

function notifyTokenListeners(token: string | null) {
  for (const cb of tokenListeners) {
    try {
      cb(token);
    } catch {
      // ignore listener errors
    }
  }
}

export function getCacheGeneration(): number {
  return cacheGeneration;
}

export function setOnUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorizedHandler = fn;
}

export function invalidateApiCache(prefix?: string): Promise<void> {
  cacheGeneration += 1;
  if (!prefix) {
    memoryGetCache.clear();
    inFlightGets.clear();
  } else {
    for (const key of Array.from(memoryGetCache.keys())) {
      if (key.startsWith(prefix) || key.includes(`:${prefix}`)) memoryGetCache.delete(key);
    }
    for (const key of Array.from(inFlightGets.keys())) {
      if (key.startsWith(prefix) || key.includes(`:${prefix}`)) inFlightGets.delete(key);
    }
  }
  const runCleanup = async () => {
    try {
      const keys = await AsyncStorage.getAllKeys();
      const toRemove = keys.filter((k) => {
        if (!k.startsWith(GET_CACHE_PREFIX)) return false;
        if (!prefix) return true;
        const inner = k.slice(GET_CACHE_PREFIX.length);
        return inner.startsWith(prefix) || inner.includes(`:${prefix}`);
      });
      if (toRemove.length > 0) {
        await AsyncStorage.multiRemove(toRemove);
      }
    } catch {
      // ignore cache cleanup error
    }
  };
  pendingInvalidation = pendingInvalidation.then(runCleanup, runCleanup);
  return pendingInvalidation;
}

export async function readCachedGet<T>(path: string): Promise<T | null> {
  if (isUserPrivatePath(path) && !activeCacheUserId) return null;
  const scopedKey = getScopedCacheKey(path);
  const capturedGen = cacheGeneration;
  await pendingInvalidation;
  if (capturedGen !== cacheGeneration) return null;
  const mem = memoryGetCache.get(scopedKey);
  if (mem) return mem.data as T;
  try {
    const raw = await AsyncStorage.getItem(`${GET_CACHE_PREFIX}${scopedKey}`);
    if (!raw || capturedGen !== cacheGeneration) return null;
    const parsed = JSON.parse(raw) as T;
    if (capturedGen !== cacheGeneration) return null;
    memoryGetCache.set(scopedKey, { data: parsed, timestamp: Date.now() - SWR_FRESH_MS });
    return parsed;
  } catch {
    return null;
  }
}

async function getSecureStore() {
  if (Platform.OS === 'web') return null;
  if (!SecureStoreModule) {
    try {
      SecureStoreModule = await import('expo-secure-store');
    } catch {
      return null;
    }
  }
  return SecureStoreModule;
}

export function getApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (envUrl && envUrl.startsWith('http')) {
    return envUrl.replace(/\/+$/, '');
  }
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin) {
    if (window.location.origin.includes('localhost') || window.location.origin.includes('127.0.0.1')) {
      return 'http://localhost:3000';
    }
    if (window.location.origin.includes('ai.studio') || window.location.origin.includes('run.app')) {
      return window.location.origin.replace(/\/+$/, '');
    }
  }
  const configUrl = String((Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl || '').trim();
  if (configUrl && configUrl.startsWith('http')) {
    return configUrl.replace(/\/+$/, '');
  }
  return PRODUCTION_API_URL;
}

export async function getStoredToken(): Promise<string | null> {
  if (memoryToken) return memoryToken;
  try {
    const store = await getSecureStore();
    if (store) {
      const secured = (await store.getItemAsync(TOKEN_KEY)) || (await store.getItemAsync(LEGACY_TOKEN_KEY));
      if (secured) {
        memoryToken = secured;
        return secured;
      }
    }
  } catch {
    // ignore
  }
  try {
    const saved = (await AsyncStorage.getItem(TOKEN_KEY)) || (await AsyncStorage.getItem(LEGACY_TOKEN_KEY));
    memoryToken = saved;
    return saved;
  } catch {
    return null;
  }
}

export async function setStoredToken(token: string | null): Promise<void> {
  const prev = memoryToken;
  memoryToken = token;
  if (!token) {
    activeCacheUserId = null;
    inFlightGets.clear();
    await invalidateApiCache('/api/driver/');
    await invalidateApiCache('/api/notifications');
    await invalidateApiCache('/api/support/');
    await invalidateApiCache('/api/auth/sessions');
  } else if (prev !== token) {
    inFlightGets.clear();
  }
  try {
    const store = await getSecureStore();
    if (store) {
      if (token) {
        await store.setItemAsync(TOKEN_KEY, token);
      } else {
        await store.deleteItemAsync(TOKEN_KEY);
        await store.deleteItemAsync(LEGACY_TOKEN_KEY);
      }
    }
  } catch {
    // ignore
  }
  try {
    if (token) {
      await AsyncStorage.setItem(TOKEN_KEY, token);
    } else {
      await AsyncStorage.removeItem(TOKEN_KEY);
      await AsyncStorage.removeItem(LEGACY_TOKEN_KEY);
    }
  } catch {
    // ignore
  }
  if (prev !== token) {
    notifyTokenListeners(token);
  }
}

export async function setCachedUser(userJson: string | null): Promise<void> {
  try {
    if (userJson) {
      try {
        const parsed = JSON.parse(userJson) as { id?: unknown };
        if (typeof parsed?.id === 'number') {
          setActiveCacheUserId(parsed.id);
        }
      } catch {
        // ignore parse check
      }
      await AsyncStorage.setItem(USER_CACHE_KEY, userJson);
    } else {
      setActiveCacheUserId(null);
      await AsyncStorage.removeItem(USER_CACHE_KEY);
      await AsyncStorage.removeItem(LEGACY_USER_CACHE_KEY);
    }
  } catch {
    // ignore
  }
}

export async function getCachedUser<T>(): Promise<T | null> {
  try {
    const raw = (await AsyncStorage.getItem(USER_CACHE_KEY)) || (await AsyncStorage.getItem(LEGACY_USER_CACHE_KEY));
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function setCachedDriverProfile(profileJson: string | null): Promise<void> {
  try {
    if (profileJson) {
      await AsyncStorage.setItem(DRIVER_PROFILE_CACHE_KEY, profileJson);
    } else {
      await AsyncStorage.removeItem(DRIVER_PROFILE_CACHE_KEY);
    }
  } catch {
    // ignore
  }
}

export async function getCachedDriverProfile<T>(): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(DRIVER_PROFILE_CACHE_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function pingServerHealth(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`${getApiBaseUrl()}/api/health`, { method: 'GET', signal: controller.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

export interface GpsBreadcrumb {
  lat: number;
  lng: number;
  heading?: number;
  speedKmh?: number;
  orderId?: number;
  recordedAt: string;
}

export async function queueGpsPoint(point: GpsBreadcrumb): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(GPS_QUEUE_KEY);
    const list: GpsBreadcrumb[] = raw ? JSON.parse(raw) : [];
    list.push(point);
    await AsyncStorage.setItem(GPS_QUEUE_KEY, JSON.stringify(list.slice(-50)));
  } catch {
    // ignore
  }
}

export async function flushGpsQueue(): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(GPS_QUEUE_KEY);
    const list: GpsBreadcrumb[] = raw ? JSON.parse(raw) : [];
    if (list.length === 0) return 0;
    await apiRequest('/api/driver/location/batch', { method: 'POST', body: { points: list }, idempotencyKey: `gps_${Date.now()}` });
    await AsyncStorage.removeItem(GPS_QUEUE_KEY);
    return list.length;
  } catch {
    return 0;
  }
}

export async function enqueueOfflineAction(action: Omit<QueuedDriverAction, 'id' | 'queuedAt'>): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(ACTION_QUEUE_KEY);
    const list: QueuedDriverAction[] = raw ? JSON.parse(raw) : [];
    const entry: QueuedDriverAction = {
      ...action,
      id: `drvq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      queuedAt: new Date().toISOString(),
    };
    await AsyncStorage.setItem(ACTION_QUEUE_KEY, JSON.stringify([...list, entry].slice(-30)));
  } catch {
    // ignore
  }
}

export async function getOfflineQueueCounts(): Promise<{ gps: number; actions: number }> {
  try {
    const [gRaw, aRaw] = await Promise.all([
      AsyncStorage.getItem(GPS_QUEUE_KEY),
      AsyncStorage.getItem(ACTION_QUEUE_KEY),
    ]);
    return {
      gps: gRaw ? (JSON.parse(gRaw) as unknown[]).length : 0,
      actions: aRaw ? (JSON.parse(aRaw) as unknown[]).length : 0,
    };
  } catch {
    return { gps: 0, actions: 0 };
  }
}

export async function flushOfflineActions(): Promise<{ flushed: number; remaining: number }> {
  try {
    const raw = await AsyncStorage.getItem(ACTION_QUEUE_KEY);
    const list: QueuedDriverAction[] = raw ? JSON.parse(raw) : [];
    if (list.length === 0) return { flushed: 0, remaining: 0 };

    const remaining: QueuedDriverAction[] = [];
    let flushed = 0;
    for (const item of list) {
      try {
        await apiRequest(item.path, {
          method: item.method,
          body: item.body,
          idempotencyKey: item.idempotencyKey,
          retries: 1,
        });
        flushed += 1;
      } catch (err) {
        if (err instanceof ApiError && (err.code === 'OFFLINE' || err.code === 'TIMEOUT' || err.code === 'SERVER')) {
          remaining.push(item);
        }
      }
    }
    if (remaining.length === 0) {
      await AsyncStorage.removeItem(ACTION_QUEUE_KEY);
    } else {
      await AsyncStorage.setItem(ACTION_QUEUE_KEY, JSON.stringify(remaining));
    }
    return { flushed, remaining: remaining.length };
  } catch {
    return { flushed: 0, remaining: 0 };
  }
}

function sleepWithJitter(attempt: number): Promise<void> {
  const baseMs = 300 * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * 140);
  return new Promise((r) => setTimeout(r, baseMs + jitter));
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    timeoutMs?: number;
    idempotencyKey?: string;
    retries?: number;
    useCacheOnOffline?: boolean;
    swr?: boolean;
  } = {},
): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const isCacheableGet = method === 'GET' && !path.startsWith('/api/auth/session');
  const reqUidSnapshot = activeCacheUserId;
  const scopedKey = getScopedCacheKey(path, reqUidSnapshot);

  const execNetwork = async (): Promise<T> => {
    const reqGen = cacheGeneration;
    const baseUrl = getApiBaseUrl();
    const token = await getStoredToken();
    const isFreshGet =
      method === 'GET' &&
      (options.swr === false ||
        path.startsWith('/api/driver/') ||
        path.startsWith('/api/public/') ||
        path.startsWith('/api/notifications'));
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (isFreshGet) {
      headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
      headers['Pragma'] = 'no-cache';
      headers['Expires'] = '0';
    }
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (options.idempotencyKey) {
      headers['X-Idempotency-Key'] = options.idempotencyKey;
    }

    const canRetry = method === 'GET' || method === 'HEAD' || Boolean(options.idempotencyKey);
    const maxRetries = canRetry ? Math.min(3, Math.max(0, options.retries ?? 2)) : 0;

    let lastErr: Error | null = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      try {
        const wirePath = isFreshGet
          ? `${path}${path.includes('?') ? '&' : '?'}_t=${Date.now()}`
          : path;
        const res = await fetch(`${baseUrl}${wirePath}`, {
          method,
          headers,
          cache: isFreshGet ? 'no-store' : 'default',
          body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
          signal: controller.signal,
        });

        const text = await res.text();
        let data: Record<string, any> = {};
        try {
          data = text ? (JSON.parse(text) as Record<string, any>) : {};
        } catch {
          data = {};
        }

        if (!res.ok) {
          if (
            res.status === 401 &&
            !path.startsWith('/api/auth/login') &&
            !path.startsWith('/api/auth/biometric/login') &&
            !path.startsWith('/api/auth/register')
          ) {
            await setStoredToken(null);
            await setCachedUser(null);
            await setCachedDriverProfile(null);
            if (onUnauthorizedHandler) onUnauthorizedHandler();
            throw new ApiError(
              String(data.errorAr || data.error || 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مرة أخرى.'),
              'UNAUTHORIZED',
              401,
            );
          }
          if (isTransientHttpStatus(res.status) && attempt < maxRetries) {
            await sleepWithJitter(attempt);
            continue;
          }
          const code: ApiErrorCode =
            res.status === 408
              ? 'TIMEOUT'
              : res.status >= 500 || isTransientHttpStatus(res.status)
                ? 'SERVER'
                : 'CLIENT';
          throw new ApiError(
            String(data.errorAr || data.error || `تعذر إتمام الطلب (${res.status})`),
            code,
            res.status,
          );
        }

        if (method === 'GET') {
          if (reqGen === cacheGeneration && reqUidSnapshot === activeCacheUserId) {
            memoryGetCache.set(scopedKey, { data, timestamp: Date.now() });
            pendingInvalidation
              .then(() => {
                if (reqGen === cacheGeneration && reqUidSnapshot === activeCacheUserId) {
                  return AsyncStorage.setItem(`${GET_CACHE_PREFIX}${scopedKey}`, JSON.stringify(data));
                }
              })
              .catch(() => {});
          }
        } else {
          void invalidateApiCache('/api/driver/');
          void invalidateApiCache('/api/notifications');
          void invalidateApiCache('/api/support/');
        }
        return data as T;
      } catch (err) {
        if (err instanceof ApiError) {
          const retryableCode = err.code === 'SERVER' || err.code === 'OFFLINE' || err.code === 'TIMEOUT';
          if (retryableCode && attempt < maxRetries) {
            lastErr = err;
            await sleepWithJitter(attempt);
            continue;
          }
          throw err;
        }
        const isAbort = (err as Error).name === 'AbortError';
        lastErr = new ApiError(
          isAbort
            ? 'انتهت مهلة الاتصال بالخادم، يرجى المحاولة مرة أخرى.'
            : 'تعذر الاتصال بالخادم، تحقق من اتصال الإنترنت.',
          isAbort ? 'TIMEOUT' : 'OFFLINE',
        );
        if (attempt < maxRetries) {
          await sleepWithJitter(attempt);
          continue;
        }
      } finally {
        clearTimeout(timer);
      }
    }

    if (method === 'GET' && options.useCacheOnOffline !== false && options.swr !== false) {
      if (!isUserPrivatePath(path) || reqUidSnapshot) {
        const mem = memoryGetCache.get(scopedKey);
        if (mem) return mem.data as T;
        try {
          const cached = await AsyncStorage.getItem(`${GET_CACHE_PREFIX}${scopedKey}`);
          if (cached) {
            const parsed = JSON.parse(cached) as T;
            memoryGetCache.set(scopedKey, { data: parsed, timestamp: Date.now() });
            return parsed;
          }
        } catch {
          // ignore
        }
      }
    }

    throw lastErr || new ApiError('تعذر الاتصال بالخادم.', 'OFFLINE');
  };

  if (method === 'GET') {
    if (isCacheableGet && options.swr !== false) {
      const mem = memoryGetCache.get(scopedKey);
      if (mem) {
        if (Date.now() - mem.timestamp > SWR_FRESH_MS && !inFlightGets.has(scopedKey)) {
          let bg!: Promise<T>;
          bg = execNetwork().finally(() => {
            if (inFlightGets.get(scopedKey) === bg) {
              inFlightGets.delete(scopedKey);
            }
          });
          inFlightGets.set(scopedKey, bg);
          bg.catch(() => {});
        }
        return mem.data as T;
      }
    }

    if (options.swr !== false) {
      const existing = inFlightGets.get(scopedKey);
      if (existing) {
        return existing as Promise<T>;
      }
    }

    let p!: Promise<T>;
    p = execNetwork().finally(() => {
      if (inFlightGets.get(scopedKey) === p) {
        inFlightGets.delete(scopedKey);
      }
    });
    inFlightGets.set(scopedKey, p);
    return p;
  }

  return execNetwork();
}

export function subscribeRealtimeEvents(
  onEvent: (eventName: string, payload: Record<string, unknown>) => void,
  onResync?: () => void,
): () => void {
  let socket: WebSocket | null = null;
  let closed = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let pollGraceTimer: ReturnType<typeof setTimeout> | null = null;
  let pollIntervalTimer: ReturnType<typeof setInterval> | null = null;
  let attempt = 0;
  let hasConnectedOnce = false;
  const seenEventIds = new Set<string>();
  const seenOrder: string[] = [];

  const clearPollingFallback = () => {
    if (pollGraceTimer) {
      clearTimeout(pollGraceTimer);
      pollGraceTimer = null;
    }
    if (pollIntervalTimer) {
      clearInterval(pollIntervalTimer);
      pollIntervalTimer = null;
    }
  };

  const schedulePollingFallback = () => {
    if (closed || pollGraceTimer || pollIntervalTimer) return;
    pollGraceTimer = setTimeout(() => {
      pollGraceTimer = null;
      if (closed || (socket && socket.readyState === WebSocket.OPEN)) return;
      setConnectionState('polling');
      if (onResync) onResync();
      if (!pollIntervalTimer && !closed) {
        pollIntervalTimer = setInterval(() => {
          if (closed || (socket && socket.readyState === WebSocket.OPEN)) {
            clearPollingFallback();
            return;
          }
          setConnectionState('polling');
          if (onResync) onResync();
        }, WS_POLLING_INTERVAL_MS);
      }
    }, WS_FALLBACK_AFTER_MS);
  };

  const markEventSeen = (id?: string): boolean => {
    if (!id) return false;
    if (seenEventIds.has(id)) return true;
    seenEventIds.add(id);
    seenOrder.push(id);
    if (seenOrder.length > 250) {
      const oldest = seenOrder.shift();
      if (oldest) seenEventIds.delete(oldest);
    }
    return false;
  };

  let connectedToken: string | null = null;
  const connect = async (explicitToken?: string | null) => {
    if (closed) return;
    const token = explicitToken !== undefined ? explicitToken : await getStoredToken();
    if (closed) return;

    if (!token) {
      clearPollingFallback();
      if (socket) {
        const old = socket;
        socket = null;
        old.onclose = null;
        old.onerror = null;
        try {
          old.close();
        } catch {
          // ignore
        }
      }
      connectedToken = null;
      return;
    }

    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
      if (connectedToken === token) return;
      const old = socket;
      socket = null;
      old.onclose = null;
      old.onerror = null;
      try {
        old.close();
      } catch {
        // ignore
      }
    }
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }

    if (!pollIntervalTimer) {
      setConnectionState('connecting');
    }
    schedulePollingFallback();

    connectedToken = token;
    const wsBase = getApiBaseUrl().replace(/^http/i, 'ws');
    const wsUrl = `${wsBase}/ws?token=${encodeURIComponent(token)}&portal=driver-app`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
      socket = ws;
    } catch {
      schedulePollingFallback();
      const delay = Math.min(15_000, 600 * Math.pow(2, attempt));
      attempt += 1;
      retryTimer = setTimeout(() => void connect(), delay);
      return;
    }

    ws.onopen = () => {
      if (socket !== ws || closed) return;
      attempt = 0;
      clearPollingFallback();
      setConnectionState('connected');
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 20_000);
      if (hasConnectedOnce && onResync) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'resync' }));
        }
        onResync();
      }
      hasConnectedOnce = true;
    };
    ws.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(String(evt.data || '{}')) as {
          event?: string;
          eventId?: string;
          payload?: Record<string, unknown>;
        };
        if (!parsed.event || parsed.event === 'connected' || parsed.event === 'pong' || parsed.event === 'resync:ack') {
          return;
        }
        if (parsed.event === 'session:revoked') {
          void setStoredToken(null);
          void setCachedUser(null);
          void setCachedDriverProfile(null);
          if (onUnauthorizedHandler) onUnauthorizedHandler();
          onEvent(parsed.event, parsed.payload ?? {});
          return;
        }
        if (markEventSeen(parsed.eventId)) return;
        onEvent(parsed.event, parsed.payload ?? {});
      } catch {
        // Ignore malformed WS frame
      }
    };
    ws.onerror = () => {
      if (!closed) {
        schedulePollingFallback();
      }
    };
    ws.onclose = (ev) => {
      if (socket === ws) socket = null;
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      if (ev?.code === 4001) {
        clearPollingFallback();
        void setStoredToken(null);
        void setCachedUser(null);
        void setCachedDriverProfile(null);
        if (onUnauthorizedHandler) onUnauthorizedHandler();
        return;
      }
      if (!closed) {
        schedulePollingFallback();
        const delay = Math.min(15_000, 600 * Math.pow(2, attempt));
        attempt += 1;
        retryTimer = setTimeout(() => void connect(), delay);
      }
    };
  };

  const onTokenChanged = (nextToken: string | null) => {
    attempt = 0;
    void connect(nextToken);
  };
  tokenListeners.add(onTokenChanged);

  void connect();

  return () => {
    closed = true;
    tokenListeners.delete(onTokenChanged);
    clearPollingFallback();
    if (retryTimer) clearTimeout(retryTimer);
    if (pingTimer) clearInterval(pingTimer);
    if (socket) {
      socket.onclose = null;
      socket.onerror = null;
      socket.close();
      socket = null;
    }
  };
}


