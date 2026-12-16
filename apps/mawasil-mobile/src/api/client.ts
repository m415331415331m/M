import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const TOKEN_KEY = 'mawasil_mobile_bearer_token';
const OFFLINE_GPS_QUEUE_KEY = 'mawasil_mobile_offline_gps_queue';
const BOOTSTRAP_CACHE_KEY = 'mawasil_mobile_bootstrap_cache_v2';
const PRODUCTION_API_URL = 'https://ais-pre-bns6clqru4gurcnhxua6zd-627808762809.europe-west3.run.app';

let memorySessionToken: string | null = null;

export function resolveApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      return 'http://localhost:3000';
    }
    if (host.endsWith('.run.app')) {
      return window.location.origin;
    }
  }

  const extraUrl = (Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined)?.apiBaseUrl?.trim();
  return (extraUrl || PRODUCTION_API_URL).replace(/\/+$/, '');
}

export interface QueuedGpsPoint {
  lat: number;
  lng: number;
  heading: number;
  speedKmh: number;
  orderId?: number;
  recordedAt: string;
}

export async function getMobileToken(): Promise<string | null> {
  if (memorySessionToken) return memorySessionToken;
  if (Platform.OS !== 'web') {
    try {
      const secure = await SecureStore.getItemAsync(TOKEN_KEY);
      if (secure) {
        memorySessionToken = secure;
        return secure;
      }
    } catch {
      // Fallback if secure keystore is unavailable on device
    }
  }
  const stored = await AsyncStorage.getItem(TOKEN_KEY);
  if (stored) memorySessionToken = stored;
  return stored;
}

export async function setMobileToken(token: string | null, persist = true): Promise<void> {
  memorySessionToken = token;

  if (!token || !persist) {
    if (Platform.OS !== 'web') {
      await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
    }
    await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
    return;
  }

  if (Platform.OS !== 'web') {
    try {
      await SecureStore.setItemAsync(TOKEN_KEY, token);
      await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
      return;
    } catch {
      // Fallback to AsyncStorage
    }
  }

  await AsyncStorage.setItem(TOKEN_KEY, token);
}

export async function readBootstrapCache<T>(): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(BOOTSTRAP_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function writeBootstrapCache(data: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota failures
  }
}

export async function clearBootstrapCache(): Promise<void> {
  await AsyncStorage.removeItem(BOOTSTRAP_CACHE_KEY).catch(() => {});
}

export async function getOfflineGpsQueue(): Promise<QueuedGpsPoint[]> {
  try {
    const raw = await AsyncStorage.getItem(OFFLINE_GPS_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function pushOfflineGpsPoint(point: QueuedGpsPoint): Promise<number> {
  const queue = await getOfflineGpsQueue();
  const next = [...queue, point].slice(-50);
  await AsyncStorage.setItem(OFFLINE_GPS_QUEUE_KEY, JSON.stringify(next));
  return next.length;
}

export async function clearOfflineGpsQueue(): Promise<void> {
  await AsyncStorage.removeItem(OFFLINE_GPS_QUEUE_KEY);
}

export async function flushOfflineGpsQueue(): Promise<{ flushed: number; remaining: number }> {
  const queue = await getOfflineGpsQueue();
  if (queue.length === 0) return { flushed: 0, remaining: 0 };
  try {
    const res = await mobileApi<{ synced: number }>('/api/driver/location/batch', {
      method: 'POST',
      body: { points: queue },
    });
    await clearOfflineGpsQueue();
    return { flushed: res.synced ?? queue.length, remaining: 0 };
  } catch {
    return { flushed: 0, remaining: queue.length };
  }
}

export async function mobileApi<T>(
  path: string,
  options: { method?: string; body?: unknown; timeoutMs?: number } = {},
): Promise<T> {
  const baseUrl = resolveApiBaseUrl();
  const token = await getMobileToken();

  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), options.timeoutMs ?? 15000);

  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timeoutId);
    const isAbort = (err as { name?: string })?.name === 'AbortError';
    throw new Error(
      isAbort
        ? 'استغرق الاتصال وقتاً طويلاً، يرجى المحاولة مرة أخرى'
        : 'تعذر إتمام الاتصال حالياً، يرجى التحقق من الشبكة والمحاولة مرة أخرى',
    );
  }
  clearTimeout(timeoutId);

  const rawText = await res.text().catch(() => '');
  let data = {} as T & { error?: string; errorAr?: string; errorCode?: string };
  if (rawText) {
    try {
      data = JSON.parse(rawText) as T & { error?: string; errorAr?: string; errorCode?: string };
    } catch {
      // Non-JSON response (e.g. unpublished Cloud Run 404 or HTML redirect)
    }
  }

  if (!res.ok) {
    if (data.errorAr || data.error) {
      throw new Error(data.errorAr || data.error);
    }
    if (res.status === 404 || res.status === 502 || res.status === 503) {
      throw new Error('الخادم السحابي قيد التحديث أو لم يتم نشره بعد، يرجى المحاولة بعد قليل');
    }
    throw new Error('تعذر إتمام الطلب، يرجى التحقق من البيانات والمحاولة مرة أخرى');
  }
  return data;
}
