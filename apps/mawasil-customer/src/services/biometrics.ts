import AsyncStorage from '@react-native-async-storage/async-storage';
import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';
import { apiRequest, setCachedUser, setStoredToken } from '../api/client';
import type { AuthUser } from '../types';

const BIO_CRED_KEY = 'wesal_customer_biometric_cred_v1';
const LEGACY_BIO_CRED_KEY = 'mawasil_customer_biometric_cred_v1';

export interface BiometricAvailability {
  hardwareSupported: boolean;
  isEnrolled: boolean;
  enrolledCred: {
    deviceId: string;
    deviceSecret: string;
    email?: string;
    label?: string;
  } | null;
}

let SecureStoreModule: typeof import('expo-secure-store') | null = null;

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

async function readStoredBioCred(): Promise<BiometricAvailability['enrolledCred']> {
  try {
    const store = await getSecureStore();
    if (store) {
      const raw = (await store.getItemAsync(BIO_CRED_KEY)) || (await store.getItemAsync(LEGACY_BIO_CRED_KEY));
      if (raw) return JSON.parse(raw);
    }
  } catch {
    // fallback
  }
  try {
    const raw = (await AsyncStorage.getItem(BIO_CRED_KEY)) || (await AsyncStorage.getItem(LEGACY_BIO_CRED_KEY));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function writeStoredBioCred(cred: BiometricAvailability['enrolledCred']): Promise<void> {
  const val = cred ? JSON.stringify(cred) : null;
  try {
    const store = await getSecureStore();
    if (store) {
      if (val) {
        await store.setItemAsync(BIO_CRED_KEY, val);
      } else {
        await store.deleteItemAsync(BIO_CRED_KEY);
        await store.deleteItemAsync(LEGACY_BIO_CRED_KEY);
      }
    }
  } catch {
    // fallback
  }
  try {
    if (val) {
      await AsyncStorage.setItem(BIO_CRED_KEY, val);
    } else {
      await AsyncStorage.removeItem(BIO_CRED_KEY);
      await AsyncStorage.removeItem(LEGACY_BIO_CRED_KEY);
    }
  } catch {
    // ignore
  }
}

function generateSecureToken(length = 40): string {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const randomBytes = new Uint8Array(length);
  const webCrypto = (globalThis as { crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array } }).crypto;
  if (webCrypto?.getRandomValues) {
    webCrypto.getRandomValues(randomBytes);
    let out = '';
    for (let i = 0; i < length; i++) {
      out += chars[randomBytes[i] % chars.length];
    }
    return out;
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export async function checkBiometricAvailability(): Promise<BiometricAvailability> {
  const cred = await readStoredBioCred();
  if (Platform.OS === 'web') {
    return { hardwareSupported: false, isEnrolled: false, enrolledCred: cred };
  }
  try {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    const isEnrolled = hasHardware ? await LocalAuthentication.isEnrolledAsync() : false;
    return { hardwareSupported: hasHardware, isEnrolled, enrolledCred: cred };
  } catch {
    return { hardwareSupported: false, isEnrolled: false, enrolledCred: cred };
  }
}

export async function authenticateWithDeviceBiometrics(promptMessage: string): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const res = await LocalAuthentication.authenticateAsync({
    promptMessage,
    cancelLabel: 'إلغاء',
    fallbackLabel: 'استخدام كلمة المرور',
    disableDeviceFallback: false,
  });
  return res.success;
}

export async function enrollDeviceBiometrics(userEmail: string): Promise<{ ok: boolean; label: string }> {
  const avail = await checkBiometricAvailability();
  if (!avail.hardwareSupported || !avail.isEnrolled) {
    throw new Error('البصمة غير مفعّلة على هذا الجهاز. يرجى تسجيل بصمة الإصبع أو الوجه في إعدادات الهاتف أولاً.');
  }
  const verified = await authenticateWithDeviceBiometrics('تأكيد بصمتك لتفعيل الدخول السريع في تطبيق وِصَال للعملاء');
  if (!verified) {
    throw new Error('تم إلغاء التحقق بالبصمة.');
  }

  const deviceId = `cust_${Platform.OS}_${Date.now().toString(36)}_${generateSecureToken(8)}`;
  const deviceSecret = generateSecureToken(44);
  const label = Platform.OS === 'ios' ? 'iPhone Face ID / Touch ID' : 'Android Biometric Lock';

  await apiRequest('/api/auth/biometric/register', {
    method: 'POST',
    body: { deviceId, deviceSecret, deviceLabel: label },
  });

  await writeStoredBioCred({ deviceId, deviceSecret, email: userEmail, label });
  return { ok: true, label };
}

export async function disableDeviceBiometrics(): Promise<void> {
  const cred = await readStoredBioCred();
  try {
    await apiRequest('/api/auth/biometric/disable', {
      method: 'POST',
      body: cred ? { deviceId: cred.deviceId } : {},
    });
  } catch {
    // ignore remote errors when cleaning local store
  }
  await writeStoredBioCred(null);
}

export async function signInWithDeviceBiometrics(): Promise<AuthUser> {
  const cred = await readStoredBioCred();
  if (!cred) {
    throw new Error('لم يتم ربط البصمة بهذا الحساب بعد. سجّل دخولك ثم فعّل البصمة من تبويب حسابي.');
  }
  const verified = await authenticateWithDeviceBiometrics('سجّل الدخول ببصمتك إلى تطبيق وِصَال للعملاء');
  if (!verified) {
    throw new Error('لم يتم التحقق من البصمة.');
  }
  const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/biometric/login', {
    method: 'POST',
    body: {
      deviceId: cred.deviceId,
      deviceSecret: cred.deviceSecret,
      expectedPortal: 'CUSTOMER_APP',
    },
  });
  await setStoredToken(res.token);
  await setCachedUser(JSON.stringify(res.user));
  return res.user;
}

export async function resetPasswordWithDeviceBiometrics(newPassword: string): Promise<AuthUser> {
  const cred = await readStoredBioCred();
  if (!cred) {
    throw new Error('لا توجد بصمة مفعّلة على هذا الجهاز لاستعادة كلمة المرور الفورية.');
  }
  const verified = await authenticateWithDeviceBiometrics('تحقق بالبصمة لتعيين كلمة مرور جديدة');
  if (!verified) {
    throw new Error('تعذر التحقق بالبصمة.');
  }
  const res = await apiRequest<{ ok: boolean; token: string; user: AuthUser }>('/api/auth/biometric/reset-password', {
    method: 'POST',
    body: {
      deviceId: cred.deviceId,
      deviceSecret: cred.deviceSecret,
      newPassword,
    },
  });
  await setStoredToken(res.token);
  await setCachedUser(JSON.stringify(res.user));
  return res.user;
}
