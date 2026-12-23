import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  DollarSign,
  FileCheck2,
  Headphones,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Navigation,
  Phone,
  Radar,
  RefreshCw,
  Server,
  Settings,
  Shield,
  ShoppingBag,
  Store,
  Sun,
  Tag,
  Truck,
  UserCheck,
  Users,
  Video,
} from 'lucide-react';
import { signInWithPopup, GoogleAuthProvider } from '@firebase/auth';
import { auth as firebaseAuth } from '../lib/firebase';
import { apiRequest, setInMemoryToken, subscribeRealtimeEvents } from '../lib/apiClient';
import { playNotificationChime, setSoundMuted } from '../lib/soundAlert';
import { LiveMap, type MapMarkerPoint } from '../components/LiveMap';
import { DispatchControlCenter } from '../components/DispatchControlCenter';
import { FloatingToastStack, type ToastItem } from '../components/FloatingToastStack';
import { InAppCallOverlay, type OutgoingCallTarget } from '../components/InAppCallOverlay';
import { PortalNotificationsDrawer } from '../components/PortalNotificationsDrawer';
import { ResponsivePortalDrawer, useEdgeSwipeToOpen } from '../components/ResponsivePortalDrawer';
import type {
  AuthUserDto,
  DeliveryZoneDto,
  LivePresenceSummaryDto,
  NotificationDto,
  OrderDto,
  SiteConfigDto,
  StoreDto,
  SupportTicketDto,
} from '../types/ecosystem';
import { ORDER_STATUS_LABELS, type OrderStatus } from '../core/orderEngine';
import { formatMoney } from '../core/i18n';

type Lang = 'ar' | 'en';
type AdminTab =
  | 'overview'
  | 'dispatch'
  | 'live_ops'
  | 'orders'
  | 'merchants'
  | 'drivers'
  | 'customers'
  | 'documents'
  | 'zones'
  | 'finance'
  | 'coupons'
  | 'tickets'
  | 'users'
  | 'settings';

