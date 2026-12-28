import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import {
  apiRequest,
  invalidateApiCache,
  setActiveCacheUserId,
  setCachedDriverProfile,
  setCachedUser,
  setStoredToken,
} from '../api/client';
import {
  checkBiometricAvailability,
  resetPasswordWithDeviceBiometrics,
  signInWithDeviceBiometrics,
  type BiometricAvailability,
} from '../services/biometrics';
import {
  SUPPORT_ATTRIBUTION_AR,
  SUPPORT_ATTRIBUTION_EN,
  SUPPORT_PHONE,
  SUPPORT_TEL,
  UI_IMAGES,
  getThemeColors,
  type ThemeMode,
} from '../theme';
import type { AuthUser, DeliveryZone } from '../types';

type AuthMode = 'login' | 'register' | 'forgot';

interface AuthGateProps {
  lang: 'ar' | 'en';
  themeMode: ThemeMode;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onAuthenticated: (user: AuthUser) => void;
  zones?: DeliveryZone[];
}

export function AuthGate({
  lang,
  themeMode,
  onToggleTheme,
  onToggleLang,
  onAuthenticated,
  zones = [],
}: AuthGateProps) {
  const isAr = lang === 'ar';
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const c = getThemeColors(themeMode);

  const [mode, setMode] = useState<AuthMode>('login');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [vehicleType, setVehicleType] = useState<'MOTORCYCLE' | 'CAR' | 'VAN' | 'BICYCLE'>('MOTORCYCLE');
  const [plateNumber, setPlateNumber] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [selectedZoneId, setSelectedZoneId] = useState<number | null>(zones[0]?.id ?? null);
  const [nationalIdDocBase64, setNationalIdDocBase64] = useState<string | null>(null);
  const [personalPhotoDocBase64, setPersonalPhotoDocBase64] = useState<string | null>(null);
  const [licenseDocBase64, setLicenseDocBase64] = useState<string | null>(null);
  const [vehicleDocBase64, setVehicleDocBase64] = useState<string | null>(null);

  const [recoveryInput, setRecoveryInput] = useState('');
  const [bioNewPass, setBioNewPass] = useState('');
  const [bioAvail, setBioAvail] = useState<BiometricAvailability | null>(null);

  useEffect(() => {
    if (!selectedZoneId && zones.length > 0) setSelectedZoneId(zones[0].id);
  }, [zones, selectedZoneId]);

  useEffect(() => {
    checkBiometricAvailability()
      .then(setBioAvail)
      .catch(() => setBioAvail(null));
  }, []);

  const handleLogin = async () => {
    if (submitting) return;
    setErrorMsg('');
    setSuccessMsg('');
    if (!identifier.trim() || !password) {
      setErrorMsg(t('يرجى إدخال البريد الإلكتروني أو رقم الجوال وكلمة المرور.', 'Please enter your email or phone and password.'));
      return;
    }
    setSubmitting(true);
    try {
      setActiveCacheUserId(null);
      await invalidateApiCache();
      await setStoredToken(null);
      await setCachedUser(null);
      await setCachedDriverProfile(null);
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: {
          identifier: identifier.trim(),
          password,
          expectedPortal: 'DRIVER_APP',
          rememberMe,
        },
      });
      if (!res?.token || !res?.user) {
        throw new Error(t('تعذر إتمام تسجيل الدخول حالياً، يرجى المحاولة مرة أخرى.', 'Unable to complete sign in right now.'));
      }
      setActiveCacheUserId(res.user.id);
      await setStoredToken(res.token);
      await setCachedUser(JSON.stringify(res.user));
      onAuthenticated(res.user);
    } catch (err) {
      setActiveCacheUserId(null);
      await setStoredToken(null);
      await setCachedUser(null);
      await setCachedDriverProfile(null);
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('تعذر إتمام تسجيل الدخول، يرجى المحاولة مرة أخرى.', 'Unable to sign in. Please try again.'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    if (!fullName.trim() || !phone.trim() || !regEmail.trim() || !regPassword || !plateNumber.trim()) {
      setErrorMsg(t('يرجى إدخال الاسم ورقم الجوال والبريد وكلمة المرور ورقم اللوحة.', 'Please fill in name, phone, email, password, and plate number.'));
      return;
    }
    if (regPassword.length < 6) {
      setErrorMsg(t('كلمة المرور يجب أن تكون 6 أحرف على الأقل.', 'Password must be at least 6 characters.'));
      return;
    }
    setSubmitting(true);
    try {
      setActiveCacheUserId(null);
      await invalidateApiCache();
      await setStoredToken(null);
      await setCachedUser(null);
      await setCachedDriverProfile(null);
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/register', {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          phone: phone.trim(),
          email: regEmail.trim().toLowerCase(),
          password: regPassword,
          role: 'DRIVER',
          vehicleType,
          plateNumber: plateNumber.trim(),
          nationalId: nationalId.trim(),
          zoneId: selectedZoneId ?? undefined,
        },
      });
      setActiveCacheUserId(res.user.id);
      await setStoredToken(res.token);
      await setCachedUser(JSON.stringify(res.user));

      // Immediately attach optional KYC photos picked during registration
      const pendingUploads: Array<{
        docType: 'NATIONAL_ID' | 'PERSONAL_PHOTO' | 'DRIVER_LICENSE' | 'VEHICLE_REG';
        base64: string;
      }> = [];
      if (nationalIdDocBase64) pendingUploads.push({ docType: 'NATIONAL_ID', base64: nationalIdDocBase64 });
      if (personalPhotoDocBase64) pendingUploads.push({ docType: 'PERSONAL_PHOTO', base64: personalPhotoDocBase64 });
      if (licenseDocBase64) pendingUploads.push({ docType: 'DRIVER_LICENSE', base64: licenseDocBase64 });
      if (vehicleDocBase64) pendingUploads.push({ docType: 'VEHICLE_REG', base64: vehicleDocBase64 });
      const failedDocTypes: string[] = [];
      for (const item of pendingUploads) {
        try {
          const up = await apiRequest<{ fileUrl: string }>('/api/uploads', {
            method: 'POST',
            body: {
              filename: `${item.docType.toLowerCase()}-${Date.now()}.jpg`,
              dataBase64: item.base64,
              entityType: 'DRIVER',
            },
          });
          await apiRequest('/api/driver/documents', {
            method: 'POST',
            body: { docType: item.docType, fileUrl: up.fileUrl },
          });
        } catch {
          failedDocTypes.push(item.docType);
        }
      }
      if (failedDocTypes.length > 0) {
        await AsyncStorage.setItem('wesal_driver_pending_upload_warn', JSON.stringify(failedDocTypes)).catch(() => {});
      } else {
        await AsyncStorage.removeItem('wesal_driver_pending_upload_warn').catch(() => {});
      }

      onAuthenticated(res.user);
    } catch (err) {
      setActiveCacheUserId(null);
      await setStoredToken(null);
      await setCachedUser(null);
      await setCachedDriverProfile(null);
      setErrorMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgot = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    if (!recoveryInput.trim()) {
      setErrorMsg(t('أدخل بريدك الإلكتروني أو رقم الجوال.', 'Enter your registered email or phone.'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ messageAr?: string; messageEn?: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: recoveryInput.trim() },
      });
      setSuccessMsg(
        isAr
          ? res.messageAr || 'تم تسجيل طلب الاستعادة بنجاح، أو استخدم البصمة أدناه للتعيين الفوري.'
          : res.messageEn || 'Recovery request logged, or use device biometrics below.',
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBiometricSignIn = async () => {
    setErrorMsg('');
    setSubmitting(true);
    try {
      const user = await signInWithDeviceBiometrics();
      onAuthenticated(user);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBiometricReset = async () => {
    setErrorMsg('');
    if (bioNewPass.length < 6) {
      setErrorMsg(t('أدخل كلمة مرور جديدة من 6 أحرف على الأقل.', 'Enter a new password of at least 6 chars.'));
      return;
    }
    setSubmitting(true);
    try {
      const user = await resetPasswordWithDeviceBiometrics(bioNewPass);
      onAuthenticated(user);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: c.headerBg }]} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={c.headerBg} translucent={false} />
      <View style={[styles.topHeader, { flexDirection: isAr ? 'row' : 'row-reverse' }]}>
        <View style={styles.headerControls}>
          <Pressable onPress={onToggleLang} style={styles.langBtn}>
            <Text style={styles.langBtnText}>{isAr ? 'EN' : 'عربي'}</Text>
          </Pressable>
          <Pressable onPress={onToggleTheme} style={styles.langBtn}>
            <Text style={styles.langBtnText}>{themeMode === 'dark' ? '☀️' : '🌙'}</Text>
          </Pressable>
        </View>
        <View style={{ alignItems: isAr ? 'flex-end' : 'flex-start', flex: 1 }}>
          <Text style={[styles.brandTitle, { color: c.goldBright, textAlign: isAr ? 'right' : 'left' }]}>
            {t('وِصَال للمندوب | WESAL', 'WESAL DRIVER')}
          </Text>
          <Text style={[styles.brandSubtitle, { textAlign: isAr ? 'right' : 'left' }]}>
            {t('تطبيق المندوب والكابتن الميداني', 'Courier App · Live Dispatch & GPS')}
          </Text>
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={[styles.scroll, { backgroundColor: c.bg }]} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.responsiveShell}>
          <View style={[styles.heroCard, { borderColor: c.gold }]}>
            <Image source={UI_IMAGES.cockpit} style={styles.heroImg} />
            <View style={[styles.heroOverlay, { alignItems: isAr ? 'flex-end' : 'flex-start' }]}>
              <Text style={[styles.heroTag, { color: c.goldBright, textAlign: isAr ? 'right' : 'left' }]}>
                {t('بوابة الكابتن المعتمدة | وِصَال', 'WESAL · Verified Courier Fleet')}
              </Text>
              <Text style={[styles.heroHeading, { textAlign: isAr ? 'right' : 'left' }]}>
                {t('انضم إلى أسطول توصيل وِصَال', 'WESAL Courier Cockpit')}
              </Text>
              <Text style={[styles.heroSub, { textAlign: isAr ? 'right' : 'left' }]}>
                {t('رادار طلبات فوري، تتبع GPS بالخلفية، وأرباح محفظة شفافة بالريال اليمني.', 'Instant dispatch radar, background GPS telemetry & transparent earnings wallet.')}
              </Text>
            </View>
          </View>

          <View style={[styles.card, { backgroundColor: c.panel, borderColor: c.border }]}>
            <View style={[styles.modeSwitch, { backgroundColor: c.panelAlt, flexDirection: isAr ? 'row-reverse' : 'row' }]}>
              <Pressable
                onPress={() => {
                  setMode('login');
                  setErrorMsg('');
                  setSuccessMsg('');
                }}
                style={[styles.modeTab, mode === 'login' && { backgroundColor: c.gold }]}
              >
                <Text style={[styles.modeTabText, { color: mode === 'login' ? c.obsidian : c.muted }]}>{t('دخول المندوب', 'Driver Sign In')}</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setMode('register');
                  setErrorMsg('');
                  setSuccessMsg('');
                }}
                style={[styles.modeTab, mode === 'register' && { backgroundColor: c.gold }]}
              >
                <Text style={[styles.modeTabText, { color: mode === 'register' ? c.obsidian : c.muted }]}>{t('انضمام مندوب جديد', 'Join as Driver')}</Text>
              </Pressable>
            </View>

            {errorMsg ? (
              <View style={[styles.errorBox, { backgroundColor: c.dangerBg }]}>
                <Text style={[styles.errorText, { color: c.danger }]}>{errorMsg}</Text>
              </View>
            ) : null}

            {successMsg ? (
              <View style={[styles.successBox, { backgroundColor: c.successBg }]}>
                <Text style={[styles.successText, { color: c.success }]}>{successMsg}</Text>
              </View>
            ) : null}

            {mode === 'login' && (
              <View style={styles.formStack}>
                <Text style={[styles.label, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{t('البريد الإلكتروني أو رقم الجوال', 'Email or Mobile Number')}</Text>
                <TextInput
                  value={identifier}
                  onChangeText={setIdentifier}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder={t('أدخل البريد الإلكتروني أو رقم الجوال', 'driver@email.com / 77xxxxxxx')}
                  placeholderTextColor="#8E94A0"
                  style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left', writingDirection: isAr ? 'rtl' : 'ltr' }]}
                />

                <Text style={[styles.label, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{t('كلمة المرور', 'Password')}</Text>
                <View style={[styles.passwordWrap, { backgroundColor: c.inputBg, borderColor: c.borderStrong, flexDirection: isAr ? 'row-reverse' : 'row' }]}>
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry={!showPass}
                    placeholder="••••••••"
                    placeholderTextColor="#8E94A0"
                    style={[styles.passwordInput, { color: c.ink, textAlign: isAr ? 'right' : 'left', writingDirection: isAr ? 'rtl' : 'ltr' }]}
                  />
                  <Pressable onPress={() => setShowPass((v) => !v)} style={styles.eyeBtn}>
                    <Text style={[styles.eyeText, { color: c.goldTextOnBg }]}>{showPass ? t('إخفاء', 'Hide') : t('إظهار', 'Show')}</Text>
                  </Pressable>
                </View>

                <Pressable onPress={() => setRememberMe((v) => !v)} style={[styles.rememberRow, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
                  <View style={[styles.checkbox, { borderColor: c.gold }, rememberMe && { backgroundColor: c.gold }]}>
                    {rememberMe ? <Text style={[styles.checkMark, { color: c.obsidian }]}>✓</Text> : null}
                  </View>
                  <Text style={[styles.rememberText, { color: c.muted, textAlign: isAr ? 'right' : 'left' }]}>{t('حفظ تسجيل الدخول لمدة 30 يوماً', 'Keep me signed in for 30 days')}</Text>
                </Pressable>

                <Pressable onPress={handleLogin} disabled={submitting} style={[styles.primaryBtn, { backgroundColor: c.gold }, submitting && styles.disabledBtn]}>
                  {submitting ? <ActivityIndicator color={c.obsidian} /> : <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>{t('دخول كابتن التوصيل', 'Sign In as Driver')}</Text>}
                </Pressable>

                {bioAvail?.isEnrolled && bioAvail.enrolledCred ? (
                  <Pressable onPress={handleBiometricSignIn} disabled={submitting} style={[styles.bioBtn, { backgroundColor: c.obsidian, borderColor: c.gold }]}>
                    <Text style={[styles.bioBtnText, { color: c.goldBright }]}>
                      {t(`الدخول بالبصمة (${bioAvail.enrolledCred.email || ''})`, `Biometric Unlock (${bioAvail.enrolledCred.email || ''})`)}
                    </Text>
                  </Pressable>
                ) : null}

                <View style={[styles.linksRow, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
                  <Pressable onPress={() => { setMode('forgot'); setErrorMsg(''); }}>
                    <Text style={[styles.linkGold, { color: c.goldTextOnBg }]}>{t('نسيت كلمة المرور؟', 'Forgot password?')}</Text>
                  </Pressable>
                  <Pressable onPress={() => { setMode('register'); setErrorMsg(''); }}>
                    <Text style={[styles.linkLight, { color: c.ink }]}>{t('التقديم كمندوب جديد', 'Register Driver')}</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {mode === 'register' && (
              <View style={styles.formStack}>
                <Text style={[styles.label, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{t('الاسم الكامل للمندوب', 'Driver Full Name')}</Text>
                <TextInput
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder={t('الاسم الثلاثي', 'Full Name')}
                  placeholderTextColor="#8E94A0"
                  style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left', writingDirection: isAr ? 'rtl' : 'ltr' }]}
                />

                <Text style={[styles.label, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{t('رقم الجوال', 'Mobile Number')}</Text>
                <TextInput
                  value={phone}
                  onChangeText={setPhone}
                  keyboardType="phone-pad"
                  placeholder="+967 770 000 000"
                  placeholderTextColor="#8E94A0"
                  style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left' }]}
                />

                <Text style={[styles.label, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{t('البريد الإلكتروني', 'Email Address')}</Text>
                <TextInput
                  value={regEmail}
                  onChangeText={setRegEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="driver@example.com"
                  placeholderTextColor="#8E94A0"
                  style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left' }]}
                />

                <Text style={[styles.label, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{t('نوع المركبة', 'Vehicle Type')}</Text>
                <View style={[styles.chipRow, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
                  {(
                    [
                      { id: 'MOTORCYCLE', ar: 'دراجة نارية', en: 'Moto' },
                      { id: 'CAR', ar: 'سيارة', en: 'Car' },
                      { id: 'VAN', ar: 'فان', en: 'Van' },
                      { id: 'BICYCLE', ar: 'دراجة', en: 'Bike' },
                    ] as const
                  ).map((v) => (
                    <Pressable
                      key={v.id}
                      onPress={() => setVehicleType(v.id)}
                      style={[styles.chip, { backgroundColor: c.inputBg, borderColor: c.borderStrong }, vehicleType === v.id && { borderColor: c.gold, backgroundColor: c.obsidian }]}
                    >
                      <Text style={[styles.chipText, { color: vehicleType === v.id ? c.goldBright : c.muted }]}>
                        {isAr ? v.ar : v.en}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={[styles.label, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{t('رقم اللوحة', 'License Plate Number')}</Text>
                <TextInput
                  value={plateNumber}
                  onChangeText={setPlateNumber}
                  placeholder={t('مثال: أ ب ج 1234', 'e.g. YE-4821')}
                  placeholderTextColor="#8E94A0"
                  style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left', writingDirection: isAr ? 'rtl' : 'ltr' }]}
                />

                <Text style={[styles.label, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{t('رقم الهوية الوطنية', 'National ID')}</Text>
                <TextInput
                  value={nationalId}
                  onChangeText={setNationalId}
                  placeholder={t('رقم البطاقة الشخصية', 'National ID number')}
                  placeholderTextColor="#8E94A0"
                  style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left' }]}
                />

                {zones.length > 0 ? (
                  <>
                    <Text style={[styles.label, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{t('نطاق العمل المفضل', 'Preferred Delivery Zone')}</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, flexDirection: isAr ? 'row-reverse' : 'row' }}>
                      {zones.map((z) => (
                        <Pressable
                          key={z.id}
                          onPress={() => setSelectedZoneId(z.id)}
                          style={[styles.chip, { backgroundColor: c.inputBg, borderColor: c.borderStrong }, selectedZoneId === z.id && { borderColor: c.gold, backgroundColor: c.obsidian }]}
                        >
                          <Text style={[styles.chipText, { color: selectedZoneId === z.id ? c.goldBright : c.muted }]}>{z.city}</Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  </>
                ) : null}

                <Text style={[styles.label, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{t('كلمة المرور (6 أحرف فأكثر)', 'Password (min 6 chars)')}</Text>
                <TextInput
                  value={regPassword}
                  onChangeText={setRegPassword}
                  secureTextEntry
                  placeholder="••••••••"
                  placeholderTextColor="#8E94A0"
                  style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left' }]}
                />

                <Text style={[styles.label, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>
                  {t('إرفاق وثائق التوثيق (اختياري الآن أو بعد التسجيل)', 'Attach KYC Documents (Optional now or later)')}
                </Text>
                <View style={[styles.chipRow, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
                  <Pressable
                    onPress={async () => {
                      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
                      if (!perm.granted) return;
                      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.7 });
                      if (!picked.canceled && picked.assets?.[0]?.base64) {
                        setNationalIdDocBase64(picked.assets[0].base64);
                      }
                    }}
                    style={[
                      styles.chip,
                      { backgroundColor: c.inputBg, borderColor: nationalIdDocBase64 ? c.gold : c.borderStrong },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: nationalIdDocBase64 ? c.goldBright : c.muted }]}>
                      {nationalIdDocBase64 ? t('✓ صورة الهوية مرفقة', '✓ ID Attached') : t('إرفاق صورة الهوية', 'Attach National ID')}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={async () => {
                      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
                      if (!perm.granted) return;
                      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.7 });
                      if (!picked.canceled && picked.assets?.[0]?.base64) {
                        setLicenseDocBase64(picked.assets[0].base64);
                      }
                    }}
                    style={[
                      styles.chip,
                      { backgroundColor: c.inputBg, borderColor: licenseDocBase64 ? c.gold : c.borderStrong },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: licenseDocBase64 ? c.goldBright : c.muted }]}>
                      {licenseDocBase64 ? t('✓ رخصة القيادة مرفقة', '✓ License Attached') : t('إرفاق رخصة القيادة', 'Attach License')}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={async () => {
                      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
                      if (!perm.granted) return;
                      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.7 });
                      if (!picked.canceled && picked.assets?.[0]?.base64) {
                        setPersonalPhotoDocBase64(picked.assets[0].base64);
                      }
                    }}
                    style={[
                      styles.chip,
                      { backgroundColor: c.inputBg, borderColor: personalPhotoDocBase64 ? c.gold : c.borderStrong },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: personalPhotoDocBase64 ? c.goldBright : c.muted }]}>
                      {personalPhotoDocBase64 ? t('✓ الصورة الشخصية مرفقة', '✓ Portrait Attached') : t('الصورة الشخصية', 'Portrait Photo')}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={async () => {
                      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
                      if (!perm.granted) return;
                      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.7 });
                      if (!picked.canceled && picked.assets?.[0]?.base64) {
                        setVehicleDocBase64(picked.assets[0].base64);
                      }
                    }}
                    style={[
                      styles.chip,
                      { backgroundColor: c.inputBg, borderColor: vehicleDocBase64 ? c.gold : c.borderStrong },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: vehicleDocBase64 ? c.goldBright : c.muted }]}>
                      {vehicleDocBase64 ? t('✓ استمارة المركبة مرفقة', '✓ Vehicle Reg Attached') : t('استمارة المركبة', 'Vehicle Reg')}
                    </Text>
                  </Pressable>
                </View>

                <Pressable onPress={handleRegister} disabled={submitting} style={[styles.primaryBtn, { backgroundColor: c.gold }, submitting && styles.disabledBtn]}>
                  {submitting ? <ActivityIndicator color={c.obsidian} /> : <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>{t('إرسال طلب تسجيل المندوب', 'Submit Driver Registration')}</Text>}
                </Pressable>
              </View>
            )}

            {mode === 'forgot' && (
              <View style={styles.formStack}>
                <Text style={[styles.label, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{t('البريد الإلكتروني أو رقم الجوال', 'Registered Email or Phone')}</Text>
                <TextInput
                  value={recoveryInput}
                  onChangeText={setRecoveryInput}
                  autoCapitalize="none"
                  placeholder="driver@example.com / 77xxxxxxx"
                  placeholderTextColor="#8E94A0"
                  style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left' }]}
                />

                <Pressable onPress={handleForgot} disabled={submitting} style={[styles.primaryBtn, { backgroundColor: c.gold }]}>
                  <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>{t('إرسال طلب استعادة الحساب', 'Request Account Recovery')}</Text>
                </Pressable>

                {bioAvail?.isEnrolled && bioAvail.enrolledCred ? (
                  <View style={[styles.bioRecoveryCard, { backgroundColor: c.obsidian, borderColor: c.gold }]}>
                    <Text style={[styles.bioRecTitle, { color: c.goldBright, textAlign: isAr ? 'right' : 'left' }]}>{t('استعادة فورية ببصمة هذا الجهاز', 'Instant Biometric Password Reset')}</Text>
                    <TextInput
                      value={bioNewPass}
                      onChangeText={setBioNewPass}
                      secureTextEntry
                      placeholder={t('كلمة المرور الجديدة (6+ أحرف)', 'New password (6+ chars)')}
                      placeholderTextColor="#8E94A0"
                      style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left' }]}
                    />
                    <Pressable onPress={handleBiometricReset} style={[styles.bioBtn, { backgroundColor: c.panel, borderColor: c.gold }]}>
                      <Text style={[styles.bioBtnText, { color: c.goldBright }]}>{t('تأكيد بالبصمة وحفظ كلمة المرور الجديدة', 'Reset via Fingerprint / Face ID')}</Text>
                    </Pressable>
                  </View>
                ) : null}

                <Pressable onPress={() => { setMode('login'); setErrorMsg(''); }}>
                  <Text style={[styles.linkGold, { color: c.goldTextOnBg, textAlign: 'center', marginTop: 6 }]}>{t('العودة لتسجيل الدخول', 'Back to Sign In')}</Text>
                </Pressable>
              </View>
            )}
          </View>

          <View style={[styles.supportCard, { backgroundColor: c.panel, borderColor: c.border }]}>
            <Text style={[styles.supportHeading, { color: c.goldTextOnBg, textAlign: isAr ? 'right' : 'left' }]}>
              {t('فريق الدعم الفني لأسطول وِصَال', 'WESAL Fleet Support Team')}
            </Text>
            <Text style={[styles.supportText, { color: c.muted, textAlign: isAr ? 'right' : 'left' }]}>
              {isAr ? SUPPORT_ATTRIBUTION_AR : SUPPORT_ATTRIBUTION_EN}
            </Text>
            <Pressable onPress={() => Linking.openURL(SUPPORT_TEL).catch(() => {})} style={[styles.callBtn, { borderColor: c.gold }]}>
              <Text style={[styles.callBtnText, { color: c.ink }]}>📞 {t('اتصال مباشر بالدعم:', 'Call Support:')} {SUPPORT_PHONE}</Text>
            </Pressable>
          </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  topHeader: {
    backgroundColor: '#14171F',
    paddingHorizontal: 18,
    paddingTop: Platform.OS === 'android' ? 8 : 4,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#232836',
  },
  headerControls: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  langBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#1D222D',
    borderWidth: 1,
    borderColor: '#374151',
  },
  langBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
  brandTitle: { fontWeight: '800', fontSize: 16, letterSpacing: 0.4 },
  brandSubtitle: { color: '#A3A8B4', fontSize: 11, marginTop: 2 },
  scroll: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingHorizontal: 16, paddingVertical: 18, paddingBottom: 40, justifyContent: 'center' },
  responsiveShell: { width: '100%', maxWidth: 460, alignSelf: 'center', gap: 16 },
  heroCard: { borderRadius: 18, overflow: 'hidden', height: 158, backgroundColor: '#14171F', borderWidth: 1 },
  heroImg: { width: '100%', height: '100%', opacity: 0.48 },
  heroOverlay: { position: 'absolute', inset: 0, padding: 18, justifyContent: 'flex-end', backgroundColor: 'rgba(11,13,18,0.52)' },
  heroTag: { fontSize: 11, fontWeight: '800', marginBottom: 4 },
  heroHeading: { color: '#FFFFFF', fontSize: 20, fontWeight: '800' },
  heroSub: { color: '#E5E2DC', fontSize: 12, marginTop: 4 },
  card: { borderRadius: 18, padding: 16, borderWidth: 1, gap: 14 },
  modeSwitch: { flexDirection: 'row', borderRadius: 12, padding: 4, gap: 4 },
  modeTab: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  modeTabText: { fontWeight: '800', fontSize: 13 },
  formStack: { gap: 10 },
  label: { fontSize: 12, fontWeight: '700' },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
  },
  passwordWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12 },
  passwordInput: { flex: 1, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14 },
  eyeBtn: { paddingHorizontal: 12, paddingVertical: 10 },
  eyeText: { fontSize: 12, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  chipText: { fontSize: 12, fontWeight: '700' },
  rememberRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  checkbox: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  checkMark: { fontWeight: '800', fontSize: 12 },
  rememberText: { fontSize: 12, fontWeight: '600' },
  primaryBtn: { borderRadius: 12, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  disabledBtn: { opacity: 0.6 },
  primaryBtnText: { fontWeight: '800', fontSize: 14 },
  bioBtn: { borderRadius: 12, paddingVertical: 13, alignItems: 'center', borderWidth: 1 },
  bioBtnText: { fontWeight: '700', fontSize: 13 },
  linksRow: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 6 },
  linkGold: { fontWeight: '700', fontSize: 12 },
  linkLight: { fontWeight: '700', fontSize: 12 },
  errorBox: { borderRadius: 12, padding: 12, borderWidth: 1, borderColor: 'rgba(248,113,113,0.4)' },
  errorText: { fontSize: 12, fontWeight: '700', textAlign: 'center' },
  successBox: { borderRadius: 12, padding: 12, borderWidth: 1, borderColor: 'rgba(34,197,94,0.4)' },
  successText: { fontSize: 12, fontWeight: '700', textAlign: 'center' },
  bioRecoveryCard: { borderRadius: 12, padding: 12, borderWidth: 1, gap: 8 },
  bioRecTitle: { fontSize: 12, fontWeight: '800' },
  supportCard: { borderRadius: 14, padding: 14, borderWidth: 1, gap: 8 },
  supportHeading: { fontSize: 13, fontWeight: '800' },
  supportText: { fontSize: 12, lineHeight: 18 },
  callBtn: { borderRadius: 10, borderWidth: 1, paddingVertical: 9, paddingHorizontal: 12, alignItems: 'center' },
  callBtnText: { fontSize: 12, fontWeight: '700' },
});
