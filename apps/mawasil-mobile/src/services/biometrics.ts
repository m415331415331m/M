import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { mobileApi, setMobileToken } from '../api/client';
import type { AuthUser, Lang } from '../types';

const REMEMBER_ME_KEY = 'mawasil_mobile_remember_me';
const BIOMETRIC_CONFIG_KEY = 'mawasil_mobile_biometric_config_v1';
const BIOMETRIC_PROMPT_DISMISSED_KEY = 'mawasil_mobile_biometric_prompt_dismissed';

export interface StoredBiometricConfig {
  deviceId: string;
  deviceSecret: string;
  email: string;
  fullName: string;
  roleCode: string;
  appLockEnabled: boolean;
}

export interface BiometricCapabilities {
  supportedOnPlatform: boolean;
  hardwareAvailable: boolean;
  isEnrolled: boolean;
  labelAr: string;
  labelEn: string;
}

async function setSecureJson(key: string, val: unknown | null): Promise<void> {
  if (val === null) {
    if (Platform.OS !== 'web') {
      await SecureStore.deleteItemAsync(key).catch(() => {});
    }
    await AsyncStorage.removeItem(key).catch(() => {});
    return;
  }
  const serialized = JSON.stringify(val);
  if (Platform.OS !== 'web') {
    try {
      await SecureStore.setItemAsync(key, serialized);
      await AsyncStorage.removeItem(key).catch(() => {});
      return;
    } catch {
      // Fallback to AsyncStorage if keystore is unavailable
    }
  }
  await AsyncStorage.setItem(key, serialized);
}

async function getSecureJson<T>(key: string): Promise<T | null> {
  try {
    if (Platform.OS !== 'web') {
      const sec = await SecureStore.getItemAsync(key).catch(() => null);
      if (sec) return JSON.parse(sec) as T;
    }
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function getRememberMePreference(): Promise<boolean> {
  const val = await AsyncStorage.getItem(REMEMBER_ME_KEY).catch(() => null);
  return val !== 'false';
}

export async function setRememberMePreference(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(REMEMBER_ME_KEY, enabled ? 'true' : 'false').catch(() => {});
}

export async function isBiometricPromptDismissed(): Promise<boolean> {
  const val = await AsyncStorage.getItem(BIOMETRIC_PROMPT_DISMISSED_KEY).catch(() => null);
  return val === 'true';
}

export async function markBiometricPromptDismissed(dismissed = true): Promise<void> {
  await AsyncStorage.setItem(BIOMETRIC_PROMPT_DISMISSED_KEY, dismissed ? 'true' : 'false').catch(() => {});
}

export async function getBiometricCapabilities(): Promise<BiometricCapabilities> {
  if (Platform.OS === 'web') {
    return {
      supportedOnPlatform: false,
      hardwareAvailable: false,
      isEnrolled: false,
      labelAr: 'بصمة الإصبع أو Face ID (على الهاتف)',
      labelEn: 'Biometrics (Android / iPhone)',
    };
  }

  try {
    const [hardwareAvailable, isEnrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);
    const hasFace = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION);
    const hasFinger = types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT);
    const labelAr = hasFace && !hasFinger ? 'بصمة الوجه (Face Unlock)' : 'بصمة الإصبع / القفل الحيوي';
    const labelEn = hasFace && !hasFinger ? 'Face / Biometric Unlock' : 'Fingerprint / Biometric Unlock';
    return {
      supportedOnPlatform: true,
      hardwareAvailable,
      isEnrolled,
      labelAr,
      labelEn,
    };
  } catch {
    return {
      supportedOnPlatform: false,
      hardwareAvailable: false,
      isEnrolled: false,
      labelAr: 'بصمة الإصبع',
      labelEn: 'Biometrics',
    };
  }
}

export async function getStoredBiometricConfig(): Promise<StoredBiometricConfig | null> {
  const cfg = await getSecureJson<StoredBiometricConfig>(BIOMETRIC_CONFIG_KEY);
  if (!cfg || !cfg.deviceId || !cfg.deviceSecret) return null;
  return cfg;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function promptHardwareBiometrics(promptAr: string, promptEn: string, lang: Lang): Promise<void> {
  const caps = await getBiometricCapabilities();
  if (!caps.supportedOnPlatform) {
    throw new Error(
      lang === 'ar'
        ? 'المصادقة بالبصمة وFace ID متاحة على تطبيق الهاتف المثبت (أندرويد أو آيفون)'
        : 'Biometric authentication runs on the native Android or iOS app',
    );
  }
  if (!caps.hardwareAvailable) {
    throw new Error(
      lang === 'ar'
        ? 'هذا الجهاز لا يحتوي على مستشعر بصمة أو Face ID متاح'
        : 'Biometric sensor is not available on this device',
    );
  }
  if (!caps.isEnrolled) {
    throw new Error(
      lang === 'ar'
        ? 'لم يتم تسجيل بصمة أو Face ID في إعدادات الهاتف بعد — يرجى إضافتها في إعدادات الجهاز أولاً'
        : 'No biometrics enrolled on this device — please add Fingerprint or Face ID in Settings first',
    );
  }

  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: lang === 'ar' ? promptAr : promptEn,
    cancelLabel: lang === 'ar' ? 'إلغاء' : 'Cancel',
    fallbackLabel: lang === 'ar' ? 'استخدام رمز الجهاز' : 'Use Device Passcode',
    disableDeviceFallback: false,
  });

  if (!result.success) {
    throw new Error(
      lang === 'ar'
        ? 'لم يكتمل التحقق بالبصمة، يرجى المحاولة مرة أخرى'
        : 'Biometric verification did not complete',
    );
  }
}

