import React, { useState } from 'react';
import { ImageBackground, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Bike, Car, Eye, EyeOff, KeyRound, ShieldCheck, ShoppingBag, Truck, UserPlus } from 'lucide-react-native';
import { mobileApi, setMobileToken } from '../api/client';
import { PALETTE, UI_IMAGES } from '../theme';
import { Lang, SiteConfig } from '../types';

interface AuthGateProps {
  lang: Lang;
  siteConfig: SiteConfig | null;
  onAuthenticated: () => Promise<void>;
  onMessage: (msg: string) => void;
}

export function AuthGate({ lang, siteConfig, onAuthenticated, onMessage }: AuthGateProps) {
  const isAr = lang === 'ar';
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const textAlign = isAr ? 'right' : 'left';
  const rowDir = isAr ? 'row-reverse' : 'row';

  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [regRole, setRegRole] = useState<'CUSTOMER' | 'DRIVER'>('CUSTOMER');
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState('');

  const [form, setForm] = useState({
    email: '',
    password: '',
    fullName: '',
    phone: '',
    vehicleType: 'MOTORCYCLE',
    plateNumber: '',
    nationalId: '',
  });
  const [resetForm, setResetForm] = useState({ token: '', newPassword: '' });

  const handleSubmit = async () => {
    if (submitting) return;
    setLocalError('');

    const cleanEmail = form.email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      const msg = t('يرجى إدخال بريد إلكتروني صحيح', 'Please enter a valid email address');
      setLocalError(msg);
      onMessage(msg);
      return;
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
            email: cleanEmail,
            password: form.password,
            expectedPortal: 'MOBILE',
          },
        });
        await setMobileToken(res.token);
        await onAuthenticated();
        onMessage(t('تم تسجيل الدخول والاتصال بالخادم بنجاح', 'Signed in and connected to live server'));
      } else if (authMode === 'register') {
        const res = await mobileApi<{ token: string }>('/api/auth/register', {
          method: 'POST',
          body: {
            email: cleanEmail,
            password: form.password,
            fullName: form.fullName.trim(),
            phone: form.phone.trim(),
            role: regRole,
            preferredLang: lang,
            ...(regRole === 'DRIVER'
              ? {
                  vehicleType: form.vehicleType,
                  plateNumber: form.plateNumber.trim(),
                  nationalId: form.nationalId.trim(),
                }
              : {}),
          },
        });
        await setMobileToken(res.token);
        await onAuthenticated();
        onMessage(
          regRole === 'DRIVER'
            ? t('تم إنشاء حساب المندوب وإحالتك لبوابة توثيق الهوية (KYC)', 'Driver account created — proceed to KYC verification')
            : t('تم إنشاء حساب العميل وتسجيل الدخول بنجاح', 'Customer account created & signed in'),
        );
      } else {
        const res = await mobileApi<{ messageAr?: string; messageEn?: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: { email: cleanEmail },
        });
        onMessage(isAr ? res.messageAr || 'تم إرسال طلب استعادة كلمة المرور' : res.messageEn || 'Reset request sent');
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
              'يتعرف النظام تلقائياً على دور حسابك (عميل أو مندوب) ويصلك بالخادم المركزي لحظياً.',
              'Automatically detects Customer or Courier accounts and syncs live with the central platform.',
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

        {!!localError && (
          <View style={styles.errorBox}>
            <Text style={[styles.errorText, { textAlign }]}>{localError}</Text>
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
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.fieldLabel, { textAlign }]}>{t('رقم اللوحة', 'Plate No.')}</Text>
                    <TextInput
                      value={form.plateNumber}
                      onChangeText={(v) => setForm({ ...form, plateNumber: v })}
                      placeholder={t('أ ب ج 1234', 'SAN-4021')}
                      placeholderTextColor="#9CA3AF"
                      style={[styles.input, { textAlign }]}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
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
              </View>
            )}
          </>
        )}

        <View style={styles.fieldGroup}>
          <Text style={[styles.fieldLabel, { textAlign }]}>{t('البريد الإلكتروني', 'Email Address')}</Text>
          <TextInput
            value={form.email}
            onChangeText={(v) => setForm({ ...form, email: v })}
            placeholder="name@example.com"
            placeholderTextColor="#9CA3AF"
            autoCapitalize="none"
            keyboardType="email-address"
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

        <Pressable
          disabled={submitting}
          onPress={handleSubmit}
          style={[styles.primaryBtn, submitting && { opacity: 0.65 }, { flexDirection: rowDir }]}
        >
          {authMode === 'register' && <UserPlus color={PALETTE.obsidian} size={17} />}
          {authMode === 'forgot' && <KeyRound color={PALETTE.obsidian} size={17} />}
          <Text style={styles.primaryBtnText}>
            {submitting
              ? t('جاري الاتصال بالخادم...', 'Connecting to server...')
              : authMode === 'login'
                ? t('دخول للحساب', 'Sign In Now')
                : authMode === 'register'
                  ? t('إنشاء الحساب والبدء الآن', 'Create Account & Continue')
                  : t('إرسال رمز الاستعادة', 'Send Recovery Token')}
          </Text>
        </Pressable>

        {authMode === 'forgot' && (
          <View style={styles.resetBox}>
            <Text style={[styles.fieldLabel, { textAlign }]}>{t('إدخال رمز الاستعادة وتعيين كلمة مرور جديدة', 'Enter Recovery Token & New Password')}</Text>
            <TextInput
              value={resetForm.token}
              onChangeText={(v) => setResetForm({ ...resetForm, token: v })}
              placeholder={t('رمز الاستعادة المستلم', 'Reset Token')}
              placeholderTextColor="#9CA3AF"
              style={[styles.input, { textAlign }]}
            />
            <TextInput
              value={resetForm.newPassword}
              onChangeText={(v) => setResetForm({ ...resetForm, newPassword: v })}
              placeholder={t('كلمة المرور الجديدة', 'New Password')}
              placeholderTextColor="#9CA3AF"
              secureTextEntry
              style={[styles.input, { textAlign }]}
            />
            <Pressable
              onPress={async () => {
                try {
                  await mobileApi('/api/auth/reset-password', {
                    method: 'POST',
                    body: {
                      email: form.email.trim(),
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
              <Text style={styles.darkBtnText}>{t('تأكيد كلمة المرور الجديدة', 'Confirm New Password')}</Text>
            </Pressable>
          </View>
        )}

        <View style={[styles.linksRow, { flexDirection: rowDir }]}>
          <Pressable
            onPress={() => {
              setAuthMode(authMode === 'login' ? 'register' : 'login');
              setLocalError('');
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
            }}
            style={styles.linkTouch}
          >
            <Text style={styles.linkText}>{authMode === 'forgot' ? t('رجوع للدخول', 'Back to Sign In') : t('نسيت كلمة المرور؟', 'Forgot Password?')}</Text>
          </Pressable>
        </View>
      </View>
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
  errorBox: {
    backgroundColor: PALETTE.crimsonSoft,
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 10,
    padding: 10,
  },
  errorText: { color: PALETTE.crimson, fontSize: 12, fontWeight: '600' },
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
    minHeight: 44,
    paddingHorizontal: 8,
    fontSize: 14,
    color: PALETTE.ink,
  },
  eyeBtn: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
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
  linksRow: { justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  linkTouch: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: 12, color: PALETTE.goldDeep, fontWeight: '700' },
});
