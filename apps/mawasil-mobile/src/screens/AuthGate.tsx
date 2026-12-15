import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { mobileApi, setMobileToken } from '../api/client';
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

  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [regRole, setRegRole] = useState<'CUSTOMER' | 'DRIVER'>('CUSTOMER');
  const [submitting, setSubmitting] = useState(false);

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
    setSubmitting(true);
    try {
      if (authMode === 'login') {
        const res = await mobileApi<{ token: string }>('/api/auth/login', {
          method: 'POST',
          body: {
            email: form.email.trim(),
            password: form.password,
            expectedPortal: 'MOBILE',
          },
        });
        await setMobileToken(res.token);
        await onAuthenticated();
        onMessage(t('تم تسجيل الدخول بنجاح', 'Signed in successfully'));
      } else if (authMode === 'register') {
        const res = await mobileApi<{ token: string }>('/api/auth/register', {
          method: 'POST',
          body: {
            email: form.email.trim(),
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
            ? t('تم تسجيل حساب المندوب وإحالتك لصفحة توثيق الهوية', 'Driver registered — complete KYC verification')
            : t('تم إنشاء حساب العميل وتسجيل الدخول بنجاح', 'Account created & signed in'),
        );
      } else {
        const res = await mobileApi<{ messageAr?: string; messageEn?: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: { email: form.email.trim() },
        });
        onMessage(isAr ? res.messageAr || 'تم إرسال طلب استعادة كلمة المرور' : res.messageEn || 'Reset request logged');
      }
    } catch (err) {
      onMessage((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>
        {authMode === 'login'
          ? t('تسجيل الدخول إلى مواصل', 'Sign In to MAWASIL')
          : authMode === 'register'
            ? t('إنشاء حساب جديد', 'Create New Account')
            : t('استعادة كلمة المرور', 'Reset Password')}
      </Text>
      <Text style={styles.subtitle}>
        {t(
          'يتعرف التطبيق تلقائياً على حسابك (عميل أو مندوب توصيل) ويوجهك لواجهتك المخصصة.',
          'Your account role (Customer or Driver) is routed automatically after sign in.',
        )}
      </Text>

      {authMode === 'register' && (
        <>
          <View style={styles.roleRow}>
            <Pressable
              onPress={() => setRegRole('CUSTOMER')}
              style={[styles.roleBtn, regRole === 'CUSTOMER' && styles.roleBtnActive]}
            >
              <Text style={[styles.roleText, regRole === 'CUSTOMER' && styles.roleTextActive]}>
                {t('حساب عميل', 'Customer Account')}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setRegRole('DRIVER')}
              style={[styles.roleBtn, regRole === 'DRIVER' && styles.roleBtnActive]}
            >
              <Text style={[styles.roleText, regRole === 'DRIVER' && styles.roleTextActive]}>
                {t('انضمام كمندوب توصيل', 'Join as Driver')}
              </Text>
            </Pressable>
          </View>

          <TextInput
            value={form.fullName}
            onChangeText={(v) => setForm({ ...form, fullName: v })}
            placeholder={t('الاسم الكامل', 'Full Name')}
            placeholderTextColor="#9CA3AF"
            style={styles.input}
          />
          <TextInput
            value={form.phone}
            onChangeText={(v) => setForm({ ...form, phone: v })}
            placeholder={`${t('رقم الجوال', 'Phone')} (${siteConfig?.deliveryDefaults.phonePrefix || '+967'})`}
            placeholderTextColor="#9CA3AF"
            keyboardType="phone-pad"
            style={styles.input}
          />

          {regRole === 'DRIVER' && (
            <>
              <View style={styles.roleRow}>
                {[
                  { id: 'MOTORCYCLE', ar: 'دراجة نارية', en: 'Motorcycle' },
                  { id: 'CAR', ar: 'سيارة', en: 'Car' },
                  { id: 'VAN', ar: 'فان', en: 'Van' },
                ].map((vh) => (
                  <Pressable
                    key={vh.id}
                    onPress={() => setForm({ ...form, vehicleType: vh.id })}
                    style={[styles.roleBtn, form.vehicleType === vh.id && styles.roleBtnActive]}
                  >
                    <Text style={[styles.roleText, form.vehicleType === vh.id && styles.roleTextActive]}>
                      {isAr ? vh.ar : vh.en}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <TextInput
                value={form.plateNumber}
                onChangeText={(v) => setForm({ ...form, plateNumber: v })}
                placeholder={t('رقم اللوحة', 'Plate Number')}
                placeholderTextColor="#9CA3AF"
                style={styles.input}
              />
              <TextInput
                value={form.nationalId}
                onChangeText={(v) => setForm({ ...form, nationalId: v })}
                placeholder={t('رقم البطاقة الشخصية / الهوية', 'National ID Number')}
                placeholderTextColor="#9CA3AF"
                style={styles.input}
              />
            </>
          )}
        </>
      )}

      <TextInput
        value={form.email}
        onChangeText={(v) => setForm({ ...form, email: v })}
        placeholder={t('البريد الإلكتروني', 'Email Address')}
        placeholderTextColor="#9CA3AF"
        autoCapitalize="none"
        keyboardType="email-address"
        style={styles.input}
      />

      {authMode !== 'forgot' && (
        <TextInput
          value={form.password}
          onChangeText={(v) => setForm({ ...form, password: v })}
          placeholder={t('كلمة المرور', 'Password')}
          placeholderTextColor="#9CA3AF"
          secureTextEntry
          style={styles.input}
        />
      )}

      <Pressable
        disabled={submitting}
        onPress={handleSubmit}
        style={[styles.primaryBtn, submitting && { opacity: 0.6 }]}
      >
        <Text style={styles.primaryBtnText}>
          {submitting
            ? t('جاري المعالجة...', 'Processing...')
            : authMode === 'login'
              ? t('دخول', 'Sign In')
              : authMode === 'register'
                ? t('إنشاء الحساب', 'Create Account')
                : t('إرسال رمز الاستعادة', 'Request Password Reset')}
        </Text>
      </Pressable>

      {authMode === 'forgot' && (
        <View style={styles.resetBox}>
          <TextInput
            value={resetForm.token}
            onChangeText={(v) => setResetForm({ ...resetForm, token: v })}
            placeholder={t('رمز الاستعادة المستلم', 'Reset Token')}
            placeholderTextColor="#9CA3AF"
            style={styles.input}
          />
          <TextInput
            value={resetForm.newPassword}
            onChangeText={(v) => setResetForm({ ...resetForm, newPassword: v })}
            placeholder={t('كلمة المرور الجديدة', 'New Password')}
            placeholderTextColor="#9CA3AF"
            secureTextEntry
            style={styles.input}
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
                onMessage(t('تم تحديث كلمة المرور بنجاح', 'Password updated successfully'));
              } catch (err) {
                onMessage((err as Error).message);
              }
            }}
            style={styles.goldBtn}
          >
            <Text style={styles.goldBtnText}>{t('تأكيد كلمة المرور الجديدة', 'Confirm Password Reset')}</Text>
          </Pressable>
        </View>
      )}

      <View style={styles.linksRow}>
        <Pressable onPress={() => setAuthMode(authMode === 'login' ? 'register' : 'login')} style={styles.linkTouch}>
          <Text style={styles.linkText}>
            {authMode === 'login' ? t('حساب جديد؟ سجل الآن', 'New here? Register') : t('لديك حساب؟ دخول', 'Already registered? Sign In')}
          </Text>
        </Pressable>
        <Pressable onPress={() => setAuthMode(authMode === 'forgot' ? 'login' : 'forgot')} style={styles.linkTouch}>
          <Text style={styles.linkText}>{t('نسيت كلمة المرور؟', 'Forgot Password?')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 18,
    gap: 10,
  },
  title: { fontSize: 18, fontWeight: '700', color: '#0D0E11' },
  subtitle: { fontSize: 12, color: '#6B7280', lineHeight: 18 },
  roleRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  roleBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#F9FAFB',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  roleBtnActive: { backgroundColor: '#0D0E11', borderColor: '#C59B27' },
  roleText: { fontSize: 12, fontWeight: '600', color: '#374151', textAlign: 'center' },
  roleTextActive: { color: '#D4AF37', fontWeight: '700' },
  input: {
    minHeight: 46,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0D0E11',
  },
  primaryBtn: {
    minHeight: 48,
    backgroundColor: '#0D0E11',
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 4,
  },
  primaryBtnText: { color: '#D4AF37', fontSize: 14, fontWeight: '700' },
  goldBtn: {
    minHeight: 46,
    backgroundColor: '#C59B27',
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  goldBtnText: { color: '#0D0E11', fontSize: 13, fontWeight: '700' },
  resetBox: { marginTop: 8, gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#E5E7EB' },
  linksRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  linkTouch: { minHeight: 40, justifyContent: 'center' },
  linkText: { fontSize: 12, color: '#92400E', fontWeight: '600' },
});