export async function enrollBiometricsForUser(
  user: AuthUser,
  lang: Lang,
  appLockEnabled = true,
): Promise<StoredBiometricConfig> {
  await promptHardwareBiometrics(
    'أكّد بصمتك لتفعيل الدخول السريع وحماية حسابك',
    'Confirm your fingerprint to enable fast Biometric Sign-In',
    lang,
  );

  const idBytes = await Crypto.getRandomBytesAsync(16);
  const secretBytes = await Crypto.getRandomBytesAsync(32);
  const deviceId = `mw-${bytesToHex(idBytes)}`;
  const deviceSecret = bytesToHex(secretBytes);

  const deviceLabel =
    Platform.OS === 'ios'
      ? 'iPhone / iOS · MAWASIL GOLD'
      : Platform.OS === 'android'
        ? 'Android · MAWASIL GOLD'
        : `${Platform.OS} · MAWASIL GOLD`;

  await mobileApi('/api/auth/biometric/register', {
    method: 'POST',
    body: {
      deviceId,
      deviceSecret,
      deviceLabel,
    },
  });

  const config: StoredBiometricConfig = {
    deviceId,
    deviceSecret,
    email: user.email,
    fullName: user.fullName,
    roleCode: user.roleCode,
    appLockEnabled,
  };
  await setSecureJson(BIOMETRIC_CONFIG_KEY, config);
  await setRememberMePreference(true);
  await markBiometricPromptDismissed(true);
  return config;
}

export async function signInWithBiometrics(lang: Lang): Promise<{ token: string; user: AuthUser }> {
  const stored = await getStoredBiometricConfig();
  if (!stored) {
    throw new Error(
      lang === 'ar'
        ? 'البصمة غير مفعّلة بعد — سجل الدخول أولاً ثم فعّل البصمة لحسابك'
        : 'Biometrics is not enabled yet — sign in once and enable Biometrics',
    );
  }

  await promptHardwareBiometrics(
    `تسجيل الدخول السريع لحساب ${stored.fullName}`,
    `Quick Biometric Sign-In for ${stored.fullName}`,
    lang,
  );

  const res = await mobileApi<{ token: string; user: AuthUser }>('/api/auth/biometric/login', {
    method: 'POST',
    body: {
      deviceId: stored.deviceId,
      deviceSecret: stored.deviceSecret,
      expectedPortal: 'MOBILE',
    },
  });
  await setMobileToken(res.token, true);
  await setRememberMePreference(true);
  return res;
}

export async function resetPasswordWithBiometrics(
  newPassword: string,
  lang: Lang,
): Promise<{ token: string; user: AuthUser; messageAr?: string; messageEn?: string }> {
  const stored = await getStoredBiometricConfig();
  if (!stored) {
    throw new Error(
      lang === 'ar'
        ? 'لا توجد بصمة مسجلة على هذا الجهاز لحسابك'
        : 'No enrolled biometric credential found on this device',
    );
  }

  await promptHardwareBiometrics(
    'أكّد بصمتك لإعادة تعيين كلمة المرور فوراً',
    'Confirm your biometrics to reset password immediately',
    lang,
  );

  const res = await mobileApi<{ token: string; user: AuthUser; messageAr?: string; messageEn?: string }>(
    '/api/auth/biometric/reset-password',
    {
      method: 'POST',
      body: {
        deviceId: stored.deviceId,
        deviceSecret: stored.deviceSecret,
        newPassword,
      },
    },
  );
  await setMobileToken(res.token, true);
  await setRememberMePreference(true);
  return res;
}

export async function unlockSavedSessionWithBiometrics(lang: Lang): Promise<boolean> {
  await promptHardwareBiometrics(
    'تحقق من بصمتك لفتح تطبيق مواصل جولد',
    'Verify your biometrics to unlock MAWASIL GOLD',
    lang,
  );
  return true;
}

export async function updateBiometricAppLock(appLockEnabled: boolean): Promise<StoredBiometricConfig | null> {
  const current = await getStoredBiometricConfig();
  if (!current) return null;
  const updated = { ...current, appLockEnabled };
  await setSecureJson(BIOMETRIC_CONFIG_KEY, updated);
  return updated;
}

export async function disableBiometricsOnDevice(): Promise<void> {
  const current = await getStoredBiometricConfig();
  if (current) {
    await mobileApi('/api/auth/biometric/disable', {
      method: 'POST',
      body: { deviceId: current.deviceId },
    }).catch(() => {});
  }
  await setSecureJson(BIOMETRIC_CONFIG_KEY, null);
}