export function AdminPortalApp() {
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
  const [wsTick, setWsTick] = useState(0);
  const [tab, setTab] = useState<AdminTab>('overview');
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [bootstrap, setBootstrap] = useState<{ needsClaim: boolean; defaultAdminEmail: string }>({
    needsClaim: false,
    defaultAdminEmail: 'saeed.mamri2017@gmail.com',
  });

  const [loginForm, setLoginForm] = useState({ email: 'saeed.mamri2017@gmail.com', password: '', fullName: 'سعيد المعمري' });
  const [errorMsg, setErrorMsg] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [notifHealth, setNotifHealth] = useState<{
    outbox: { pending: number; sent: number; failed: number; blockedNoProvider: number };
    providers: { fcmConfigured: boolean; apnsConfigured: boolean; webPushConfigured: boolean };
    activePushTokens: number;
  } | null>(null);
  const [outgoingCall, setOutgoingCall] = useState<OutgoingCallTarget | null>(null);
  const [siteConfig, setSiteConfig] = useState<SiteConfigDto | null>(null);

  const pushToast = useCallback((kind: ToastItem['kind'], message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, kind, message }]);
  }, []);
  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const triggerOrderCall = useCallback(
    async (orderId: number, mode: 'audio' | 'video') => {
      try {
        const res = await apiRequest<{
          orderId: number;
          orderNumber: string;
          participants: Array<{ userId: number; name: string; roleCode: string; online: boolean }>;
        }>(`/api/orders/${orderId}/call-participants`);
        const target = res.participants.find((p) => p.online) || res.participants[0];
        if (!target) {
          pushToast('warning', lang === 'ar' ? 'لا يوجد طرف متاح للاتصال بهذا الطلب حالياً' : 'No participant available to call');
          return;
        }
        setOutgoingCall({
          orderId: res.orderId,
          orderNumber: res.orderNumber,
          targetUserId: target.userId,
          targetName: target.name,
          targetRole: target.roleCode,
          mode,
        });
      } catch (err) {
        pushToast('error', (err as Error).message);
      }
    },
    [lang, pushToast],
  );

  const [dashboard, setDashboard] = useState<{
    kpis: {
      totalOrders: number;
      activeOrders: number;
      deliveredOrders: number;
      totalRevenue: number;
      totalCommission: number;
      totalStores: number;
      pendingMerchants: number;
      totalDrivers: number;
      onlineDrivers: number;
      connectedDrivers?: number;
      connectedUsers?: number;
      pendingDrivers: number;
    };
    livePresence?: LivePresenceSummaryDto;
    orders: OrderDto[];
    stores: StoreDto[];
    merchants: Array<{ id: number; nameAr: string; nameEn: string; verificationStatus: string; crNumber: string; commissionRateBps: number }>;
    drivers: Array<{
      id: number;
      fullName: string;
      email: string;
      phone: string;
      vehicleType: string;
      plateNumber: string;
      verificationStatus: string;
      isOnline: boolean;
      wsConnected?: boolean;
      currentLat: number | null;
      currentLng: number | null;
      lastLocationAt: string | null;
      totalDeliveries: number;
    }>;
    zones: DeliveryZoneDto[];
    auditLogs: Array<{ id: number; action: string; entityType: string; entityId: string; createdAt: string; ipAddress: string }>;
  } | null>(null);

  const [liveOps, setLiveOps] = useState<{
    activeOrders: OrderDto[];
    onlineDrivers: Array<{ id: number; fullName: string; currentLat: number | null; currentLng: number | null; plateNumber: string; wsConnected?: boolean }>;
    stores: StoreDto[];
    livePresence?: LivePresenceSummaryDto;
  } | null>(null);

  const [customersList, setCustomersList] = useState<
    Array<{ id: number; userId: number; fullName: string; email: string; phone: string; ordersCount: number; totalSpent: number; loyaltyPoints: number }>
  >([]);
  const [walletAdj, setWalletAdj] = useState<{ userId: string; amount: string; note: string }>({ userId: '', amount: '', note: '' });
  const [kycDocs, setKycDocs] = useState<
    Array<{ id: number; entityType: string; entityId: number; docType: string; fileUrl: string; status: string; ownerName: string; ownerEmail: string }>
  >([]);

  const [finance, setFinance] = useState<{
    payments: Array<{ id: number; orderId: number; method: string; amount: string; status: string }>;
    commissions: Array<{ id: number; orderId: number; merchantId: number; grossAmount: string; commissionAmount: string; netMerchantAmount: string }>;
    settlements: Array<{ id: number; entityType: string; entityId: number; merchantId: number | null; netPayout: string; status: string; createdAt: string }>;
    refunds: Array<{ id: number; orderId: number; amount: string; reason: string; createdAt: string }>;
  } | null>(null);

  const [adminUsers, setAdminUsers] = useState<Array<{ id: number; email: string; fullName: string; roleCode: string; isActive: boolean }>>([]);
  const [adminCoupons, setAdminCoupons] = useState<Array<{ id: number; code: string; discountType: string; discountValue: string; usedCount: number; isActive: boolean }>>([]);
  const [tickets, setTickets] = useState<SupportTicketDto[]>([]);
  const [ticketReply, setTicketReply] = useState<Record<number, string>>({});

  const [settingsForm, setSettingsForm] = useState({
    countryCode: 'YE',
    countryNameAr: 'اليمن',
    countryNameEn: 'Yemen',
    defaultCity: 'صنعاء',
    defaultLat: 15.3694,
    defaultLng: 44.191,
    currencyCode: 'YER',
    currencySymbolAr: 'ر.ي',
    currencySymbolEn: 'YER',
    phonePrefix: '+967',
    baseDeliveryFee: 1000,
    extraPerKmFee: 300,
    minDriverEarning: 500,
    defaultCommissionBps: 1500,
    driverOfferTimeoutSec: 90,
  });

  const [companyForm, setCompanyForm] = useState({
    brandNameAr: 'وِصَال',
    brandNameEn: 'WESAL',
    taglineAr: '',
    taglineEn: '',
    aboutAr: '',
    aboutEn: '',
    visionAr: '',
    visionEn: '',
    missionAr: '',
    missionEn: '',
    supportEmail: '',
    supportPhone: '',
    hqAddressAr: '',
    hqAddressEn: '',
    crNumber: '',
  });

  const [newZone, setNewZone] = useState({
    nameAr: '',
    nameEn: '',
    city: 'صنعاء',
    centerLat: '15.3694',
    centerLng: '44.191',
    radiusKm: '18',
    baseFee: '1000',
    perKmFee: '300',
  });
  const [newCoupon, setNewCoupon] = useState({ code: '', discountType: 'PERCENT', discountValue: '10', minOrderAmount: '2000' });
  const [settlementForm, setSettlementForm] = useState({ entityType: 'MERCHANT', entityId: '', totalGross: '', totalCommission: '' });
  const [refundForm, setRefundForm] = useState({ orderId: '', amount: '', reason: '' });
  const [reassignDriverId, setReassignDriverId] = useState<Record<number, string>>({});

  const isAr = lang === 'ar';
  const currency = settingsForm.currencyCode || siteConfig?.deliveryDefaults.currencyCode || 'YER';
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

  const loadAdminData = useCallback(async (showFeedback = false) => {
    if (showFeedback) {
      setRefreshing(true);
    }
    try {
      const [boot, cfgRes, session] = await Promise.all([
        apiRequest<{ needsClaim: boolean; defaultAdminEmail: string }>('/api/auth/admin/bootstrap-status'),
        apiRequest<SiteConfigDto>('/api/public/site-config'),
        apiRequest<{ authenticated: boolean; user: AuthUserDto | null }>('/api/auth/session'),
      ]);
      setBootstrap(boot);
      setSiteConfig(cfgRes);

      if (!session.authenticated || !session.user || (session.user.roleCode !== 'ADMIN' && session.user.roleCode !== 'SUPER_ADMIN')) {
        setUser(null);
        setLoading(false);
        return;
      }
      setUser(session.user);

      const [dashRes, liveRes, custRes, docsRes, finRes, usersRes, coupRes, tickRes, settRes, notifRes, notifHealthRes] = await Promise.all([
        apiRequest<NonNullable<typeof dashboard>>('/api/admin/dashboard'),
        apiRequest<NonNullable<typeof liveOps>>('/api/admin/live-ops'),
        apiRequest<{ customers: typeof customersList }>('/api/admin/customers'),
        apiRequest<{ documents: typeof kycDocs }>('/api/admin/documents'),
        apiRequest<NonNullable<typeof finance>>('/api/admin/finance'),
        apiRequest<{ users: typeof adminUsers }>('/api/admin/users'),
        apiRequest<{ coupons: typeof adminCoupons }>('/api/admin/coupons'),
        apiRequest<{ tickets: SupportTicketDto[] }>('/api/admin/tickets'),
        apiRequest<{ settings: Array<{ key: string; valueJson: Record<string, unknown> }> }>('/api/admin/settings'),
        apiRequest<{ notifications: NotificationDto[] }>('/api/notifications').catch(() => ({ notifications: [] })),
        apiRequest<NonNullable<typeof notifHealth>>('/api/admin/notifications/health').catch(() => null),
      ]);

      setDashboard(dashRes);
      setLiveOps(liveRes);
      setCustomersList(custRes.customers ?? []);
      setKycDocs(docsRes.documents ?? []);
      setFinance(finRes);
      setAdminUsers(usersRes.users ?? []);
      setAdminCoupons(coupRes.coupons ?? []);
      setTickets(tickRes.tickets ?? []);
      setNotifications(notifRes.notifications ?? []);
      if (notifHealthRes) setNotifHealth(notifHealthRes);
      setLastSyncedAt(new Date());

      const defaults = settRes.settings.find((s) => s.key === 'delivery_defaults');
      if (defaults?.valueJson) {
        setSettingsForm((prev) => ({ ...prev, ...(defaults.valueJson as Partial<typeof settingsForm>) }));
      }
      const company = settRes.settings.find((s) => s.key === 'company_profile');
      if (company?.valueJson) {
        setCompanyForm((prev) => ({ ...prev, ...(company.valueJson as Partial<typeof companyForm>) }));
      }
      if (showFeedback) {
        playNotificationChime('success');
        pushToast('success', isAr ? 'تم تحديث بيانات لوحة الإدارة والحضور اللحظي' : 'Admin data and live presence refreshed');
      }
    } catch (err) {
      if (showFeedback) {
        pushToast('error', (err as Error).message || (isAr ? 'تعذر تحديث البيانات' : 'Failed to refresh data'));
      } else {
        setUser(null);
      }
    } finally {
      setLoading(false);
      if (showFeedback) {
        setRefreshing(false);
      }
    }
  }, [isAr, pushToast]);

  useEffect(() => {
    void loadAdminData(false);
  }, [loadAdminData]);

  useEffect(() => {
    if (!user) return;
    const unsub = subscribeRealtimeEvents((eventName, payload) => {
      if (eventName.startsWith('call:')) return;
      if (eventName === 'notification:read') {
        const notificationId = Number(payload?.notificationId ?? 0);
        const readAll = Boolean(payload?.readAll);
        setNotifications((prev) =>
          prev.map((n) => (readAll || (notificationId && n.id === notificationId) ? { ...n, isRead: true } : n)),
        );
        return;
      }
      if (eventName === 'notification:preferences_updated') {
        if (typeof payload?.soundEnabled === 'boolean') {
          setSoundMuted(!payload.soundEnabled);
        }
        return;
      }
      setWsTick((v) => v + 1);
      if (eventName === 'order:delay_alarm' || eventName === 'order:delay_alert') {
        playNotificationChime('alert');
        const orderNo = typeof payload?.orderNumber === 'string' ? payload.orderNumber : `#${payload?.orderId ?? ''}`;
        const noteAr = typeof payload?.messageAr === 'string' ? payload.messageAr : '';
        const noteEn = typeof payload?.messageEn === 'string' ? payload.messageEn : '';
        pushToast(
          'warning',
          isAr
            ? `تنبيه تأخير مباشر (${orderNo}): ${noteAr || 'تجاوز أو ازدحام يتطلب متابعة فورية'}`
            : `Live Delay Alert (${orderNo}): ${noteEn || 'Delay or SLA breach requires attention'}`,
        );
      } else if (eventName === 'order:created') {
        playNotificationChime('order');
        const orderNo = typeof payload?.orderNumber === 'string' ? payload.orderNumber : `#${payload?.orderId ?? ''}`;
        pushToast('info', isAr ? `طلب جديد وصل (${orderNo})` : `New order received (${orderNo})`);
      } else if (eventName === 'order:message_created') {
        playNotificationChime('order');
        pushToast('info', isAr ? 'رسالة جديدة ضمن محادثة الطلب' : 'New message in order chat');
      }
      void loadAdminData(false);
    });
    return unsub;
  }, [user, isAr, loadAdminData, pushToast]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authSubmitting) return;
    setErrorMsg('');
    setAuthSubmitting(true);
    try {
      setInMemoryToken(null);
      if (bootstrap.needsClaim) {
        const res = await apiRequest<{ token: string }>('/api/auth/admin/claim', {
          method: 'POST',
          body: loginForm,
        });
        if (!res?.token) throw new Error(t('تعذر إتمام التفعيل حالياً، يرجى المحاولة مجدداً.', 'Unable to complete activation right now.'));
        setInMemoryToken(res.token);
      } else {
        const res = await apiRequest<{ token: string }>('/api/auth/login', {
          method: 'POST',
          body: { email: loginForm.email.trim(), password: loginForm.password, expectedPortal: 'ADMIN' },
        });
        if (!res?.token) throw new Error(t('تعذر إتمام تسجيل الدخول حالياً، يرجى المحاولة مجدداً.', 'Unable to complete sign in right now.'));
        setInMemoryToken(res.token);
      }
      await loadAdminData();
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

  const handleGoogleAdmin = async () => {
    if (authSubmitting) return;
    setErrorMsg('');
    setAuthSubmitting(true);
    try {
      const provider = new GoogleAuthProvider();
      const cred = await signInWithPopup(firebaseAuth, provider);
      const idToken = await cred.user.getIdToken();
      const res = await apiRequest<{ token: string }>('/api/auth/firebase', {
        method: 'POST',
        body: { idToken, expectedPortal: 'ADMIN' },
      });
      if (!res?.token) throw new Error(t('تعذر إتمام تسجيل الدخول حالياً، يرجى المحاولة مجدداً.', 'Unable to complete sign in right now.'));
      setInMemoryToken(res.token);
      await loadAdminData();
    } catch (err) {
      setInMemoryToken(null);
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('تعذر تسجيل الدخول عبر Google، يرجى المحاولة مرة أخرى.', 'Unable to sign in with Google. Please try again.'),
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setInMemoryToken(null);
    setUser(null);
    setDashboard(null);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0D0E11] text-[#FAF9F7] flex items-center justify-center">
        <p className="text-sm">{t('جاري تحميل لوحة الإدارة العليا...', 'Loading WESAL ADMIN...')}</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="wesal-portal min-h-screen bg-[#F6F7F9] dark:bg-[#101216] text-[#20242B] dark:text-[#F8FAFC] flex flex-col justify-between p-6 transition-colors">
        <header className="max-w-5xl w-full mx-auto flex items-center justify-between gap-2">
          <span className="text-base sm:text-xl font-bold whitespace-nowrap text-[#101216] dark:text-[#D4AF37]">{t('وِصَال للإدارة العليا', 'WESAL ADMIN')}</span>
          <div className="flex items-center gap-2 sm:gap-3 text-xs shrink-0">
            <a href="/" className="whitespace-nowrap text-[#697386] dark:text-[#A7B0BE] hover:text-[#101216] dark:hover:text-white">
              {t('العملاء', 'Store')}
            </a>
            <a href="/merchant" className="hidden sm:inline whitespace-nowrap text-[#697386] dark:text-[#A7B0BE] hover:text-[#101216] dark:hover:text-white">
              {t('بوابة التاجر', 'Merchant Portal')}
            </a>
            <button
              type="button"
              onClick={() => setThemeMode((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={t('تبديل المظهر', 'Toggle theme')}
              className="p-2 rounded border border-[#E5E7EB] dark:border-[#2A313C] cursor-pointer"
            >
              {themeMode === 'dark' ? <Sun className="w-3.5 h-3.5 text-[#D4AF37]" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button type="button" onClick={() => setLang(isAr ? 'en' : 'ar')} className="px-2.5 sm:px-3 py-1.5 whitespace-nowrap rounded border border-[#E5E7EB] dark:border-[#2A313C] cursor-pointer">
              {isAr ? 'English' : 'العربية'}
            </button>
          </div>
        </header>

        <main className="max-w-md w-full mx-auto bg-white dark:bg-[#1C2128] text-[#141519] dark:text-[#F8FAFC] border border-[#E5E7EB] dark:border-[#2A313C] rounded-2xl p-8 space-y-6 my-8 shadow-lg">
          <div>
            <h1 className="text-2xl font-bold text-[#101216] dark:text-[#F8FAFC]">
              {bootstrap.needsClaim
                ? t('إعداد كلمة مرور المدير العام لأول مرة', 'First-Run Super Admin Setup')
                : t('دخول الإدارة العليا للمنظومة', 'Super Admin Governance Sign In')}
            </h1>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
              {bootstrap.needsClaim
                ? t('أنشئ كلمة مرور قوية لحساب المدير العام الأول ليتم حفظها مشفرة على الخادم.', 'Claim and hash the initial Super Admin password on the server.')
                : t('صلاحية مخصصة لمراقبة المنظومة والاعتمادات والتسويات المالية.', 'Restricted governance console for live ops, KYC, and ledger.')}
            </p>
          </div>

          {errorMsg && <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 text-xs">{errorMsg}</div>}

          <form onSubmit={handleAuth} className="space-y-3">
            {bootstrap.needsClaim && (
              <input
                required
                value={loginForm.fullName}
                onChange={(e) => setLoginForm({ ...loginForm, fullName: e.target.value })}
                placeholder={t('اسم المدير العام', 'Admin Full Name')}
                className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
              />
            )}
            <input
              type="email"
              required
              value={loginForm.email}
              onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
              placeholder={t('بريد الإدارة', 'Admin Email')}
              className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
            />
            <input
              type="password"
              required
              minLength={bootstrap.needsClaim ? 8 : undefined}
              value={loginForm.password}
              onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
              placeholder={bootstrap.needsClaim ? t('كلمة المرور (8 أحرف فأكثر)', 'Password (min 8 chars)') : t('كلمة المرور', 'Password')}
              className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
            />
            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full py-3 rounded-xl bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold text-sm hover:opacity-95 disabled:opacity-60 transition-opacity cursor-pointer"
            >
              {authSubmitting
                ? t('جاري التحقق...', 'Verifying...')
                : bootstrap.needsClaim
                  ? t('تأكيد وإعداد الإدارة', 'Claim Admin Account')
                  : t('دخول الإدارة', 'Sign In')}
            </button>
          </form>

          <button
            type="button"
            onClick={handleGoogleAdmin}
            className="w-full py-2.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm font-semibold hover:bg-stone-50 dark:hover:bg-[#171B21] cursor-pointer"
          >
            {t('الدخول عبر حساب Google المعتمد', 'Sign In with Authorized Google Account')}
          </button>
        </main>

        <footer className="text-center text-xs text-stone-500">WESAL ADMIN · Enterprise Governance Console</footer>
      </div>
    );
  }

  const navItems: Array<{ id: AdminTab; ar: string; en: string; icon: React.ReactNode }> = [
    { id: 'overview', ar: 'نظرة عامة', en: 'Overview', icon: <Activity className="w-4 h-4" /> },
    { id: 'dispatch', ar: 'مركز التوجيه الذكي', en: 'Dispatch Control', icon: <Navigation className="w-4 h-4" /> },
    { id: 'live_ops', ar: 'غرفة العمليات المباشرة', en: 'Live Ops Map', icon: <Radar className="w-4 h-4" /> },
    { id: 'orders', ar: 'الطلبات والتوجيه', en: 'Orders & Dispatch', icon: <ShoppingBag className="w-4 h-4" /> },
    { id: 'merchants', ar: 'التجار والمتاجر', en: 'Merchants & Stores', icon: <Store className="w-4 h-4" /> },
    { id: 'drivers', ar: 'المندوبون والأسطول', en: 'Drivers Fleet', icon: <Truck className="w-4 h-4" /> },
    { id: 'customers', ar: 'العملاء والمحافظ', en: 'Customers & Wallets', icon: <UserCheck className="w-4 h-4" /> },
    { id: 'documents', ar: 'توثيق الوثائق KYC', en: 'KYC Documents', icon: <FileCheck2 className="w-4 h-4" /> },
    { id: 'zones', ar: 'المدن والمناطق', en: 'Cities & Zones', icon: <MapPin className="w-4 h-4" /> },
    { id: 'finance', ar: 'المالية والتسويات', en: 'Finance & CSV', icon: <DollarSign className="w-4 h-4" /> },
    { id: 'coupons', ar: 'كوبونات المنصة', en: 'Coupons', icon: <Tag className="w-4 h-4" /> },
    { id: 'tickets', ar: 'تذاكر الدعم الفني', en: 'Support Tickets', icon: <Headphones className="w-4 h-4" /> },
    { id: 'users', ar: 'الحسابات والتدقيق', en: 'Users & Audit', icon: <Users className="w-4 h-4" /> },
    { id: 'settings', ar: 'إعدادات المنصة والشركة', en: 'Settings & Profile', icon: <Settings className="w-4 h-4" /> },
  ];

  // Build markers for Live Ops Map from real records only
  const liveMapMarkers: MapMarkerPoint[] = [];
  if (liveOps) {
    liveOps.stores.forEach((st) => {
      liveMapMarkers.push({ id: `store-${st.id}`, lat: st.lat, lng: st.lng, label: isAr ? st.nameAr : st.nameEn, kind: 'branch' });
    });
    liveOps.onlineDrivers.forEach((d) => {
      if (d.currentLat !== null && d.currentLng !== null) {
        liveMapMarkers.push({
          id: `drv-${d.id}`,
          lat: d.currentLat,
          lng: d.currentLng,
          label: `${d.fullName} (${d.plateNumber})`,
          kind: 'courier',
        });
      }
    });
    liveOps.activeOrders.forEach((o) => {
      liveMapMarkers.push({
        id: `ord-${o.id}`,
        lat: o.deliveryLat,
        lng: o.deliveryLng,
        label: o.orderNumber,
        kind: 'customer',
      });
    });
  }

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
              <Shield className="w-5 h-5" />
              <span>{t('وِصَال للإدارة', 'WESAL ADMIN')}</span>
            </div>
            <div className="text-xs text-stone-400 mt-1">{user.fullName}</div>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setMobileDrawerOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                  tab === item.id ? 'bg-[#D4AF37] text-[#101216] font-bold' : 'text-stone-300 hover:bg-white/10'
                }`}
              >
                {item.icon}
                <span>{isAr ? item.ar : item.en}</span>
              </button>
            ))}
          </nav>

          {user.roleCode === 'SUPER_ADMIN' && (
            <a
              href="/sysadmin"
              className="w-full flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#2A313C] text-xs text-[#D4AF37] hover:bg-white/5"
            >
              <Server className="w-4 h-4" />
              <span>{t('إدارة النظام التقنية', 'System Admin Console')}</span>
            </a>
          )}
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
          <div className="px-2 py-1.5 rounded border border-[#2A313C] text-[10px] text-center text-[#D4AF37] font-mono">
            {user.roleCode} · {t('صلاحية معزولة', 'Role-Locked')}
          </div>
          <button type="button" onClick={handleLogout} className="w-full py-2 rounded bg-white/10 hover:bg-white/20 flex items-center justify-center gap-2 cursor-pointer">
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
        <header className="sticky top-0 z-20 -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 py-3 bg-white/95 dark:bg-[#101216]/95 backdrop-blur border-b border-[#E5E7EB] dark:border-[#2A313C] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label={t('فتح القائمة', 'Open Menu')}
              className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4AF37]/60 bg-[#101216] text-[#D4AF37] text-xs font-semibold cursor-pointer active:scale-95 transition-transform"
            >
              <Menu className="w-4 h-4" />
              <span>{t('القائمة', 'Menu')}</span>
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((v) => !v)}
              className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#2A313C] bg-white dark:bg-[#1C2128] text-xs font-semibold cursor-pointer active:scale-95 transition-transform"
            >
              <Menu className="w-4 h-4 text-[#D4AF37]" />
              <span>{sidebarCollapsed ? t('إظهار القائمة', 'Show Sidebar') : t('طي القائمة', 'Collapse Sidebar')}</span>
            </button>
            {lastSyncedAt && (
              <span className="hidden sm:inline-block text-[11px] font-mono text-stone-500 dark:text-stone-400">
                {t('آخر تحديث:', 'Synced:')} {lastSyncedAt.toLocaleTimeString(isAr ? 'ar-YE' : 'en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              data-testid="admin-refresh-btn"
              disabled={refreshing}
              onClick={() => void loadAdminData(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4AF37]/60 bg-[#F4E7B2]/45 dark:bg-[#D4AF37]/15 text-[#101216] dark:text-[#E6C65A] text-xs font-bold hover:bg-[#F4E7B2]/80 active:scale-95 transition-all cursor-pointer disabled:opacity-65"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? t('جاري التحديث...', 'Syncing...') : t('تحديث البيانات', 'Refresh')}</span>
            </button>
            <button
              type="button"
              onClick={() => setNotifDrawerOpen(true)}
              aria-label={t('الإشعارات', 'Notifications')}
              className="relative p-2 rounded-lg border border-[#E5E7EB] dark:border-[#2A313C] bg-white dark:bg-[#1C2128] text-[#101216] dark:text-[#D4AF37] active:scale-95 transition-transform cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {notifications.filter((n) => !n.isRead).length > 0 && (
                <span className="absolute -top-1 -end-1 min-w-[16px] h-4 px-1 rounded-full bg-[#D4AF37] text-[#101216] text-[10px] font-bold flex items-center justify-center font-mono">
                  {notifications.filter((n) => !n.isRead).length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setThemeMode((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={t('تبديل المظهر', 'Toggle theme')}
              className="p-2 rounded-lg border border-[#E5E7EB] dark:border-[#2A313C] bg-white dark:bg-[#1C2128] active:scale-95 transition-transform cursor-pointer"
            >
              {themeMode === 'dark' ? <Sun className="w-4 h-4 text-[#D4AF37]" /> : <Moon className="w-4 h-4 text-[#20242B]" />}
            </button>
            <span className="hidden md:inline-block text-xs font-mono text-[#697386] dark:text-[#A7B0BE] px-1">{currency}</span>
          </div>
        </header>

        <FloatingToastStack toasts={toasts} onDismiss={dismissToast} isAr={isAr} />
        <InAppCallOverlay
          currentUserId={user?.id}
          isAr={isAr}
          outgoingRequest={outgoingCall}
          onClearOutgoing={() => setOutgoingCall(null)}
          onToast={(k, m) => pushToast(k, m)}
        />
        <PortalNotificationsDrawer
          open={notifDrawerOpen}
          isAr={isAr}
          notifications={notifications}
          onClose={() => setNotifDrawerOpen(false)}
          onRefresh={() => loadAdminData(false)}
          onToast={(k, m) => pushToast(k, m)}
          onOpenOrder={() => setTab('orders')}
          onNavigateNotification={(notif) => {
            const route = String(notif.targetRoute || '').toLowerCase();
            if (route.includes('dispatch')) setTab('dispatch');
            else if (route.includes('document') || route.includes('kyc')) setTab('documents');
            else if (route.includes('merchant')) setTab('merchants');
            else if (route.includes('driver')) setTab('drivers');
            else if (route.includes('ticket') || route.includes('support')) setTab('tickets');
            else if (route.includes('finance') || route.includes('settlement')) setTab('finance');
            else if (route.includes('security') || route.includes('user')) setTab('users');
            else setTab('orders');
          }}
          onStartCall={(target) => setOutgoingCall(target)}
        />

        {(errorMsg || successMsg) && (
          <div className="space-y-2">
            {errorMsg && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">{errorMsg}</div>}
            {successMsg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">{successMsg}</div>}
          </div>
        )}

        {tab === 'dispatch' && (
          <DispatchControlCenter
            lang={lang}
            currency={currency}
            wsTick={wsTick}
            onStatus={(m) => {
              pushToast('success', m);
              void loadAdminData(false);
            }}
            onError={(m) => pushToast('error', m)}
          />
        )}

        {/* OVERVIEW */}
        {tab === 'overview' && dashboard && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-xl sm:text-2xl font-bold">{t('مركز القيادة التنفيذي — بيانات حقيقية مباشرة', 'Executive Operations Overview')}</h1>
              <a
                href="/api/admin/reports/export"
                className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold active:scale-95 transition-transform"
              >
                {t('تصدير تقرير العمليات CSV', 'Export Operations CSV')}
              </a>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 sm:gap-4">
              <div className="p-4 bg-white rounded-xl border border-stone-200">
                <div className="text-xs text-stone-500">{t('إجمالي الطلبات', 'Total Orders')}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">{dashboard.kpis.totalOrders}</div>
              </div>
              <div className="p-4 bg-white rounded-xl border border-stone-200">
                <div className="text-xs text-stone-500">{t('طلبات نشطة', 'Active Orders')}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">{dashboard.kpis.activeOrders}</div>
              </div>
              <div className="p-4 bg-white rounded-xl border border-stone-200">
                <div className="text-xs text-stone-500">{t('الإيرادات المحققة', 'Delivered Revenue')}</div>
                <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums mt-1 break-words">{formatMoney(dashboard.kpis.totalRevenue, lang, currency)}</div>
              </div>
              <div className="p-4 bg-white rounded-xl border border-stone-200">
                <div className="text-xs text-stone-500">{t('عمولات المنصة', 'Commissions')}</div>
                <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums mt-1 text-[#A67812] break-words">
                  {formatMoney(dashboard.kpis.totalCommission, lang, currency)}
                </div>
              </div>
              <div className="p-4 bg-white rounded-xl border border-stone-200">
                <div className="text-xs text-stone-500">{t('المندوبون المتصلون', 'Online Drivers')}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">
                  {dashboard.kpis.onlineDrivers} / {dashboard.kpis.totalDrivers}
                </div>
                <div className="text-[10px] text-emerald-700 mt-0.5 font-mono">
                  {t('متصل لحظياً:', 'Live WS:')} {dashboard.livePresence?.drivers ?? 0}
                </div>
              </div>
              <div className="p-4 bg-white rounded-xl border border-[#D4AF37]/50">
                <div className="text-xs text-stone-500">{t('المتصلون الآن (فعلي)', 'Live Connected')}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#A67812]">
                  {dashboard.livePresence?.uniqueUsers ?? 0}
                </div>
                <div className="text-[10px] text-stone-500 mt-0.5 leading-tight">
                  {t(
                    `ع:${dashboard.livePresence?.customers ?? 0} · ت:${dashboard.livePresence?.merchants ?? 0} · م:${dashboard.livePresence?.drivers ?? 0} · إ:${dashboard.livePresence?.admins ?? 0}`,
                    `C:${dashboard.livePresence?.customers ?? 0} · M:${dashboard.livePresence?.merchants ?? 0} · D:${dashboard.livePresence?.drivers ?? 0} · A:${dashboard.livePresence?.admins ?? 0}`,
                  )}
                </div>
              </div>
            </div>

            {notifHealth && (
              <div className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="font-bold">
                  {t('محرك الإشعارات وصندوق الإرسال الفوري (Outbox)', 'Real-Time Notification Outbox & Push Providers')}
                </div>
                <div className="flex flex-wrap items-center gap-3 font-mono">
                  <span>{t('مرسلة:', 'Sent:')} {notifHealth.outbox.sent}</span>
                  <span>{t('معلقة:', 'Pending:')} {notifHealth.outbox.pending}</span>
                  <span>{t('بانتظار مزود الدفع:', 'No Provider Key:')} {notifHealth.outbox.blockedNoProvider}</span>
                  <span>{t('فاشلة:', 'Failed:')} {notifHealth.outbox.failed}</span>
                  <span>{t('أجهزة مسجلة:', 'Push Tokens:')} {notifHealth.activePushTokens}</span>
                  <span>
                    FCM: {notifHealth.providers.fcmConfigured ? 'ON' : 'KEY_MISSING'} · APNs: {notifHealth.providers.apnsConfigured ? 'ON' : 'KEY_MISSING'}
                  </span>
                </div>
              </div>
            )}

            <div className="p-6 bg-white rounded-xl border border-stone-200 space-y-3">
              <h2 className="text-base font-bold">{t('أحدث الطلبات في المنظومة', 'Latest Platform Orders')}</h2>
              {dashboard.orders.length === 0 ? (
                <p className="text-xs text-stone-500">{t('لا توجد طلبات مسجلة بعد.', 'No orders recorded yet.')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-start">
                    <thead>
                      <tr className="border-b border-stone-200 text-stone-500">
                        <th className="py-2 text-start">{t('رقم الطلب', 'Order #')}</th>
                        <th className="py-2 text-start">{t('الحالة', 'Status')}</th>
                        <th className="py-2 text-start">{t('المبلغ', 'Amount')}</th>
                        <th className="py-2 text-start">{t('العمولة', 'Commission')}</th>
                        <th className="py-2 text-start">{t('العنوان', 'Address')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {dashboard.orders.slice(0, 15).map((o) => (
                        <tr key={o.id}>
                          <td className="py-2.5 font-mono font-semibold">{o.orderNumber}</td>
                          <td className="py-2.5">{ORDER_STATUS_LABELS[o.status as OrderStatus]?.[lang] ?? o.status}</td>
                          <td className="py-2.5 font-mono tabular-nums">{formatMoney(o.totalAmount, lang, o.currencyCode || currency)}</td>
                          <td className="py-2.5 font-mono tabular-nums">{formatMoney(o.commissionAmount, lang, o.currencyCode || currency)}</td>
                          <td className="py-2.5 truncate max-w-xs">{o.deliveryAddressText}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* LIVE OPS CENTER */}
        {tab === 'live_ops' && liveOps && (
          <div className="space-y-4">
            <h1 className="text-xl font-bold">{t('خريطة العمليات المباشرة (GPS الفعلي)', 'Live Operations Map (Real GPS)')}</h1>
            <LiveMap
              center={[settingsForm.defaultLat || 15.3694, settingsForm.defaultLng || 44.191]}
              markers={liveMapMarkers}
              lang={lang}
              heightClass="h-[440px]"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <div className="p-4 bg-white rounded-xl border border-stone-200">
                <div className="font-bold">{t('طلبات نشطة على الخريطة', 'Active Orders')}</div>
                <div className="text-2xl font-mono mt-1">{liveOps.activeOrders.length}</div>
              </div>
              <div className="p-4 bg-white rounded-xl border border-stone-200">
                <div className="font-bold">{t('مندوبون متاحون الآن', 'Online Drivers')}</div>
                <div className="text-2xl font-mono mt-1">{liveOps.onlineDrivers.length}</div>
                <div className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                  {t('متصل WS لحظياً:', 'Live WS:')}{' '}
                  {liveOps.onlineDrivers.filter((d) => d.wsConnected).length}
                </div>
              </div>
              <div className="p-4 bg-white rounded-xl border border-stone-200">
                <div className="font-bold">{t('المتاجر المسجلة', 'Registered Stores')}</div>
                <div className="text-2xl font-mono mt-1">{liveOps.stores.length}</div>
              </div>
              <div className="p-4 bg-white rounded-xl border border-stone-200">
                <div className="font-bold">{t('الحضور الحقيقي عبر النظام', 'Real-Time WS Presence')}</div>
                <div className="text-2xl font-mono mt-1">{liveOps.livePresence?.uniqueUsers ?? 0}</div>
                <div className="text-[11px] text-stone-500 mt-0.5">
                  {t(
                    `عميل:${liveOps.livePresence?.customers ?? 0} · تاجر:${liveOps.livePresence?.merchants ?? 0} · مندوب:${liveOps.livePresence?.drivers ?? 0}`,
                    `C:${liveOps.livePresence?.customers ?? 0} · M:${liveOps.livePresence?.merchants ?? 0} · D:${liveOps.livePresence?.drivers ?? 0}`,
                  )}
                </div>
              </div>
            </div>
            {liveOps.onlineDrivers.length > 0 && (
              <div className="p-4 bg-white rounded-xl border border-stone-200 space-y-2">
                <div className="text-xs font-bold">{t('قائمة المندوبين في الميدان وحالة الاتصال الفعلي', 'Field Drivers & Real Socket Status')}</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                  {liveOps.onlineDrivers.map((d) => (
                    <div key={d.id} className="p-3 rounded-lg border border-stone-200 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{d.fullName}</div>
                        <div className="font-mono text-[11px] text-stone-500 truncate">{d.plateNumber || `#${d.id}`}</div>
                      </div>
                      <span className={`shrink-0 px-2 py-0.5 rounded font-semibold ${d.wsConnected ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                        {d.wsConnected ? t('WS متصل', 'WS Live') : t('GPS فقط', 'GPS Only')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ORDERS & DISPATCH */}
        {tab === 'orders' && dashboard && (
          <div className="space-y-4">
            <h1 className="text-xl font-bold">{t('إدارة الطلبات وإعادة التوجيه والتدخل الإداري', 'Orders, Dispatch & Override')}</h1>
            {dashboard.orders.length === 0 ? (
              <div className="p-6 bg-white rounded-xl border border-stone-200 text-xs text-stone-500">
                {t('لا توجد طلبات حتى الآن.', 'No orders yet.')}
              </div>
            ) : (
              dashboard.orders.map((ord) => (
                <div key={ord.id} className="p-4 bg-white rounded-xl border border-stone-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="font-mono font-bold text-sm">{ord.orderNumber}</div>
                    <div className="text-stone-600">
                      {ORDER_STATUS_LABELS[ord.status as OrderStatus]?.[lang] ?? ord.status} ·{' '}
                      {formatMoney(ord.totalAmount, lang, ord.currencyCode || currency)} · Driver #{ord.driverId ?? 'None'}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={reassignDriverId[ord.id] ?? ''}
                      onChange={(e) => setReassignDriverId({ ...reassignDriverId, [ord.id]: e.target.value })}
                      className="px-3 py-1.5 border border-stone-300 rounded-lg"
                    >
                      <option value="">{t('توجيه تلقائي لأقرب مندوب', 'Auto Dispatch Nearest Driver')}</option>
                      {dashboard.drivers
                        .filter((d) => d.verificationStatus === 'APPROVED')
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.fullName} ({d.isOnline ? 'Online' : 'Offline'})
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void triggerOrderCall(ord.id, 'audio')}
                      title={t('اتصال صوتي داخلي', 'In-app voice call')}
                      className="p-1.5 rounded-lg border border-[#D4AF37]/60 text-[#9A7410] dark:text-[#E6C65A] cursor-pointer active:scale-95 transition-transform"
                    >
                      <Phone className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void triggerOrderCall(ord.id, 'video')}
                      title={t('مكالمة مرئية داخلية', 'In-app video call')}
                      className="p-1.5 rounded-lg bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] cursor-pointer active:scale-95 transition-transform"
                    >
                      <Video className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiRequest(`/api/admin/orders/${ord.id}/reassign`, {
                            method: 'POST',
                            body: { driverId: reassignDriverId[ord.id] ? Number(reassignDriverId[ord.id]) : undefined },
                          });
                          playNotificationChime('order');
                          pushToast('success', t(`تم إرسال عرض التوجيه للطلب ${ord.orderNumber}`, `Dispatch offer sent for ${ord.orderNumber}`));
                          await loadAdminData(false);
                        } catch (err) {
                          pushToast('error', (err as Error).message);
                        }
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold cursor-pointer active:scale-95 transition-transform"
                    >
                      {t('توجيه', 'Dispatch')}
                    </button>
                    {!['DELIVERED', 'CANCELLED'].includes(ord.status) && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiRequest(`/api/admin/orders/${ord.id}/override-status`, {
                              method: 'POST',
                              body: { status: 'CANCELLED', reason: 'Admin operational cancellation' },
                            });
                            playNotificationChime('alert');
                            pushToast('warning', t(`تم إلغاء الطلب ${ord.orderNumber} إدارياً`, `Order ${ord.orderNumber} cancelled by admin`));
                            await loadAdminData(false);
                          } catch (err) {
                            pushToast('error', (err as Error).message);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 font-semibold cursor-pointer active:scale-95 transition-transform"
                      >
                        {t('إلغاء إداري', 'Force Cancel')}
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* MERCHANTS */}
        {tab === 'merchants' && dashboard && (
          <div className="space-y-4">
            <h1 className="text-xl font-bold">{t('اعتماد المتاجر والشركاء', 'Merchants & Store Verifications')}</h1>
            {dashboard.merchants.length === 0 ? (
              <div className="p-6 bg-white rounded-xl border border-stone-200 text-xs text-stone-500">
                {t('لا يوجد تجار مسجلون بعد. يمكن للتجار التسجيل عبر /merchant.', 'No merchants registered yet. Partners can apply at /merchant.')}
              </div>
            ) : (
              dashboard.merchants.map((m) => (
                <div key={m.id} className="p-4 bg-white rounded-xl border border-stone-200 flex items-center justify-between gap-4 text-sm">
                  <div>
                    <div className="font-bold">{isAr ? m.nameAr : m.nameEn}</div>
                    <div className="text-xs text-stone-500">
                      CR: {m.crNumber || '-'} · {t('الحالة', 'Status')}: {m.verificationStatus} · {t('العمولة', 'Fee')}: {(m.commissionRateBps / 100).toFixed(1)}%
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/admin/merchants/${m.id}/verify`, { method: 'POST', body: { status: 'APPROVED' } });
                        await loadAdminData();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer"
                    >
                      {t('اعتماد', 'Approve')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/admin/merchants/${m.id}/verify`, { method: 'POST', body: { status: 'REJECTED' } });
                        await loadAdminData();
                      }}
                      className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 font-semibold cursor-pointer"
                    >
                      {t('رفض', 'Reject')}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* DRIVERS */}
        {tab === 'drivers' && dashboard && (
          <div className="space-y-4">
            <h1 className="text-xl font-bold">{t('اعتماد المندوبين وحالة GPS الفعلية', 'Drivers Fleet & Real GPS Status')}</h1>
            {dashboard.drivers.length === 0 ? (
              <div className="p-6 bg-white rounded-xl border border-stone-200 text-xs text-stone-500">
                {t('لا يوجد مندوبون مسجلون حتى الآن.', 'No drivers registered yet.')}
              </div>
            ) : (
              dashboard.drivers.map((d) => (
                <div key={d.id} className="p-4 bg-white rounded-xl border border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-sm">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold">{d.fullName}</span>
                      {d.wsConnected ? (
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                          {t('متصل لحظياً WS', 'Live WS')}
                        </span>
                      ) : d.isOnline ? (
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[11px] font-semibold">
                          {t('نشط (بدون اتصال WS)', 'Online (No WS)')}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-600 text-[11px] font-semibold">
                          {t('غير متصل', 'Offline')}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-stone-500">
                      {d.email} · {d.vehicleType} ({d.plateNumber}) · {d.verificationStatus}
                    </div>
                    <div className="text-xs font-mono text-stone-500 mt-1">
                      {d.currentLat !== null && d.currentLng !== null
                        ? `GPS: ${d.currentLat.toFixed(5)}, ${d.currentLng.toFixed(5)}`
                        : t('لا توجد إحداثيات GPS فعلية مرسلة بعد', 'No real GPS ping recorded yet')}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiRequest(`/api/admin/drivers/${d.id}/verify`, { method: 'POST', body: { status: 'APPROVED' } });
                          pushToast('success', t(`تم اعتماد المندوب ${d.fullName}`, `Approved driver ${d.fullName}`));
                          await loadAdminData(false);
                        } catch (err) {
                          pushToast('error', (err as Error).message);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer active:scale-95 transition-transform"
                    >
                      {t('اعتماد المندوب', 'Approve')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiRequest(`/api/admin/drivers/${d.id}/verify`, { method: 'POST', body: { status: 'NEEDS_MORE_INFO' } });
                          pushToast('info', t(`تم طلب استكمال وثائق ${d.fullName}`, `Requested more info from ${d.fullName}`));
                          await loadAdminData(false);
                        } catch (err) {
                          pushToast('error', (err as Error).message);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer active:scale-95 transition-transform"
                    >
                      {t('استكمال وثائق', 'Request Info')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiRequest(`/api/admin/drivers/${d.id}/verify`, { method: 'POST', body: { status: 'SUSPENDED' } });
                          pushToast('warning', t(`تم تعليق حساب ${d.fullName}`, `Suspended ${d.fullName}`));
                          await loadAdminData(false);
                        } catch (err) {
                          pushToast('error', (err as Error).message);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-stone-600 text-white font-semibold cursor-pointer active:scale-95 transition-transform"
                    >
                      {t('تعليق', 'Suspend')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiRequest(`/api/admin/drivers/${d.id}/verify`, { method: 'POST', body: { status: 'REJECTED' } });
                          pushToast('error', t(`تم رفض حساب ${d.fullName}`, `Rejected ${d.fullName}`));
                          await loadAdminData(false);
                        } catch (err) {
                          pushToast('error', (err as Error).message);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 font-semibold cursor-pointer active:scale-95 transition-transform"
                    >
                      {t('رفض', 'Reject')}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* CUSTOMERS & WALLET ADJUSTMENTS */}
        {tab === 'customers' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-3">
              <h1 className="text-xl font-bold">{t('دليل العملاء ونقاط الولاء', 'Customers Directory & Loyalty')}</h1>
              {customersList.map((c) => (
                <div key={c.id} className="p-4 bg-white rounded-xl border border-stone-200 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-sm">{c.fullName}</div>
                    <div className="text-stone-500">{c.email} · {c.phone}</div>
                  </div>
                  <div className="text-end font-mono">
                    <div>{t('الطلبات:', 'Orders:')} {c.ordersCount}</div>
                    <div>{t('الإنفاق:', 'Spent:')} {formatMoney(c.totalSpent, lang, currency)}</div>
                    <div className="text-[#A67812]">{t('النقاط:', 'Points:')} {c.loyaltyPoints}</div>
                  </div>
                </div>
              ))}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiRequest('/api/admin/wallets/credit', {
                  method: 'POST',
                  body: {
                    userId: Number(walletAdj.userId),
                    amount: Number(walletAdj.amount),
                    note: walletAdj.note,
                  },
                });
                setWalletAdj({ userId: '', amount: '', note: '' });
                setSuccessMsg(t('تم تعديل رصيد المحفظة بنجاح', 'Wallet adjusted'));
              }}
              className="lg:col-span-4 p-5 bg-white rounded-xl border border-stone-200 space-y-3 h-fit"
            >
              <h2 className="text-sm font-bold">{t('شحن / تعديل محفظة مستخدم', 'Credit / Debit User Wallet')}</h2>
              <select
                required
                value={walletAdj.userId}
                onChange={(e) => setWalletAdj({ ...walletAdj, userId: e.target.value })}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs"
              >
                <option value="">{t('اختر الحساب', 'Select User')}</option>
                {adminUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.roleCode})
                  </option>
                ))}
              </select>
              <input
                required
                type="number"
                value={walletAdj.amount}
                onChange={(e) => setWalletAdj({ ...walletAdj, amount: e.target.value })}
                placeholder={t(`المبلغ (${currency}) (+ شحن / - خصم)`, `Amount (${currency})`)}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono"
              />
              <input
                value={walletAdj.note}
                onChange={(e) => setWalletAdj({ ...walletAdj, note: e.target.value })}
                placeholder={t('السبب / رقم الحوالة', 'Reason / Reference')}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs"
              />
              <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-xs font-bold cursor-pointer">
                {t('تنفيذ العملية', 'Apply Adjustment')}
              </button>
            </form>
          </div>
        )}

        {/* KYC DOCUMENTS REVIEW */}
        {tab === 'documents' && (
          <div className="space-y-4">
            <h1 className="text-xl font-bold">{t('مراجعة واعتماد مستندات التجار والمندوبين (KYC)', 'Merchant & Driver KYC Documents Queue')}</h1>
            {kycDocs.length === 0 ? (
              <div className="p-6 bg-white rounded-xl border border-stone-200 text-xs text-stone-500">
                {t('لا توجد مستندات مرفوعة للمراجعة بعد.', 'No uploaded KYC documents yet.')}
              </div>
            ) : (
              kycDocs.map((d) => (
                <div key={d.id} className="p-4 bg-white rounded-xl border border-stone-200 flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="font-bold text-sm">
                      {d.entityType} #{d.entityId} — {d.docType}
                    </div>
                    <div className="text-stone-500">
                      {d.ownerName} ({d.ownerEmail}) · <strong>{d.status}</strong>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <a href={d.fileUrl} target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded border border-stone-300 underline">
                      {t('فتح المستند', 'Open File')}
                    </a>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/admin/documents/${d.id}/review`, { method: 'POST', body: { status: 'APPROVED' } });
                        await loadAdminData();
                      }}
                      className="px-3 py-1.5 rounded bg-emerald-700 text-white font-semibold cursor-pointer"
                    >
                      {t('اعتماد', 'Approve')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/admin/documents/${d.id}/review`, { method: 'POST', body: { status: 'REJECTED' } });
                        await loadAdminData();
                      }}
                      className="px-3 py-1.5 rounded border border-red-300 text-red-700 font-semibold cursor-pointer"
                    >
                      {t('رفض', 'Reject')}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* ZONES */}
        {tab === 'zones' && dashboard && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiRequest('/api/admin/zones', {
                  method: 'POST',
                  body: {
                    ...newZone,
                    currencyCode: currency,
                    country: settingsForm.countryNameAr,
                  },
                });
                setNewZone({
                  nameAr: '',
                  nameEn: '',
                  city: settingsForm.defaultCity || 'صنعاء',
                  centerLat: String(settingsForm.defaultLat || 15.3694),
                  centerLng: String(settingsForm.defaultLng || 44.191),
                  radiusKm: '18',
                  baseFee: String(settingsForm.baseDeliveryFee || 1000),
                  perKmFee: String(settingsForm.extraPerKmFee || 300),
                });
                await loadAdminData();
              }}
              className="lg:col-span-5 p-5 bg-white rounded-xl border border-stone-200 space-y-3 h-fit"
            >
              <h2 className="text-base font-bold">{t('إضافة مدينة / منطقة توصيل', 'Add City / Delivery Zone')}</h2>
              <input
                required
                value={newZone.nameAr}
                onChange={(e) => setNewZone({ ...newZone, nameAr: e.target.value })}
                placeholder={t('اسم المنطقة (عربي)', 'Zone Name (AR)')}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
              />
              <input
                value={newZone.nameEn}
                onChange={(e) => setNewZone({ ...newZone, nameEn: e.target.value })}
                placeholder={t('اسم المنطقة (إنجليزي)', 'Zone Name (EN)')}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
              />
              <input
                required
                value={newZone.city}
                onChange={(e) => setNewZone({ ...newZone, city: e.target.value })}
                placeholder={t('المدينة', 'City')}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  value={newZone.centerLat}
                  onChange={(e) => setNewZone({ ...newZone, centerLat: e.target.value })}
                  placeholder="Lat"
                  className="px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono"
                />
                <input
                  required
                  value={newZone.centerLng}
                  onChange={(e) => setNewZone({ ...newZone, centerLng: e.target.value })}
                  placeholder="Lng"
                  className="px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  value={newZone.baseFee}
                  onChange={(e) => setNewZone({ ...newZone, baseFee: e.target.value })}
                  placeholder={t(`الرسوم الأساسية (${currency})`, `Base Fee (${currency})`)}
                  className="px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono"
                />
                <input
                  type="number"
                  value={newZone.perKmFee}
                  onChange={(e) => setNewZone({ ...newZone, perKmFee: e.target.value })}
                  placeholder={t(`لكل كم (${currency})`, `Per KM (${currency})`)}
                  className="px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono"
                />
              </div>
              <LiveMap
                center={[Number(newZone.centerLat) || 15.3694, Number(newZone.centerLng) || 44.191]}
                markers={[
                  {
                    id: 'z-center',
                    lat: Number(newZone.centerLat) || 15.3694,
                    lng: Number(newZone.centerLng) || 44.191,
                    label: newZone.nameAr || 'Zone',
                    kind: 'branch',
                  },
                ]}
                lang={lang}
                heightClass="h-44"
                interactivePick
                onPickLocation={(lat, lng) => setNewZone((prev) => ({ ...prev, centerLat: String(lat), centerLng: String(lng) }))}
              />
              <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold text-xs cursor-pointer">
                {t('حفظ المنطقة', 'Create Zone')}
              </button>
            </form>

            <div className="lg:col-span-7 space-y-3">
              {dashboard.zones.map((z) => (
                <div key={z.id} className="p-4 bg-white rounded-xl border border-stone-200 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-bold">{isAr ? z.nameAr : z.nameEn}</div>
                    <div className="text-xs text-stone-500 font-mono">
                      {z.city} · {z.radiusKm} km · Base {formatMoney(z.baseFee, lang, z.currencyCode || currency)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/admin/zones/${z.id}`, {
                          method: 'PATCH',
                          body: { isActive: !z.isActive },
                        });
                        await loadAdminData();
                      }}
                      className="px-2.5 py-1 rounded border border-stone-300 cursor-pointer"
                    >
                      {z.isActive ? t('تعطيل', 'Disable') : t('تفعيل', 'Enable')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/admin/zones/${z.id}`, { method: 'DELETE' });
                        await loadAdminData();
                      }}
                      className="px-2.5 py-1 rounded border border-red-300 text-red-700 cursor-pointer"
                    >
                      {t('حذف', 'Delete')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* FINANCE */}
        {tab === 'finance' && finance && dashboard && (
          <div className="space-y-6">
            <div className="flex justify-between items-center">
              <h1 className="text-xl font-bold">{t('المالية والتسويات والاستردادات', 'Finance, Settlements & Refunds')}</h1>
              <a href="/api/admin/reports/export" className="px-4 py-2 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-xs font-bold">
                {t('تصدير CSV', 'Export CSV')}
              </a>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiRequest('/api/admin/finance/settlements', { method: 'POST', body: settlementForm });
                  setSettlementForm({ entityType: 'MERCHANT', entityId: '', totalGross: '', totalCommission: '' });
                  setSuccessMsg(t('تم تسجيل التسوية المالية', 'Settlement recorded'));
                  await loadAdminData();
                }}
                className="p-5 bg-white rounded-xl border border-stone-200 space-y-3"
              >
                <h2 className="text-base font-bold">{t('إنشاء تسوية مالية (تاجر أو مندوب)', 'Record Merchant / Driver Settlement')}</h2>
                <select
                  value={settlementForm.entityType}
                  onChange={(e) => setSettlementForm({ ...settlementForm, entityType: e.target.value, entityId: '' })}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
                >
                  <option value="MERCHANT">{t('تسوية لتاجر', 'Merchant Settlement')}</option>
                  <option value="DRIVER">{t('تسوية لمندوب', 'Driver Settlement')}</option>
                </select>
                <select
                  required
                  value={settlementForm.entityId}
                  onChange={(e) => setSettlementForm({ ...settlementForm, entityId: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
                >
                  <option value="">{t('اختر المستفيد', 'Select Account')}</option>
                  {settlementForm.entityType === 'MERCHANT'
                    ? dashboard.merchants.map((m) => (
                        <option key={m.id} value={m.id}>
                          {isAr ? m.nameAr : m.nameEn}
                        </option>
                      ))
                    : dashboard.drivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.fullName}
                        </option>
                      ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    type="number"
                    value={settlementForm.totalGross}
                    onChange={(e) => setSettlementForm({ ...settlementForm, totalGross: e.target.value })}
                    placeholder={t(`الإجمالي (${currency})`, `Gross (${currency})`)}
                    className="px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono"
                  />
                  <input
                    required
                    type="number"
                    value={settlementForm.totalCommission}
                    onChange={(e) => setSettlementForm({ ...settlementForm, totalCommission: e.target.value })}
                    placeholder={t(`العمولة (${currency})`, `Commission (${currency})`)}
                    className="px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono"
                  />
                </div>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-xs font-bold cursor-pointer">
                  {t('اعتماد الصرف', 'Issue Settlement')}
                </button>
              </form>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiRequest('/api/admin/finance/refunds', { method: 'POST', body: refundForm });
                  setRefundForm({ orderId: '', amount: '', reason: '' });
                  setSuccessMsg(t('تمت معالجة الاسترداد', 'Refund processed'));
                  await loadAdminData();
                }}
                className="p-5 bg-white rounded-xl border border-stone-200 space-y-3"
              >
                <h2 className="text-base font-bold">{t('استرداد مالي لطلب', 'Issue Order Refund')}</h2>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    type="number"
                    value={refundForm.orderId}
                    onChange={(e) => setRefundForm({ ...refundForm, orderId: e.target.value })}
                    placeholder="Order ID"
                    className="px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono"
                  />
                  <input
                    required
                    type="number"
                    value={refundForm.amount}
                    onChange={(e) => setRefundForm({ ...refundForm, amount: e.target.value })}
                    placeholder={t(`المبلغ (${currency})`, `Amount (${currency})`)}
                    className="px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono"
                  />
                </div>
                <input
                  required
                  value={refundForm.reason}
                  onChange={(e) => setRefundForm({ ...refundForm, reason: e.target.value })}
                  placeholder={t('سبب الاسترداد', 'Reason')}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
                />
                <button type="submit" className="px-4 py-2 rounded-lg border border-red-300 text-red-700 text-xs font-bold cursor-pointer">
                  {t('تنفيذ الاسترداد', 'Process Refund')}
                </button>
              </form>
            </div>

            <div className="p-5 bg-white rounded-xl border border-stone-200 space-y-2 text-xs">
              <h3 className="text-sm font-bold">{t('سجل التسويات والعمولات', 'Recent Settlements')}</h3>
              {finance.settlements.map((s) => (
                <div key={s.id} className="flex justify-between py-2 border-b border-stone-100">
                  <span>
                    {s.entityType} #{s.entityId} · {s.status}
                  </span>
                  <span className="font-mono font-bold">{formatMoney(s.netPayout, lang, currency)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* COUPONS */}
        {tab === 'coupons' && (
          <div className="max-w-2xl p-5 bg-white rounded-xl border border-stone-200 space-y-4">
            <h2 className="text-base font-bold">{t('كوبونات المنصة العامة', 'Platform-wide Coupons')}</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiRequest('/api/admin/coupons', { method: 'POST', body: newCoupon });
                setNewCoupon({ code: '', discountType: 'PERCENT', discountValue: '10', minOrderAmount: '2000' });
                await loadAdminData();
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                required
                value={newCoupon.code}
                onChange={(e) => setNewCoupon({ ...newCoupon, code: e.target.value })}
                placeholder="YEMEN20"
                className="flex-1 px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono uppercase"
              />
              <select
                value={newCoupon.discountType}
                onChange={(e) => setNewCoupon({ ...newCoupon, discountType: e.target.value })}
                className="px-3 py-2 border border-stone-300 rounded-lg text-xs"
              >
                <option value="PERCENT">%</option>
                <option value="FIXED">{currency}</option>
              </select>
              <input
                required
                type="number"
                value={newCoupon.discountValue}
                onChange={(e) => setNewCoupon({ ...newCoupon, discountValue: e.target.value })}
                className="w-24 px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#0D0E11] text-white text-xs font-bold cursor-pointer">
                {t('إضافة', 'Add')}
              </button>
            </form>
            <div className="space-y-2 text-xs">
              {adminCoupons.map((c) => (
                <div key={c.id} className="p-2.5 rounded bg-stone-50 flex justify-between">
                  <span className="font-mono font-bold">{c.code}</span>
                  <span>
                    {c.discountValue} {c.discountType === 'PERCENT' ? '%' : currency} · Used {c.usedCount}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* DEDICATED SUPPORT TICKETS */}
        {tab === 'tickets' && (
          <div className="space-y-4">
            <h1 className="text-xl font-bold">{t('تذاكر الدعم الفني والشكاوى والردود', 'Dedicated Support Tickets & Replies')}</h1>
            {tickets.length === 0 ? (
              <div className="p-6 bg-white rounded-xl border border-stone-200 text-xs text-stone-500">
                {t('لا توجد تذاكر دعم مفتوحة حالياً.', 'No support tickets yet.')}
              </div>
            ) : (
              tickets.map((tk) => (
                <div key={tk.id} className="p-5 bg-white rounded-xl border border-stone-200 space-y-3 text-xs">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm">#{tk.id} · {tk.subject}</div>
                      <div className="text-stone-500">
                        {tk.contactName} ({tk.contactEmail}) · {tk.priority} · <strong>{tk.status}</strong>
                      </div>
                    </div>
                  </div>
                  <p className="text-stone-700 bg-stone-50 p-3 rounded-lg">{tk.message}</p>
                  {tk.adminReply && (
                    <div className="text-emerald-900 bg-emerald-50 p-3 rounded-lg border border-emerald-200">
                      <strong>{t('الرد الإداري:', 'Admin Reply:')}</strong> {tk.adminReply}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <input
                      value={ticketReply[tk.id] ?? ''}
                      onChange={(e) => setTicketReply({ ...ticketReply, [tk.id]: e.target.value })}
                      placeholder={t('اكتب رد الإدارة للعميل أو التاجر...', 'Write official reply...')}
                      className="flex-1 px-3 py-2 border border-stone-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (!ticketReply[tk.id]?.trim()) return;
                        await apiRequest(`/api/admin/tickets/${tk.id}/reply`, {
                          method: 'POST',
                          body: { reply: ticketReply[tk.id], status: 'RESOLVED' },
                        });
                        setTicketReply((prev) => ({ ...prev, [tk.id]: '' }));
                        setSuccessMsg(t('تم إرسال الرد وإغلاق التذكرة', 'Reply sent'));
                        await loadAdminData();
                      }}
                      className="px-4 py-2 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold cursor-pointer"
                    >
                      {t('إرسال الرد وحل التذكرة', 'Reply & Resolve')}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* USERS & AUDIT LOGS */}
        {tab === 'users' && dashboard && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-5 bg-white rounded-xl border border-stone-200 space-y-3">
              <h2 className="text-base font-bold">{t('الحسابات والصلاحيات', 'Accounts & RBAC')}</h2>
              <div className="space-y-2 text-xs">
                {adminUsers.map((u) => (
                  <div key={u.id} className="p-3 rounded-lg border border-stone-100 flex items-center justify-between">
                    <div>
                      <div className="font-bold">{u.fullName}</div>
                      <div className="text-stone-500">
                        {u.email} · {u.roleCode}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/admin/users/${u.id}`, { method: 'PATCH', body: { isActive: !u.isActive } });
                        await loadAdminData();
                      }}
                      className="px-3 py-1 rounded border border-stone-300 cursor-pointer"
                    >
                      {u.isActive ? t('تعطيل', 'Disable') : t('تفعيل', 'Activate')}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-5 bg-white rounded-xl border border-stone-200 space-y-3">
              <h2 className="text-base font-bold">{t('سجل التدقيق الأمني والعمليات', 'Sensitive Audit Logs')}</h2>
              <div className="space-y-2 text-xs font-mono">
                {dashboard.auditLogs.map((log) => (
                  <div key={log.id} className="p-2.5 rounded bg-stone-50 border border-stone-100">
                    <div className="font-bold">{log.action}</div>
                    <div className="text-stone-500">
                      {log.entityType} #{log.entityId} · {new Date(log.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* SETTINGS & COMPANY PROFILE */}
        {tab === 'settings' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  setErrorMsg('');
                  await apiRequest('/api/admin/settings', {
                    method: 'POST',
                    body: { key: 'delivery_defaults', valueJson: settingsForm },
                  });
                  setSuccessMsg(t('تم حفظ إعدادات المنصة والتسعير', 'Platform defaults saved'));
                } catch (err) {
                  setErrorMsg((err as Error).message);
                }
              }}
              className="p-6 bg-white rounded-xl border border-stone-200 space-y-4"
            >
              <h2 className="text-lg font-bold">{t('إعدادات السوق والعملة والتسعير (اليمن)', 'Regional, Currency & Pricing Defaults')}</h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span>{t('المدينة الافتراضية', 'Default City')}</span>
                  <input
                    value={settingsForm.defaultCity}
                    onChange={(e) => setSettingsForm({ ...settingsForm, defaultCity: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                  />
                </label>
                <label className="space-y-1">
                  <span>{t('رمز العملة', 'Currency Code')}</span>
                  <input
                    value={settingsForm.currencyCode}
                    onChange={(e) => setSettingsForm({ ...settingsForm, currencyCode: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span>{t(`الرسوم الأساسية (${currency})`, `Base Fee (${currency})`)}</span>
                  <input
                    type="number"
                    value={settingsForm.baseDeliveryFee}
                    onChange={(e) => setSettingsForm({ ...settingsForm, baseDeliveryFee: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span>{t(`رسوم كل كم إضافي (${currency})`, `Extra Per KM (${currency})`)}</span>
                  <input
                    type="number"
                    value={settingsForm.extraPerKmFee}
                    onChange={(e) => setSettingsForm({ ...settingsForm, extraPerKmFee: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span>{t('العمولة الافتراضية (bps)', 'Commission (bps)')}</span>
                  <input
                    type="number"
                    value={settingsForm.defaultCommissionBps}
                    onChange={(e) => setSettingsForm({ ...settingsForm, defaultCommissionBps: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span>{t('مهلة قبول المندوب (ثانية)', 'Offer Timeout (sec)')}</span>
                  <input
                    type="number"
                    value={settingsForm.driverOfferTimeoutSec}
                    onChange={(e) => setSettingsForm({ ...settingsForm, driverOfferTimeoutSec: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg font-mono"
                  />
                </label>
              </div>
              <button type="submit" className="px-6 py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold text-sm cursor-pointer">
                {t('حفظ الإعدادات الإقليمية', 'Save Regional Defaults')}
              </button>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  setErrorMsg('');
                  await apiRequest('/api/admin/settings', {
                    method: 'POST',
                    body: {
                      key: 'company_profile',
                      valueJson: {
                        ...companyForm,
                        officialEmail: companyForm.supportEmail,
                        officialPhone: companyForm.supportPhone,
                      },
                    },
                  });
                  setSuccessMsg(t('تم حفظ بيانات الشركة الرسمية', 'Company profile saved'));
                } catch (err) {
                  setErrorMsg((err as Error).message);
                }
              }}
              className="p-6 bg-white rounded-xl border border-stone-200 space-y-3"
            >
              <h2 className="text-lg font-bold">{t('الملف الرسمي للشركة (/company)', 'Official Corporate Profile (/company)')}</h2>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <input
                  value={companyForm.brandNameAr}
                  onChange={(e) => setCompanyForm({ ...companyForm, brandNameAr: e.target.value })}
                  placeholder={t('اسم الشركة (عربي)', 'Brand Name (AR)')}
                  className="px-3 py-2 border border-stone-300 rounded-lg"
                />
                <input
                  value={companyForm.brandNameEn}
                  onChange={(e) => setCompanyForm({ ...companyForm, brandNameEn: e.target.value })}
                  placeholder={t('اسم الشركة (إنجليزي)', 'Brand Name (EN)')}
                  className="px-3 py-2 border border-stone-300 rounded-lg"
                />
                <input
                  value={companyForm.supportEmail}
                  onChange={(e) => setCompanyForm({ ...companyForm, supportEmail: e.target.value })}
                  placeholder={t('بريد التواصل الرسمي', 'Official Email')}
                  className="px-3 py-2 border border-stone-300 rounded-lg"
                />
                <input
                  value={companyForm.supportPhone}
                  onChange={(e) => setCompanyForm({ ...companyForm, supportPhone: e.target.value })}
                  placeholder={t('هاتف خدمة العملاء', 'Support Phone')}
                  className="px-3 py-2 border border-stone-300 rounded-lg"
                />
              </div>
              <input
                value={companyForm.hqAddressAr}
                onChange={(e) => setCompanyForm({ ...companyForm, hqAddressAr: e.target.value })}
                placeholder={t('عنوان المقر الرسمي (اختياري)', 'Official HQ Address')}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs"
              />
              <textarea
                value={companyForm.aboutAr}
                onChange={(e) => setCompanyForm({ ...companyForm, aboutAr: e.target.value })}
                placeholder={t('نبذة عن الشركة', 'About Company (AR)')}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs"
              />
              <button type="submit" className="px-6 py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold text-sm cursor-pointer">
                {t('حفظ ملف الشركة', 'Save Corporate Profile')}
              </button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
