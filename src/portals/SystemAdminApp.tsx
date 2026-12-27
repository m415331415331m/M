import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Database,
  HardDriveDownload,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  Play,
  Power,
  RefreshCw,
  Server,
  Shield,
  ShieldAlert,
  Smartphone,
  Sun,
} from 'lucide-react';
import { apiRequest, setInMemoryToken, subscribeRealtimeEvents } from '../lib/apiClient';
import { playNotificationChime } from '../lib/soundAlert';
import { FloatingToastStack, type ToastItem } from '../components/FloatingToastStack';
import { PortalHeaderBar } from '../components/PortalHeaderBar';
import { ResponsivePortalDrawer, useEdgeSwipeToOpen } from '../components/ResponsivePortalDrawer';
import type { AuthUserDto } from '../types/ecosystem';
import {
  isUnauthorizedHttpError,
  persistActiveTab,
  readPersistedTab,
} from '../core/portalStatePersistence';

type Lang = 'ar' | 'en';
type SysTab = 'health' | 'sessions' | 'security' | 'errors' | 'backups' | 'providers';
const SYS_TABS: readonly SysTab[] = ['health', 'sessions', 'security', 'errors', 'backups', 'providers'];

export function SystemAdminApp() {
  const [lang, setLang] = useState<Lang>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('wesal_lang') === 'en' ? 'en' : 'ar';
    }
    return 'ar';
  });
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('wesal_theme') === 'dark' ? 'dark' : 'light';
    }
    return 'light';
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [tab, setTab] = useState<SysTab>(() => {
    if (typeof window === 'undefined') return 'health';
    return readPersistedTab(
      'sysadmin',
      SYS_TABS,
      'health',
      window.location.hash,
      window.sessionStorage,
      window.localStorage,
    );
  });
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loginForm, setLoginForm] = useState({ email: 'saeed.mamri2017@gmail.com', password: '' });
  const [errorMsg, setErrorMsg] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  const pushToast = useCallback((kind: ToastItem['kind'], message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, kind, message }]);
  }, []);
  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const [overview, setOverview] = useState<{
    environment?: 'DEVELOPMENT' | 'STAGING' | 'PRODUCTION';
    server: { nodeVersion: string; platform: string; uptimeSeconds: number; rssMb: number; heapUsedMb: number; heapTotalMb: number; loadAvg: number[]; wsClients: number };
    database: { connected: boolean; latencyMs: number; tables: { users: number; stores: number; orders: number; drivers: number } };
    security: { activeSessions: number; failedLogins24h: number };
    errorsCount: number;
    jobs: Array<{ id: number; jobName: string; lastRunAt: string | null; status: string; detailsJson: Record<string, unknown> }>;
    backups: Array<{ id: number; checksum: string; summaryJson: { orders?: number; stores?: number; sizeBytes?: number }; createdAt: string }>;
    maintenanceMode: { enabled: boolean; messageAr?: string; messageEn?: string };
    appVersions: {
      customerAndroid?: { version?: string; buildCode?: number; apkUrl?: string; downloadUrl?: string };
      customerIos?: { version?: string; buildNumber?: number; ipaUrl?: string; downloadUrl?: string };
      driverAndroid?: { version?: string; buildCode?: number; apkUrl?: string; downloadUrl?: string };
      driverIos?: { version?: string; buildNumber?: number; ipaUrl?: string; downloadUrl?: string };
      mobileAndroid?: { version?: string; buildCode?: number; apkUrl?: string; downloadUrl?: string };
      mobileIos?: { version?: string; buildNumber?: number; ipaUrl?: string; downloadUrl?: string };
      desktopWindows?: { version?: string; build?: number; installerUrl?: string; downloadUrl?: string };
    };
  } | null>(null);

  const [sessionsList, setSessionsList] = useState<Array<{ id: number; email: string; fullName: string; portal: string; ipAddress: string; createdAt: string; revokedAt: string | null }>>([]);
  const [loginAttempts, setLoginAttempts] = useState<Array<{ id: number; email: string; ipAddress: string; success: boolean; reason: string; createdAt: string }>>([]);
  const [errorsList, setErrorsList] = useState<Array<{ id: number; method: string; route: string; statusCode: number; message: string; createdAt: string }>>([]);
  const [providers, setProviders] = useState<{
    smsOtp: { configured: boolean; providerName: string; senderId: string };
    maps: { configured: boolean; providerName: string; googleMapsConfigured: boolean };
    paymentGateway: { configured: boolean; providerName: string };
    emailSmtp: { configured: boolean; fromAddress: string };
    firebasePush: { configured: boolean };
  } | null>(null);

  const [maintForm, setMaintForm] = useState({ enabled: false, messageAr: '', messageEn: '' });
  const [providerForm, setProviderForm] = useState({ smsProviderName: '', smsSenderId: '', mapsProviderName: 'OpenStreetMap + Leaflet', paymentProviderName: 'COD + Internal Wallet', smtpFrom: '' });
  const [versionsForm, setVersionsForm] = useState({
    customerVersion: '2.4.0',
    customerBuild: '5',
    customerApkUrl: '',
    customerIosVersion: '2.4.0',
    customerIosBuild: '5',
    customerIosUrl: '',
    driverVersion: '2.4.0',
    driverBuild: '5',
    driverApkUrl: '',
    driverIosVersion: '2.4.0',
    driverIosBuild: '5',
    driverIosUrl: '',
    desktopVersion: '2.4.0',
    desktopBuild: '5',
    desktopUrl: '',
  });
  const [verifyBackupText, setVerifyBackupText] = useState('');

  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);
  const swipeHandlers = useEdgeSwipeToOpen(isAr, () => setMobileDrawerOpen(true));

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = isAr ? 'rtl' : 'ltr';
    try {
      localStorage.setItem('wesal_lang', lang);
    } catch {
      // ignore
    }
  }, [lang, isAr]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', themeMode === 'dark');
    try {
      localStorage.setItem('wesal_theme', themeMode);
    } catch {
      // ignore
    }
  }, [themeMode]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    persistActiveTab('sysadmin', tab, window.sessionStorage, window.localStorage);
    const targetHash = tab === 'health' ? '' : `#tab=${encodeURIComponent(tab)}`;
    if (window.location.hash !== targetHash) {
      try {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${targetHash}`);
      } catch {
        // ignore
      }
    }
  }, [tab]);

  const loadSysAdmin = useCallback(async (showFeedback = false) => {
    if (showFeedback) setRefreshing(true);
    try {
      const session = await apiRequest<{ authenticated: boolean; user: AuthUserDto | null }>('/api/auth/session', { bypassCache: true });
      if (!session.authenticated || !session.user || session.user.roleCode !== 'SUPER_ADMIN') {
        setInMemoryToken(null);
        setUser(null);
        setLoading(false);
        return;
      }
      setUser(session.user);

      const [ov, sess, attempts, errs, prov] = await Promise.all([
        apiRequest<NonNullable<typeof overview>>('/api/sysadmin/overview', { bypassCache: true }),
        apiRequest<{ sessions: typeof sessionsList }>('/api/sysadmin/sessions', { bypassCache: true }).catch(() => null),
        apiRequest<{ attempts: typeof loginAttempts }>('/api/sysadmin/login-attempts', { bypassCache: true }).catch(() => null),
        apiRequest<{ errors: typeof errorsList }>('/api/sysadmin/errors', { bypassCache: true }).catch(() => null),
        apiRequest<{ providers: NonNullable<typeof providers> }>('/api/sysadmin/providers', { bypassCache: true }).catch(() => null),
      ]);

      setOverview(ov);
      if (sess) setSessionsList(sess.sessions ?? []);
      if (attempts) setLoginAttempts(attempts.attempts ?? []);
      if (errs) setErrorsList(errs.errors ?? []);
      if (prov) setProviders(prov.providers);
      setLastSyncedAt(new Date());
      if (showFeedback) {
        playNotificationChime('success');
        pushToast('success', isAr ? 'تم تحديث قراءات الخادم والأمان بنجاح' : 'System telemetry refreshed');
      }
      setMaintForm({
        enabled: Boolean(ov.maintenanceMode?.enabled),
        messageAr: ov.maintenanceMode?.messageAr || '',
        messageEn: ov.maintenanceMode?.messageEn || '',
      });
      if (prov) {
        setProviderForm({
          smsProviderName: prov.providers.smsOtp.providerName,
          smsSenderId: prov.providers.smsOtp.senderId,
          mapsProviderName: prov.providers.maps.providerName,
          paymentProviderName: prov.providers.paymentGateway.providerName,
          smtpFrom: prov.providers.emailSmtp.fromAddress,
        });
      }
      const custAndVer = ov.appVersions?.customerAndroid || ov.appVersions?.mobileAndroid;
      const custIosVer = ov.appVersions?.customerIos || ov.appVersions?.mobileIos;
      const drvAndVer = ov.appVersions?.driverAndroid || ov.appVersions?.mobileAndroid;
      const drvIosVer = ov.appVersions?.driverIos || ov.appVersions?.mobileIos;
      const deskVer = ov.appVersions?.desktopWindows || (ov.appVersions as Record<string, { version?: string; build?: number; installerUrl?: string; downloadUrl?: string }> | undefined)?.windowsDesktop;
      setVersionsForm({
        customerVersion: custAndVer?.version || '2.4.0',
        customerBuild: String(custAndVer?.buildCode ?? 5),
        customerApkUrl: custAndVer?.downloadUrl || custAndVer?.apkUrl || '',
        customerIosVersion: custIosVer?.version || '2.4.0',
        customerIosBuild: String(custIosVer?.buildNumber ?? 5),
        customerIosUrl: custIosVer?.downloadUrl || custIosVer?.ipaUrl || '',
        driverVersion: drvAndVer?.version || '2.4.0',
        driverBuild: String(drvAndVer?.buildCode ?? 5),
        driverApkUrl: drvAndVer?.downloadUrl || drvAndVer?.apkUrl || '',
        driverIosVersion: drvIosVer?.version || '2.4.0',
        driverIosBuild: String(drvIosVer?.buildNumber ?? 5),
        driverIosUrl: drvIosVer?.downloadUrl || drvIosVer?.ipaUrl || '',
        desktopVersion: deskVer?.version || '2.4.0',
        desktopBuild: String(deskVer?.build || 5),
        desktopUrl: deskVer?.downloadUrl || deskVer?.installerUrl || '',
      });
    } catch (err) {
      if (isUnauthorizedHttpError(err)) {
        setInMemoryToken(null);
        setUser(null);
      } else if (showFeedback) {
        pushToast('error', (err as Error).message);
      }
    } finally {
      setLoading(false);
      if (showFeedback) setRefreshing(false);
    }
  }, [isAr, pushToast]);

  useEffect(() => {
    void loadSysAdmin(false);
  }, [loadSysAdmin]);

  useEffect(() => {
    if (!user) return;
    const unsub = subscribeRealtimeEvents((eventName) => {
      if (eventName.startsWith('call:')) return;
      void loadSysAdmin(false);
    });
    return unsub;
  }, [user, loadSysAdmin]);

  useEffect(() => {
    if (!user) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadSysAdmin(false);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [user, loadSysAdmin]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authSubmitting) return;
    setErrorMsg('');
    setAuthSubmitting(true);
    try {
      setInMemoryToken(null);
      const res = await apiRequest<{ token: string }>('/api/auth/login', {
        method: 'POST',
        body: { email: loginForm.email.trim(), password: loginForm.password, expectedPortal: 'SYSADMIN' },
      });
      if (!res?.token) throw new Error(t('تعذر إتمام تسجيل الدخول حالياً، يرجى المحاولة مجدداً.', 'Unable to complete sign in right now.'));
      setInMemoryToken(res.token);
      await loadSysAdmin();
    } catch (err) {
      setInMemoryToken(null);
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('تعذر إتمام تسجيل الدخول، يرجى المحاولة مرة أخرى.', 'Unable to sign in. Please try again.'),
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0D0E11] text-[#FAF9F7] flex items-center justify-center">
        <p className="text-sm">{t('جاري تحميل وحدة إدارة النظام...', 'Loading System Administration...')}</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="wesal-portal min-h-screen bg-[#F6F7F9] dark:bg-[#101216] text-[#20242B] dark:text-[#F8FAFC] flex flex-col justify-between p-6 transition-colors">
        <header className="max-w-5xl w-full mx-auto flex items-center justify-between gap-2">
          <span className="text-base sm:text-xl font-bold whitespace-nowrap text-[#101216] dark:text-[#D4AF37]">WESAL SYSADMIN</span>
          <div className="flex items-center gap-2 sm:gap-3 text-xs shrink-0">
            <a href="/" className="whitespace-nowrap text-[#697386] dark:text-[#A7B0BE] hover:text-[#101216] dark:hover:text-white">
              {t('العملاء', 'Store')}
            </a>
            <button
              type="button"
              onClick={() => setThemeMode((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="p-2 rounded border border-[#E5E7EB] dark:border-[#2A313C] cursor-pointer"
            >
              {themeMode === 'dark' ? <Sun className="w-3.5 h-3.5 text-[#D4AF37]" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button type="button" onClick={() => setLang(isAr ? 'en' : 'ar')} className="px-2.5 sm:px-3 py-1.5 whitespace-nowrap rounded border border-[#E5E7EB] dark:border-[#2A313C] cursor-pointer">
              {isAr ? 'English' : 'العربية'}
            </button>
          </div>
        </header>
        <main className="max-w-md w-full mx-auto bg-white dark:bg-[#1C2128] text-[#141519] dark:text-[#F8FAFC] border border-[#E5E7EB] dark:border-[#2A313C] rounded-2xl p-8 space-y-5 shadow-lg my-8">
          <h1 className="text-2xl font-bold text-[#101216] dark:text-[#F8FAFC]">{t('دخول إدارة النظام والبنية التحتية', 'System Administration Sign In')}</h1>
          {errorMsg && <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 text-xs">{errorMsg}</div>}
          <form onSubmit={handleLogin} className="space-y-3">
            <input
              type="email"
              required
              value={loginForm.email}
              onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
              className="w-full px-3 py-2.5 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] rounded-lg text-sm"
            />
            <input
              type="password"
              required
              value={loginForm.password}
              onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
              placeholder={t('كلمة مرور المدير العام', 'Super Admin Password')}
              className="w-full px-3 py-2.5 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] rounded-lg text-sm"
            />
            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full py-3 rounded-xl bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold text-sm hover:opacity-95 disabled:opacity-60 transition-opacity cursor-pointer"
            >
              {authSubmitting ? t('جاري التحقق...', 'Verifying...') : t('دخول إدارة النظام', 'Enter Console')}
            </button>
          </form>
        </main>
        <footer className="text-center text-xs text-stone-500">WESAL SYSADMIN · Infrastructure & Security Console</footer>
      </div>
    );
  }

  const navItems: Array<{ id: SysTab; ar: string; en: string; icon: React.ReactNode }> = [
    { id: 'health', ar: 'صحة الخادم والصيانة', en: 'Health & Maintenance', icon: <Server className="w-4 h-4" /> },
    { id: 'sessions', ar: 'الجلسات النشطة', en: 'Active Sessions', icon: <KeyRound className="w-4 h-4" /> },
    { id: 'security', ar: 'محاولات الدخول', en: 'Login Attempts', icon: <ShieldAlert className="w-4 h-4" /> },
    { id: 'errors', ar: 'سجل أخطاء الخادم', en: 'System Error Logs', icon: <AlertTriangle className="w-4 h-4" /> },
    { id: 'backups', ar: 'النسخ الاحتياطي والمهام', en: 'Backups & Jobs', icon: <HardDriveDownload className="w-4 h-4" /> },
    { id: 'providers', ar: 'المزودون والإصدارات', en: 'Providers & Versions', icon: <Smartphone className="w-4 h-4" /> },
  ];

  return (
    <div className="wesal-portal min-h-screen bg-[#F6F7F9] dark:bg-[#101216] text-[#20242B] dark:text-[#F8FAFC] flex flex-col lg:flex-row transition-colors">
      <ResponsivePortalDrawer
        isAr={isAr}
        mobileOpen={mobileDrawerOpen}
        desktopCollapsed={sidebarCollapsed}
        onCloseMobile={() => setMobileDrawerOpen(false)}
      >
        <div className="space-y-6">
          <div>
            <div className="text-lg font-bold text-[#D4AF37] flex items-center gap-2">
              <Server className="w-5 h-5" />
              <span>WESAL SYSADMIN</span>
            </div>
            <div className="text-xs text-stone-400 mt-1">{user.email}</div>
          </div>

          <nav className="space-y-1">
            {navItems.map((it) => (
              <button
                key={it.id}
                type="button"
                onClick={() => {
                  setTab(it.id);
                  setMobileDrawerOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium cursor-pointer ${
                  tab === it.id ? 'bg-[#D4AF37] text-[#101216] font-bold' : 'text-stone-300 hover:bg-white/10'
                }`}
              >
                {it.icon}
                <span>{isAr ? it.ar : it.en}</span>
              </button>
            ))}
          </nav>

          <a href="/admin" className="w-full flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#2A313C] text-xs text-stone-200 hover:bg-white/5">
            <Shield className="w-4 h-4" />
            <span>{t('لوحة العمليات (/admin)', 'Operations Admin')}</span>
          </a>
        </div>

        <div className="space-y-2 pt-6 border-t border-[#2A313C] text-xs">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setThemeMode((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="py-2 rounded border border-[#2A313C] flex items-center justify-center gap-1 cursor-pointer"
            >
              {themeMode === 'dark' ? <Sun className="w-3.5 h-3.5 text-[#D4AF37]" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{themeMode === 'dark' ? t('نهاري', 'Light') : t('ليلي', 'Dark')}</span>
            </button>
            <button type="button" onClick={() => setLang(isAr ? 'en' : 'ar')} className="py-2 rounded border border-[#2A313C] cursor-pointer">
              {isAr ? 'EN' : 'عربي'}
            </button>
          </div>
          <button
            type="button"
            onClick={async () => {
              await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
              setInMemoryToken(null);
              setUser(null);
              setOverview(null);
              setSessionsList([]);
              setLoginAttempts([]);
              setErrorsList([]);
            }}
            className="w-full py-2 rounded bg-white/10 hover:bg-white/20 flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t('تسجيل الخروج', 'Sign Out')}</span>
          </button>
        </div>
      </ResponsivePortalDrawer>

      <main
        className="flex-1 p-4 sm:p-6 lg:p-8 space-y-6 overflow-y-auto"
        onTouchStart={swipeHandlers.onTouchStart}
        onTouchEnd={swipeHandlers.onTouchEnd}
      >
        <PortalHeaderBar
          isAr={isAr}
          portalBadge={t('النظام التقني', 'WESAL SYSADMIN')}
          sectionTitle={(() => {
            const active = navItems.find((item) => item.id === tab);
            return active ? (isAr ? active.ar : active.en) : t('صحة الخادم', 'System Health');
          })()}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
          onOpenMobileMenu={() => setMobileDrawerOpen(true)}
          onRefresh={() => void loadSysAdmin(true)}
          refreshing={refreshing}
          lastSyncedAt={lastSyncedAt}
          themeMode={themeMode}
          onToggleTheme={() => setThemeMode((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          onToggleLang={() => setLang(isAr ? 'en' : 'ar')}
          refreshTestId="sysadmin-refresh-btn"
        />

        <FloatingToastStack toasts={toasts} onDismiss={dismissToast} isAr={isAr} />

        {(errorMsg || successMsg) && (
          <div className="space-y-2">
            {errorMsg && <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-red-800 dark:text-red-300 text-xs">{errorMsg}</div>}
            {successMsg && <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300 text-xs">{successMsg}</div>}
          </div>
        )}

        {tab === 'health' && overview && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C] text-xs">
              <div className="font-bold">{t('بيئة التشغيل النشطة حالياً', 'Active Runtime Environment')}</div>
              <span
                className={`px-2.5 py-1 rounded-md font-mono font-bold ${
                  overview.environment === 'PRODUCTION'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-300'
                }`}
              >
                {overview.environment || 'DEVELOPMENT'}
              </span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C]">
                <div className="text-xs text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-[#D4AF37]" /> PostgreSQL
                </div>
                <div className="text-xl font-bold font-mono mt-1 text-emerald-700 dark:text-emerald-400">
                  {overview.database.connected ? `Connected (${overview.database.latencyMs}ms)` : 'Offline'}
                </div>
              </div>
              <div className="p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C]">
                <div className="text-xs text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-[#D4AF37]" /> Memory / Uptime
                </div>
                <div className="text-xl font-bold font-mono mt-1">
                  {overview.server.rssMb}MB · {overview.server.uptimeSeconds}s
                </div>
              </div>
              <div className="p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C]">
                <div className="text-xs text-stone-500 dark:text-stone-400">{t('اتصالات WebSocket / الجلسات', 'WS Clients / Sessions')}</div>
                <div className="text-xl font-bold font-mono mt-1">
                  {overview.server.wsClients} / {overview.security.activeSessions}
                </div>
              </div>
              <div className="p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C]">
                <div className="text-xs text-stone-500 dark:text-stone-400">{t('أخطاء / دخول فاشل 24س', 'Errors / Failed Logins')}</div>
                <div className="text-xl font-bold font-mono mt-1">
                  {overview.errorsCount} / {overview.security.failedLogins24h}
                </div>
              </div>
            </div>

            <div className="p-5 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C] grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
              <div><strong>Users:</strong> {overview.database.tables.users}</div>
              <div><strong>Stores:</strong> {overview.database.tables.stores}</div>
              <div><strong>Orders:</strong> {overview.database.tables.orders}</div>
              <div><strong>Drivers:</strong> {overview.database.tables.drivers}</div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  setErrorMsg('');
                  await apiRequest('/api/sysadmin/maintenance', { method: 'POST', body: maintForm });
                  setSuccessMsg(maintForm.enabled ? t('تم تفعيل وضع الصيانة', 'Maintenance mode enabled') : t('تم إيقاف وضع الصيانة', 'Maintenance mode disabled'));
                  await loadSysAdmin();
                } catch (err) {
                  setErrorMsg((err as Error).message);
                }
              }}
              className="p-6 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-4 max-w-2xl"
            >
              <h2 className="text-base font-bold flex items-center gap-2">
                <Power className="w-4 h-4 text-[#C59B27]" />
                <span>{t('التحكم في وضع الصيانة المجدولة', 'Platform Maintenance Mode Control')}</span>
              </h2>
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={maintForm.enabled}
                  onChange={(e) => setMaintForm({ ...maintForm, enabled: e.target.checked })}
                />
                <span>{t('تفعيل وضع الصيانة (يوقف إنشاء الطلبات مؤقتاً مع إشعار المستخدمين)', 'Enable Maintenance Mode (503 on new orders)')}</span>
              </label>
              <input
                value={maintForm.messageAr}
                onChange={(e) => setMaintForm({ ...maintForm, messageAr: e.target.value })}
                placeholder={t('رسالة الصيانة بالعربية', 'Maintenance message AR')}
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs"
              />
              <input
                value={maintForm.messageEn}
                onChange={(e) => setMaintForm({ ...maintForm, messageEn: e.target.value })}
                placeholder={t('رسالة الصيانة بالإنجليزية', 'Maintenance message EN')}
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs"
              />
              <button type="submit" className="px-5 py-2.5 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold cursor-pointer">
                {t('تطبيق حالة الصيانة', 'Save Maintenance State')}
              </button>
            </form>
          </div>
        )}

        {tab === 'sessions' && (
          <div className="space-y-3">
            <h2 className="text-lg font-bold">{t('الجلسات المسجلة والمفتوحة', 'Active & Historical Sessions')}</h2>
            {sessionsList.map((s) => (
              <div key={s.id} className="p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C] flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold">{s.fullName} ({s.email})</div>
                  <div className="text-stone-500 dark:text-stone-400">
                    {s.portal} · IP: {s.ipAddress} · {new Date(s.createdAt).toLocaleString()} ·{' '}
                    {s.revokedAt ? t('ملغاة', 'REVOKED') : t('نشطة', 'ACTIVE')}
                  </div>
                </div>
                {!s.revokedAt && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        setErrorMsg('');
                        await apiRequest(`/api/sysadmin/sessions/${s.id}/revoke`, { method: 'POST' });
                        setSuccessMsg(t('تم إنهاء الجلسة', 'Session revoked'));
                        await loadSysAdmin();
                      } catch (err) {
                        setErrorMsg((err as Error).message);
                      }
                    }}
                    className="px-3 py-1.5 rounded border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 font-semibold cursor-pointer"
                  >
                    {t('سحب الجلسة', 'Revoke')}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'security' && (
          <div className="space-y-3">
            <h2 className="text-lg font-bold">{t('سجل محاولات الدخول والحماية من التخمين', 'Login Attempts & Brute-Force Monitor')}</h2>
            {loginAttempts.map((a) => (
              <div key={a.id} className="p-3 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C] flex justify-between text-xs">
                <span>
                  <strong>{a.email}</strong> · {a.ipAddress} · {a.reason}
                </span>
                <span className={a.success ? 'text-emerald-700 dark:text-emerald-400 font-bold' : 'text-red-700 dark:text-red-400 font-bold'}>
                  {a.success ? 'SUCCESS' : 'FAILED'} · {new Date(a.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}

        {tab === 'errors' && (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold">{t('سجل أخطاء الخادم (HTTP 500)', 'Server System Error Logs')}</h2>
              <button
                type="button"
                onClick={async () => {
                  try {
                    setErrorMsg('');
                    await apiRequest('/api/sysadmin/errors/clear', { method: 'POST' });
                    setSuccessMsg(t('تم مسح سجل الأخطاء', 'Error logs cleared'));
                    await loadSysAdmin();
                  } catch (err) {
                    setErrorMsg((err as Error).message);
                  }
                }}
                className="px-3 py-1.5 rounded border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#1C2128] text-xs font-semibold cursor-pointer"
              >
                {t('مسح السجل', 'Clear Error Logs')}
              </button>
            </div>
            {errorsList.length === 0 ? (
              <div className="p-6 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C] text-xs text-stone-500 dark:text-stone-400">
                {t('لا توجد أخطاء مسجلة.', 'Zero unhandled server errors logged.')}
              </div>
            ) : (
              errorsList.map((e) => (
                <div key={e.id} className="p-3 bg-white dark:bg-[#1C2128] rounded-xl border border-red-200 dark:border-red-900/60 text-xs font-mono">
                  <div className="font-bold text-red-700 dark:text-red-400">{e.method} {e.route} [{e.statusCode}]</div>
                  <div>{e.message}</div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'backups' && overview && (
          <div className="space-y-6">
            <div className="p-5 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3">
              <h2 className="text-base font-bold">{t('المهام المجدولة والتنفيذ الفوري', 'Scheduled Jobs Runner')}</h2>
              {overview.jobs.map((job) => (
                <div key={job.id} className="p-3 rounded-lg bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C] flex items-center justify-between text-xs">
                  <div>
                    <div className="font-mono font-bold">{job.jobName}</div>
                    <div className="text-stone-500 dark:text-stone-400">
                      Status: {job.status} · Last Run: {job.lastRunAt ? new Date(job.lastRunAt).toLocaleString() : 'Never'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        setErrorMsg('');
                        await apiRequest(`/api/sysadmin/jobs/${job.jobName}/run`, { method: 'POST' });
                        setSuccessMsg(t(`تم تشغيل المهمة ${job.jobName}`, `Job ${job.jobName} executed`));
                        await loadSysAdmin();
                      } catch (err) {
                        setErrorMsg((err as Error).message);
                      }
                    }}
                    className="px-3 py-1.5 rounded bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span>{t('تشغيل الآن', 'Run Now')}</span>
                  </button>
                </div>
              ))}
            </div>

            <div className="p-5 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-4">
              <div className="flex flex-wrap justify-between items-center gap-3">
                <h2 className="text-base font-bold">{t('إنشاء وتحميل والتحقق من النسخ الاحتياطي', 'PostgreSQL Snapshot Backups')}</h2>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      setErrorMsg('');
                      const res = await apiRequest<{ backup: { id: number; checksum: string }; snapshot: unknown }>('/api/sysadmin/backups/create', {
                        method: 'POST',
                      });
                      const blob = new Blob([JSON.stringify(res.snapshot, null, 2)], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `wesal-backup-${res.backup.id}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                      setSuccessMsg(`Backup #${res.backup.id} SHA-256: ${res.backup.checksum.slice(0, 16)}...`);
                      await loadSysAdmin();
                    } catch (err) {
                      setErrorMsg((err as Error).message);
                    }
                  }}
                  className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold cursor-pointer"
                >
                  {t('إنشاء وتحميل نسخة احتياطية JSON', 'Create & Download JSON Backup')}
                </button>
              </div>
              {overview.backups.map((b) => (
                <div key={b.id} className="p-3 rounded-lg bg-stone-50 dark:bg-[#101216] text-xs font-mono flex justify-between">
                  <span>Backup #{b.id} · {b.summaryJson?.sizeBytes ?? 0} bytes</span>
                  <span>SHA256: {b.checksum.slice(0, 20)}...</span>
                </div>
              ))}
              <div className="space-y-2 pt-2 border-t border-stone-100 dark:border-[#2A313C]">
                <textarea
                  value={verifyBackupText}
                  onChange={(e) => setVerifyBackupText(e.target.value)}
                  placeholder={t('الصق ملف النسخة الاحتياطية JSON للتحقق من سلامتها (SHA-256)...', 'Paste backup JSON to verify integrity...')}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs font-mono h-24"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const parsed = JSON.parse(verifyBackupText);
                      const res = await apiRequest<{ valid: boolean; computedChecksum: string }>('/api/sysadmin/backups/verify', {
                        method: 'POST',
                        body: { snapshot: parsed },
                      });
                      setSuccessMsg(`Valid JSON snapshot · Checksum: ${res.computedChecksum.slice(0, 24)}...`);
                    } catch (err) {
                      setErrorMsg((err as Error).message);
                    }
                  }}
                  className="px-4 py-2 rounded-lg border border-stone-300 dark:border-[#2A313C] text-xs font-bold cursor-pointer"
                >
                  {t('فحص سلامة النسخة', 'Verify Snapshot')}
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'providers' && providers && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  setErrorMsg('');
                  await apiRequest('/api/sysadmin/providers', { method: 'POST', body: providerForm });
                  setSuccessMsg(t('تم حفظ إعدادات مزودي الخدمة', 'Providers updated'));
                  await loadSysAdmin();
                } catch (err) {
                  setErrorMsg((err as Error).message);
                }
              }}
              className="p-5 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3"
            >
              <h2 className="text-base font-bold">{t('حالة وإعدادات المزودين (دون كشف المفاتيح السرية)', 'External Service Providers')}</h2>
              <div className="grid grid-cols-2 gap-2 text-xs bg-stone-50 dark:bg-[#101216] p-3 rounded-lg">
                <div>SMS OTP Key: <strong>{providers.smsOtp.configured ? 'Configured' : 'Missing'}</strong></div>
                <div>SMTP Host: <strong>{providers.emailSmtp.configured ? 'Configured' : 'Missing'}</strong></div>
                <div>Maps Tiles: <strong>OpenStreetMap + Leaflet</strong></div>
                <div>Firebase Push: <strong>{providers.firebasePush.configured ? 'Configured' : 'Missing'}</strong></div>
              </div>
              <input
                value={providerForm.smsProviderName}
                onChange={(e) => setProviderForm({ ...providerForm, smsProviderName: e.target.value })}
                placeholder="SMS Provider Name"
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs"
              />
              <input
                value={providerForm.smsSenderId}
                onChange={(e) => setProviderForm({ ...providerForm, smsSenderId: e.target.value })}
                placeholder="SMS Sender ID"
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs"
              />
              <input
                value={providerForm.smtpFrom}
                onChange={(e) => setProviderForm({ ...providerForm, smtpFrom: e.target.value })}
                placeholder="SMTP From Address"
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs"
              />
              <button type="submit" className="px-5 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold cursor-pointer">
                {t('حفظ المزودين', 'Save Providers')}
              </button>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  setErrorMsg('');
                  await apiRequest('/api/sysadmin/versions', {
                    method: 'POST',
                    body: {
                      customerAndroid: {
                        version: versionsForm.customerVersion,
                        buildCode: Number(versionsForm.customerBuild),
                        packageId: 'com.wesal.customer',
                        apkUrl: versionsForm.customerApkUrl,
                        downloadUrl: versionsForm.customerApkUrl,
                      },
                      customerIos: {
                        version: versionsForm.customerIosVersion,
                        buildNumber: Number(versionsForm.customerIosBuild),
                        bundleIdentifier: 'com.wesal.customer',
                        ipaUrl: versionsForm.customerIosUrl,
                        downloadUrl: versionsForm.customerIosUrl,
                      },
                      driverAndroid: {
                        version: versionsForm.driverVersion,
                        buildCode: Number(versionsForm.driverBuild),
                        packageId: 'com.wesal.driver',
                        apkUrl: versionsForm.driverApkUrl,
                        downloadUrl: versionsForm.driverApkUrl,
                      },
                      driverIos: {
                        version: versionsForm.driverIosVersion,
                        buildNumber: Number(versionsForm.driverIosBuild),
                        bundleIdentifier: 'com.wesal.driver',
                        ipaUrl: versionsForm.driverIosUrl,
                        downloadUrl: versionsForm.driverIosUrl,
                      },
                      desktopWindows: {
                        version: versionsForm.desktopVersion,
                        build: Number(versionsForm.desktopBuild),
                        packageId: 'com.wesal.desktop',
                        installerUrl: versionsForm.desktopUrl,
                        downloadUrl: versionsForm.desktopUrl,
                      },
                    },
                  });
                  setSuccessMsg(t('تم تحديث إصدارات التطبيقات وروابط التنزيل', 'App versions updated'));
                } catch (err) {
                  setErrorMsg((err as Error).message);
                }
              }}
              className="p-5 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3"
            >
              <h2 className="text-base font-bold">{t('إصدارات التطبيقات وروابط التحميل (/downloads)', 'Application Versions & Download Links')}</h2>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <input
                  value={versionsForm.customerVersion}
                  onChange={(e) => setVersionsForm({ ...versionsForm, customerVersion: e.target.value })}
                  placeholder="Customer Android Version"
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg font-mono"
                />
                <input
                  value={versionsForm.customerApkUrl}
                  onChange={(e) => setVersionsForm({ ...versionsForm, customerApkUrl: e.target.value })}
                  placeholder="Customer Android APK URL (GitHub auto)"
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg"
                />
                <input
                  value={versionsForm.customerIosVersion}
                  onChange={(e) => setVersionsForm({ ...versionsForm, customerIosVersion: e.target.value })}
                  placeholder="Customer iOS Version"
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg font-mono"
                />
                <input
                  value={versionsForm.customerIosUrl}
                  onChange={(e) => setVersionsForm({ ...versionsForm, customerIosUrl: e.target.value })}
                  placeholder="Customer Apple iOS IPA URL (GitHub auto)"
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg"
                />
                <input
                  value={versionsForm.driverVersion}
                  onChange={(e) => setVersionsForm({ ...versionsForm, driverVersion: e.target.value })}
                  placeholder="Driver Android Version"
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg font-mono"
                />
                <input
                  value={versionsForm.driverApkUrl}
                  onChange={(e) => setVersionsForm({ ...versionsForm, driverApkUrl: e.target.value })}
                  placeholder="Driver Android APK URL (GitHub auto)"
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg"
                />
                <input
                  value={versionsForm.driverIosVersion}
                  onChange={(e) => setVersionsForm({ ...versionsForm, driverIosVersion: e.target.value })}
                  placeholder="Driver iOS Version"
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg font-mono"
                />
                <input
                  value={versionsForm.driverIosUrl}
                  onChange={(e) => setVersionsForm({ ...versionsForm, driverIosUrl: e.target.value })}
                  placeholder="Driver Apple iOS IPA URL (GitHub auto)"
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg"
                />
                <input
                  value={versionsForm.desktopVersion}
                  onChange={(e) => setVersionsForm({ ...versionsForm, desktopVersion: e.target.value })}
                  placeholder="Desktop EXE Version"
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg font-mono"
                />
                <input
                  value={versionsForm.desktopUrl}
                  onChange={(e) => setVersionsForm({ ...versionsForm, desktopUrl: e.target.value })}
                  placeholder="Windows EXE URL (GitHub auto)"
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg"
                />
              </div>
              <button type="submit" className="px-5 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold cursor-pointer">
                {t('حفظ الإصدارات والروابط', 'Save App Versions')}
              </button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
