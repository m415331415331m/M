import React, { useEffect, useState } from 'react';
import { Building2, KeyRound, Lock, PhoneCall, ShieldCheck, Store } from 'lucide-react';
import { ApiCallFn, DesktopAuthUser, DesktopTheme, Lang, MAMARI_SUPPORT, openDesktopExternal } from '../types';

interface AuthPanelProps {
  lang: Lang;
  theme: DesktopTheme;
  apiCall: ApiCallFn;
  onAuthenticated: (token: string, user: DesktopAuthUser, rememberMe: boolean) => void;
}

export function AuthPanel({ lang, theme, apiCall, onAuthenticated }: AuthPanelProps) {
  const isAr = lang === 'ar';
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [mode, setMode] = useState<'login' | 'register-merchant' | 'forgot' | 'claim'>('login');
  const [needsClaim, setNeedsClaim] = useState(false);
  const [defaultAdminEmail, setDefaultAdminEmail] = useState('saeed.mamri2017@gmail.com');
  const [rememberMe, setRememberMe] = useState(true);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [claimPassword, setClaimPassword] = useState('');
  const [claimFullName, setClaimFullName] = useState('');

  const [merchantForm, setMerchantForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    storeNameAr: '',
    storeNameEn: '',
    storeType: 'restaurant',
    crNumber: '',
    city: 'صنعاء',
    addressText: '',
  });
  const [resetForm, setResetForm] = useState({ token: '', newPassword: '' });

  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiCall<{ needsClaim: boolean; defaultAdminEmail: string }>('/api/auth/admin/bootstrap-status')
      .then((res) => {
        setNeedsClaim(Boolean(res.needsClaim));
        if (res.defaultAdminEmail) setDefaultAdminEmail(res.defaultAdminEmail);
        if (res.needsClaim) setMode('claim');
      })
      .catch(() => {});
  }, [apiCall]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setInfo('');
    if (!email.trim() || !password) {
      setError(t('يرجى إدخال البريد الإلكتروني وكلمة المرور.', 'Please enter your email and password.'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiCall<{ token: string; user: DesktopAuthUser }>('/api/auth/login', 'POST', {
        email: email.trim(),
        password,
        expectedPortal: 'DESKTOP',
      });
      if (!res?.token || !res?.user) {
        throw new Error(t('تعذر إتمام تسجيل الدخول حالياً، يرجى المحاولة مجدداً.', 'Unable to complete sign in right now.'));
      }
      onAuthenticated(res.token, res.user, rememberMe);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : t('تعذر إتمام تسجيل الدخول، يرجى المحاولة مرة أخرى.', 'Unable to sign in. Please try again.'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiCall<{ token: string; user: DesktopAuthUser }>('/api/auth/admin/claim', 'POST', {
        email: defaultAdminEmail,
        password: claimPassword,
        fullName: claimFullName.trim() || undefined,
      });
      onAuthenticated(res.token, res.user, rememberMe);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleMerchantRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiCall<{ token: string; user: DesktopAuthUser }>('/api/auth/register', 'POST', {
        role: 'MERCHANT',
        preferredLang: lang,
        fullName: merchantForm.fullName.trim(),
        email: merchantForm.email.trim(),
        phone: merchantForm.phone.trim(),
        password: merchantForm.password,
        storeNameAr: merchantForm.storeNameAr.trim(),
        storeNameEn: (merchantForm.storeNameEn || merchantForm.storeNameAr).trim(),
        storeType: merchantForm.storeType,
        crNumber: merchantForm.crNumber.trim(),
        city: merchantForm.city.trim(),
        addressText: merchantForm.addressText.trim(),
      });
      onAuthenticated(res.token, res.user, rememberMe);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '10px 12px',
    borderRadius: 8,
    border: `1px solid ${theme.border}`,
    background: theme.bg,
    color: theme.text,
    fontSize: 13,
    boxSizing: 'border-box',
  };

  return (
    <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, overflowY: 'auto' }}>
      <div
        style={{
          width: '100%',
          maxWidth: 490,
          background: theme.surface,
          border: `1px solid ${theme.border}`,
          borderRadius: 16,
          padding: 28,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
          <Building2 size={22} color={theme.accent} />
          <h1 style={{ margin: 0, fontSize: 20, color: theme.text }}>
            {mode === 'claim'
              ? t('تفعيل حساب المدير العام لأول مرة', 'First-Run Super Admin Activation')
              : mode === 'register-merchant'
                ? t('تسجيل شريك تاجر جديد في وِصَال', 'Register WESAL Merchant Partner')
                : mode === 'forgot'
                  ? t('استعادة كلمة المرور', 'Reset Password')
                  : t('دخول منظومة وِصَال لسطح المكتب', 'WESAL Desktop Sign In')}
          </h1>
        </div>
        <p style={{ margin: '0 0 18px', fontSize: 12, color: theme.textMuted, lineHeight: 1.6 }}>
          {t(
            'واجهة إدارة موحدة للتجار والمطبخ وإدارة العمليات وإدارة النظام بصلاحيات مفصولة تلقائياً حسب الحساب.',
            'Unified workspace for Merchants, Kitchen Operations, Platform Admins, and System Administrators.',
          )}
        </p>

        <div style={{ display: 'flex', gap: 8, marginBottom: 18, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            style={{
              flex: 1,
              minWidth: 110,
              padding: '9px 10px',
              borderRadius: 8,
              border: `1px solid ${theme.border}`,
              background: mode === 'login' ? theme.accentHover : theme.bg,
              color: mode === 'login' ? theme.accentText : theme.text,
              fontWeight: 700,
              fontSize: 12,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Lock size={14} />
            <span>{t('دخول', 'Sign In')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('register-merchant');
              setError('');
            }}
            style={{
              flex: 1,
              minWidth: 130,
              padding: '9px 10px',
              borderRadius: 8,
              border: `1px solid ${theme.border}`,
              background: mode === 'register-merchant' ? theme.accentHover : theme.bg,
              color: mode === 'register-merchant' ? theme.accentText : theme.text,
              fontWeight: 700,
              fontSize: 12,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Store size={14} />
            <span>{t('انضمام كتاجر', 'Merchant Signup')}</span>
          </button>

          {needsClaim && (
            <button
              type="button"
              onClick={() => {
                setMode('claim');
                setError('');
              }}
              style={{
                flex: 1,
                minWidth: 130,
                padding: '9px 10px',
                borderRadius: 8,
                border: `1px solid ${theme.accent}`,
                background: mode === 'claim' ? theme.accentHover : theme.accentSoft,
                color: mode === 'claim' ? theme.accentText : theme.accent,
                fontWeight: 700,
                fontSize: 12,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <ShieldCheck size={14} />
              <span>{t('تفعيل المدير العام', 'Claim Admin')}</span>
            </button>
          )}
        </div>

        {error && (
          <div style={{ padding: 10, background: theme.dangerBg, color: theme.dangerText, borderRadius: 8, fontSize: 12, marginBottom: 14 }}>
            {error}
          </div>
        )}
        {info && (
          <div style={{ padding: 10, background: theme.successBg, color: theme.successText, borderRadius: 8, fontSize: 12, marginBottom: 14 }}>
            {info}
          </div>
        )}

        {mode === 'login' && (
          <form onSubmit={handleLogin} style={{ display: 'grid', gap: 12 }}>
            <label style={{ fontSize: 12, color: theme.textMuted }}>
              {t('البريد الإلكتروني أو الهاتف', 'Email Address or Phone')}
              <input
                type="text"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                style={{ ...inputStyle, marginTop: 6 }}
              />
            </label>
            <label style={{ fontSize: 12, color: theme.textMuted }}>
              {t('كلمة المرور', 'Password')}
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                style={{ ...inputStyle, marginTop: 6 }}
              />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: theme.textMuted }}>
              <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
              <span>{t('حفظ تسجيل الدخول لمدة 30 يوماً', 'Keep me signed in for 30 days')}</span>
            </label>
            <button
              type="submit"
              disabled={submitting}
              style={{
                padding: '12px 16px',
                borderRadius: 8,
                background: theme.accentHover,
                color: theme.accentText,
                fontWeight: 700,
                fontSize: 14,
                border: 'none',
                cursor: 'pointer',
                marginTop: 4,
              }}
            >
              {submitting ? t('جاري التحقق...', 'Signing In...') : t('تسجيل الدخول', 'Sign In to Workspace')}
            </button>
            <button
              type="button"
              onClick={() => setMode('forgot')}
              style={{
                background: 'transparent',
                border: 'none',
                color: theme.textMuted,
                fontSize: 12,
                cursor: 'pointer',
                textAlign: 'start',
                padding: '4px 0',
              }}
            >
              {t('نسيت كلمة المرور؟', 'Forgot password?')}
            </button>
          </form>
        )}

        {mode === 'claim' && (
          <form onSubmit={handleClaim} style={{ display: 'grid', gap: 12 }}>
            <div style={{ fontSize: 12, color: theme.accent, background: theme.accentSoft, padding: 10, borderRadius: 8, border: `1px solid ${theme.accent}` }}>
              {t('حساب المدير العام المبدئي:', 'Initial Super Admin:')} <strong>{defaultAdminEmail}</strong>
            </div>
            <input
              value={claimFullName}
              onChange={(e) => setClaimFullName(e.target.value)}
              placeholder={t('الاسم الكامل (اختياري)', 'Full Name (optional)')}
              style={inputStyle}
            />
            <input
              type="password"
              required
              minLength={8}
              value={claimPassword}
              onChange={(e) => setClaimPassword(e.target.value)}
              placeholder={t('تعيين كلمة المرور الدائمة (8 أحرف على الأقل)', 'Set Permanent Password (min 8 chars)')}
              style={inputStyle}
            />
            <button
              type="submit"
              disabled={submitting}
              style={{
                padding: '12px 16px',
                borderRadius: 8,
                background: theme.accentHover,
                color: theme.accentText,
                fontWeight: 700,
                fontSize: 14,
                border: 'none',
                cursor: 'pointer',
              }}
            >
              {submitting ? t('جاري التفعيل...', 'Activating...') : t('تفعيل حساب المدير العام', 'Activate Super Admin')}
            </button>
          </form>
        )}

        {mode === 'register-merchant' && (
          <form onSubmit={handleMerchantRegister} style={{ display: 'grid', gap: 10 }}>
            <input
              required
              value={merchantForm.fullName}
              onChange={(e) => setMerchantForm({ ...merchantForm, fullName: e.target.value })}
              placeholder={t('اسم المسؤول الكامل', 'Owner Full Name')}
              style={inputStyle}
            />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <input
                required
                type="email"
                value={merchantForm.email}
                onChange={(e) => setMerchantForm({ ...merchantForm, email: e.target.value })}
                placeholder={t('البريد الإلكتروني', 'Email')}
                style={inputStyle}
              />
              <input
                required
                value={merchantForm.phone}
                onChange={(e) => setMerchantForm({ ...merchantForm, phone: e.target.value })}
                placeholder="+967..."
                style={inputStyle}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <input
                required
                value={merchantForm.storeNameAr}
                onChange={(e) => setMerchantForm({ ...merchantForm, storeNameAr: e.target.value })}
                placeholder={t('اسم المتجر (عربي)', 'Store Name (AR)')}
                style={inputStyle}
              />
              <input
                value={merchantForm.storeNameEn}
                onChange={(e) => setMerchantForm({ ...merchantForm, storeNameEn: e.target.value })}
                placeholder={t('اسم المتجر (إنجليزي)', 'Store Name (EN)')}
                style={inputStyle}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <select
                value={merchantForm.storeType}
                onChange={(e) => setMerchantForm({ ...merchantForm, storeType: e.target.value })}
                style={inputStyle}
              >
                <option value="restaurant">{t('مطعم', 'Restaurant')}</option>
                <option value="grocery">{t('تموينات', 'Grocery')}</option>
                <option value="pharmacy">{t('صيدلية', 'Pharmacy')}</option>
                <option value="retail">{t('متجر تجزئة', 'Retail')}</option>
              </select>
              <input
                required
                value={merchantForm.city}
                onChange={(e) => setMerchantForm({ ...merchantForm, city: e.target.value })}
                placeholder={t('المدينة', 'City')}
                style={inputStyle}
              />
            </div>
            <input
              value={merchantForm.crNumber}
              onChange={(e) => setMerchantForm({ ...merchantForm, crNumber: e.target.value })}
              placeholder={t('رقم السجل التجاري / الرخصة', 'Commercial Registration #')}
              style={inputStyle}
            />
            <input
              required
              value={merchantForm.addressText}
              onChange={(e) => setMerchantForm({ ...merchantForm, addressText: e.target.value })}
              placeholder={t('عنوان الفرع التفصيلي', 'Branch Street Address')}
              style={inputStyle}
            />
            <input
              required
              type="password"
              minLength={6}
              value={merchantForm.password}
              onChange={(e) => setMerchantForm({ ...merchantForm, password: e.target.value })}
              placeholder={t('كلمة المرور', 'Password')}
              style={inputStyle}
            />
            <button
              type="submit"
              disabled={submitting}
              style={{
                padding: '12px 16px',
                borderRadius: 8,
                background: theme.accentHover,
                color: theme.accentText,
                fontWeight: 700,
                fontSize: 13,
                border: 'none',
                cursor: 'pointer',
              }}
            >
              {submitting ? t('جاري التسجيل...', 'Submitting...') : t('تسجيل المتجر وفتح بوابة التاجر', 'Register & Enter Store Console')}
            </button>
          </form>
        )}

        {mode === 'forgot' && (
          <div style={{ display: 'grid', gap: 10 }}>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('البريد الإلكتروني للحساب', 'Account Email')}
              style={inputStyle}
            />
            <button
              type="button"
              onClick={async () => {
                setError('');
                try {
                  const res = await apiCall<{ messageAr?: string; messageEn?: string }>('/api/auth/forgot-password', 'POST', {
                    email: email.trim(),
                  });
                  setInfo(isAr ? res.messageAr || 'تم إرسال الرمز' : res.messageEn || 'Reset logged');
                } catch (err) {
                  setError((err as Error).message);
                }
              }}
              style={{ padding: 10, borderRadius: 8, background: theme.surfaceAlt, color: theme.text, border: `1px solid ${theme.border}`, cursor: 'pointer', fontSize: 12 }}
            >
              <KeyRound size={14} style={{ verticalAlign: 'middle', marginInlineEnd: 6 }} />
              {t('طلب رمز استعادة', 'Request Reset Token')}
            </button>
            <input
              value={resetForm.token}
              onChange={(e) => setResetForm({ ...resetForm, token: e.target.value })}
              placeholder={t('رمز الاستعادة', 'Reset Token')}
              style={inputStyle}
            />
            <input
              type="password"
              value={resetForm.newPassword}
              onChange={(e) => setResetForm({ ...resetForm, newPassword: e.target.value })}
              placeholder={t('كلمة المرور الجديدة', 'New Password')}
              style={inputStyle}
            />
            <button
              type="button"
              onClick={async () => {
                setError('');
                try {
                  await apiCall('/api/auth/reset-password', 'POST', {
                    email: email.trim(),
                    token: resetForm.token.trim(),
                    newPassword: resetForm.newPassword,
                  });
                  setMode('login');
                  setInfo(t('تم تحديث كلمة المرور بنجاح، يمكنك تسجيل الدخول الآن', 'Password updated — sign in now'));
                } catch (err) {
                  setError((err as Error).message);
                }
              }}
              style={{ padding: 11, borderRadius: 8, background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', cursor: 'pointer' }}
            >
              {t('تأكيد تعيين كلمة المرور', 'Confirm New Password')}
            </button>
          </div>
        )}

        <div
          style={{
            marginTop: 18,
            paddingTop: 14,
            borderTop: `1px solid ${theme.border}`,
            fontSize: 11,
            color: theme.textMuted,
            display: 'grid',
            gap: 6,
          }}
        >
          <div>{isAr ? MAMARI_SUPPORT.creditAr : MAMARI_SUPPORT.creditEn}</div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <span dir="ltr" style={{ fontWeight: 700, color: theme.accent }}>{MAMARI_SUPPORT.phoneDisplay}</span>
            <button
              type="button"
              onClick={() => openDesktopExternal(MAMARI_SUPPORT.telUrl)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '4px 10px',
                borderRadius: 6,
                background: theme.surfaceAlt,
                border: `1px solid ${theme.border}`,
                color: theme.text,
                cursor: 'pointer',
                fontSize: 11,
              }}
            >
              <PhoneCall size={12} />
              <span>{t('اتصال بالدعم الفني', 'Call Support')}</span>
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
