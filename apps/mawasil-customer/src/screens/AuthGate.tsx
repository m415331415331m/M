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
  onGuestBrowse?: () => void;
}

export function AuthGate({ lang, onToggleLang, onAuthenticated, onGuestBrowse }: AuthGateProps) {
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
  const [recoveryInput, setRecoveryInput] = useState('');
  const [bioNewPass, setBioNewPass] = useState('');

  const [bioAvail, setBioAvail] = useState<BiometricAvailability | null>(null);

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
          expectedPortal: 'CUSTOMER_APP',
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
    if (!fullName.trim() || !regEmail.trim() || !regPassword || !phone.trim()) {
      setErrorMsg(t('يرجى تعبئة جميع الحقول لإنشاء حساب العميل.', 'Please fill in your name, phone, email, and password.'));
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
          role: 'CUSTOMER',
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
      setErrorMsg(t('أدخل بريدك الإلكتروني أو رقم جوالك المسجل.', 'Enter your registered email or phone number.'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ messageAr?: string; messageEn?: string; hasBiometricDevice?: boolean }>(
        '/api/auth/forgot-password',
        { method: 'POST', body: { email: recoveryInput.trim() } },
      );
      setSuccessMsg(
        isAr
          ? res.messageAr || 'تم تسجيل طلب الاستعادة بنجاح، أو استخدم البصمة أدناه لتعيين كلمة مرور جديدة فوراً.'
          : res.messageEn || 'Recovery request logged, or use device biometrics below to set a new password right away.',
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
      setErrorMsg(t('أدخل كلمة مرور جديدة من 6 أحرف على الأقل.', 'Enter a new password of at least 6 characters.'));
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
          <Text style={styles.brandTitle}>MAWASIL CUSTOMER</Text>
          <Text style={styles.brandSubtitle}>{t('تطبيق العميل — طلبات التوصيل والتسوق', 'Customer App · Orders & Delivery')}</Text>
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.heroCard}>
            <Image source={UI_IMAGES.hero} style={styles.heroImg} />
            <View style={styles.heroOverlay}>
              <Text style={styles.heroTag}>{t('حساب العملاء الشخصي', 'Verified Customer Access')}</Text>
              <Text style={styles.heroHeading}>{t('أهلاً بك في مواصل للعملاء', 'Welcome to MAWASIL Customer')}</Text>
              <Text style={styles.heroSub}>
                {t('تصفح أرقى المطاعم والتموينات والصيدليات في اليمن مع تتبع مباشر للطلب.', 'Browse top Yemeni restaurants, groceries & pharmacies with live delivery tracking.')}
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
                <Text style={[styles.modeTabText, mode === 'login' && styles.modeTabTextActive]}>{t('تسجيل الدخول', 'Sign In')}</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setMode('register');
                  setErrorMsg('');
                  setSuccessMsg('');
                }}
                style={[styles.modeTab, mode === 'register' && styles.modeTabActive]}
              >
                <Text style={[styles.modeTabText, mode === 'register' && styles.modeTabTextActive]}>{t('حساب عميل جديد', 'New Account')}</Text>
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
                  placeholder={t('مثال: customer@email.com أو 77xxxxxxx', 'customer@email.com or 77xxxxxxx')}
                  placeholderTextColor="#9CA3AF"
                  style={styles.input}
                />

                <Text style={styles.label}>{t('كلمة المرور', 'Password')}</Text>
                <View style={styles.passwordWrap}>
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry={!showPass}
                    placeholder="••••••••"
                    placeholderTextColor="#9CA3AF"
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
                  {submitting ? <ActivityIndicator color={COLORS.obsidian} /> : <Text style={styles.primaryBtnText}>{t('دخول لحساب العميل', 'Sign In to Customer App')}</Text>}
                </Pressable>

                {bioAvail?.isEnrolled && bioAvail.enrolledCred ? (
                  <Pressable onPress={handleBiometricSignIn} disabled={submitting} style={styles.bioBtn}>
                    <Text style={styles.bioBtnText}>
                      {t(`الدخول السريع بالبصمة (${bioAvail.enrolledCred.email || ''})`, `Quick Biometric Unlock (${bioAvail.enrolledCred.email || ''})`)}
                    </Text>
                  </Pressable>
                ) : null}

                <View style={styles.linksRow}>
                  <Pressable onPress={() => { setMode('forgot'); setErrorMsg(''); }}>
                    <Text style={styles.linkGold}>{t('نسيت كلمة المرور؟', 'Forgot password?')}</Text>
                  </Pressable>
                  <Pressable onPress={() => { setMode('register'); setErrorMsg(''); }}>
                    <Text style={styles.linkDark}>{t('إنشاء حساب جديد', 'Create account')}</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {mode === 'register' && (
              <View style={styles.formStack}>
                <Text style={styles.label}>{t('الاسم الكامل', 'Full Name')}</Text>
                <TextInput
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder={t('الاسم الثلاثي', 'Full Name')}
                  placeholderTextColor="#9CA3AF"
                  style={styles.input}
                />

                <Text style={styles.label}>{t('رقم الجوال (اليمن)', 'Mobile Number')}</Text>
                <TextInput
                  value={phone}
                  onChangeText={setPhone}
                  keyboardType="phone-pad"
                  placeholder="+967 770 000 000"
                  placeholderTextColor="#9CA3AF"
                  style={styles.input}
                />

                <Text style={styles.label}>{t('البريد الإلكتروني', 'Email Address')}</Text>
                <TextInput
                  value={regEmail}
                  onChangeText={setRegEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="name@example.com"
                  placeholderTextColor="#9CA3AF"
                  style={styles.input}
                />

                <Text style={styles.label}>{t('كلمة المرور (6 أحرف فأكثر)', 'Password (min 6 chars)')}</Text>
                <TextInput
                  value={regPassword}
                  onChangeText={setRegPassword}
                  secureTextEntry
                  placeholder="••••••••"
                  placeholderTextColor="#9CA3AF"
                  style={styles.input}
                />

                <Pressable onPress={handleRegister} disabled={submitting} style={[styles.primaryBtn, submitting && styles.disabledBtn]}>
                  {submitting ? <ActivityIndicator color={COLORS.obsidian} /> : <Text style={styles.primaryBtnText}>{t('إنشاء حساب عميل والبدء الآن', 'Create Customer Account')}</Text>}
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
                  placeholder="name@example.com / 77xxxxxxx"
                  placeholderTextColor="#9CA3AF"
                  style={styles.input}
                />

                <Pressable onPress={handleForgot} disabled={submitting} style={styles.primaryBtn}>
                  <Text style={styles.primaryBtnText}>{t('إرسال طلب استعادة الحساب', 'Request Account Recovery')}</Text>
                </Pressable>

                {bioAvail?.isEnrolled && bioAvail.enrolledCred ? (
                  <View style={styles.bioRecoveryCard}>
                    <Text style={styles.bioRecTitle}>{t('استعادة فورية ببصمة هذا الهاتف', 'Instant Biometric Password Reset')}</Text>
                    <TextInput
                      value={bioNewPass}
                      onChangeText={setBioNewPass}
                      secureTextEntry
                      placeholder={t('كلمة المرور الجديدة (6+ أحرف)', 'New password (6+ chars)')}
                      placeholderTextColor="#9CA3AF"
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

          {onGuestBrowse ? (
            <Pressable onPress={onGuestBrowse} style={styles.guestBtn}>
              <Text style={styles.guestBtnText}>{t('تصفح المطاعم والمتاجر أولاً كزائر', 'Browse Stores & Restaurants as Guest')}</Text>
            </Pressable>
          ) : null}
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
    borderBottomColor: '#23262F',
  },
  langBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#191B20',
    borderWidth: 1,
    borderColor: '#374151',
  },
  langBtnText: { color: COLORS.white, fontWeight: '700', fontSize: 12 },
  brandTitle: { color: COLORS.goldBright, fontWeight: '800', fontSize: 16, letterSpacing: 0.4 },
  brandSubtitle: { color: '#A8A29E', fontSize: 11, marginTop: 2 },
  scroll: { flex: 1, backgroundColor: COLORS.surfaceLight },
  scrollContent: { padding: 16, paddingBottom: 36, gap: 16 },
  heroCard: { borderRadius: 18, overflow: 'hidden', height: 170, backgroundColor: COLORS.obsidian },
  heroImg: { width: '100%', height: '100%', opacity: 0.45 },
  heroOverlay: {
    position: 'absolute',
    inset: 0,
    padding: 18,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(13,14,17,0.45)',
  },
  heroTag: { color: COLORS.goldBright, fontSize: 11, fontWeight: '700', marginBottom: 4 },
  heroHeading: { color: COLORS.white, fontSize: 20, fontWeight: '800' },
  heroSub: { color: '#E7E5E4', fontSize: 12, marginTop: 4 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    gap: 14,
  },
  modeSwitch: { flexDirection: 'row', backgroundColor: '#F5F5F4', borderRadius: 12, padding: 4, gap: 4 },
  modeTab: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  modeTabActive: { backgroundColor: COLORS.obsidian },
  modeTabText: { color: COLORS.muted, fontWeight: '700', fontSize: 13 },
  modeTabTextActive: { color: COLORS.goldBright },
  formStack: { gap: 10 },
  label: { color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  input: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.borderMuted,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: COLORS.ink,
  },
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderMuted,
    borderRadius: 12,
    backgroundColor: COLORS.white,
  },
  passwordInput: { flex: 1, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, color: COLORS.ink },
  eyeBtn: { paddingHorizontal: 12, paddingVertical: 10 },
  eyeText: { color: COLORS.gold, fontSize: 12, fontWeight: '700' },
  rememberRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: COLORS.gold },
  checkMark: { color: COLORS.obsidian, fontWeight: '800', fontSize: 12 },
  rememberText: { color: COLORS.muted, fontSize: 12, fontWeight: '600' },
  primaryBtn: {
    backgroundColor: COLORS.gold,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  disabledBtn: { opacity: 0.6 },
  primaryBtnText: { color: COLORS.obsidian, fontWeight: '800', fontSize: 14 },
  bioBtn: {
    backgroundColor: COLORS.obsidian,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.gold,
  },
  bioBtnText: { color: COLORS.goldBright, fontWeight: '700', fontSize: 13 },
  linksRow: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 6 },
  linkGold: { color: COLORS.gold, fontWeight: '700', fontSize: 12 },
  linkDark: { color: COLORS.obsidian, fontWeight: '700', fontSize: 12 },
  errorBox: { backgroundColor: COLORS.dangerBg, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#FCA5A5' },
  errorText: { color: COLORS.danger, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  successBox: { backgroundColor: COLORS.successBg, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#86EFAC' },
  successText: { color: COLORS.success, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  bioRecoveryCard: { backgroundColor: '#FFFBEB', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#FCD34D', gap: 8 },
  bioRecTitle: { color: COLORS.ink, fontSize: 12, fontWeight: '800' },
  guestBtn: {
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderMuted,
    backgroundColor: COLORS.white,
  },
  guestBtnText: { color: COLORS.obsidian, fontWeight: '700', fontSize: 13 },
});
