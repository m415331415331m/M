import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

const TOKEN_KEY = 'mawasil_driver_bearer_token';
const API_URL_KEY = 'mawasil_driver_api_url';
const OFFLINE_GPS_QUEUE_KEY = 'mawasil_driver_offline_gps_queue';
const DEFAULT_API_URL =
  process.env.EXPO_PUBLIC_API_URL ||
  'https://ais-pre-bns6clqru4gurcnhxua6zd-627808762809.europe-west3.run.app';

export interface QueuedGpsPoint {
  lat: number;
  lng: number;
  heading: number;
  speedKmh: number;
  orderId?: number;
  recordedAt: string;
}

export async function getDriverApiBaseUrl(): Promise<string> {
  const saved = await AsyncStorage.getItem(API_URL_KEY);
  return saved?.trim() || DEFAULT_API_URL;
}

export async function setDriverApiBaseUrl(url: string): Promise<void> {
  await AsyncStorage.setItem(API_URL_KEY, url.trim().replace(/\/+$/, ''));
}

export async function getDriverToken(): Promise<string | null> {
  try {
    const secure = await SecureStore.getItemAsync(TOKEN_KEY);
    if (secure) return secure;
  } catch {
    // Fallback for environments without native keystore
  }
  return AsyncStorage.getItem(TOKEN_KEY);
}

export async function setDriverToken(token: string | null): Promise<void> {
  try {
    if (token) {
      await SecureStore.setItemAsync(TOKEN_KEY, token);
      await AsyncStorage.removeItem(TOKEN_KEY);
      return;
    } else {
      await SecureStore.deleteItemAsync(TOKEN_KEY);
    }
  } catch {
    if (token) {
      await AsyncStorage.setItem(TOKEN_KEY, token);
      return;
    }
  }
  await AsyncStorage.removeItem(TOKEN_KEY);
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
    const res = await driverApi<{ synced: number }>('/api/driver/location/batch', {
      method: 'POST',
      body: { points: queue },
    });
    await clearOfflineGpsQueue();
    return { flushed: res.synced ?? queue.length, remaining: 0 };
  } catch {
    return { flushed: 0, remaining: queue.length };
  }
}

export async function driverApi<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const baseUrl = await getDriverApiBaseUrl();
  const token = await getDriverToken();

  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string; errorAr?: string };
  if (!res.ok) {
    throw new Error(data.errorAr || data.error || `HTTP ${res.status}`);
  }
  return data;
}
