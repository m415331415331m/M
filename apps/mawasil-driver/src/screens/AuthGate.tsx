import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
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
import { apiRequest, setCachedUser, setStoredToken } from '../api/client';
import {
  checkBiometricAvailability,
  resetPasswordWithDeviceBiometrics,
  signInWithDeviceBiometrics,
  type BiometricAvailability,
} from '../services/biometrics';
import { COLORS, UI_IMAGES } from '../theme';
import type { AuthUser, DeliveryZone } from '../types';

type AuthMode = 'login' | 'register' | 'forgot';

interface AuthGateProps {
  lang: 'ar' | 'en';
  onToggleLang: () => void;
  onAuthenticated: (user: AuthUser) => void;
  zones?: DeliveryZone[];
}

export function AuthGate({ lang, onToggleLang, onAuthenticated, zones = [] }: AuthGateProps) {
  const isAr = lang === 'ar';
  const t = (ar: string, en: string) => (isAr ? ar : en);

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
    setErrorMsg('');
    setSuccessMsg('');
    if (!identifier.trim() || !password) {
      setErrorMsg(t('يرجى إدخال البريد الإلكتروني أو رقم الجوال وكلمة المرور.', 'Please enter your email or phone and password.'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: {
          identifier: identifier.trim(),
          password,
          expectedPortal: 'DRIVER_APP',
          rememberMe,
        },
      });
      await setStoredToken(res.token);
      await setCachedUser(JSON.stringify(res.user));
      onAuthenticated(res.user);
    } catch (err) {
      setErrorMsg((err as Error).message);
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
      await setStoredToken(res.token);
      await setCachedUser(JSON.stringify(res.user));
      onAuthenticated(res.user);
    } catch (err) {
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
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.obsidian} />
      <View style={styles.topHeader}>
        <Pressable onPress={onToggleLang} style={styles.langBtn}>
          <Text style={styles.langBtnText}>{isAr ? 'EN' : 'عربي'}</Text>
        </Pressable>
        <View style={{ alignItems: isAr ? 'flex-end' : 'flex-start' }}>
          <Text style={styles.brandTitle}>MAWASIL DRIVER</Text>
          <Text style={styles.brandSubtitle}>{t('تطبيق المندوب والكابتن الميداني', 'Courier App · Live Dispatch & GPS')}</Text>
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.heroCard}>
            <Image source={UI_IMAGES.cockpit} style={styles.heroImg} />
            <View style={styles.heroOverlay}>
              <Text style={styles.heroTag}>{t('بوابة الكابتن المعتمدة', 'Verified Courier Fleet')}</Text>
              <Text style={styles.heroHeading}>{t('انضم إلى أسطول توصيل مواصل', 'MAWASIL Courier Cockpit')}</Text>
              <Text style={styles.heroSub}>
                {t('رادار طلبات فوري، تتبع GPS بالخلفية، وأرباح محفظة شفافة بالريال اليمني.', 'Instant dispatch radar, background GPS telemetry & transparent earnings wallet.')}
              </Text>
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.modeSwitch}>
              <Pressable
                onPress={() => {
                  setMode('login');
                  setErrorMsg('');
                  setSuccessMsg('');
                }}
                style={[styles.modeTab, mode === 'login' && styles.modeTabActive]}
              >
                <Text style={[styles.modeTabText, mode === 'login' && styles.modeTabTextActive]}>{t('دخول المندوب', 'Driver Sign In')}</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setMode('register');
                  setErrorMsg('');
                  setSuccessMsg('');
                }}
                style={[styles.modeTab, mode === 'register' && styles.modeTabActive]}
              >
                <Text style={[styles.modeTabText, mode === 'register' && styles.modeTabTextActive]}>{t('انضمام مندوب جديد', 'Join as Driver')}</Text>
              </Pressable>
            </View>

            {errorMsg ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            {successMsg ? (
              <View style={styles.successBox}>
                <Text style={styles.successText}>{successMsg}</Text>
              </View>
            ) : null}

            {mode === 'login' && (
              <View style={styles.formStack}>
                <Text style={styles.label}>{t('البريد الإلكتروني أو رقم الجوال', 'Email or Mobile Number')}</Text>
                <TextInput
                  value={identifier}
                  onChangeText={setIdentifier}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="driver@email.com / 77xxxxxxx"
                  placeholderTextColor="#78716C"
                  style={styles.input}
                />

                <Text style={styles.label}>{t('كلمة المرور', 'Password')}</Text>
                <View style={styles.passwordWrap}>
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry={!showPass}
                    placeholder="••••••••"
                    placeholderTextColor="#78716C"
                    style={styles.passwordInput}
                  />
                  <Pressable onPress={() => setShowPass((v) => !v)} style={styles.eyeBtn}>
                    <Text style={styles.eyeText}>{showPass ? t('إخفاء', 'Hide') : t('إظهار', 'Show')}</Text>
                  </Pressable>
                </View>

                <Pressable onPress={() => setRememberMe((v) => !v)} style={styles.rememberRow}>
                  <View style={[styles.checkbox, rememberMe && styles.checkboxOn]}>
                    {rememberMe ? <Text style={styles.checkMark}>✓</Text> : null}
                  </View>
                  <Text style={styles.rememberText}>{t('حفظ تسجيل الدخول لمدة 30 يوماً', 'Keep me signed in for 30 days')}</Text>
                </Pressable>

                <Pressable onPress={handleLogin} disabled={submitting} style={[styles.primaryBtn, submitting && styles.disabledBtn]}>
                  {submitting ? <ActivityIndicator color={COLORS.obsidian} /> : <Text style={styles.primaryBtnText}>{t('دخول كابتن التوصيل', 'Sign In as Driver')}</Text>}
                </Pressable>

                {bioAvail?.isEnrolled && bioAvail.enrolledCred ? (
                  <Pressable onPress={handleBiometricSignIn} disabled={submitting} style={styles.bioBtn}>
                    <Text style={styles.bioBtnText}>
                      {t(`الدخول بالبصمة (${bioAvail.enrolledCred.email || ''})`, `Biometric Unlock (${bioAvail.enrolledCred.email || ''})`)}
                    </Text>
                  </Pressable>
                ) : null}

                <View style={styles.linksRow}>
                  <Pressable onPress={() => { setMode('forgot'); setErrorMsg(''); }}>
                    <Text style={styles.linkGold}>{t('نسيت كلمة المرور؟', 'Forgot password?')}</Text>
                  </Pressable>
                  <Pressable onPress={() => { setMode('register'); setErrorMsg(''); }}>
                    <Text style={styles.linkLight}>{t('التقديم كمندوب جديد', 'Register Driver')}</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {mode === 'register' && (
              <View style={styles.formStack}>
                <Text style={styles.label}>{t('الاسم الكامل للمندوب', 'Driver Full Name')}</Text>
                <TextInput
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder={t('الاسم الثلاثي', 'Full Name')}
                  placeholderTextColor="#78716C"
                  style={styles.input}
                />

                <Text style={styles.label}>{t('رقم الجوال', 'Mobile Number')}</Text>
                <TextInput
                  value={phone}
                  onChangeText={setPhone}
                  keyboardType="phone-pad"
                  placeholder="+967 770 000 000"
                  placeholderTextColor="#78716C"
                  style={styles.input}
                />

                <Text style={styles.label}>{t('البريد الإلكتروني', 'Email Address')}</Text>
                <TextInput
                  value={regEmail}
                  onChangeText={setRegEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="driver@example.com"
                  placeholderTextColor="#78716C"
                  style={styles.input}
                />

                <Text style={styles.label}>{t('نوع المركبة', 'Vehicle Type')}</Text>
                <View style={styles.chipRow}>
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
                      style={[styles.chip, vehicleType === v.id && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, vehicleType === v.id && styles.chipTextActive]}>
                        {isAr ? v.ar : v.en}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={styles.label}>{t('رقم اللوحة', 'License Plate Number')}</Text>
                <TextInput
                  value={plateNumber}
                  onChangeText={setPlateNumber}
                  placeholder={t('مثال: أ ب ج 1234', 'e.g. YE-4821')}
                  placeholderTextColor="#78716C"
                  style={styles.input}
                />

                <Text style={styles.label}>{t('رقم الهوية الوطنية', 'National ID')}</Text>
                <TextInput
                  value={nationalId}
                  onChangeText={setNationalId}
                  placeholder={t('رقم البطاقة الشخصية', 'National ID number')}
                  placeholderTextColor="#78716C"
                  style={styles.input}
                />

                {zones.length > 0 ? (
                  <>
                    <Text style={styles.label}>{t('نطاق العمل المفضل', 'Preferred Delivery Zone')}</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                      {zones.map((z) => (
                        <Pressable
                          key={z.id}
                          onPress={() => setSelectedZoneId(z.id)}
                          style={[styles.chip, selectedZoneId === z.id && styles.chipActive]}
                        >
                          <Text style={[styles.chipText, selectedZoneId === z.id && styles.chipTextActive]}>{z.city}</Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  </>
                ) : null}

                <Text style={styles.label}>{t('كلمة المرور (6 أحرف فأكثر)', 'Password (min 6 chars)')}</Text>
                <TextInput
                  value={regPassword}
                  onChangeText={setRegPassword}
                  secureTextEntry
                  placeholder="••••••••"
                  placeholderTextColor="#78716C"
                  style={styles.input}
                />

                <Pressable onPress={handleRegister} disabled={submitting} style={[styles.primaryBtn, submitting && styles.disabledBtn]}>
                  {submitting ? <ActivityIndicator color={COLORS.obsidian} /> : <Text style={styles.primaryBtnText}>{t('إرسال طلب تسجيل المندوب', 'Submit Driver Registration')}</Text>}
                </Pressable>
              </View>
            )}

            {mode === 'forgot' && (
              <View style={styles.formStack}>
                <Text style={styles.label}>{t('البريد الإلكتروني أو رقم الجوال', 'Registered Email or Phone')}</Text>
                <TextInput
                  value={recoveryInput}
                  onChangeText={setRecoveryInput}
                  autoCapitalize="none"
                  placeholder="driver@example.com / 77xxxxxxx"
                  placeholderTextColor="#78716C"
                  style={styles.input}
                />

                <Pressable onPress={handleForgot} disabled={submitting} style={styles.primaryBtn}>
                  <Text style={styles.primaryBtnText}>{t('إرسال طلب استعادة الحساب', 'Request Account Recovery')}</Text>
                </Pressable>

                {bioAvail?.isEnrolled && bioAvail.enrolledCred ? (
                  <View style={styles.bioRecoveryCard}>
                    <Text style={styles.bioRecTitle}>{t('استعادة فورية ببصمة هذا الجهاز', 'Instant Biometric Password Reset')}</Text>
                    <TextInput
                      value={bioNewPass}
                      onChangeText={setBioNewPass}
                      secureTextEntry
                      placeholder={t('كلمة المرور الجديدة (6+ أحرف)', 'New password (6+ chars)')}
                      placeholderTextColor="#78716C"
                      style={styles.input}
                    />
                    <Pressable onPress={handleBiometricReset} style={styles.bioBtn}>
                      <Text style={styles.bioBtnText}>{t('تأكيد بالبصمة وحفظ كلمة المرور الجديدة', 'Reset via Fingerprint / Face ID')}</Text>
                    </Pressable>
                  </View>
                ) : null}

                <Pressable onPress={() => { setMode('login'); setErrorMsg(''); }}>
                  <Text style={[styles.linkGold, { textAlign: 'center', marginTop: 6 }]}>{t('العودة لتسجيل الدخول', 'Back to Sign In')}</Text>
                </Pressable>
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.obsidian },
  topHeader: {
    backgroundColor: COLORS.obsidian,
    paddingHorizontal: 18,
    paddingTop: Platform.OS === 'android' ? 8 : 4,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderDark,
  },
  langBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.panel,
    borderWidth: 1,
    borderColor: COLORS.borderDark,
  },
  langBtnText: { color: COLORS.ink, fontWeight: '700', fontSize: 12 },
  brandTitle: { color: COLORS.goldBright, fontWeight: '800', fontSize: 16, letterSpacing: 0.4 },
  brandSubtitle: { color: COLORS.muted, fontSize: 11, marginTop: 2 },
  scroll: { flex: 1, backgroundColor: COLORS.charcoal },
  scrollContent: { padding: 16, paddingBottom: 36, gap: 16 },
  heroCard: { borderRadius: 18, overflow: 'hidden', height: 165, backgroundColor: COLORS.obsidian, borderWidth: 1, borderColor: COLORS.borderDark },
  heroImg: { width: '100%', height: '100%', opacity: 0.45 },
  heroOverlay: { position: 'absolute', inset: 0, padding: 18, justifyContent: 'flex-end', backgroundColor: 'rgba(13,14,17,0.48)' },
  heroTag: { color: COLORS.goldBright, fontSize: 11, fontWeight: '800', marginBottom: 4 },
  heroHeading: { color: COLORS.ink, fontSize: 20, fontWeight: '800' },
  heroSub: { color: '#D6D3D1', fontSize: 12, marginTop: 4 },
  card: { backgroundColor: COLORS.panel, borderRadius: 18, padding: 16, borderWidth: 1, borderColor: COLORS.borderDark, gap: 14 },
  modeSwitch: { flexDirection: 'row', backgroundColor: COLORS.obsidian, borderRadius: 12, padding: 4, gap: 4 },
  modeTab: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  modeTabActive: { backgroundColor: COLORS.gold },
  modeTabText: { color: COLORS.muted, fontWeight: '700', fontSize: 13 },
  modeTabTextActive: { color: COLORS.obsidian, fontWeight: '800' },
  formStack: { gap: 10 },
  label: { color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  input: {
    backgroundColor: COLORS.obsidian,
    borderWidth: 1,
    borderColor: COLORS.borderDark,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: COLORS.ink,
  },
  passwordWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: COLORS.borderDark, borderRadius: 12, backgroundColor: COLORS.obsidian },
  passwordInput: { flex: 1, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, color: COLORS.ink },
  eyeBtn: { paddingHorizontal: 12, paddingVertical: 10 },
  eyeText: { color: COLORS.goldBright, fontSize: 12, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: COLORS.obsidian, borderWidth: 1, borderColor: COLORS.borderDark },
  chipActive: { borderColor: COLORS.gold, backgroundColor: 'rgba(197,155,39,0.2)' },
  chipText: { color: COLORS.muted, fontSize: 12, fontWeight: '700' },
  chipTextActive: { color: COLORS.goldBright },
  rememberRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  checkbox: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: COLORS.gold, alignItems: 'center', justifyContent: 'center' },
  checkboxOn: { backgroundColor: COLORS.gold },
  checkMark: { color: COLORS.obsidian, fontWeight: '800', fontSize: 12 },
  rememberText: { color: COLORS.muted, fontSize: 12, fontWeight: '600' },
  primaryBtn: { backgroundColor: COLORS.gold, borderRadius: 12, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  disabledBtn: { opacity: 0.6 },
  primaryBtnText: { color: COLORS.obsidian, fontWeight: '800', fontSize: 14 },
  bioBtn: { backgroundColor: COLORS.obsidian, borderRadius: 12, paddingVertical: 13, alignItems: 'center', borderWidth: 1, borderColor: COLORS.gold },
  bioBtnText: { color: COLORS.goldBright, fontWeight: '700', fontSize: 13 },
  linksRow: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 6 },
  linkGold: { color: COLORS.goldBright, fontWeight: '700', fontSize: 12 },
  linkLight: { color: COLORS.ink, fontWeight: '700', fontSize: 12 },
  errorBox: { backgroundColor: COLORS.dangerBg, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: 'rgba(248,113,113,0.4)' },
  errorText: { color: COLORS.danger, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  successBox: { backgroundColor: COLORS.successBg, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: 'rgba(34,197,94,0.4)' },
  successText: { color: COLORS.success, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  bioRecoveryCard: { backgroundColor: COLORS.obsidian, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: COLORS.gold, gap: 8 },
  bioRecTitle: { color: COLORS.goldBright, fontSize: 12, fontWeight: '800' },
});
