import AsyncStorage from '@react-native-async-storage/async-storage';

const TOKEN_KEY = 'mawasil_driver_bearer_token';
const API_URL_KEY = 'mawasil_driver_api_url';
const DEFAULT_API_URL = process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:3000';

export async function getDriverApiBaseUrl(): Promise<string> {
  const saved = await AsyncStorage.getItem(API_URL_KEY);
  return saved?.trim() || DEFAULT_API_URL;
}

export async function setDriverApiBaseUrl(url: string): Promise<void> {
  await AsyncStorage.setItem(API_URL_KEY, url.trim().replace(/\/+$/, ''));
}

export async function getDriverToken(): Promise<string | null> {
  return AsyncStorage.getItem(TOKEN_KEY);
}

export async function setDriverToken(token: string | null): Promise<void> {
  if (token) {
    await AsyncStorage.setItem(TOKEN_KEY, token);
  } else {
    await AsyncStorage.removeItem(TOKEN_KEY);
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
