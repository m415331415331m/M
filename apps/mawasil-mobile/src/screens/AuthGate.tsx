import React, { useEffect, useState } from 'react';
import { ImageBackground, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  Bike,
  Car,
  Check,
  Eye,
  EyeOff,
  FileText,
  Fingerprint,
  KeyRound,
  ShieldCheck,
  ShoppingBag,
  Truck,
  UserPlus,
  X,
} from 'lucide-react-native';
import { mobileApi, setMobileToken } from '../api/client';
import {
  getBiometricCapabilities,
  getRememberMePreference,
  getStoredBiometricConfig,
  resetPasswordWithBiometrics,
  setRememberMePreference,
  signInWithBiometrics,
  type BiometricCapabilities,
  type StoredBiometricConfig,
} from '../services/biometrics';
import { PALETTE, UI_IMAGES } from '../theme';
import { DeliveryZone, Lang, SiteConfig } from '../types';

interface AuthGateProps {
  lang: Lang;
  siteConfig: SiteConfig | null;
  zones?: DeliveryZone[];
  onAuthenticated: (justSignedIn?: boolean) => Promise<void>;
  onMessage: (msg: string) => void;
}

export function AuthGate({ lang, siteConfig, zones = [], onAuthenticated, onMessage }: AuthGateProps) {
  const isAr = lang === 'ar';
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const textAlign = isAr ? 'right' : 'left';
  const rowDir = isAr ? 'row-reverse' : 'row';

  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [regRole, setRegRole] = useState<'CUSTOMER' | 'DRIVER'>('CUSTOMER');
  const [submitting, setSubmitting] = useState(false);
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [termsModalVisible, setTermsModalVisible] = useState(false);
  const [localError, setLocalError] = useState('');
  const [forgotNotice, setForgotNotice] = useState('');

  const [storedBio, setStoredBio] = useState<StoredBiometricConfig | null>(null);
  const [bioCaps, setBioCaps] = useState<BiometricCapabilities | null>(null);

  const [form, setForm] = useState({
    identifier: '',
    password: '',
    confirmPassword: '',
    fullName: '',
    phone: '',
    vehicleType: 'MOTORCYCLE',
    plateNumber: '',
    nationalId: '',
    zoneId: zones[0]?.id ?? (null as number | null),
    city: zones[0]?.city ?? siteConfig?.deliveryDefaults.defaultCity ?? 'صنعاء',
  });
  const [resetForm, setResetForm] = useState({ token: '', newPassword: '' });

  useEffect(() => {
    Promise.all([getRememberMePreference(), getStoredBiometricConfig(), getBiometricCapabilities()])
      .then(([rem, bioCfg, caps]) => {
        setRememberMe(rem);
        setStoredBio(bioCfg);
        setBioCaps(caps);
        if (bioCfg?.email && !form.identifier) {
          setForm((prev) => (prev.identifier ? prev : { ...prev, identifier: bioCfg.email }));
        }
      })
      .catch(() => {});
  }, []);

  const handleBiometricLogin = async () => {
    if (biometricBusy || submitting) return;
    setLocalError('');
    setBiometricBusy(true);
    try {
      await signInWithBiometrics(lang);
      await onAuthenticated(false);
      onMessage(t('تم تسجيل الدخول بالبصمة بنجاح', 'Signed in with Biometrics'));
    } catch (err) {
      const msg = (err as Error).message;
      setLocalError(msg);
      onMessage(msg);
    } finally {
      setBiometricBusy(false);
    }
  };

  const handleBiometricReset = async () => {
    if (biometricBusy || submitting) return;
    setLocalError('');
    if (resetForm.newPassword.length < 6) {
      const msg = t('أدخل كلمة مرور جديدة من 6 أحرف على الأقل', 'Enter a new password (min 6 characters)');
      setLocalError(msg);
      onMessage(msg);
      return;
    }
    setBiometricBusy(true);
    try {
      const res = await resetPasswordWithBiometrics(resetForm.newPassword, lang);
      await onAuthenticated(false);
      onMessage(isAr ? res.messageAr || 'تم تحديث كلمة المرور والدخول بالبصمة' : res.messageEn || 'Password reset via biometrics');
    } catch (err) {
      const msg = (err as Error).message;
      setLocalError(msg);
      onMessage(msg);
    } finally {
      setBiometricBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (submitting || biometricBusy) return;
    setLocalError('');
    setForgotNotice('');

    const cleanIdentifier = form.identifier.trim();
    const digitsOnly = cleanIdentifier.replace(/[\s+()-]/g, '');

    if (authMode === 'login') {
      const validEmail = cleanIdentifier.includes('@');
      const validPhone = digitsOnly.length >= 7 && /^\d+$/.test(digitsOnly);
      if (!validEmail && !validPhone) {
        const msg = t('يرجى إدخال بريد إلكتروني صحيح أو رقم جوال لا يقل عن 7 أرقام', 'Please enter a valid email or phone number');
        setLocalError(msg);
        onMessage(msg);
        return;
      }
    } else {
      if (!cleanIdentifier || !cleanIdentifier.includes('@')) {
        const msg = t('يرجى إدخال بريد إلكتروني صحيح', 'Please enter a valid email address');
        setLocalError(msg);
        onMessage(msg);
        return;
      }
    }

    if (authMode !== 'forgot' && form.password.length < 6) {
      const msg = t('كلمة المرور يجب أن لا تقل عن 6 أحرف', 'Password must be at least 6 characters');
      setLocalError(msg);
      onMessage(msg);
      return;
    }

    if (authMode === 'register') {
      if (!form.fullName.trim() || !form.phone.trim()) {
        const msg = t('يرجى إدخال الاسم الكامل ورقم الجوال', 'Full name and phone number are required');
        setLocalError(msg);
        onMessage(msg);
        return;
      }
      if (form.password !== form.confirmPassword) {
        const msg = t('كلمة المرور وتأكيدها غير متطابقتين', 'Password and confirm password do not match');
        setLocalError(msg);
        onMessage(msg);
        return;
      }
      if (!acceptedTerms) {
        const msg = t('يجب الموافقة على الشروط والأحكام وسياسة الخصوصية للمتابعة', 'Please accept Terms & Privacy Policy to register');
        setLocalError(msg);
        onMessage(msg);
        return;
      }
      if (regRole === 'DRIVER' && (!form.plateNumber.trim() || !form.nationalId.trim())) {
        const msg = t('بيانات المركبة ورقم الهوية مطلوبة لتسجيل المندوب', 'Plate number and National ID are required for driver registration');
        setLocalError(msg);
        onMessage(msg);
        return;
      }
    }

    setSubmitting(true);
    try {
      if (authMode === 'login') {
        const res = await mobileApi<{ token: string }>('/api/auth/login', {
          method: 'POST',
          body: {
            email: cleanIdentifier,
            identifier: cleanIdentifier,
            password: form.password,
            expectedPortal: 'MOBILE',
            rememberMe,
          },
        });
        await setRememberMePreference(rememberMe);
        await setMobileToken(res.token, rememberMe);
        await onAuthenticated(true);
        onMessage(t('تم تسجيل الدخول بنجاح', 'Signed in successfully'));
      } else if (authMode === 'register') {
        const chosenZone = zones.find((z) => z.id === form.zoneId) ?? zones[0];
        const res = await mobileApi<{ token: string }>('/api/auth/register', {
          method: 'POST',
          body: {
            email: cleanIdentifier,
            password: form.password,
            fullName: form.fullName.trim(),
            phone: form.phone.trim(),
            role: regRole,
            preferredLang: lang,
            rememberMe,
            ...(regRole === 'DRIVER'
              ? {
                  vehicleType: form.vehicleType,
                  plateNumber: form.plateNumber.trim(),
                  nationalId: form.nationalId.trim(),
                  zoneId: chosenZone?.id ?? undefined,
                  city: chosenZone?.city || form.city,
                }
              : {}),
          },
        });
        await setRememberMePreference(rememberMe);
        await setMobileToken(res.token, rememberMe);
        await onAuthenticated(true);
        onMessage(
          regRole === 'DRIVER'
            ? t('تم إنشاء حساب المندوب — يرجى استكمال توثيق الهوية', 'Driver account created — proceed to KYC verification')
            : t('تم إنشاء حساب العميل وتسجيل الدخول بنجاح', 'Customer account created & signed in'),
        );
      } else {
        const res = await mobileApi<{ messageAr?: string; messageEn?: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: { email: cleanIdentifier },
        });
        const info = isAr ? res.messageAr || 'تم إرسال طلب استعادة كلمة المرور' : res.messageEn || 'Reset request sent';
        setForgotNotice(info);
        onMessage(info);
      }
    } catch (err) {
      const msg = (err as Error).message;
      setLocalError(msg);
      onMessage(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.wrapper}>
      {/* Editorial Hero Header */}
      <ImageBackground
        source={regRole === 'DRIVER' && authMode === 'register' ? UI_IMAGES.courierCockpit : UI_IMAGES.customerHero}
        resizeMode="cover"
        style={[styles.heroBanner, { overflow: 'hidden', borderTopLeftRadius: 20, borderTopRightRadius: 20 }]}
        imageStyle={{ borderTopLeftRadius: 20, borderTopRightRadius: 20 }}
      >
        <View style={styles.heroScrim}>
          <View style={[styles.heroBadgeRow, { flexDirection: rowDir }]}>
            <ShieldCheck color={PALETTE.gold} size={15} />
            <Text style={styles.heroBadgeText}>{t('بوابة الحسابات الموحدة', 'Unified Access Portal')}</Text>
          </View>
          <Text style={[styles.heroTitle, { textAlign }]}>
            {authMode === 'login'
              ? t('أهلاً بك في مواصل جولد', 'Welcome to MAWASIL GOLD')
              : authMode === 'register'
                ? t('انضم إلى منظومة مواصل', 'Join the MAWASIL Ecosystem')
                : t('استعادة الوصول لحسابك', 'Recover Account Access')}
          </Text>
          <Text style={[styles.heroSubtitle, { textAlign }]}>
            {t(
              'سجل دخولك بحساب العميل أو المندوب للوصول السريع إلى خدمات مواصل جولد.',
              'Sign in with your Customer or Courier account for instant MAWASIL GOLD access.',
            )}
          </Text>
        </View>
      </ImageBackground>

      {/* Segmented Switcher */}
      <View style={styles.body}>
        {authMode !== 'forgot' && (
          <View style={[styles.segmentBar, { flexDirection: rowDir }]}>
            <Pressable
              onPress={() => {
                setAuthMode('login');
                setLocalError('');
              }}
              style={[styles.segmentBtn, authMode === 'login' && styles.segmentBtnActive]}
            >
              <Text style={[styles.segmentText, authMode === 'login' && styles.segmentTextActive]}>
                {t('تسجيل الدخول', 'Sign In')}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setAuthMode('register');
                setLocalError('');
              }}
              style={[styles.segmentBtn, authMode === 'register' && styles.segmentBtnActive]}
            >
              <Text style={[styles.segmentText, authMode === 'register' && styles.segmentTextActive]}>
                {t('حساب جديد', 'Create Account')}
              </Text>
            </Pressable>
          </View>
        )}

        {/* Quick Biometric Sign-In Button if previously enrolled on this phone */}
        {authMode === 'login' && storedBio && (
          <Pressable
            disabled={biometricBusy || submitting}
            onPress={handleBiometricLogin}
            style={[styles.biometricHeroBtn, biometricBusy && { opacity: 0.7 }, { flexDirection: rowDir }]}
          >
            <View style={styles.biometricIconCircle}>
              <Fingerprint color={PALETTE.obsidian} size={22} />
            </View>
            <View style={{ flex: 1, alignItems: isAr ? 'flex-end' : 'flex-start' }}>
              <Text style={styles.biometricBtnTitle}>
                {biometricBusy
                  ? t('جاري التحقق من البصمة...', 'Verifying Biometrics...')
                  : t('الدخول السريع بالبصمة', 'Quick Biometric Sign-In')}
              </Text>
              <Text style={styles.biometricBtnSub} numberOfLines={1}>
                {storedBio.fullName} · {storedBio.email}
              </Text>
            </View>
          </Pressable>
        )}

        {!!localError && (
          <View style={styles.errorBox}>
            <Text style={[styles.errorText, { textAlign }]}>{localError}</Text>
          </View>
        )}

        {!!forgotNotice && authMode === 'forgot' && (
          <View style={styles.infoBox}>
            <Text style={[styles.infoText, { textAlign }]}>{forgotNotice}</Text>
          </View>
        )}

        {authMode === 'register' && (
          <>
            <Text style={[styles.fieldLabel, { textAlign }]}>{t('اختر نوع الحساب', 'Select Account Type')}</Text>
            <View style={[styles.roleGrid, { flexDirection: rowDir }]}>
              <Pressable
                onPress={() => setRegRole('CUSTOMER')}
                style={[styles.roleCard, regRole === 'CUSTOMER' && styles.roleCardActive]}
              >
                <ShoppingBag color={regRole === 'CUSTOMER' ? PALETTE.gold : PALETTE.inkMuted} size={20} />
                <Text style={[styles.roleTitle, regRole === 'CUSTOMER' && styles.roleTitleActive]}>
                  {t('عميل للتسوق', 'Customer')}
                </Text>
                <Text style={styles.roleDesc}>{t('اطلب من المطاعم والمتاجر', 'Order food & retail')}</Text>
              </Pressable>

              <Pressable
                onPress={() => setRegRole('DRIVER')}
                style={[styles.roleCard, regRole === 'DRIVER' && styles.roleCardActive]}
              >
                <Bike color={regRole === 'DRIVER' ? PALETTE.gold : PALETTE.inkMuted} size={20} />
                <Text style={[styles.roleTitle, regRole === 'DRIVER' && styles.roleTitleActive]}>
                  {t('مندوب توصيل', 'Courier')}
                </Text>
                <Text style={styles.roleDesc}>{t('وصل الطلبات واكسب الدخل', 'Deliver & earn live')}</Text>
              </Pressable>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { textAlign }]}>{t('الاسم الكامل', 'Full Name')}</Text>
              <TextInput
                value={form.fullName}
                onChangeText={(v) => setForm({ ...form, fullName: v })}
                placeholder={t('أدخل اسمك الثلاثي', 'Enter your full name')}
                placeholderTextColor="#9CA3AF"
                style={[styles.input, { textAlign }]}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { textAlign }]}>
                {t('رقم الجوال', 'Mobile Number')} ({siteConfig?.deliveryDefaults.phonePrefix || '+967'})
              </Text>
              <TextInput
                value={form.phone}
                onChangeText={(v) => setForm({ ...form, phone: v })}
                placeholder={`${siteConfig?.deliveryDefaults.phonePrefix || '+967'} 77xxxxxxx`}
                placeholderTextColor="#9CA3AF"
                keyboardType="phone-pad"
                style={[styles.input, { textAlign }]}
              />
            </View>

            {regRole === 'DRIVER' && (
              <View style={styles.driverSection}>
                <Text style={[styles.fieldLabel, { textAlign }]}>{t('نوع المركبة الميدانية', 'Delivery Vehicle Type')}</Text>
                <View style={[styles.vehicleRow, { flexDirection: rowDir }]}>
                  {[
                    { id: 'MOTORCYCLE', ar: 'دراجة', en: 'Moto', Icon: Bike },
                    { id: 'CAR', ar: 'سيارة', en: 'Car', Icon: Car },
                    { id: 'VAN', ar: 'فان', en: 'Van', Icon: Truck },
                  ].map((vh) => {
                    const active = form.vehicleType === vh.id;
                    const IconComp = vh.Icon;
                    return (
                      <Pressable
                        key={vh.id}
                        onPress={() => setForm({ ...form, vehicleType: vh.id })}
                        style={[styles.vehicleBtn, active && styles.vehicleBtnActive]}
                      >
                        <IconComp color={active ? PALETTE.gold : PALETTE.inkMuted} size={17} />
                        <Text style={[styles.vehicleText, active && styles.vehicleTextActive]}>
                          {isAr ? vh.ar : vh.en}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={[styles.twoCol, { flexDirection: rowDir }]}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.fieldLabel, { textAlign }]}>{t('رقم اللوحة', 'Plate No.')}</Text>
                    <TextInput
                      value={form.plateNumber}
                      onChangeText={(v) => setForm({ ...form, plateNumber: v })}
                      placeholder={t('أ ب ج 1234', 'SAN-4021')}
                      placeholderTextColor="#9CA3AF"
                      style={[styles.input, { textAlign }]}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.fieldLabel, { textAlign }]}>{t('رقم الهوية الوطنية', 'National ID')}</Text>
                    <TextInput
                      value={form.nationalId}
                      onChangeText={(v) => setForm({ ...form, nationalId: v })}
                      placeholder="100xxxxxxxx"
                      placeholderTextColor="#9CA3AF"
                      style={[styles.input, { textAlign }]}
                    />
                  </View>
                </View>

                {zones.length > 0 && (
                  <View style={{ gap: 6 }}>
                    <Text style={[styles.fieldLabel, { textAlign }]}>{t('نطاق المدينة والعمل', 'Operating Delivery Zone')}</Text>
                    <View style={[styles.zonesWrap, { flexDirection: rowDir }]}>
                      {zones.map((z) => {
                        const active = (form.zoneId ?? zones[0]?.id) === z.id;
                        return (
                          <Pressable
                            key={z.id}
                            onPress={() => setForm({ ...form, zoneId: z.id, city: z.city })}
                            style={[styles.zoneChip, active && styles.zoneChipActive]}
                          >
                            <Text style={[styles.zoneChipText, active && styles.zoneChipTextActive]}>
                              {isAr ? z.nameAr : z.nameEn}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                )}
              </View>
            )}
          </>
        )}

        <View style={styles.fieldGroup}>
          <Text style={[styles.fieldLabel, { textAlign }]}>
            {authMode === 'login' ? t('البريد الإلكتروني أو رقم الجوال', 'Email or Mobile Number') : t('البريد الإلكتروني', 'Email Address')}
          </Text>
          <TextInput
            value={form.identifier}
            onChangeText={(v) => setForm({ ...form, identifier: v })}
            placeholder={authMode === 'login' ? 'name@example.com / 77xxxxxxx' : 'name@example.com'}
            placeholderTextColor="#9CA3AF"
            autoCapitalize="none"
            keyboardType={authMode === 'login' ? 'default' : 'email-address'}
            style={[styles.input, { textAlign: 'left' }]}
          />
        </View>

        {authMode !== 'forgot' && (
          <View style={styles.fieldGroup}>
            <Text style={[styles.fieldLabel, { textAlign }]}>{t('كلمة المرور', 'Password')}</Text>
            <View style={[styles.passwordRow, { flexDirection: rowDir }]}>
              <TextInput
                value={form.password}
                onChangeText={(v) => setForm({ ...form, password: v })}
                placeholder={t('6 أحرف أو أكثر', 'Min 6 characters')}
                placeholderTextColor="#9CA3AF"
                secureTextEntry={!showPassword}
                style={[styles.passwordInput, { textAlign }]}
              />
              <Pressable onPress={() => setShowPassword((v) => !v)} style={styles.eyeBtn}>
                {showPassword ? <EyeOff color={PALETTE.inkMuted} size={18} /> : <Eye color={PALETTE.inkMuted} size={18} />}
              </Pressable>
            </View>
          </View>
        )}

        {authMode === 'register' && (
          <>
            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { textAlign }]}>{t('تأكيد كلمة المرور', 'Confirm Password')}</Text>
              <TextInput
                value={form.confirmPassword}
                onChangeText={(v) => setForm({ ...form, confirmPassword: v })}
                placeholder={t('أعد إدخال كلمة المرور', 'Re-enter password')}
                placeholderTextColor="#9CA3AF"
                secureTextEntry={!showPassword}
                style={[styles.input, { textAlign }]}
              />
            </View>

            <View style={[styles.termsRow, { flexDirection: rowDir }]}>
              <Pressable
                onPress={() => setAcceptedTerms((v) => !v)}
                style={{ flex: 1, flexDirection: rowDir, alignItems: 'center', gap: 8 }}
              >
                <View style={[styles.checkboxBox, acceptedTerms && styles.checkboxBoxActive]}>
                  {acceptedTerms && <Check color={PALETTE.obsidian} size={14} />}
                </View>
                <Text style={[styles.termsText, { flex: 1, textAlign }]}>
                  {t('أوافق على شروط الاستخدام وسياسة الخصوصية وحفظ الموقع.', 'I accept the Terms of Service & Privacy Policy.')}
                </Text>
              </Pressable>
              <Pressable onPress={() => setTermsModalVisible(true)} style={styles.termsLinkBtn}>
                <FileText color={PALETTE.goldDeep} size={15} />
              </Pressable>
            </View>
          </>
        )}

        {authMode !== 'forgot' && (
          <Pressable
            onPress={() => setRememberMe((v) => !v)}
            style={[styles.rememberRow, { flexDirection: rowDir }]}
          >
            <View style={[styles.checkboxBox, rememberMe && styles.checkboxBoxActive]}>
              {rememberMe && <Check color={PALETTE.obsidian} size={14} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rememberTitle, { textAlign }]}>
                {t('حفظ تسجيل الدخول تلقائياً (البقاء متصلاً)', 'Keep me signed in automatically')}
              </Text>
              <Text style={[styles.rememberSub, { textAlign }]}>
                {bioCaps?.hardwareAvailable
                  ? t('يدعم الدخول الفوري بالبصمة بعد التسجيل', 'Supports instant Biometric unlock after sign-in')
                  : t('يحفظ جلستك بأمان دون الحاجة لإعادة الدخول في كل مرة', 'Securely saves your session across app launches')}
              </Text>
            </View>
          </Pressable>
        )}

        <Pressable
          disabled={submitting || biometricBusy}
          onPress={handleSubmit}
          style={[styles.primaryBtn, (submitting || biometricBusy) && { opacity: 0.65 }, { flexDirection: rowDir }]}
        >
          {authMode === 'register' && <UserPlus color={PALETTE.obsidian} size={17} />}
          {authMode === 'forgot' && <KeyRound color={PALETTE.obsidian} size={17} />}
          <Text style={styles.primaryBtnText}>
            {submitting
              ? authMode === 'login'
                ? t('جاري تسجيل الدخول...', 'Signing in...')
                : authMode === 'register'
                  ? t('جاري إنشاء الحساب...', 'Creating account...')
                  : t('جاري الإرسال...', 'Sending...')
              : authMode === 'login'
                ? t('دخول للحساب', 'Sign In Now')
                : authMode === 'register'
                  ? t('إنشاء الحساب والبدء الآن', 'Create Account & Continue')
                  : t('إرسال طلب الاستعادة', 'Send Recovery Request')}
          </Text>
        </Pressable>

        {authMode === 'forgot' && (
          <View style={styles.resetBox}>
            <Text style={[styles.fieldLabel, { textAlign }]}>{t('تعيين كلمة مرور جديدة', 'Set a New Password')}</Text>
            {storedBio && (
              <View style={styles.bioResetCard}>
                <Text style={[styles.bioResetTitle, { textAlign }]}>
                  {t('استعادة فورية بالبصمة (متاحة على هذا الجهاز)', 'Instant Biometric Recovery Available')}
                </Text>
                <TextInput
                  value={resetForm.newPassword}
                  onChangeText={(v) => setResetForm({ ...resetForm, newPassword: v })}
                  placeholder={t('أدخل كلمة المرور الجديدة (6 أحرف+)', 'New Password (min 6 chars)')}
                  placeholderTextColor="#9CA3AF"
                  secureTextEntry
                  style={[styles.input, { textAlign }]}
                />
                <Pressable
                  disabled={biometricBusy}
                  onPress={handleBiometricReset}
                  style={[styles.biometricResetBtn, { flexDirection: rowDir }]}
                >
                  <Fingerprint color={PALETTE.obsidian} size={18} />
                  <Text style={styles.primaryBtnText}>
                    {biometricBusy
                      ? t('جاري التحقق بالبصمة...', 'Verifying Biometrics...')
                      : t('تعيين كلمة المرور والدخول بالبصمة', 'Reset & Sign In with Biometrics')}
                  </Text>
                </Pressable>
              </View>
            )}

            <Text style={[styles.fieldLabel, { textAlign, marginTop: 4 }]}>
              {t('أو أدخل رمز الاستعادة المستلم:', 'Or enter received recovery code:')}
            </Text>
            <TextInput
              value={resetForm.token}
              onChangeText={(v) => setResetForm({ ...resetForm, token: v })}
              placeholder={t('رمز الاستعادة المستلم', 'Reset Token')}
              placeholderTextColor="#9CA3AF"
              style={[styles.input, { textAlign }]}
            />
            {!storedBio && (
              <TextInput
                value={resetForm.newPassword}
                onChangeText={(v) => setResetForm({ ...resetForm, newPassword: v })}
                placeholder={t('كلمة المرور الجديدة', 'New Password')}
                placeholderTextColor="#9CA3AF"
                secureTextEntry
                style={[styles.input, { textAlign }]}
              />
            )}
            <Pressable
              onPress={async () => {
                setLocalError('');
                try {
                  await mobileApi('/api/auth/reset-password', {
                    method: 'POST',
                    body: {
                      email: form.identifier.trim(),
                      token: resetForm.token.trim(),
                      newPassword: resetForm.newPassword,
                    },
                  });
                  setAuthMode('login');
                  onMessage(t('تم تحديث كلمة المرور بنجاح — سجل دخولك الآن', 'Password updated — please sign in'));
                } catch (err) {
                  const msg = (err as Error).message;
                  setLocalError(msg);
                  onMessage(msg);
                }
              }}
              style={styles.darkBtn}
            >
              <Text style={styles.darkBtnText}>{t('تأكيد كلمة المرور الجديدة بالرمز', 'Confirm New Password with Code')}</Text>
            </Pressable>
          </View>
        )}

        <View style={[styles.linksRow, { flexDirection: rowDir }]}>
          <Pressable
            onPress={() => {
              setAuthMode(authMode === 'login' ? 'register' : 'login');
              setLocalError('');
              setForgotNotice('');
            }}
            style={styles.linkTouch}
          >
            <Text style={styles.linkText}>
              {authMode === 'login' ? t('ليس لديك حساب؟ أنشئ حسابك الآن', 'New here? Create Account') : t('لديك حساب بالفعل؟ تسجيل الدخول', 'Already have an account? Sign In')}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setAuthMode(authMode === 'forgot' ? 'login' : 'forgot');
              setLocalError('');
              setForgotNotice('');
            }}
            style={styles.linkTouch}
          >
            <Text style={styles.linkText}>{authMode === 'forgot' ? t('رجوع للدخول', 'Back to Sign In') : t('نسيت كلمة المرور؟', 'Forgot Password?')}</Text>
          </Pressable>
        </View>
      </View>

      {/* Terms & Privacy Modal */}
      <Modal visible={termsModalVisible} animationType="slide" transparent>
        <View style={styles.termsModalBackdrop}>
          <View style={styles.termsModalCard}>
            <View style={[styles.termsModalHeader, { flexDirection: rowDir }]}>
              <Text style={styles.termsModalTitle}>{t('الشروط والأحكام وسياسة الخصوصية', 'Terms & Privacy Policy')}</Text>
              <Pressable onPress={() => setTermsModalVisible(false)} style={styles.eyeBtn}>
                <X color={PALETTE.inkMuted} size={20} />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 300 }}>
              <Text style={[styles.termsBodyText, { textAlign }]}>
                {t(
                  '1. تستخدم منصة MAWASIL GOLD بيانات الحساب والموقع الجغرافي الحقيقي لتوصيل الطلبات والتحقق من هوية المندوبين (KYC) وضمان أمن المعاملات.\n\n2. تلتزم المنصة بحفظ جميع الطلبات والمحافظ والمدفوعات بشكل مشفر وآمن دون مشاركة غير مصرح بها.\n\n3. يحق للعميل مراجعة وإدارة عناوين التوصيل والشكاوى، ويلتزم المندوب برفع الوثائق الحقيقية واستلام رمز التحقق (OTP) عند تسليم الطلبات.',
                  '1. MAWASIL GOLD uses verified account details and real GPS coordinates solely for order fulfillment, courier KYC verification, and ledger security.\n\n2. All orders, wallets, and receipts are stored securely with encryption and without unauthorized third-party sharing.\n\n3. Customers control saved addresses and support tickets, while couriers submit valid KYC documents and verify handover OTP codes upon delivery.',
                )}
              </Text>
            </ScrollView>
            <Pressable
              onPress={() => {
                setAcceptedTerms(true);
                setTermsModalVisible(false);
              }}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>{t('موافق وإغلاق', 'Accept & Close')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: PALETTE.white,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: PALETTE.hairline,
    overflow: 'hidden',
  },
  heroBanner: { height: 150, justifyContent: 'flex-end' },
  heroScrim: {
    flex: 1,
    backgroundColor: 'rgba(13, 14, 17, 0.74)',
    padding: 16,
    justifyContent: 'flex-end',
    gap: 5,
  },
  heroBadgeRow: { alignItems: 'center', gap: 6 },
  heroBadgeText: { color: PALETTE.gold, fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  heroTitle: { color: '#FFFFFF', fontSize: 19, fontWeight: '800' },
  heroSubtitle: { color: '#D1D5DB', fontSize: 12, lineHeight: 17 },
  body: { padding: 16, gap: 12 },
  segmentBar: {
    backgroundColor: '#F3F4F6',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
  },
  segmentBtnActive: { backgroundColor: PALETTE.obsidian },
  segmentText: { color: PALETTE.inkMuted, fontSize: 13, fontWeight: '700' },
  segmentTextActive: { color: PALETTE.gold },
  biometricHeroBtn: {
    backgroundColor: '#13161D',
    borderWidth: 1.5,
    borderColor: PALETTE.goldBtn,
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    gap: 12,
  },
  biometricIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: PALETTE.goldBtn,
    justifyContent: 'center',
    alignItems: 'center',
  },
  biometricBtnTitle: { color: PALETTE.gold, fontSize: 14, fontWeight: '800' },
  biometricBtnSub: { color: '#D1D5DB', fontSize: 11, marginTop: 2 },
  errorBox: {
    backgroundColor: PALETTE.crimsonSoft,
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 10,
    padding: 10,
  },
  errorText: { color: PALETTE.crimson, fontSize: 12, fontWeight: '600', lineHeight: 18 },
  infoBox: {
    backgroundColor: '#FEF9C3',
    borderWidth: 1,
    borderColor: '#FDE047',
    borderRadius: 10,
    padding: 10,
  },
  infoText: { color: '#713F12', fontSize: 12, fontWeight: '600', lineHeight: 18 },
  roleGrid: { gap: 10 },
  roleCard: {
    flex: 1,
    minHeight: 84,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: PALETTE.hairline,
    backgroundColor: '#FAFAFA',
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  roleCardActive: { backgroundColor: PALETTE.obsidian, borderColor: PALETTE.goldBtn },
  roleTitle: { fontSize: 13, fontWeight: '700', color: PALETTE.ink },
  roleTitleActive: { color: PALETTE.gold },
  roleDesc: { fontSize: 11, color: '#9CA3AF', textAlign: 'center' },
  driverSection: {
    backgroundColor: '#FAF8F2',
    borderWidth: 1,
    borderColor: '#EADCA8',
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  vehicleRow: { gap: 8 },
  vehicleBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: PALETTE.hairline,
    backgroundColor: PALETTE.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  vehicleBtnActive: { backgroundColor: PALETTE.obsidian, borderColor: PALETTE.goldBtn },
  vehicleText: { fontSize: 12, fontWeight: '600', color: PALETTE.inkSecondary },
  vehicleTextActive: { color: PALETTE.gold, fontWeight: '700' },
  zonesWrap: { flexWrap: 'wrap', gap: 6 },
  zoneChip: {
    minHeight: 36,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: PALETTE.hairline,
    backgroundColor: PALETTE.white,
    justifyContent: 'center',
  },
  zoneChipActive: { backgroundColor: PALETTE.obsidian, borderColor: PALETTE.goldBtn },
  zoneChipText: { fontSize: 11, fontWeight: '600', color: PALETTE.inkSecondary },
  zoneChipTextActive: { color: PALETTE.gold, fontWeight: '700' },
  twoCol: { gap: 8 },
  fieldGroup: { gap: 5 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: PALETTE.inkSecondary },
  input: {
    minHeight: 46,
    backgroundColor: '#FAFAFA',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: PALETTE.ink,
  },
  passwordRow: {
    minHeight: 46,
    backgroundColor: '#FAFAFA',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 12,
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  passwordInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    paddingHorizontal: 8,
    fontSize: 14,
    color: PALETTE.ink,
  },
  eyeBtn: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  termsRow: { alignItems: 'center', gap: 8, paddingVertical: 4 },
  rememberRow: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: '#FAF9F6',
    borderWidth: 1,
    borderColor: '#EDE9DE',
  },
  rememberTitle: { fontSize: 12, fontWeight: '700', color: PALETTE.ink },
  rememberSub: { fontSize: 11, color: PALETTE.inkMuted, marginTop: 1 },
  checkboxBox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: PALETTE.inkMuted,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },
  checkboxBoxActive: { backgroundColor: PALETTE.goldBtn, borderColor: PALETTE.goldBtn },
  termsText: { fontSize: 12, color: PALETTE.inkSecondary, lineHeight: 17 },
  termsLinkBtn: { minWidth: 36, minHeight: 36, justifyContent: 'center', alignItems: 'center' },
  primaryBtn: {
    minHeight: 50,
    backgroundColor: PALETTE.goldBtn,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  primaryBtnText: { color: PALETTE.obsidian, fontSize: 14, fontWeight: '800' },
  darkBtn: {
    minHeight: 46,
    backgroundColor: PALETTE.obsidian,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  darkBtnText: { color: PALETTE.gold, fontSize: 13, fontWeight: '700' },
  resetBox: { marginTop: 8, gap: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: PALETTE.hairline },
  bioResetCard: {
    backgroundColor: '#FAF8F2',
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  bioResetTitle: { color: PALETTE.goldDeep, fontSize: 12, fontWeight: '800' },
  biometricResetBtn: {
    minHeight: 46,
    backgroundColor: PALETTE.goldBtn,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  linksRow: { justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  linkTouch: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: 12, color: PALETTE.goldDeep, fontWeight: '700' },
  termsModalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.62)', justifyContent: 'flex-end' },
  termsModalCard: {
    backgroundColor: PALETTE.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 18,
    gap: 12,
  },
  termsModalHeader: { justifyContent: 'space-between', alignItems: 'center' },
  termsModalTitle: { fontSize: 16, fontWeight: '800', color: PALETTE.ink },
  termsBodyText: { fontSize: 13, color: PALETTE.inkSecondary, lineHeight: 22 },
});
