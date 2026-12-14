import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

const TOKEN_KEY = 'mawasil_customer_bearer_token';
const API_URL_KEY = 'mawasil_customer_api_url';
const DEFAULT_API_URL =
  process.env.EXPO_PUBLIC_API_URL ||
  'https://ais-pre-bns6clqru4gurcnhxua6zd-627808762809.europe-west3.run.app';

export async function getApiBaseUrl(): Promise<string> {
  const saved = await AsyncStorage.getItem(API_URL_KEY);
  return saved?.trim() || DEFAULT_API_URL;
}

export async function setApiBaseUrl(url: string): Promise<void> {
  await AsyncStorage.setItem(API_URL_KEY, url.trim().replace(/\/+$/, ''));
}

export async function getAuthToken(): Promise<string | null> {
  try {
    const secure = await SecureStore.getItemAsync(TOKEN_KEY);
    if (secure) return secure;
  } catch {
    // Web / unsupported fallback check
  }
  return AsyncStorage.getItem(TOKEN_KEY);
}

export async function setAuthToken(token: string | null): Promise<void> {
  try {
    if (token) {
      await SecureStore.setItemAsync(TOKEN_KEY, token);
      await AsyncStorage.removeItem(TOKEN_KEY);
      return;
    } else {
      await SecureStore.deleteItemAsync(TOKEN_KEY);
    }
  } catch {
    // Fallback on environments without native keystore (e.g. browser Expo Web)
    if (token) {
      await AsyncStorage.setItem(TOKEN_KEY, token);
      return;
    }
  }
  await AsyncStorage.removeItem(TOKEN_KEY);
}

export async function customerApi<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const baseUrl = await getApiBaseUrl();
  const token = await getAuthToken();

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
