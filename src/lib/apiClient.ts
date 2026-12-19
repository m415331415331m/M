import {
  buildNetworkProfile,
  canRetryRequest,
  computeRetryDelayMs,
  isRetryableHttpStatus,
  readSwrCache,
  writeSwrCache,
  type NetworkConnectionSnapshot,
  type NetworkProfile,
} from '../core/networkResilience';

let inMemoryBearerToken: string | null = null;
const inFlightGets = new Map<string, Promise<unknown>>();

export function setInMemoryToken(token: string | null): void {
  inMemoryBearerToken = token;
}

export function getInMemoryToken(): string | null {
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
    timeoutMs?: number;
    retries?: number;
  } = {},
): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const profile = readNetworkProfile();

  if (method === 'GET' && !options.body) {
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
    if (inMemoryBearerToken) {
      headers['Authorization'] = `Bearer ${inMemoryBearerToken}`;
    }
    if (options.idempotencyKey) {
      headers['X-Idempotency-Key'] = options.idempotencyKey;
    }

    const canRetry = canRetryRequest(method, Boolean(options.idempotencyKey));
    const maxRetries = canRetry ? Math.min(2, options.retries ?? profile.maxGetRetries) : 0;
    const timeoutMs = options.timeoutMs ?? profile.timeoutMs;

    if (profile.quality === 'offline' && options.swrCacheKey && method === 'GET') {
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
          credentials: 'include',
          signal: controller.signal,
          body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        });
        clearTimeout(timer);

        const data = (await response.json().catch(() => ({}))) as T & { error?: string; errorAr?: string };
        if (!response.ok) {
          if (attempt < maxRetries && isRetryableHttpStatus(response.status)) {
            await sleep(computeRetryDelayMs(attempt));
            continue;
          }
          throw new Error(data.errorAr || data.error || `HTTP ${response.status}`);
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
        if (isNetworkFail && method === 'GET' && options.swrCacheKey) {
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
    const promise = run().finally(() => {
      inFlightGets.delete(path);
    });
    inFlightGets.set(path, promise);
    return promise;
  }
  return run();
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

export function subscribeRealtimeEvents(
  onEvent: (eventName: string, payload: Record<string, unknown>) => void,
  onResync?: () => void,
): () => void {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const tokenQuery = inMemoryBearerToken ? `?token=${encodeURIComponent(inMemoryBearerToken)}` : '';
  const wsUrl = `${protocol}//${window.location.host}/ws${tokenQuery}`;
  let socket: WebSocket | null = null;
  let closed = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let attempt = 0;
  let hasConnectedOnce = false;
  const seenEventIds = new Set<string>();
  const seenOrder: string[] = [];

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

  const connect = () => {
    if (closed) return;
    const profile = readNetworkProfile();
    if (profile.quality === 'offline') {
      retryTimer = setTimeout(connect, profile.wsBaseRetryMs);
      return;
    }
    try {
      socket = new WebSocket(wsUrl);
    } catch {
      retryTimer = setTimeout(connect, profile.wsBaseRetryMs);
      return;
    }
    socket.onopen = () => {
      attempt = 0;
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (socket && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'ping' }));
        }
      }, 25_000);
      if (hasConnectedOnce && onResync) {
        onResync();
      }
      hasConnectedOnce = true;
    };
    socket.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data as string) as {
          event?: string;
          eventId?: string;
          payload?: Record<string, unknown>;
        };
        if (!parsed.event || parsed.event === 'connected' || parsed.event === 'pong' || parsed.event === 'resync:ack') {
          return;
        }
        if (markEventSeen(parsed.eventId)) return;
        onEvent(parsed.event, parsed.payload ?? {});
      } catch {
        // Ignore malformed frame
      }
    };
    socket.onclose = () => {
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      if (!closed) {
        const delay = Math.min(profile.wsMaxRetryMs, computeRetryDelayMs(attempt, profile.wsBaseRetryMs));
        attempt += 1;
        retryTimer = setTimeout(connect, delay);
      }
    };
  };

  connect();

  return () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    if (pingTimer) clearInterval(pingTimer);
    if (socket) socket.close();
  };
}

