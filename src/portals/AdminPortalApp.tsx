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
import { apiRequest, downloadAuthenticatedCsv, getInMemoryToken, setInMemoryToken, subscribeRealtimeEvents } from '../lib/apiClient';
import { appendUploadTokenUrl } from '../core/uploadAccess';
import { playNotificationChime, setSoundMuted } from '../lib/soundAlert';
import { LiveMap, type MapMarkerPoint } from '../components/LiveMap';
import { DispatchControlCenter } from '../components/DispatchControlCenter';
import { FloatingToastStack, type ToastItem } from '../components/FloatingToastStack';
import { InAppCallOverlay, type OutgoingCallTarget } from '../components/InAppCallOverlay';
import { PortalNotificationsDrawer } from '../components/PortalNotificationsDrawer';
import { PortalHeaderBar } from '../components/PortalHeaderBar';
import { ResponsivePortalDrawer, useEdgeSwipeToOpen } from '../components/ResponsivePortalDrawer';
import { CommercialRegistryModal, type AdminMerchantDetail } from '../components/CommercialRegistryModal';
import { DocumentPreviewModal, type PreviewableDocumentItem } from '../components/DocumentPreviewModal';
import { DriverVerificationModal, type AdminDriverDetail } from '../components/DriverVerificationModal';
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
import {
  buildAdminPendingQueueSummary,
  filterDocumentsByTab,
  filterMerchantsByTab,
  sortDriversForReview,
  summarizeMerchantQueue,
  type DocumentFilterTab,
  type MerchantFilterTab,
} from '../core/verificationWorkflow';
import {
  isUnauthorizedHttpError,
  persistActiveTab,
  readPersistedTab,
} from '../core/portalStatePersistence';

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
  | 'compensations'
  | 'users'
  | 'settings';

const ADMIN_TABS: readonly AdminTab[] = [
  'overview',
  'dispatch',
  'live_ops',
  'orders',
  'merchants',
  'drivers',
  'customers',
  'documents',
  'zones',
  'finance',
  'coupons',
  'tickets',
  'compensations',
  'users',
  'settings',
];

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
  const [tab, setTab] = useState<AdminTab>(() => {
    if (typeof window === 'undefined') return 'overview';
    return readPersistedTab(
      'admin',
      ADMIN_TABS,
      'overview',
      window.location.hash,
      window.sessionStorage,
      window.localStorage,
    );
  });
  const [driverFilter, setDriverFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'NEEDS_MORE_INFO' | 'SUSPENDED' | 'REJECTED'>('ALL');
  const [customerFilter, setCustomerFilter] = useState<'ALL' | 'ONLINE' | 'ACTIVE' | 'SUSPENDED'>('ALL');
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
    merchants: AdminMerchantDetail[];
    drivers: AdminDriverDetail[];
    zones: DeliveryZoneDto[];
    auditLogs: Array<{ id: number; action: string; entityType: string; entityId: string; createdAt: string; ipAddress: string }>;
  } | null>(null);

  const [liveOps, setLiveOps] = useState<{
    activeOrders: OrderDto[];
    onlineDrivers: Array<{
      id: number;
      fullName: string;
      currentLat: number | null;
      currentLng: number | null;
      lastLocationAt?: string | null;
      locationAgeMinutes?: number | null;
      locationStatus?: 'LIVE' | 'STALE' | 'UNAVAILABLE';
      plateNumber: string;
      isOnline?: boolean;
      wsConnected?: boolean;
    }>;
    approvedDrivers?: Array<{
      id: number;
      fullName: string;
      phone?: string;
      currentLat: number | null;
      currentLng: number | null;
      lastLocationAt: string | null;
      locationAgeMinutes: number | null;
      gpsFresh: boolean;
      locationStatus: 'LIVE' | 'STALE' | 'UNAVAILABLE';
      plateNumber: string;
      isOnline: boolean;
      wsConnected?: boolean;
    }>;
    stores: StoreDto[];
    livePresence?: LivePresenceSummaryDto;
  } | null>(null);

  const [customersList, setCustomersList] = useState<
    Array<{
      id: number;
      userId: number;
      fullName: string;
      email: string;
      phone: string;
      ordersCount: number;
      totalSpent: number;
      loyaltyPoints: number;
      isActive?: boolean;
      wsConnected?: boolean;
      lastSeenAt?: string | null;
    }>
  >([]);
  const [walletAdj, setWalletAdj] = useState<{ userId: string; amount: string; note: string }>({ userId: '', amount: '', note: '' });
  const [kycDocs, setKycDocs] = useState<PreviewableDocumentItem[]>([]);
  const [merchantFilter, setMerchantFilter] = useState<MerchantFilterTab>('PENDING');
  const [docFilter, setDocFilter] = useState<DocumentFilterTab>('PENDING');
  const [crModalMerchant, setCrModalMerchant] = useState<AdminMerchantDetail | null>(null);
  const [ownershipAudit, setOwnershipAudit] = useState<{
    merchant: { id: number; nameAr: string; nameEn: string; crNumber: string; verificationStatus: string; isOpen: boolean; ownerUserId: number | null };
    owner: { id: number; email: string; fullName: string; phone: string; isActive: boolean; roleCode: string } | null;
    stores: Array<{ id: number; nameAr: string; slug: string; city: string; isOpen: boolean; isTemporarilyClosed: boolean; categoriesCount: number; productsCount: number; ordersCount: number }>;
    documentsCount: number;
    conflictFlags: string[];
  } | null>(null);
  const [relinkEmail, setRelinkEmail] = useState('');
  const [relinkReason, setRelinkReason] = useState('');
  const [relinkBusy, setRelinkBusy] = useState(false);
  const [selectedDriver, setSelectedDriver] = useState<AdminDriverDetail | null>(null);
  const [previewDoc, setPreviewDoc] = useState<PreviewableDocumentItem | null>(null);
  const [docNoteMap, setDocNoteMap] = useState<Record<number, string>>({});
  const [merchantNoteMap, setMerchantNoteMap] = useState<Record<number, string>>({});
  const [driverNoteMap, setDriverNoteMap] = useState<Record<number, string>>({});
  const [busyVerifyId, setBusyVerifyId] = useState<string | null>(null);

  const [finance, setFinance] = useState<{
    payments: Array<{ id: number; orderId: number; method: string; amount: string; status: string }>;
    commissions: Array<{ id: number; orderId: number; merchantId: number; grossAmount: string; commissionAmount: string; netMerchantAmount: string }>;
    settlements: Array<{ id: number; entityType: string; entityId: number; merchantId: number | null; netPayout: string; status: string; createdAt: string }>;
    refunds: Array<{ id: number; orderId: number; amount: string; reason: string; createdAt: string }>;
  } | null>(null);

  const [adminUsers, setAdminUsers] = useState<
    Array<{ id: number; email: string; fullName: string; roleCode: string; isActive: boolean; wsConnected?: boolean; lastSeenAt?: string | null }>
  >([]);
  const [adminCoupons, setAdminCoupons] = useState<Array<{ id: number; code: string; discountType: string; discountValue: string; usedCount: number; isActive: boolean }>>([]);
  const [tickets, setTickets] = useState<SupportTicketDto[]>([]);
  const [ticketReply, setTicketReply] = useState<Record<number, string>>({});
  const [compensationClaims, setCompensationClaims] = useState<
    Array<{
      id: number;
      orderId: number | null;
      orderNumber: string;
      orderStatus: string;
      orderTotal: number;
      customerUserId: number | null;
      customerName: string;
      customerEmail: string;
      customerPhone: string;
      currencyCode: string;
      lateMinutes: number;
      requestedAmount: number;
      reason: string;
      status: 'PENDING' | 'APPROVED' | 'REJECTED';
      adminNote: string;
      createdAt: string;
    }>
  >([]);
  const [compNotes, setCompNotes] = useState<Record<number, string>>({});
  const [compSubmittingId, setCompSubmittingId] = useState<number | null>(null);
  const [settlementActionId, setSettlementActionId] = useState<number | null>(null);
  const [resetPwBusyId, setResetPwBusyId] = useState<number | null>(null);
  const [lastResetResult, setLastResetResult] = useState<{ userId: number; email: string; tempPassword: string } | null>(null);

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

  useEffect(() => {
    if (typeof window === 'undefined') return;
    persistActiveTab('admin', tab, window.sessionStorage, window.localStorage);
    const targetHash = tab === 'overview' ? '' : `#tab=${encodeURIComponent(tab)}`;
    if (window.location.hash !== targetHash) {
      try {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${targetHash}`);
      } catch {
        // ignore replaceState restriction
      }
    }
  }, [tab]);

  const loadAdminData = useCallback(async (showFeedback = false) => {
    if (showFeedback) {
      setRefreshing(true);
    }
    try {
      const [boot, cfgRes, session] = await Promise.all([
        apiRequest<{ needsClaim: boolean; defaultAdminEmail: string }>('/api/auth/admin/bootstrap-status', { bypassCache: true }).catch(() => null),
        apiRequest<SiteConfigDto>('/api/public/site-config').catch(() => null),
        apiRequest<{ authenticated: boolean; user: AuthUserDto | null }>('/api/auth/session', { bypassCache: true }),
      ]);
      if (boot) setBootstrap(boot);
      if (cfgRes) setSiteConfig(cfgRes);

      if (!session.authenticated || !session.user || (session.user.roleCode !== 'ADMIN' && session.user.roleCode !== 'SUPER_ADMIN')) {
        setInMemoryToken(null);
        setUser(null);
        setDashboard(null);
        setLiveOps(null);
        setCustomersList([]);
        setKycDocs([]);
        setFinance(null);
        setAdminUsers([]);
        setAdminCoupons([]);
        setTickets([]);
        setCompensationClaims([]);
        setNotifications([]);
        setLoading(false);
        return;
      }
      setUser(session.user);

      const [dashRes, liveRes, custRes, docsRes, finRes, usersRes, coupRes, tickRes, compRes, settRes, notifRes, notifHealthRes] = await Promise.all([
        apiRequest<NonNullable<typeof dashboard>>('/api/admin/dashboard', { bypassCache: true }),
        apiRequest<NonNullable<typeof liveOps>>('/api/admin/live-ops', { bypassCache: true }).catch(() => null),
        apiRequest<{ customers: typeof customersList }>('/api/admin/customers', { bypassCache: true }).catch(() => null),
        apiRequest<{ documents: typeof kycDocs }>('/api/admin/documents', { bypassCache: true }).catch(() => null),
        apiRequest<NonNullable<typeof finance>>('/api/admin/finance', { bypassCache: true }).catch(() => null),
        apiRequest<{ users: typeof adminUsers }>('/api/admin/users', { bypassCache: true }).catch(() => null),
        apiRequest<{ coupons: typeof adminCoupons }>('/api/admin/coupons', { bypassCache: true }).catch(() => null),
        apiRequest<{ tickets: SupportTicketDto[] }>('/api/admin/tickets', { bypassCache: true }).catch(() => null),
        apiRequest<{ claims: typeof compensationClaims }>('/api/admin/compensation-claims', { bypassCache: true }).catch(() => null),
        apiRequest<{ settings: Array<{ key: string; valueJson: Record<string, unknown> }> }>('/api/admin/settings', { bypassCache: true }).catch(() => null),
        apiRequest<{ notifications: NotificationDto[] }>('/api/notifications', { bypassCache: true }).catch(() => null),
        apiRequest<NonNullable<typeof notifHealth>>('/api/admin/notifications/health').catch(() => null),
      ]);

      setDashboard(dashRes);
      if (liveRes) setLiveOps(liveRes);
      if (custRes) setCustomersList(custRes.customers ?? []);
      if (docsRes) setKycDocs(docsRes.documents ?? []);
      if (finRes) setFinance(finRes);
      if (usersRes) setAdminUsers(usersRes.users ?? []);
      if (coupRes) setAdminCoupons(coupRes.coupons ?? []);
      if (tickRes) setTickets(tickRes.tickets ?? []);
      if (compRes) setCompensationClaims(compRes.claims ?? []);
      if (notifRes) setNotifications(notifRes.notifications ?? []);
      if (notifHealthRes) setNotifHealth(notifHealthRes);
      setLastSyncedAt(new Date());

      const defaults = settRes?.settings.find((s) => s.key === 'delivery_defaults');
      if (defaults?.valueJson) {
        setSettingsForm((prev) => ({ ...prev, ...(defaults.valueJson as Partial<typeof settingsForm>) }));
      }
      const company = settRes?.settings.find((s) => s.key === 'company_profile');
      if (company?.valueJson) {
        setCompanyForm((prev) => ({ ...prev, ...(company.valueJson as Partial<typeof companyForm>) }));
      }
      if (showFeedback) {
        playNotificationChime('success');
        pushToast('success', isAr ? 'تم تحديث بيانات لوحة الإدارة والحضور اللحظي' : 'Admin data and live presence refreshed');
      }
    } catch (err) {
      if (isUnauthorizedHttpError(err)) {
        setInMemoryToken(null);
        setUser(null);
      } else if (showFeedback) {
        pushToast('error', (err as Error).message || (isAr ? 'تعذر تحديث البيانات' : 'Failed to refresh data'));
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
    let wsRefreshTimer: number | null = null;
    const scheduleAdminRefresh = () => {
      if (wsRefreshTimer !== null) return;
      wsRefreshTimer = window.setTimeout(() => {
        wsRefreshTimer = null;
        void loadAdminData(false);
      }, 280);
    };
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
      if (eventName === 'presence:updated') {
        const nextPresence = payload?.livePresence as LivePresenceSummaryDto | undefined;
        if (nextPresence && Array.isArray(nextPresence.connectedUserIds)) {
          const userSet = new Set(nextPresence.connectedUserIds);
          const driverSet = new Set(nextPresence.connectedDriverIds ?? []);
          setDashboard((prev) =>
            prev
              ? {
                  ...prev,
                  livePresence: nextPresence,
                  kpis: {
                    ...prev.kpis,
                    connectedUsers: nextPresence.uniqueUsers,
                    connectedDrivers: nextPresence.drivers,
                  },
                  drivers: prev.drivers.map((d) => ({
                    ...d,
                    wsConnected: driverSet.has(d.id),
                  })),
                }
              : prev,
          );
          setLiveOps((prev) =>
            prev
              ? {
                  ...prev,
                  livePresence: nextPresence,
                  onlineDrivers: prev.onlineDrivers.map((d) => ({
                    ...d,
                    wsConnected: driverSet.has(d.id),
                  })),
                }
              : prev,
          );
          setCustomersList((prev) =>
            prev.map((c) => ({
              ...c,
              wsConnected: userSet.has(c.userId),
            })),
          );
          setAdminUsers((prev) =>
            prev.map((u) => ({
              ...u,
              wsConnected: userSet.has(u.id),
            })),
          );
        }
        return;
      }
      setWsTick((v) => v + 1);
      if (eventName === 'user:logged_in') {
        const name = typeof payload?.fullName === 'string' ? payload.fullName : '';
        const role = String(payload?.roleCode || '').toUpperCase();
        if (role === 'CUSTOMER' || role === 'DRIVER' || role === 'MERCHANT') {
          const roleLabel =
            role === 'DRIVER'
              ? t('المندوب', 'Driver')
              : role === 'MERCHANT'
                ? t('التاجر', 'Merchant')
                : t('العميل', 'Customer');
          pushToast(
            'info',
            isAr
              ? `دخل ${roleLabel} الآن: ${name || String(payload?.email || '')}`
              : `${roleLabel} signed in now: ${name || String(payload?.email || '')}`,
          );
        }
        scheduleAdminRefresh();
        return;
      }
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
      } else if (eventName === 'dispatch:offer_slow_warning') {
        playNotificationChime('alert');
        const orderNo = typeof payload?.orderNumber === 'string' ? payload.orderNumber : `#${payload?.orderId ?? ''}`;
        const drvName = typeof payload?.driverName === 'string' ? payload.driverName : '';
        const rem = typeof payload?.remainingSec === 'number' ? payload.remainingSec : 0;
        pushToast(
          'warning',
          isAr
            ? `تحذير: المندوب ${drvName} لم يقبل الطلب ${orderNo} بسرعة (${rem}ث متبقية)`
            : `Warning: Driver ${drvName} is slow to accept ${orderNo} (${rem}s left)`,
        );
      } else if (eventName === 'dispatch:needs_attention') {
        playNotificationChime('alert');
        const orderNo = typeof payload?.orderNumber === 'string' ? payload.orderNumber : `#${payload?.orderId ?? ''}`;
        pushToast(
          'warning',
          isAr
            ? `يتطلب التوجيه تدخلاً (${orderNo}): لا يوجد مندوب متصل وقريب متاح حالياً`
            : `Dispatch attention needed (${orderNo}): No eligible nearby online driver`,
        );
      } else if (eventName === 'driver:offer_expired') {
        playNotificationChime('alert');
        pushToast(
          'warning',
          isAr
            ? `انتهت مهلة قبول عرض توصيل للطلب #${String(payload?.orderId ?? '')} وجارٍ التحويل لمندوب آخر`
            : `Driver offer expired for order #${String(payload?.orderId ?? '')}; cascading to next driver`,
        );
      } else if (eventName === 'order:created') {
        playNotificationChime('order');
        const orderNo = typeof payload?.orderNumber === 'string' ? payload.orderNumber : `#${payload?.orderId ?? ''}`;
        pushToast('info', isAr ? `طلب جديد وصل (${orderNo})` : `New order received (${orderNo})`);
      } else if (eventName === 'order:message_created') {
        playNotificationChime('order');
        pushToast('info', isAr ? 'رسالة جديدة ضمن محادثة الطلب' : 'New message in order chat');
      } else if (eventName === 'kyc:updated' && payload?.action === 'CREATED') {
        playNotificationChime('order');
        const nameAr = typeof payload?.nameAr === 'string' && payload.nameAr ? payload.nameAr : '';
        const isDriverEvt = payload?.entityType === 'DRIVER';
        pushToast(
          'info',
          isAr
            ? isDriverEvt
              ? `طلب اعتماد أو مستند مندوب جديد وصل للمراجعة${nameAr ? `: ${nameAr}` : ''}`
              : `طلب اعتماد أو مستند جديد وصل للمراجعة${nameAr ? `: ${nameAr}` : ''}`
            : `New ${isDriverEvt ? 'driver' : 'merchant'} verification or KYC document arrived${nameAr ? `: ${nameAr}` : ''}`,
        );
      } else if (eventName === 'user:registered') {
        playNotificationChime('order');
        const name = typeof payload?.fullName === 'string' ? payload.fullName : '';
        const role = String(payload?.role || 'CUSTOMER').toUpperCase();
        const roleAr = role === 'DRIVER' ? 'مندوب جديد' : role === 'MERCHANT' ? 'تاجر جديد' : 'عميل جديد';
        const roleEn = role === 'DRIVER' ? 'New driver' : role === 'MERCHANT' ? 'New merchant' : 'New customer';
        pushToast(
          'info',
          isAr
            ? `تسجيل ${roleAr}${name ? `: ${name}` : ''}`
            : `${roleEn} registered${name ? `: ${name}` : ''}`,
        );
      } else if (eventName === 'ticket:created') {
        playNotificationChime('alert');
        const subj = typeof payload?.subject === 'string' ? payload.subject : '';
        const hasPhoto = Boolean(payload?.photoUrl);
        pushToast(
          'warning',
          isAr
            ? `بلاغ دعم جديد${subj ? `: ${subj}` : ''}${hasPhoto ? ' (مرفق بصورة)' : ''}`
            : `New support ticket${subj ? `: ${subj}` : ''}${hasPhoto ? ' (photo attached)' : ''}`,
        );
      } else if (eventName === 'settlement:requested') {
        playNotificationChime('order');
        const amt = Number(payload?.amount ?? 0);
        pushToast(
          'info',
          isAr
            ? `طلب سحب/تسوية مالية جديد${amt > 0 ? ` بقيمة ${amt.toFixed(0)}` : ''}`
            : `New payout request received${amt > 0 ? ` (${amt.toFixed(0)})` : ''}`,
        );
      } else if (eventName === 'compensation:updated' && payload?.status === 'PENDING') {
        playNotificationChime('order');
        pushToast(
          'info',
          isAr
            ? `طلب تعويض تأخر جديد للطلب ${String(payload?.orderNumber || '')} بانتظار اعتمادك`
            : `New compensation claim submitted (${String(payload?.orderNumber || '')})`,
        );
      } else if (eventName === 'wallet:updated' || eventName === 'settlement:updated' || eventName === 'compensation:updated' || eventName === 'user:updated') {
        // Silent instant reload below syncs wallets, settlements, compensations & accounts
      }
      scheduleAdminRefresh();
    });
    return () => {
      if (wsRefreshTimer !== null) window.clearTimeout(wsRefreshTimer);
      unsub();
    };
  }, [user, isAr, loadAdminData, pushToast]);

  useEffect(() => {
    if (!user) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadAdminData(false);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [user, loadAdminData]);

  const handleToggleUserActive = useCallback(
    async (targetUserId: number, nextActive: boolean, label: string) => {
      try {
        await apiRequest(`/api/admin/users/${targetUserId}`, {
          method: 'PATCH',
          body: { isActive: nextActive },
        });
        playNotificationChime(nextActive ? 'success' : 'alert');
        pushToast(
          nextActive ? 'success' : 'warning',
          nextActive
            ? t(`تم تفعيل حساب ${label} بنجاح`, `Activated account ${label}`)
            : t(`تم إيقاف حساب ${label} وفصل جلسته فوراً`, `Suspended ${label} and revoked active sessions immediately`),
        );
        await loadAdminData(false);
      } catch (err) {
        pushToast('error', (err as Error).message);
      }
    },
    [loadAdminData, pushToast, t],
  );

  const renderLivePresenceBoard = (presence?: LivePresenceSummaryDto) => {
    const liveCustomers = presence?.connectedCustomers ?? [];
    const liveDrivers = presence?.connectedDrivers ?? [];
    const formatTime = (iso?: string) => {
      if (!iso) return '';
      try {
        return new Date(iso).toLocaleTimeString(isAr ? 'ar-YE' : 'en-US', { hour: '2-digit', minute: '2-digit' });
      } catch {
        return '';
      }
    };
    return (
      <div
        data-testid="live-presence-board"
        className="p-5 bg-white dark:bg-[#1C2128] rounded-xl border border-[#D4AF37]/40 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <h2 className="text-base font-bold">
              {t('المتصلون الآن بالمنظومة (العملاء والمندوبون)', 'Live Connected Users (Customers & Drivers)')}
            </h2>
          </div>
          <div className="text-xs tabular-nums text-stone-500 dark:text-stone-400">
            {t(
              `إجمالي المتصلين: ${presence?.uniqueUsers ?? 0} · عملاء: ${liveCustomers.length} · مندوبون: ${liveDrivers.length}`,
              `Online Total: ${presence?.uniqueUsers ?? 0} · Customers: ${liveCustomers.length} · Drivers: ${liveDrivers.length}`,
            )}
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-2">
            <div className="font-bold text-stone-700 dark:text-stone-200 flex items-center justify-between">
              <span>{t('العملاء المتصلون الآن', 'Connected Customers')} ({liveCustomers.length})</span>
            </div>
            {liveCustomers.length === 0 ? (
              <div className="p-3 rounded-lg bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C] text-stone-500">
                {t('لا يوجد عملاء متصلون في هذه اللحظة.', 'No customers online right now.')}
              </div>
            ) : (
              liveCustomers.map((cu) => (
                <div
                  key={`live-c-${cu.userId}`}
                  data-testid={`live-customer-${cu.userId}`}
                  className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-800/50 bg-emerald-50/40 dark:bg-emerald-950/20 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-[#141519] dark:text-[#F8FAFC] flex items-center gap-1.5 flex-wrap">
                      <span className="truncate">{cu.fullName || cu.email}</span>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                        {t('متصل الآن', 'Online')}
                      </span>
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-0.5">
                      {cu.email} {cu.phone ? `· ${cu.phone}` : ''} · {cu.portal} {cu.connectedAt ? `· ${formatTime(cu.connectedAt)}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleUserActive(cu.userId, false, cu.fullName || cu.email)}
                    className="shrink-0 px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold cursor-pointer hover:bg-red-700"
                  >
                    {t('إيقاف مؤقت', 'Suspend')}
                  </button>
                </div>
              ))
            )}
          </div>
          <div className="space-y-2">
            <div className="font-bold text-stone-700 dark:text-stone-200 flex items-center justify-between">
              <span>{t('المندوبون المتصلون الآن', 'Connected Drivers')} ({liveDrivers.length})</span>
            </div>
            {liveDrivers.length === 0 ? (
              <div className="p-3 rounded-lg bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C] text-stone-500">
                {t('لا يوجد مندوبون متصلون في هذه اللحظة.', 'No drivers online right now.')}
              </div>
            ) : (
              liveDrivers.map((dr) => (
                <div
                  key={`live-d-${dr.userId}`}
                  data-testid={`live-driver-${dr.userId}`}
                  className="p-3 rounded-lg border border-sky-200 dark:border-sky-800/50 bg-sky-50/40 dark:bg-sky-950/20 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-[#141519] dark:text-[#F8FAFC] flex items-center gap-1.5 flex-wrap">
                      <span className="truncate">{dr.fullName || dr.email}</span>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                        {t('متصل الآن', 'Online')}
                      </span>
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-0.5">
                      {dr.email} {dr.phone ? `· ${dr.phone}` : ''} · {dr.portal} {dr.connectedAt ? `· ${formatTime(dr.connectedAt)}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('drivers')}
                    className="shrink-0 px-2.5 py-1 rounded-lg bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-[11px] font-bold cursor-pointer"
                  >
                    {t('إدارة الأسطول', 'Manage')}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  };

  const handleVerifyMerchant = useCallback(
    async (merchantId: number, status: 'APPROVED' | 'REJECTED', note = '') => {
      setBusyVerifyId(`merchant-${merchantId}`);
      try {
        await apiRequest(`/api/admin/merchants/${merchantId}/verify`, {
          method: 'POST',
          body: { status, note },
        });
        setDashboard((prev) =>
          prev
            ? {
                ...prev,
                merchants: prev.merchants.map((item) =>
                  item.id === merchantId ? { ...item, verificationStatus: status, isOpen: status === 'APPROVED' } : item,
                ),
              }
            : prev,
        );
        if (status === 'APPROVED') {
          setKycDocs((prev) =>
            prev.map((d) =>
              d.entityType === 'MERCHANT' && Number(d.entityId) === merchantId && d.status === 'PENDING'
                ? { ...d, status: 'APPROVED' }
                : d,
            ),
          );
        }
        setCrModalMerchant(null);
        playNotificationChime(status === 'APPROVED' ? 'success' : 'alert');
        pushToast(
          status === 'APPROVED' ? 'success' : 'warning',
          status === 'APPROVED'
            ? t('تم اعتماد المتجر وتفعيله فوراً في الموقع والتطبيقات', 'Merchant approved and activated live everywhere')
            : t('تم رفض طلب اعتماد المتجر', 'Merchant application rejected'),
        );
        await loadAdminData(false);
      } catch (err) {
        pushToast('error', (err as Error).message);
      } finally {
        setBusyVerifyId(null);
      }
    },
    [loadAdminData, pushToast, t],
  );

  const handleVerifyDriver = useCallback(
    async (
      driverId: number,
      status: 'APPROVED' | 'NEEDS_MORE_INFO' | 'SUSPENDED' | 'REJECTED',
      reason = '',
    ) => {
      setBusyVerifyId(`driver-${driverId}`);
      try {
        await apiRequest(`/api/admin/drivers/${driverId}/verify`, {
          method: 'POST',
          body: { status, ...(reason ? { reason } : {}) },
        });
        setDriverNoteMap((prev) => ({ ...prev, [driverId]: '' }));
        setDashboard((prev) =>
          prev
            ? {
                ...prev,
                drivers: prev.drivers.map((item) =>
                  item.id === driverId ? { ...item, verificationStatus: status } : item,
                ),
              }
            : prev,
        );
        if (status === 'APPROVED') {
          setKycDocs((prev) =>
            prev.map((d) =>
              d.entityType === 'DRIVER' && Number(d.entityId) === driverId && d.status === 'PENDING'
                ? { ...d, status: 'APPROVED' }
                : d,
            ),
          );
          setSelectedDriver(null);
        }
        playNotificationChime(status === 'APPROVED' ? 'success' : 'alert');
        pushToast(
          status === 'APPROVED' ? 'success' : status === 'REJECTED' ? 'error' : status === 'SUSPENDED' ? 'warning' : 'info',
          status === 'APPROVED'
            ? t('تم اعتماد المندوب وتفعيله بنجاح', 'Driver approved and activated')
            : status === 'NEEDS_MORE_INFO'
              ? t('تم طلب استكمال الوثائق من المندوب', 'Requested additional documents from driver')
              : status === 'SUSPENDED'
                ? t('تم تعليق حساب المندوب', 'Driver suspended')
                : t('تم رفض طلب المندوب', 'Driver application rejected'),
        );
        await loadAdminData(false);
      } catch (err) {
        pushToast('error', (err as Error).message);
      } finally {
        setBusyVerifyId(null);
      }
    },
    [loadAdminData, pushToast, t],
  );

  const handleReviewDocument = useCallback(
    async (docId: number, status: 'APPROVED' | 'NEEDS_INFO' | 'REJECTED', explicitNote?: string) => {
      setBusyVerifyId(`doc-${docId}`);
      try {
        const note = explicitNote !== undefined ? explicitNote.trim() : (docNoteMap[docId] || '').trim();
        const res = await apiRequest<{
          document?: { id: number; entityType?: string; entityId?: number; status?: string };
          entityUpdated?: boolean;
        }>(`/api/admin/documents/${docId}/review`, {
          method: 'POST',
          body: { status, note },
        });
        setKycDocs((prev) =>
          prev.map((d) => (d.id === docId ? { ...d, status, reviewNote: note } : d)),
        );
        const reviewedEntityType = String(res?.document?.entityType || '').toUpperCase();
        const reviewedEntityId = Number(res?.document?.entityId || 0);
        const autoApprovedMerchant = Boolean(res?.entityUpdated && reviewedEntityType === 'MERCHANT' && reviewedEntityId > 0);

        setDashboard((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            merchants: prev.merchants.map((m) => {
              const nextDocs = (m.documents ?? []).map((d) => (d.id === docId ? { ...d, status, reviewNote: note } : d));
              if (autoApprovedMerchant && m.id === reviewedEntityId) {
                return {
                  ...m,
                  verificationStatus: status === 'APPROVED' ? 'APPROVED' : status === 'REJECTED' ? 'REJECTED' : 'PENDING',
                  isOpen: status === 'APPROVED' ? true : m.isOpen,
                  documents: nextDocs,
                };
              }
              return { ...m, documents: nextDocs };
            }),
          };
        });

        setCrModalMerchant((prev) => {
          if (!prev) return null;
          if (autoApprovedMerchant && prev.id === reviewedEntityId && status === 'APPROVED') {
            return null;
          }
          const nextDocs = (prev.documents ?? []).map((d) => (d.id === docId ? { ...d, status, reviewNote: note } : d));
          if (autoApprovedMerchant && prev.id === reviewedEntityId) {
            return {
              ...prev,
              verificationStatus: status === 'REJECTED' ? 'REJECTED' : 'PENDING',
              documents: nextDocs,
            };
          }
          return { ...prev, documents: nextDocs };
        });

        setDocNoteMap((prev) => {
          const next = { ...prev };
          delete next[docId];
          return next;
        });
        setPreviewDoc(null);
        playNotificationChime(status === 'APPROVED' ? 'success' : 'alert');
        pushToast(
          status === 'APPROVED' ? 'success' : 'warning',
          status === 'APPROVED'
            ? autoApprovedMerchant
              ? t(`تم اعتماد المستند #${docId} وتفعيل المتجر في الموقع والتطبيقات`, `Document #${docId} approved & merchant activated live`)
              : t(`تم اعتماد المستند #${docId} وتحديث حالة الشريك`, `Document #${docId} approved`)
            : t(`تم تحديث حالة المستند #${docId} إلى ${status}`, `Document #${docId} updated to ${status}`),
        );
        await loadAdminData(false);
      } catch (err) {
        pushToast('error', (err as Error).message);
      } finally {
        setBusyVerifyId(null);
      }
    },
    [docNoteMap, loadAdminData, pushToast, t],
  );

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
    setLiveOps(null);
    setCustomersList([]);
    setKycDocs([]);
    setFinance(null);
    setAdminUsers([]);
    setAdminCoupons([]);
    setTickets([]);
    setCompensationClaims([]);
    setNotifications([]);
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

  const pendingMerchantsCount = dashboard?.kpis?.pendingMerchants ?? 0;
  const pendingDriversCount = dashboard?.kpis?.pendingDrivers ?? 0;
  const pendingDocsCount = kycDocs.filter((d) => String(d.status || 'PENDING').toUpperCase() === 'PENDING').length;
  const openTicketsCount = tickets.filter((tk) => String(tk.status || 'OPEN').toUpperCase() === 'OPEN').length;

  const navItems: Array<{ id: AdminTab; ar: string; en: string; icon: React.ReactNode }> = [
    { id: 'overview', ar: 'نظرة عامة', en: 'Overview', icon: <Activity className="w-4 h-4" /> },
    { id: 'dispatch', ar: 'مركز التوجيه الذكي', en: 'Dispatch Control', icon: <Navigation className="w-4 h-4" /> },
    { id: 'live_ops', ar: 'غرفة العمليات المباشرة', en: 'Live Ops Map', icon: <Radar className="w-4 h-4" /> },
    { id: 'orders', ar: 'الطلبات والتوجيه', en: 'Orders & Dispatch', icon: <ShoppingBag className="w-4 h-4" /> },
    {
      id: 'merchants',
      ar: `التجار والمتاجر${pendingMerchantsCount > 0 ? ` (${pendingMerchantsCount})` : ''}`,
      en: `Merchants & Stores${pendingMerchantsCount > 0 ? ` (${pendingMerchantsCount})` : ''}`,
      icon: <Store className="w-4 h-4" />,
    },
    {
      id: 'drivers',
      ar: `المندوبون والأسطول${pendingDriversCount > 0 ? ` (${pendingDriversCount})` : ''}`,
      en: `Drivers Fleet${pendingDriversCount > 0 ? ` (${pendingDriversCount})` : ''}`,
      icon: <Truck className="w-4 h-4" />,
    },
    {
      id: 'customers',
      ar: `العملاء والمحافظ${customersList.length > 0 ? ` (${customersList.length})` : ''}`,
      en: `Customers & Wallets${customersList.length > 0 ? ` (${customersList.length})` : ''}`,
      icon: <UserCheck className="w-4 h-4" />,
    },
    {
      id: 'documents',
      ar: `توثيق الوثائق KYC${pendingDocsCount > 0 ? ` (${pendingDocsCount})` : ''}`,
      en: `KYC Documents${pendingDocsCount > 0 ? ` (${pendingDocsCount})` : ''}`,
      icon: <FileCheck2 className="w-4 h-4" />,
    },
    { id: 'zones', ar: 'المدن والمناطق', en: 'Cities & Zones', icon: <MapPin className="w-4 h-4" /> },
    { id: 'finance', ar: 'المالية والتسويات', en: 'Finance & CSV', icon: <DollarSign className="w-4 h-4" /> },
    {
      id: 'compensations',
      ar: `طلبات التعويض${compensationClaims.filter((c) => c.status === 'PENDING').length > 0 ? ` (${compensationClaims.filter((c) => c.status === 'PENDING').length})` : ''}`,
      en: `Compensations${compensationClaims.filter((c) => c.status === 'PENDING').length > 0 ? ` (${compensationClaims.filter((c) => c.status === 'PENDING').length})` : ''}`,
      icon: <Shield className="w-4 h-4" />,
    },
    { id: 'coupons', ar: 'كوبونات المنصة', en: 'Coupons', icon: <Tag className="w-4 h-4" /> },
    {
      id: 'tickets',
      ar: `تذاكر الدعم الفني${openTicketsCount > 0 ? ` (${openTicketsCount})` : ''}`,
      en: `Support Tickets${openTicketsCount > 0 ? ` (${openTicketsCount})` : ''}`,
      icon: <Headphones className="w-4 h-4" />,
    },
    { id: 'users', ar: 'الحسابات والتدقيق', en: 'Users & Audit', icon: <Users className="w-4 h-4" /> },
    { id: 'settings', ar: 'إعدادات المنصة والشركة', en: 'Settings & Profile', icon: <Settings className="w-4 h-4" /> },
  ];

  // Build markers for Live Ops Map from real records only
  const liveMapMarkers: MapMarkerPoint[] = [];
  if (liveOps) {
    liveOps.stores.forEach((st) => {
      liveMapMarkers.push({ id: `store-${st.id}`, lat: st.lat, lng: st.lng, label: isAr ? st.nameAr : st.nameEn, kind: 'branch' });
    });
    (liveOps.approvedDrivers ?? liveOps.onlineDrivers).forEach((d) => {
      if (d.currentLat !== null && d.currentLng !== null) {
        liveMapMarkers.push({
          id: `drv-${d.id}`,
          lat: d.currentLat,
          lng: d.currentLng,
          label: `${d.fullName} (${d.isOnline ? (isAr ? 'متصل' : 'Online') : (isAr ? 'غير متصل' : 'Offline')})`,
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
                data-testid={`admin-tab-${item.id}`}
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
          <div className="px-2 py-1.5 rounded border border-[#2A313C] text-[10px] text-center text-[#D4AF37]">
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
        <PortalHeaderBar
          isAr={isAr}
          portalBadge={t('إدارة وِصَال', 'WESAL ADMIN')}
          sectionTitle={(() => {
            const active = navItems.find((item) => item.id === tab);
            return active ? (isAr ? active.ar : active.en) : t('مركز القيادة', 'Command Center');
          })()}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
          onOpenMobileMenu={() => setMobileDrawerOpen(true)}
          onRefresh={() => void loadAdminData(true)}
          refreshing={refreshing}
          lastSyncedAt={lastSyncedAt}
          themeMode={themeMode}
          onToggleTheme={() => setThemeMode((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          onToggleLang={() => setLang(isAr ? 'en' : 'ar')}
          unreadNotifications={notifications.filter((n) => !n.isRead).length}
          onOpenNotifications={() => setNotifDrawerOpen(true)}
          currency={currency}
          refreshTestId="admin-refresh-btn"
        />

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
            else if (route.includes('document') || route.includes('kyc')) {
              setDocFilter('PENDING');
              setTab('documents');
            } else if (route.includes('merchant')) {
              setMerchantFilter('PENDING');
              setTab('merchants');
            } else if (route.includes('driver')) {
              setDriverFilter('PENDING');
              setTab('drivers');
            } else if (route.includes('ticket') || route.includes('support')) setTab('tickets');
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
              <button
                type="button"
                onClick={async () => {
                  try {
                    await downloadAuthenticatedCsv('/api/admin/reports/export', 'wesal-admin-operations-report.csv');
                  } catch (err) {
                    pushToast('error', (err as Error).message);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold active:scale-95 transition-transform cursor-pointer"
              >
                {t('تصدير تقرير العمليات CSV', 'Export Operations CSV')}
              </button>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 sm:gap-4">
              <div className="p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C]">
                <div className="text-xs text-stone-500 dark:text-stone-400">{t('إجمالي الطلبات', 'Total Orders')}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">{dashboard.kpis.totalOrders}</div>
              </div>
              <div className="p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C]">
                <div className="text-xs text-stone-500 dark:text-stone-400">{t('طلبات نشطة', 'Active Orders')}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">{dashboard.kpis.activeOrders}</div>
              </div>
              <div className="p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C]">
                <div className="text-xs text-stone-500 dark:text-stone-400">{t('الإيرادات المحققة', 'Delivered Revenue')}</div>
                <div className="text-xl sm:text-2xl font-bold tabular-nums mt-1 break-words">{formatMoney(dashboard.kpis.totalRevenue, lang, currency)}</div>
              </div>
              <div className="p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C]">
                <div className="text-xs text-stone-500 dark:text-stone-400">{t('عمولات المنصة', 'Commissions')}</div>
                <div className="text-xl sm:text-2xl font-bold tabular-nums mt-1 text-[#A67812] dark:text-[#E6C65A] break-words">
                  {formatMoney(dashboard.kpis.totalCommission, lang, currency)}
                </div>
              </div>
              <div className="p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C]">
                <div className="text-xs text-stone-500 dark:text-stone-400">{t('المندوبون المتصلون', 'Online Drivers')}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">
                  {dashboard.kpis.onlineDrivers} / {dashboard.kpis.totalDrivers}
                </div>
                <div className="text-[10px] text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
                  {t('متصل لحظياً:', 'Live WS:')} {dashboard.livePresence?.drivers ?? 0}
                </div>
              </div>
              <div className="p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-[#D4AF37]/50">
                <div className="text-xs text-stone-500 dark:text-stone-400">{t('المتصلون الآن (فعلي)', 'Live Connected')}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#A67812] dark:text-[#E6C65A]">
                  {dashboard.livePresence?.uniqueUsers ?? 0}
                </div>
                <div className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5 leading-tight">
                  {t(
                    `ع:${dashboard.livePresence?.customers ?? 0} · ت:${dashboard.livePresence?.merchants ?? 0} · م:${dashboard.livePresence?.drivers ?? 0} · إ:${dashboard.livePresence?.admins ?? 0}`,
                    `C:${dashboard.livePresence?.customers ?? 0} · M:${dashboard.livePresence?.merchants ?? 0} · D:${dashboard.livePresence?.drivers ?? 0} · A:${dashboard.livePresence?.admins ?? 0}`,
                  )}
                </div>
              </div>
            </div>

            {(() => {
              const queueSummary = buildAdminPendingQueueSummary({
                merchants: dashboard.merchants ?? [],
                drivers: dashboard.drivers ?? [],
                documents: kycDocs,
              });
              if (queueSummary.totalPendingActions === 0) return null;
              return (
                <div
                  data-testid="admin-pending-queue-alert"
                  className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/70 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="text-sm font-bold text-amber-950 dark:text-amber-200">
                      {t('طلبات اعتماد بانتظار المراجعة الإدارية', 'Pending Onboarding Approvals Require Action')}
                    </div>
                    <div className="text-xs text-amber-800 dark:text-amber-300">
                      {t(
                        `مندوبون بانتظار الاعتماد: ${queueSummary.pendingDrivers} · تجار/مطاعم معلقة: ${queueSummary.pendingMerchants} · وثائق KYC: ${queueSummary.pendingDocs}`,
                        `Pending Drivers: ${queueSummary.pendingDrivers} · Pending Merchants: ${queueSummary.pendingMerchants} · Pending KYC Docs: ${queueSummary.pendingDocs}`,
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {queueSummary.pendingDrivers > 0 && (
                      <button
                        type="button"
                        data-testid="overview-open-pending-drivers"
                        onClick={() => {
                          setDriverFilter('PENDING');
                          setTab('drivers');
                        }}
                        className="px-3.5 py-2 rounded-lg bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold cursor-pointer"
                      >
                        {t(`مراجعة المندوبين (${queueSummary.pendingDrivers})`, `Review Drivers (${queueSummary.pendingDrivers})`)}
                      </button>
                    )}
                    {queueSummary.pendingMerchants > 0 && (
                      <button
                        type="button"
                        data-testid="overview-open-pending-merchants"
                        onClick={() => {
                          setMerchantFilter('PENDING');
                          setTab('merchants');
                        }}
                        className="px-3.5 py-2 rounded-lg bg-white dark:bg-[#171B21] border border-amber-400 text-[#101216] dark:text-[#F8FAFC] font-bold cursor-pointer"
                      >
                        {t(`مراجعة المتاجر (${queueSummary.pendingMerchants})`, `Review Merchants (${queueSummary.pendingMerchants})`)}
                      </button>
                    )}
                    {queueSummary.pendingDocs > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setDocFilter('PENDING');
                          setTab('documents');
                        }}
                        className="px-3.5 py-2 rounded-lg bg-white dark:bg-[#171B21] border border-stone-300 dark:border-[#2A313C] text-stone-800 dark:text-stone-200 font-semibold cursor-pointer"
                      >
                        {t(`الوثائق (${queueSummary.pendingDocs})`, `Docs (${queueSummary.pendingDocs})`)}
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

            {notifHealth && (
              <div className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="font-bold">
                  {t('محرك الإشعارات وصندوق الإرسال الفوري (Outbox)', 'Real-Time Notification Outbox & Push Providers')}
                </div>
                <div className="flex flex-wrap items-center gap-3 tabular-nums">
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

            {renderLivePresenceBoard(dashboard.livePresence)}

            <div className="p-6 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3">
              <h2 className="text-base font-bold">{t('أحدث الطلبات في المنظومة', 'Latest Platform Orders')}</h2>
              {dashboard.orders.length === 0 ? (
                <p className="text-xs text-stone-500 dark:text-stone-400">{t('لا توجد طلبات مسجلة بعد.', 'No orders recorded yet.')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-start">
                    <thead>
                      <tr className="border-b border-stone-200 dark:border-[#2A313C] text-stone-500 dark:text-stone-400">
                        <th className="py-2 text-start">{t('رقم الطلب', 'Order #')}</th>
                        <th className="py-2 text-start">{t('الحالة', 'Status')}</th>
                        <th className="py-2 text-start">{t('المبلغ', 'Amount')}</th>
                        <th className="py-2 text-start">{t('العمولة', 'Commission')}</th>
                        <th className="py-2 text-start">{t('العنوان', 'Address')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-[#2A313C]">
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
              <div className="p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C]">
                <div className="font-bold">{t('طلبات نشطة على الخريطة', 'Active Orders')}</div>
                <div className="text-2xl font-mono mt-1">{liveOps.activeOrders.length}</div>
              </div>
              <div className="p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C]">
                <div className="font-bold">{t('مندوبون متاحون الآن', 'Online Drivers')}</div>
                <div className="text-2xl font-mono mt-1">{liveOps.onlineDrivers.length}</div>
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold mt-0.5">
                  {t('متصل WS لحظياً:', 'Live WS:')}{' '}
                  {liveOps.onlineDrivers.filter((d) => d.wsConnected).length}
                </div>
              </div>
              <div className="p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C]">
                <div className="font-bold">{t('المتاجر المسجلة', 'Registered Stores')}</div>
                <div className="text-2xl font-mono mt-1">{liveOps.stores.length}</div>
              </div>
              <div className="p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C]">
                <div className="font-bold">{t('الحضور الحقيقي عبر النظام', 'Real-Time WS Presence')}</div>
                <div className="text-2xl font-mono mt-1">{liveOps.livePresence?.uniqueUsers ?? 0}</div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                  {t(
                    `عميل:${liveOps.livePresence?.customers ?? 0} · تاجر:${liveOps.livePresence?.merchants ?? 0} · مندوب:${liveOps.livePresence?.drivers ?? 0}`,
                    `C:${liveOps.livePresence?.customers ?? 0} · M:${liveOps.livePresence?.merchants ?? 0} · D:${liveOps.livePresence?.drivers ?? 0}`,
                  )}
                </div>
              </div>
            </div>
            {renderLivePresenceBoard(liveOps.livePresence)}
            {(liveOps.approvedDrivers ?? liveOps.onlineDrivers).length > 0 && (
              <div className="p-4 bg-white dark:bg-[#1C2128] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold">
                    {t('المندوبون المعتمدون (المتصلون وغير المتصلين) وحالة GPS الفعلي', 'Approved Drivers (Online & Offline) & Real GPS Telemetry')}
                  </div>
                  <div className="text-[11px] text-stone-500">
                    {t(
                      `متصل: ${liveOps.onlineDrivers.length} · غير متصل: ${(liveOps.approvedDrivers ?? liveOps.onlineDrivers).filter((d) => !d.isOnline).length}`,
                      `Online: ${liveOps.onlineDrivers.length} · Offline: ${(liveOps.approvedDrivers ?? liveOps.onlineDrivers).filter((d) => !d.isOnline).length}`,
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                  {(liveOps.approvedDrivers ?? liveOps.onlineDrivers).map((d) => {
                    const hasGps = d.currentLat !== null && d.currentLng !== null;
                    return (
                      <div key={d.id} className="p-3 rounded-lg border border-stone-200 dark:border-[#2A313C] space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{d.fullName}</div>
                            <div className="font-mono text-[11px] text-stone-500 truncate">{d.plateNumber || `#${d.id}`}</div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className={`px-2 py-0.5 rounded font-semibold ${d.isOnline ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-700'}`}>
                              {d.isOnline ? t('متصل', 'Online') : t('غير متصل', 'Offline')}
                            </span>
                            {d.isOnline && (
                              <span className={`px-2 py-0.5 rounded font-semibold ${d.wsConnected ? 'bg-amber-100 text-amber-800' : 'bg-stone-100 text-stone-600'}`}>
                                {d.wsConnected ? 'WS' : 'HTTP'}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-[11px] text-stone-600 dark:text-stone-300 flex items-center justify-between gap-2">
                          {hasGps ? (
                            <span className="font-mono" dir="ltr">
                              {d.currentLat!.toFixed(5)}, {d.currentLng!.toFixed(5)}
                            </span>
                          ) : (
                            <span className="text-rose-600 font-semibold">{t('الموقع غير متاح', 'Location unavailable')}</span>
                          )}
                          <span className="text-stone-500">
                            {d.lastLocationAt
                              ? `${t('آخر تحديث:', 'Updated:')} ${new Date(d.lastLocationAt).toLocaleTimeString()}`
                              : t('لا يوجد تحديث موقع', 'No GPS update')}
                          </span>
                        </div>
                      </div>
                    );
                  })}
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
              <div className="p-6 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] text-xs text-stone-500 dark:text-stone-400">
                {t('لا توجد طلبات حتى الآن.', 'No orders yet.')}
              </div>
            ) : (
              dashboard.orders.map((ord) => (
                <div key={ord.id} className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="font-mono font-bold text-sm">{ord.orderNumber}</div>
                    <div className="text-stone-600 dark:text-stone-300">
                      {ORDER_STATUS_LABELS[ord.status as OrderStatus]?.[lang] ?? ord.status} ·{' '}
                      {formatMoney(ord.totalAmount, lang, ord.currencyCode || currency)} · Driver #{ord.driverId ?? 'None'}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={reassignDriverId[ord.id] ?? ''}
                      onChange={(e) => setReassignDriverId({ ...reassignDriverId, [ord.id]: e.target.value })}
                      className="px-3 py-1.5 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg"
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
        {tab === 'merchants' && dashboard && (() => {
          const summary = summarizeMerchantQueue(dashboard.merchants);
          const visibleMerchants = filterMerchantsByTab(dashboard.merchants, merchantFilter);
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-xl font-bold">{t('اعتماد المتاجر والمطاعم والشركاء', 'Merchants & Restaurant Verifications')}</h1>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {(
                    [
                      { id: 'PENDING', ar: `طلبات الاعتماد (${summary.pending})`, en: `Pending (${summary.pending})` },
                      { id: 'APPROVED', ar: `معتمدة (${summary.approved})`, en: `Approved (${summary.approved})` },
                      { id: 'REJECTED', ar: `مرفوضة (${summary.rejected})`, en: `Rejected (${summary.rejected})` },
                      { id: 'ALL', ar: `الكل (${summary.total})`, en: `All (${summary.total})` },
                    ] as Array<{ id: MerchantFilterTab; ar: string; en: string }>
                  ).map((ft) => (
                    <button
                      key={ft.id}
                      type="button"
                      onClick={() => setMerchantFilter(ft.id)}
                      className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer transition-colors ${
                        merchantFilter === ft.id
                          ? 'bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] border-[#101216] dark:border-[#D4AF37]'
                          : 'bg-white dark:bg-[#171B21] text-stone-700 dark:text-stone-300 border-stone-200 dark:border-[#2A313C]'
                      }`}
                    >
                      {isAr ? ft.ar : ft.en}
                    </button>
                  ))}
                </div>
              </div>

              {visibleMerchants.length === 0 ? (
                <div className="p-6 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] text-xs text-stone-500 dark:text-stone-400">
                  {merchantFilter === 'PENDING'
                    ? t('لا توجد طلبات اعتماد متاجر أو مطاعم معلقة حالياً.', 'No pending restaurant/merchant approvals right now.')
                    : t('لا توجد متاجر مطابقة لهذا التصنيف.', 'No merchants match this filter.')}
                </div>
              ) : (
                visibleMerchants.map((m) => {
                  const docsCount = m.documents?.length ?? 0;
                  const firstStore = m.stores?.[0];
                  const isBusy = busyVerifyId === `merchant-${m.id}`;
                  return (
                    <div
                      key={m.id}
                      data-testid={`merchant-card-${m.id}`}
                      className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-sm"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-base">{isAr ? m.nameAr : m.nameEn}</span>
                          <span className="text-xs font-mono text-stone-400">#{m.id}</span>
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                              m.verificationStatus === 'APPROVED'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                : m.verificationStatus === 'REJECTED'
                                  ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                            }`}
                          >
                            {m.verificationStatus}
                          </span>
                        </div>
                        <div className="text-xs text-stone-500 dark:text-stone-400 flex flex-wrap gap-x-3 gap-y-1">
                          <span>
                            {t('السجل التجاري (CR):', 'CR:')} <strong className="font-mono text-stone-800 dark:text-stone-200">{m.crNumber || t('غير مدخل', 'N/A')}</strong>
                          </span>
                          {m.ownerName && <span>{t('المالك:', 'Owner:')} {m.ownerName}</span>}
                          {m.ownerPhone && <span dir="ltr">{m.ownerPhone}</span>}
                          {firstStore && (
                            <span>
                              {firstStore.city} — {firstStore.addressText}
                            </span>
                          )}
                          <span>{t('العمولة:', 'Fee:')} {(m.commissionRateBps / 100).toFixed(1)}%</span>
                          <span>{t('المستندات المرفقة:', 'Docs:')} <strong>{docsCount}</strong></span>
                          <span
                            className={`px-2 py-0.5 rounded font-bold ${
                              (m.productsCount ?? 0) === 0
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                            }`}
                          >
                            {(m.productsCount ?? 0) === 0
                              ? t('قائمة فارغة (0 وجبات)', 'Empty menu (0 items)')
                              : t(`${m.productsCount} وجبات/منتجات`, `${m.productsCount} items`)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
                        <button
                          type="button"
                          onClick={() => setCrModalMerchant(m)}
                          className="px-3 py-1.5 rounded-lg border border-[#D4AF37]/70 bg-[#F4E7B2]/35 dark:bg-[#D4AF37]/15 text-[#101216] dark:text-[#E6C65A] font-bold cursor-pointer hover:opacity-90"
                        >
                          {t('عرض السجل التجاري', 'View CR')}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const data = await apiRequest<NonNullable<typeof ownershipAudit>>(`/api/admin/merchants/${m.id}/ownership-audit`);
                              setOwnershipAudit(data);
                              setRelinkEmail(data.owner?.email || '');
                              setRelinkReason('');
                            } catch (err) {
                              pushToast('error', (err as Error).message);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg border border-sky-300 dark:border-sky-800 text-sky-800 dark:text-sky-300 font-semibold cursor-pointer hover:bg-sky-50 dark:hover:bg-sky-950/40"
                        >
                          {t('فحص الملكية', 'Audit Owner')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (m.documents && m.documents.length === 1) {
                              setPreviewDoc(m.documents[0]);
                            } else {
                              setCrModalMerchant(m);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg border border-stone-300 dark:border-[#2A313C] font-semibold cursor-pointer hover:bg-stone-50 dark:hover:bg-white/5"
                        >
                          {t(`فتح المستندات (${docsCount})`, `Documents (${docsCount})`)}
                        </button>
                        {m.verificationStatus !== 'APPROVED' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleVerifyMerchant(m.id, 'APPROVED', (merchantNoteMap[m.id] || '').trim())}
                            className="px-3.5 py-1.5 rounded-lg bg-emerald-700 text-white font-bold cursor-pointer hover:bg-emerald-800 disabled:opacity-50"
                          >
                            {isBusy ? t('جاري التفعيل...', 'Approving...') : t('اعتماد وتفعيل فوري', 'Approve & Activate')}
                          </button>
                        )}
                        {m.verificationStatus !== 'REJECTED' && (
                          <>
                            <input
                              type="text"
                              value={merchantNoteMap[m.id] ?? ''}
                              onChange={(e) => setMerchantNoteMap((prev) => ({ ...prev, [m.id]: e.target.value }))}
                              placeholder={t('سبب الرفض (اختياري)', 'Rejection note (optional)')}
                              aria-label={t('سبب الرفض الاختياري', 'Optional rejection reason')}
                              className="w-36 sm:w-44 px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-xs"
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleVerifyMerchant(m.id, 'REJECTED', (merchantNoteMap[m.id] || '').trim())}
                              className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 dark:text-red-400 font-semibold cursor-pointer hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-50"
                            >
                              {t('رفض', 'Reject')}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          );
        })()}

        {/* DRIVERS */}
        {tab === 'drivers' && dashboard && (() => {
          const allDrivers = sortDriversForReview(dashboard.drivers ?? []);
          const filteredDrivers = driverFilter === 'ALL'
            ? allDrivers
            : allDrivers.filter((d) => String(d.verificationStatus || 'PENDING').toUpperCase() === driverFilter);
          const countStatus = (st: string) =>
            allDrivers.filter((d) => String(d.verificationStatus || 'PENDING').toUpperCase() === st).length;
          return (
          <div className="space-y-4" data-testid="admin-drivers-panel">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-xl font-bold">
                {t(`اعتماد المندوبين وحالة GPS الفعلية (${allDrivers.length})`, `Drivers Fleet & Real GPS Status (${allDrivers.length})`)}
              </h1>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {(
                  [
                    { id: 'ALL', ar: `الكل (${allDrivers.length})`, en: `All (${allDrivers.length})` },
                    { id: 'PENDING', ar: `بانتظار الاعتماد (${countStatus('PENDING')})`, en: `Pending (${countStatus('PENDING')})` },
                    { id: 'APPROVED', ar: `معتمدون (${countStatus('APPROVED')})`, en: `Approved (${countStatus('APPROVED')})` },
                    { id: 'NEEDS_MORE_INFO', ar: `استكمال (${countStatus('NEEDS_MORE_INFO')})`, en: `Needs Info (${countStatus('NEEDS_MORE_INFO')})` },
                    { id: 'SUSPENDED', ar: `معلّق (${countStatus('SUSPENDED')})`, en: `Suspended (${countStatus('SUSPENDED')})` },
                    { id: 'REJECTED', ar: `مرفوض (${countStatus('REJECTED')})`, en: `Rejected (${countStatus('REJECTED')})` },
                  ] as const
                ).map((ft) => (
                  <button
                    key={ft.id}
                    type="button"
                    data-testid={`driver-filter-${ft.id}`}
                    onClick={() => setDriverFilter(ft.id)}
                    className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer transition-colors ${
                      driverFilter === ft.id
                        ? 'bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] border-[#101216] dark:border-[#D4AF37]'
                        : 'bg-white dark:bg-[#171B21] text-stone-700 dark:text-stone-300 border-stone-200 dark:border-[#2A313C]'
                    }`}
                  >
                    {isAr ? ft.ar : ft.en}
                  </button>
                ))}
              </div>
            </div>
            {filteredDrivers.length === 0 ? (
              <div className="p-6 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] text-xs text-stone-600 dark:text-stone-300 space-y-1">
                <div className="font-bold text-sm text-[#141519] dark:text-[#F8FAFC]">
                  {allDrivers.length === 0
                    ? t('لا يوجد مندوبون حقيقيون مسجلون حالياً', 'No real drivers registered yet')
                    : t('لا يوجد مندوبون ضمن هذا التصنيف حالياً', 'No drivers match this filter')}
                </div>
                <div>{t('عند تسجيل أي مندوب جديد من تطبيق المندوبين سيظهر هنا باسمه الكامل وبياناته ووثائقه للمراجعة والاعتماد الفوري.', 'When a real driver registers from the driver app, they will appear here with full details and documents for approval.')}</div>
              </div>
            ) : (
              filteredDrivers.map((d) => {
                const drvDocs = d.documents ?? kycDocs.filter((doc) => doc.entityType === 'DRIVER' && Number(doc.entityId) === d.id);
                const statusBadgeCls =
                  d.verificationStatus === 'APPROVED'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                    : d.verificationStatus === 'REJECTED' || d.verificationStatus === 'SUSPENDED'
                      ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300';
                const statusLabel =
                  d.verificationStatus === 'APPROVED'
                    ? t('معتمد', 'Approved')
                    : d.verificationStatus === 'REJECTED'
                      ? t('مرفوض', 'Rejected')
                      : d.verificationStatus === 'SUSPENDED'
                        ? t('معلّق', 'Suspended')
                        : d.verificationStatus === 'NEEDS_MORE_INFO'
                          ? t('مطلوب استكمال', 'Needs Info')
                          : t('بانتظار الاعتماد', 'Pending');
                const drvBusy = busyVerifyId === `driver-${d.id}`;
                return (
                  <div key={d.id} data-testid={`driver-card-${d.id}`} className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3 text-sm">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold">{d.fullName}</span>
                          <span className="text-[11px] font-mono text-stone-500">#{d.id}</span>
                          <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${statusBadgeCls}`}>{statusLabel}</span>
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                              drvDocs.length > 0
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200'
                            }`}
                          >
                            {drvDocs.length > 0
                              ? t(`الوثائق المرفوعة: ${drvDocs.length}`, `Docs: ${drvDocs.length}`)
                              : t('لم يرفع وثائق بعد (0)', 'No docs yet (0)')}
                          </span>
                          {d.wsConnected ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                              {t('متصل لحظياً WS', 'Live WS')}
                            </span>
                          ) : d.isOnline ? (
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[11px] font-semibold">
                              {t('نشط (بدون اتصال WS)', 'Online (No WS)')}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 text-[11px] font-semibold">
                              {t('غير متصل', 'Offline')}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-stone-600 dark:text-stone-300">
                          <span dir="ltr" className="font-mono">{d.email}</span>
                          {d.phone ? <> · <span dir="ltr" className="font-mono">{d.phone}</span></> : ''}
                          {' · '}{d.vehicleType}{d.plateNumber ? ` (${d.plateNumber})` : ''}
                          {d.nationalId ? ` · ${t('الهوية:', 'ID:')} ${d.nationalId}` : ''}
                        </div>
                        <div className="text-[11px] text-stone-500 flex flex-wrap items-center gap-2">
                          <span>{t('المنطقة:', 'Zone:')} {d.zoneCity || d.zoneNameAr || t('غير محددة', 'Unassigned')}</span>
                          <span>·</span>
                          <span>
                            {t('التسجيل:', 'Registered:')}{' '}
                            {d.userCreatedAt ? new Date(d.userCreatedAt).toLocaleDateString(isAr ? 'ar-YE' : 'en-US') : '-'}
                          </span>
                          <span>·</span>
                          <span className={d.userIsActive === false ? 'text-red-600 font-bold' : 'text-emerald-700 dark:text-emerald-400 font-semibold'}>
                            {d.userIsActive === false ? t('الحساب موقوف', 'Account Suspended') : t('الحساب نشط', 'Account Active')}
                          </span>
                        </div>
                        <div className="text-xs font-mono text-stone-500">
                          {d.currentLat !== null && d.currentLng !== null
                            ? `GPS: ${d.currentLat.toFixed(5)}, ${d.currentLng.toFixed(5)}`
                            : t('لا توجد إحداثيات GPS فعلية مرسلة بعد', 'No real GPS ping recorded yet')}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <button
                          type="button"
                          data-testid={`driver-docs-btn-${d.id}`}
                          onClick={() => setSelectedDriver({ ...d, documents: drvDocs })}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4AF37] bg-[#F4E7B2]/40 dark:bg-[#D4AF37]/15 text-[#101216] dark:text-[#E6C65A] font-bold cursor-pointer hover:opacity-90"
                        >
                          <FileCheck2 className="w-3.5 h-3.5" />
                          <span>{t('عرض الوثائق والملف', 'View Docs & Profile')}</span>
                        </button>
                        <input
                          type="text"
                          value={driverNoteMap[d.id] ?? ''}
                          onChange={(e) => setDriverNoteMap((prev) => ({ ...prev, [d.id]: e.target.value }))}
                          placeholder={t('سبب الرفض / ملاحظة للمندوب (اختياري)', 'Reason / note for driver (optional)')}
                          className="w-full sm:w-48 px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-xs"
                        />
                        <button
                          type="button"
                          disabled={drvBusy}
                          onClick={() => void handleVerifyDriver(d.id, 'APPROVED', (driverNoteMap[d.id] ?? '').trim())}
                          className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer active:scale-95 transition-transform disabled:opacity-50"
                        >
                          {t('اعتماد المندوب', 'Approve')}
                        </button>
                        <button
                          type="button"
                          disabled={drvBusy}
                          onClick={() => void handleVerifyDriver(d.id, 'NEEDS_MORE_INFO', (driverNoteMap[d.id] ?? '').trim())}
                          className="px-3 py-1.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer active:scale-95 transition-transform disabled:opacity-50"
                        >
                          {t('استكمال وثائق', 'Request Info')}
                        </button>
                        <button
                          type="button"
                          disabled={drvBusy}
                          onClick={() => void handleVerifyDriver(d.id, 'SUSPENDED', (driverNoteMap[d.id] ?? '').trim())}
                          className="px-3 py-1.5 rounded-lg bg-stone-600 text-white font-semibold cursor-pointer active:scale-95 transition-transform disabled:opacity-50"
                        >
                          {t('تعليق', 'Suspend')}
                        </button>
                        <button
                          type="button"
                          disabled={drvBusy}
                          onClick={() => void handleVerifyDriver(d.id, 'REJECTED', (driverNoteMap[d.id] ?? '').trim())}
                          className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 dark:text-red-400 font-semibold cursor-pointer active:scale-95 transition-transform disabled:opacity-50"
                        >
                          {t('رفض', 'Reject')}
                        </button>
                      </div>
                    </div>
                    {drvDocs.length > 0 && (
                      <div className="pt-2 border-t border-stone-100 dark:border-[#2A313C] flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-stone-500 font-semibold">{t('وثائق المندوب المرفوعة:', 'Uploaded KYC docs:')}</span>
                        {drvDocs.map((doc) => (
                          <button
                            key={doc.id}
                            type="button"
                            onClick={() => setPreviewDoc(doc)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-stone-200 dark:border-[#2A313C] bg-stone-50 dark:bg-[#101216] hover:border-[#D4AF37] cursor-pointer"
                          >
                            <FileCheck2 className="w-3.5 h-3.5 text-[#C59B27]" />
                            <span className="font-mono">{doc.docType}</span>
                            <span className={doc.status === 'APPROVED' ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                              ({doc.status})
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
          );
        })()}

        {/* CUSTOMERS & WALLET ADJUSTMENTS */}
        {tab === 'customers' && (() => {
          const onlineCount = customersList.filter((c) => Boolean(c.wsConnected)).length;
          const activeCount = customersList.filter((c) => c.isActive !== false).length;
          const suspendedCount = customersList.filter((c) => c.isActive === false).length;
          const visibleCustomers = customersList.filter((c) => {
            if (customerFilter === 'ONLINE') return Boolean(c.wsConnected);
            if (customerFilter === 'ACTIVE') return c.isActive !== false;
            if (customerFilter === 'SUSPENDED') return c.isActive === false;
            return true;
          });
          return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6" data-testid="admin-customers-panel">
            <div className="lg:col-span-8 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-xl font-bold">{t('دليل العملاء ونقاط الولاء والتحكم الفوري', 'Customers Directory & Live Controls')}</h1>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {(
                    [
                      { id: 'ALL', ar: `الكل (${customersList.length})`, en: `All (${customersList.length})` },
                      { id: 'ONLINE', ar: `متصلون الآن (${onlineCount})`, en: `Online (${onlineCount})` },
                      { id: 'ACTIVE', ar: `نشطون (${activeCount})`, en: `Active (${activeCount})` },
                      { id: 'SUSPENDED', ar: `موقوفون (${suspendedCount})`, en: `Suspended (${suspendedCount})` },
                    ] as const
                  ).map((ft) => (
                    <button
                      key={ft.id}
                      type="button"
                      onClick={() => setCustomerFilter(ft.id)}
                      className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer transition-colors ${
                        customerFilter === ft.id
                          ? 'bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] border-[#101216] dark:border-[#D4AF37]'
                          : 'bg-white dark:bg-[#171B21] text-stone-700 dark:text-stone-300 border-stone-200 dark:border-[#2A313C]'
                      }`}
                    >
                      {isAr ? ft.ar : ft.en}
                    </button>
                  ))}
                </div>
              </div>
              {visibleCustomers.length === 0 ? (
                <div className="p-6 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] text-xs text-stone-500">
                  {t('لا يوجد عملاء مطابقون لهذا التصنيف حالياً.', 'No customers match this filter right now.')}
                </div>
              ) : (
                visibleCustomers.map((c) => {
                  const isActive = c.isActive !== false;
                  return (
                    <div
                      key={c.id}
                      data-testid={`customer-card-${c.userId}`}
                      className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] flex flex-col sm:flex-row sm:items-center justify-between text-xs gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-[#141519] dark:text-[#F8FAFC]">{c.fullName || c.email}</span>
                          {c.wsConnected ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 text-[11px] font-bold">
                              {t('متصل الآن', 'Online')}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 text-[11px] font-semibold">
                              {t('غير متصل', 'Offline')}
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                              isActive
                                ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300'
                                : 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
                            }`}
                          >
                            {isActive ? t('نشط', 'Active') : t('موقوف', 'Suspended')}
                          </span>
                        </div>
                        <div className="text-stone-500 dark:text-stone-400 mt-1">
                          {c.email}
                          {c.phone ? ` · ${c.phone}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-end tabular-nums">
                          <div>{t('الطلبات:', 'Orders:')} {c.ordersCount}</div>
                          <div>{t('الإنفاق:', 'Spent:')} {formatMoney(c.totalSpent, lang, currency)}</div>
                          <div className="text-[#A67812] dark:text-[#E6C65A]">{t('النقاط:', 'Points:')} {c.loyaltyPoints}</div>
                        </div>
                        <button
                          type="button"
                          data-testid={`customer-toggle-${c.userId}`}
                          onClick={() => void handleToggleUserActive(c.userId, !isActive, c.fullName || c.email)}
                          className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer active:scale-95 transition-transform ${
                            isActive
                              ? 'bg-red-600 text-white hover:bg-red-700'
                              : 'bg-emerald-700 text-white hover:bg-emerald-800'
                          }`}
                        >
                          {isActive ? t('إيقاف مؤقت', 'Suspend') : t('تفعيل', 'Activate')}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  setErrorMsg('');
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
                } catch (err) {
                  setErrorMsg((err as Error).message);
                }
              }}
              className="lg:col-span-4 p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3 h-fit"
            >
              <h2 className="text-sm font-bold">{t('شحن / تعديل محفظة مستخدم', 'Credit / Debit User Wallet')}</h2>
              <select
                required
                value={walletAdj.userId}
                onChange={(e) => setWalletAdj({ ...walletAdj, userId: e.target.value })}
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs"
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
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs font-mono"
              />
              <input
                value={walletAdj.note}
                onChange={(e) => setWalletAdj({ ...walletAdj, note: e.target.value })}
                placeholder={t('السبب / رقم الحوالة', 'Reason / Reference')}
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs"
              />
              <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold cursor-pointer">
                {t('تنفيذ العملية', 'Apply Adjustment')}
              </button>
            </form>
          </div>
          );
        })()}

        {/* KYC DOCUMENTS REVIEW */}
        {tab === 'documents' && (() => {
          const pendingDocs = filterDocumentsByTab(kycDocs, 'PENDING');
          const reviewedDocs = filterDocumentsByTab(kycDocs, 'REVIEWED');
          const visibleDocs = filterDocumentsByTab(kycDocs, docFilter);
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-xl font-bold">{t('مراجعة واعتماد مستندات التجار والمندوبين (KYC)', 'Merchant & Driver KYC Documents Queue')}</h1>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {(
                    [
                      { id: 'PENDING', ar: `معلقة (${pendingDocs.length})`, en: `Pending (${pendingDocs.length})` },
                      { id: 'REVIEWED', ar: `مكتملة المراجعة (${reviewedDocs.length})`, en: `Reviewed (${reviewedDocs.length})` },
                      { id: 'ALL', ar: `الكل (${kycDocs.length})`, en: `All (${kycDocs.length})` },
                    ] as Array<{ id: DocumentFilterTab; ar: string; en: string }>
                  ).map((ft) => (
                    <button
                      key={ft.id}
                      type="button"
                      onClick={() => setDocFilter(ft.id)}
                      className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer transition-colors ${
                        docFilter === ft.id
                          ? 'bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] border-[#101216] dark:border-[#D4AF37]'
                          : 'bg-white dark:bg-[#171B21] text-stone-700 dark:text-stone-300 border-stone-200 dark:border-[#2A313C]'
                      }`}
                    >
                      {isAr ? ft.ar : ft.en}
                    </button>
                  ))}
                </div>
              </div>

              {visibleDocs.length === 0 ? (
                <div className="p-6 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] text-xs text-stone-500">
                  {docFilter === 'PENDING'
                    ? t('لا توجد مستندات معلقة بانتظار المراجعة حالياً.', 'No pending KYC documents awaiting review.')
                    : t('لا توجد مستندات في هذا التصنيف.', 'No documents in this filter.')}
                </div>
              ) : (
                visibleDocs.map((d) => {
                  const isBusy = busyVerifyId === `doc-${d.id}`;
                  const entityLabel = isAr ? d.entityNameAr || `${d.entityType} #${d.entityId}` : d.entityNameEn || `${d.entityType} #${d.entityId}`;
                  return (
                    <div
                      key={d.id}
                      data-testid={`kyc-doc-card-${d.id}`}
                      className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="font-bold text-sm flex flex-wrap items-center gap-2">
                            <span>{entityLabel}</span>
                            <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800 font-mono text-[11px]">{d.docType}</span>
                            <span
                              className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                                d.status === 'APPROVED'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                  : d.status === 'REJECTED'
                                    ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
                                    : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                              }`}
                            >
                              {d.status}
                            </span>
                          </div>
                          <div className="text-stone-500 dark:text-stone-400 flex flex-wrap gap-x-3 gap-y-1">
                            <span>#{d.id}</span>
                            {d.crNumber && <span className="font-mono">{t('السجل / الهوية:', 'CR/ID:')} {d.crNumber}</span>}
                            <span>{d.ownerName} ({d.ownerEmail})</span>
                            {d.reviewNote && <span className="text-amber-700 dark:text-amber-300">{t('ملاحظة:', 'Note:')} {d.reviewNote}</span>}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setPreviewDoc(d)}
                          className="px-3.5 py-1.5 rounded-lg bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold cursor-pointer hover:opacity-90"
                        >
                          {t('فتح المستند', 'Open Document')}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          value={docNoteMap[d.id] ?? ''}
                          onChange={(e) => setDocNoteMap({ ...docNoteMap, [d.id]: e.target.value })}
                          placeholder={t('ملاحظة المراجع (اختياري / سبب القرار)', 'Reviewer note (optional)')}
                          className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216]"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReviewDocument(d.id, 'APPROVED')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-bold cursor-pointer hover:bg-emerald-800 disabled:opacity-50"
                        >
                          {t('اعتماد وتفعيل', 'Approve & Activate')}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReviewDocument(d.id, 'NEEDS_INFO')}
                          className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold cursor-pointer hover:bg-amber-700 disabled:opacity-50"
                        >
                          {t('استكمال', 'Needs Info')}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReviewDocument(d.id, 'REJECTED')}
                          className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 dark:text-red-400 font-semibold cursor-pointer hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-50"
                        >
                          {t('رفض', 'Reject')}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          );
        })()}

        {/* ZONES */}
        {tab === 'zones' && dashboard && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  setErrorMsg('');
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
                  setSuccessMsg(t('تم إنشاء المنطقة بنجاح', 'Zone created'));
                  await loadAdminData();
                } catch (err) {
                  setErrorMsg((err as Error).message);
                }
              }}
              className="lg:col-span-5 p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3 h-fit"
            >
              <h2 className="text-base font-bold">{t('إضافة مدينة / منطقة توصيل', 'Add City / Delivery Zone')}</h2>
              <input
                required
                value={newZone.nameAr}
                onChange={(e) => setNewZone({ ...newZone, nameAr: e.target.value })}
                placeholder={t('اسم المنطقة (عربي)', 'Zone Name (AR)')}
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
              />
              <input
                value={newZone.nameEn}
                onChange={(e) => setNewZone({ ...newZone, nameEn: e.target.value })}
                placeholder={t('اسم المنطقة (إنجليزي)', 'Zone Name (EN)')}
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
              />
              <input
                required
                value={newZone.city}
                onChange={(e) => setNewZone({ ...newZone, city: e.target.value })}
                placeholder={t('المدينة', 'City')}
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  value={newZone.centerLat}
                  onChange={(e) => setNewZone({ ...newZone, centerLat: e.target.value })}
                  placeholder="Lat"
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs font-mono"
                />
                <input
                  required
                  value={newZone.centerLng}
                  onChange={(e) => setNewZone({ ...newZone, centerLng: e.target.value })}
                  placeholder="Lng"
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  value={newZone.baseFee}
                  onChange={(e) => setNewZone({ ...newZone, baseFee: e.target.value })}
                  placeholder={t(`الرسوم الأساسية (${currency})`, `Base Fee (${currency})`)}
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs font-mono"
                />
                <input
                  type="number"
                  value={newZone.perKmFee}
                  onChange={(e) => setNewZone({ ...newZone, perKmFee: e.target.value })}
                  placeholder={t(`لكل كم (${currency})`, `Per KM (${currency})`)}
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs font-mono"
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
              <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold text-xs cursor-pointer">
                {t('حفظ المنطقة', 'Create Zone')}
              </button>
            </form>

            <div className="lg:col-span-7 space-y-3">
              {dashboard.zones.map((z) => (
                <div key={z.id} className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] flex items-center justify-between text-sm">
                  <div>
                    <div className="font-bold">{isAr ? z.nameAr : z.nameEn}</div>
                    <div className="text-xs text-stone-500 dark:text-stone-400 font-mono">
                      {z.city} · {z.radiusKm} km · Base {formatMoney(z.baseFee, lang, z.currencyCode || currency)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          setErrorMsg('');
                          await apiRequest(`/api/admin/zones/${z.id}`, {
                            method: 'PATCH',
                            body: { isActive: !z.isActive },
                          });
                          await loadAdminData();
                        } catch (err) {
                          setErrorMsg((err as Error).message);
                        }
                      }}
                      className="px-2.5 py-1 rounded border border-stone-300 dark:border-[#2A313C] cursor-pointer"
                    >
                      {z.isActive ? t('تعطيل', 'Disable') : t('تفعيل', 'Enable')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          setErrorMsg('');
                          await apiRequest(`/api/admin/zones/${z.id}`, { method: 'DELETE' });
                          await loadAdminData();
                        } catch (err) {
                          setErrorMsg((err as Error).message);
                        }
                      }}
                      className="px-2.5 py-1 rounded border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 cursor-pointer"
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
              <button
                type="button"
                onClick={async () => {
                  try {
                    await downloadAuthenticatedCsv('/api/admin/reports/export', 'wesal-admin-finance-report.csv');
                  } catch (err) {
                    pushToast('error', (err as Error).message);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold cursor-pointer"
              >
                {t('تصدير CSV', 'Export CSV')}
              </button>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    setErrorMsg('');
                    await apiRequest('/api/admin/finance/settlements', { method: 'POST', body: settlementForm });
                    setSettlementForm({ entityType: 'MERCHANT', entityId: '', totalGross: '', totalCommission: '' });
                    setSuccessMsg(t('تم تسجيل التسوية المالية', 'Settlement recorded'));
                    await loadAdminData();
                  } catch (err) {
                    setErrorMsg((err as Error).message);
                  }
                }}
                className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3"
              >
                <h2 className="text-base font-bold">{t('إنشاء تسوية مالية (تاجر أو مندوب)', 'Record Merchant / Driver Settlement')}</h2>
                <select
                  value={settlementForm.entityType}
                  onChange={(e) => setSettlementForm({ ...settlementForm, entityType: e.target.value, entityId: '' })}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
                >
                  <option value="MERCHANT">{t('تسوية لتاجر', 'Merchant Settlement')}</option>
                  <option value="DRIVER">{t('تسوية لمندوب', 'Driver Settlement')}</option>
                </select>
                <select
                  required
                  value={settlementForm.entityId}
                  onChange={(e) => setSettlementForm({ ...settlementForm, entityId: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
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
                    className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm font-mono"
                  />
                  <input
                    required
                    type="number"
                    value={settlementForm.totalCommission}
                    onChange={(e) => setSettlementForm({ ...settlementForm, totalCommission: e.target.value })}
                    placeholder={t(`العمولة (${currency})`, `Commission (${currency})`)}
                    className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm font-mono"
                  />
                </div>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold cursor-pointer">
                  {t('اعتماد الصرف', 'Issue Settlement')}
                </button>
              </form>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    setErrorMsg('');
                    await apiRequest('/api/admin/finance/refunds', { method: 'POST', body: refundForm });
                    setRefundForm({ orderId: '', amount: '', reason: '' });
                    setSuccessMsg(t('تمت معالجة الاسترداد', 'Refund processed'));
                    await loadAdminData();
                  } catch (err) {
                    setErrorMsg((err as Error).message);
                  }
                }}
                className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3"
              >
                <h2 className="text-base font-bold">{t('استرداد مالي لطلب', 'Issue Order Refund')}</h2>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    type="number"
                    value={refundForm.orderId}
                    onChange={(e) => setRefundForm({ ...refundForm, orderId: e.target.value })}
                    placeholder="Order ID"
                    className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm font-mono"
                  />
                  <input
                    required
                    type="number"
                    value={refundForm.amount}
                    onChange={(e) => setRefundForm({ ...refundForm, amount: e.target.value })}
                    placeholder={t(`المبلغ (${currency})`, `Amount (${currency})`)}
                    className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm font-mono"
                  />
                </div>
                <input
                  required
                  value={refundForm.reason}
                  onChange={(e) => setRefundForm({ ...refundForm, reason: e.target.value })}
                  placeholder={t('سبب الاسترداد', 'Reason')}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
                />
                <button type="submit" className="px-4 py-2 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 text-xs font-bold cursor-pointer">
                  {t('تنفيذ الاسترداد', 'Process Refund')}
                </button>
              </form>
            </div>

            <div className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-2 text-xs">
              <h3 className="text-sm font-bold">{t('سجل التسويات وطلبات السحب', 'Settlements & Payout Requests')}</h3>
              {finance.settlements.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 border-b border-stone-100 dark:border-[#2A313C]">
                  <div className="flex items-center gap-2">
                    <span className="font-bold">#{s.id} · {s.entityType} #{s.entityId}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        s.status === 'PAID'
                          ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                          : s.status === 'REJECTED'
                            ? 'bg-red-100 dark:bg-red-950/50 text-red-800 dark:text-red-300'
                            : 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold">{formatMoney(s.netPayout, lang, currency)}</span>
                    {s.status === 'PENDING' && (
                      <>
                        <button
                          type="button"
                          disabled={settlementActionId === s.id}
                          onClick={async () => {
                            setSettlementActionId(s.id);
                            try {
                              await apiRequest(`/api/admin/finance/settlements/${s.id}`, {
                                method: 'PATCH',
                                body: { status: 'PAID' },
                              });
                              pushToast('success', t(`تم اعتماد وصرف التسوية #${s.id}`, `Settlement #${s.id} marked PAID`));
                              await loadAdminData(false);
                            } catch (err) {
                              pushToast('error', (err as Error).message);
                            } finally {
                              setSettlementActionId(null);
                            }
                          }}
                          className="px-2.5 py-1 rounded bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                        >
                          {t('اعتماد وصرف', 'Approve & Pay')}
                        </button>
                        <button
                          type="button"
                          disabled={settlementActionId === s.id}
                          onClick={async () => {
                            setSettlementActionId(s.id);
                            try {
                              await apiRequest(`/api/admin/finance/settlements/${s.id}`, {
                                method: 'PATCH',
                                body: { status: 'REJECTED' },
                              });
                              pushToast('info', t(`تم رفض طلب التسوية #${s.id}`, `Settlement #${s.id} rejected`));
                              await loadAdminData(false);
                            } catch (err) {
                              pushToast('error', (err as Error).message);
                            } finally {
                              setSettlementActionId(null);
                            }
                          }}
                          className="px-2.5 py-1 rounded border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 font-bold cursor-pointer disabled:opacity-50"
                        >
                          {t('رفض', 'Reject')}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* COUPONS */}
        {tab === 'coupons' && (
          <div className="max-w-2xl p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-4">
            <h2 className="text-base font-bold">{t('كوبونات المنصة العامة', 'Platform-wide Coupons')}</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  setErrorMsg('');
                  await apiRequest('/api/admin/coupons', { method: 'POST', body: newCoupon });
                  setNewCoupon({ code: '', discountType: 'PERCENT', discountValue: '10', minOrderAmount: '2000' });
                  setSuccessMsg(t('تم إنشاء الكوبون بنجاح', 'Coupon created'));
                  await loadAdminData();
                } catch (err) {
                  setErrorMsg((err as Error).message);
                }
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                required
                value={newCoupon.code}
                onChange={(e) => setNewCoupon({ ...newCoupon, code: e.target.value })}
                placeholder="YEMEN20"
                className="flex-1 px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs font-mono uppercase"
              />
              <select
                value={newCoupon.discountType}
                onChange={(e) => setNewCoupon({ ...newCoupon, discountType: e.target.value })}
                className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs"
              >
                <option value="PERCENT">%</option>
                <option value="FIXED">{currency}</option>
              </select>
              <input
                required
                type="number"
                value={newCoupon.discountValue}
                onChange={(e) => setNewCoupon({ ...newCoupon, discountValue: e.target.value })}
                className="w-24 px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs font-mono"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-white dark:text-[#101216] text-xs font-bold cursor-pointer">
                {t('إضافة', 'Add')}
              </button>
            </form>
            <div className="space-y-2 text-xs">
              {adminCoupons.map((c) => (
                <div key={c.id} className="p-2.5 rounded bg-stone-50 dark:bg-[#101216] flex justify-between">
                  <span className="font-mono font-bold">{c.code}</span>
                  <span>
                    {c.discountValue} {c.discountType === 'PERCENT' ? '%' : currency} · Used {c.usedCount}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* REAL ADMIN-APPROVED COMPENSATION CLAIMS */}
        {tab === 'compensations' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-xl font-bold">{t('طلبات التعويض (ضمان الموعد)', 'Compensation Claims (On-Time Guarantee)')}</h1>
              <span className="text-xs text-stone-500">
                {t('لا يُصرَف أي تعويض للعميل إلا بعد مراجعة المسؤول واعتماده رسمياً', 'No payout is credited until reviewed and approved by an admin')}
              </span>
            </div>
            {compensationClaims.length === 0 ? (
              <div className="p-6 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] text-xs text-stone-600 dark:text-stone-400">
                {t('لا توجد طلبات تعويض حالياً.', 'No compensation claims submitted yet.')}
              </div>
            ) : (
              compensationClaims.map((cl) => (
                <div key={cl.id} className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="font-bold text-sm text-[#141519] dark:text-[#FAF9F7]">
                        #{cl.id} · {cl.orderNumber || `#${cl.orderId}`}
                      </div>
                      <div className="text-stone-500 dark:text-stone-400 mt-0.5">
                        {cl.customerName || cl.customerEmail} · {cl.customerEmail}
                        {cl.customerPhone ? ` · ${cl.customerPhone}` : ''}
                      </div>
                      <div className="text-stone-600 dark:text-stone-300 mt-1">
                        {t('مدة التأخر:', 'Late by:')} <strong>{cl.lateMinutes}</strong> {t('دقيقة', 'min')} ·{' '}
                        {t('المبلغ المطلوب:', 'Requested:')} <strong className="text-[#A67812] dark:text-[#D4AF37]">{formatMoney(cl.requestedAmount, lang, cl.currencyCode)}</strong>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded text-[11px] font-bold ${
                        cl.status === 'APPROVED'
                          ? 'bg-emerald-100 text-emerald-800'
                          : cl.status === 'REJECTED'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {cl.status === 'APPROVED'
                        ? t('معتمد ومصروف', 'Approved & Paid')
                        : cl.status === 'REJECTED'
                          ? t('مرفوض', 'Rejected')
                          : t('بانتظار القرار', 'Pending Review')}
                    </span>
                  </div>
                  {cl.reason && (
                    <div className="bg-stone-50 dark:bg-[#101216] p-3 rounded-lg text-stone-700 dark:text-stone-200 border border-stone-100 dark:border-[#2A313C]">
                      <strong>{t('سبب الطلب:', 'Reason:')}</strong> {cl.reason}
                    </div>
                  )}
                  {cl.adminNote && cl.status !== 'PENDING' && (
                    <div className="bg-emerald-50 dark:bg-emerald-950/30 p-3 rounded-lg text-emerald-900 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800">
                      <strong>{t('قرار الإدارة:', 'Admin Decision:')}</strong> {cl.adminNote}
                    </div>
                  )}
                  {cl.status === 'PENDING' && (
                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                      <input
                        value={compNotes[cl.id] ?? ''}
                        onChange={(e) => setCompNotes((prev) => ({ ...prev, [cl.id]: e.target.value }))}
                        placeholder={t('ملاحظة الإدارة للعميل (اختياري)...', 'Optional admin note for customer...')}
                        className="flex-1 px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg"
                      />
                      <button
                        type="button"
                        disabled={compSubmittingId === cl.id}
                        onClick={async () => {
                          setCompSubmittingId(cl.id);
                          try {
                            await apiRequest(`/api/admin/compensation-claims/${cl.id}`, {
                              method: 'PATCH',
                              body: { status: 'APPROVED', adminNote: compNotes[cl.id] ?? '' },
                            });
                            pushToast('success', t(`تم اعتماد وصرف تعويض الطلب ${cl.orderNumber}`, `Approved claim for ${cl.orderNumber}`));
                            await loadAdminData(false);
                          } catch (err) {
                            pushToast('error', (err as Error).message);
                          } finally {
                            setCompSubmittingId(null);
                          }
                        }}
                        className="px-4 py-2 rounded-lg bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                      >
                        {t('اعتماد وصرف للمحفظة', 'Approve & Credit')}
                      </button>
                      <button
                        type="button"
                        disabled={compSubmittingId === cl.id}
                        onClick={async () => {
                          setCompSubmittingId(cl.id);
                          try {
                            await apiRequest(`/api/admin/compensation-claims/${cl.id}`, {
                              method: 'PATCH',
                              body: { status: 'REJECTED', adminNote: compNotes[cl.id] ?? '' },
                            });
                            pushToast('info', t(`تم رفض طلب التعويض للطلب ${cl.orderNumber}`, `Rejected claim for ${cl.orderNumber}`));
                            await loadAdminData(false);
                          } catch (err) {
                            pushToast('error', (err as Error).message);
                          } finally {
                            setCompSubmittingId(null);
                          }
                        }}
                        className="px-4 py-2 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 font-bold cursor-pointer disabled:opacity-50"
                      >
                        {t('رفض', 'Reject')}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* DEDICATED SUPPORT TICKETS */}
        {tab === 'tickets' && (
          <div className="space-y-4">
            <h1 className="text-xl font-bold">{t('تذاكر الدعم الفني والشكاوى والردود', 'Dedicated Support Tickets & Replies')}</h1>
            {tickets.length === 0 ? (
              <div className="p-6 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] text-xs text-stone-500 dark:text-stone-400">
                {t('لا توجد تذاكر دعم مفتوحة حالياً.', 'No support tickets yet.')}
              </div>
            ) : (
              tickets.map((tk) => {
                const rawPhoto = (tk as SupportTicketDto & { photoUrl?: string | null }).photoUrl;
                const match = !rawPhoto
                  ? String(tk.message || '').match(/\[صورة مرفقة\]:\s*(\/api\/uploads\/[^\s]+|https?:\/\/[^\s]+)/)
                  : null;
                const candidatePhoto = rawPhoto || (match?.[1] && !match[1].includes('..') ? match[1] : null);
                const photoUrl =
                  candidatePhoto && (/^\/api\/uploads\/[^/\s]+$/.test(candidatePhoto) || /^https?:\/\//i.test(candidatePhoto))
                    ? appendUploadTokenUrl(candidatePhoto, getInMemoryToken())
                    : null;
                const cleanMessage = String(tk.message || '').replace(/\n?\[صورة مرفقة\]:\s*(\/api\/uploads\/[^\s]+|https?:\/\/[^\s]+)/g, '').trim();
                return (
                <div key={tk.id} className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3 text-xs">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm">#{tk.id} · {tk.subject}</div>
                      <div className="text-stone-500 dark:text-stone-400">
                        {tk.contactName} ({tk.contactEmail}) · {tk.priority} · <strong>{tk.status}</strong>
                      </div>
                    </div>
                  </div>
                  <p className="text-stone-700 dark:text-stone-200 bg-stone-50 dark:bg-[#101216] p-3 rounded-lg whitespace-pre-wrap">{cleanMessage || tk.message}</p>
                  {photoUrl && (
                    <div className="flex flex-wrap items-center gap-3 p-2.5 rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20">
                      <a href={photoUrl} target="_blank" rel="noreferrer" className="block shrink-0">
                        <img
                          src={photoUrl}
                          alt={tk.subject}
                          className="w-24 h-24 object-cover rounded-lg border border-stone-300 dark:border-stone-700"
                        />
                      </a>
                      <div className="space-y-1">
                        <div className="font-bold text-amber-900 dark:text-amber-300">{t('صورة ميدانية مرفقة مع البلاغ', 'Field Photo Attached')}</div>
                        <a
                          href={photoUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#101216] text-[#D4AF37] font-bold hover:opacity-90"
                        >
                          {t('فتح الصورة بالحجم الكامل', 'Open Full Photo')}
                        </a>
                      </div>
                    </div>
                  )}
                  {tk.adminReply && (
                    <div className="text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 p-3 rounded-lg border border-emerald-200 dark:border-emerald-800">
                      <strong>{t('الرد الإداري:', 'Admin Reply:')}</strong> {tk.adminReply}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <input
                      value={ticketReply[tk.id] ?? ''}
                      onChange={(e) => setTicketReply({ ...ticketReply, [tk.id]: e.target.value })}
                      placeholder={t('اكتب رد الإدارة للعميل أو التاجر...', 'Write official reply...')}
                      className="flex-1 px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (!ticketReply[tk.id]?.trim()) return;
                        try {
                          setErrorMsg('');
                          await apiRequest(`/api/admin/tickets/${tk.id}/reply`, {
                            method: 'POST',
                            body: { reply: ticketReply[tk.id], status: 'RESOLVED' },
                          });
                          setTicketReply((prev) => ({ ...prev, [tk.id]: '' }));
                          setSuccessMsg(t('تم إرسال الرد وإغلاق التذكرة', 'Reply sent'));
                          await loadAdminData();
                        } catch (err) {
                          setErrorMsg((err as Error).message);
                        }
                      }}
                      className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold cursor-pointer"
                    >
                      {t('إرسال الرد وحل التذكرة', 'Reply & Resolve')}
                    </button>
                  </div>
                </div>
                );
              })
            )}
          </div>
        )}

        {/* USERS & AUDIT LOGS */}
        {tab === 'users' && dashboard && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3">
              <h2 className="text-base font-bold">{t('الحسابات والصلاحيات', 'Accounts & RBAC')}</h2>
              {lastResetResult && (
                <div className="p-3 rounded-lg border border-[#D4AF37] bg-amber-50/70 dark:bg-amber-950/30 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-amber-950 dark:text-amber-200">
                      {t('كلمة المرور المؤقتة لحساب', 'Temporary Password for')} ({lastResetResult.email})
                    </div>
                    <code className="inline-block mt-1 px-2 py-0.5 rounded bg-white dark:bg-[#101216] border border-amber-300 dark:border-amber-700 font-mono font-bold text-sm">
                      {lastResetResult.tempPassword}
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLastResetResult(null)}
                    className="px-2.5 py-1 rounded border border-stone-300 dark:border-[#2A313C] text-[11px] cursor-pointer"
                  >
                    {t('إغلاق', 'Dismiss')}
                  </button>
                </div>
              )}
              <div className="space-y-2 text-xs">
                {adminUsers.map((u) => (
                  <div key={u.id} className="p-3 rounded-lg border border-stone-100 dark:border-[#2A313C] flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold flex flex-wrap items-center gap-1.5">
                        <span>{u.fullName}</span>
                        {u.wsConnected ? (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                            {t('متصل الآن', 'Online')}
                          </span>
                        ) : null}
                        {!u.isActive ? (
                          <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-bold">
                            {t('موقوف', 'Suspended')}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-stone-500 dark:text-stone-400 truncate">
                        {u.email} · {u.roleCode}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={resetPwBusyId === u.id || (u.roleCode === 'SUPER_ADMIN' && user?.roleCode !== 'SUPER_ADMIN')}
                        onClick={async () => {
                          setResetPwBusyId(u.id);
                          try {
                            const res = await apiRequest<{ temporaryPassword?: string }>(`/api/admin/users/${u.id}/reset-password`, {
                              method: 'POST',
                              body: {},
                            });
                            if (res.temporaryPassword) {
                              setLastResetResult({ userId: u.id, email: u.email, tempPassword: res.temporaryPassword });
                            }
                            pushToast('success', t(`تم تعيين كلمة مرور مؤقتة للحساب ${u.email}`, `Temporary password issued for ${u.email}`));
                            await loadAdminData(false);
                          } catch (err) {
                            pushToast('error', (err as Error).message);
                          } finally {
                            setResetPwBusyId(null);
                          }
                        }}
                        className="px-2.5 py-1 rounded border border-amber-400 dark:border-[#D4AF37]/60 text-amber-900 dark:text-[#D4AF37] font-bold cursor-pointer disabled:opacity-40"
                      >
                        {resetPwBusyId === u.id ? '...' : t('تعيين كلمة مرور', 'Reset Password')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleUserActive(u.id, !u.isActive, u.fullName || u.email)}
                        className={`shrink-0 px-3 py-1 rounded text-white font-bold cursor-pointer ${u.isActive ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-700 hover:bg-emerald-800'}`}
                      >
                        {u.isActive ? t('إيقاف مؤقت', 'Suspend') : t('تفعيل', 'Activate')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3">
              <h2 className="text-base font-bold">{t('سجل التدقيق الأمني والعمليات', 'Sensitive Audit Logs')}</h2>
              <div className="space-y-2 text-xs font-mono">
                {dashboard.auditLogs.map((log) => (
                  <div key={log.id} className="p-2.5 rounded bg-stone-50 dark:bg-[#101216] border border-stone-100 dark:border-[#2A313C]">
                    <div className="font-bold">{log.action}</div>
                    <div className="text-stone-500 dark:text-stone-400">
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
              className="p-6 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-4"
            >
              <h2 className="text-lg font-bold">{t('إعدادات السوق والعملة والتسعير (اليمن)', 'Regional, Currency & Pricing Defaults')}</h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span>{t('المدينة الافتراضية', 'Default City')}</span>
                  <input
                    value={settingsForm.defaultCity}
                    onChange={(e) => setSettingsForm({ ...settingsForm, defaultCity: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg"
                  />
                </label>
                <label className="space-y-1">
                  <span>{t('رمز العملة', 'Currency Code')}</span>
                  <input
                    value={settingsForm.currencyCode}
                    onChange={(e) => setSettingsForm({ ...settingsForm, currencyCode: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span>{t(`الرسوم الأساسية (${currency})`, `Base Fee (${currency})`)}</span>
                  <input
                    type="number"
                    value={settingsForm.baseDeliveryFee}
                    onChange={(e) => setSettingsForm({ ...settingsForm, baseDeliveryFee: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span>{t(`رسوم كل كم إضافي (${currency})`, `Extra Per KM (${currency})`)}</span>
                  <input
                    type="number"
                    value={settingsForm.extraPerKmFee}
                    onChange={(e) => setSettingsForm({ ...settingsForm, extraPerKmFee: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span>{t('العمولة الافتراضية (bps)', 'Commission (bps)')}</span>
                  <input
                    type="number"
                    value={settingsForm.defaultCommissionBps}
                    onChange={(e) => setSettingsForm({ ...settingsForm, defaultCommissionBps: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span>{t('مهلة قبول المندوب (ثانية)', 'Offer Timeout (sec)')}</span>
                  <input
                    type="number"
                    value={settingsForm.driverOfferTimeoutSec}
                    onChange={(e) => setSettingsForm({ ...settingsForm, driverOfferTimeoutSec: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg font-mono"
                  />
                </label>
              </div>
              <button type="submit" className="px-6 py-2.5 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold text-sm cursor-pointer">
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
              className="p-6 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3"
            >
              <h2 className="text-lg font-bold">{t('الملف الرسمي للشركة (/company)', 'Official Corporate Profile (/company)')}</h2>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <input
                  value={companyForm.brandNameAr}
                  onChange={(e) => setCompanyForm({ ...companyForm, brandNameAr: e.target.value })}
                  placeholder={t('اسم الشركة (عربي)', 'Brand Name (AR)')}
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg"
                />
                <input
                  value={companyForm.brandNameEn}
                  onChange={(e) => setCompanyForm({ ...companyForm, brandNameEn: e.target.value })}
                  placeholder={t('اسم الشركة (إنجليزي)', 'Brand Name (EN)')}
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg"
                />
                <input
                  value={companyForm.supportEmail}
                  onChange={(e) => setCompanyForm({ ...companyForm, supportEmail: e.target.value })}
                  placeholder={t('بريد التواصل الرسمي', 'Official Email')}
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg"
                />
                <input
                  value={companyForm.supportPhone}
                  onChange={(e) => setCompanyForm({ ...companyForm, supportPhone: e.target.value })}
                  placeholder={t('هاتف خدمة العملاء', 'Support Phone')}
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg"
                />
              </div>
              <input
                value={companyForm.hqAddressAr}
                onChange={(e) => setCompanyForm({ ...companyForm, hqAddressAr: e.target.value })}
                placeholder={t('عنوان المقر الرسمي (اختياري)', 'Official HQ Address')}
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs"
              />
              <textarea
                value={companyForm.aboutAr}
                onChange={(e) => setCompanyForm({ ...companyForm, aboutAr: e.target.value })}
                placeholder={t('نبذة عن الشركة', 'About Company (AR)')}
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs"
              />
              <button type="submit" className="px-6 py-2.5 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold text-sm cursor-pointer">
                {t('حفظ ملف الشركة', 'Save Corporate Profile')}
              </button>
            </form>
          </div>
        )}

        <CommercialRegistryModal
          merchant={crModalMerchant}
          isAr={isAr}
          busy={Boolean(crModalMerchant && busyVerifyId === `merchant-${crModalMerchant.id}`)}
          onClose={() => setCrModalMerchant(null)}
          onOpenDocument={(doc) => setPreviewDoc(doc)}
          onVerify={(merchantId, status, note) => handleVerifyMerchant(merchantId, status, note)}
        />
        <DriverVerificationModal
          driver={
            selectedDriver
              ? (dashboard?.drivers.find((item) => item.id === selectedDriver.id) ?? selectedDriver)
              : null
          }
          isAr={isAr}
          busy={Boolean(selectedDriver && busyVerifyId === `driver-${selectedDriver.id}`)}
          onClose={() => setSelectedDriver(null)}
          onOpenDocument={(doc) => setPreviewDoc(doc)}
          onVerify={(driverId, status, reason) => handleVerifyDriver(driverId, status, reason)}
        />
        <DocumentPreviewModal
          doc={previewDoc}
          isAr={isAr}
          busy={Boolean(previewDoc && busyVerifyId === `doc-${previewDoc.id}`)}
          onClose={() => setPreviewDoc(null)}
          onReview={(docId, status, note) => handleReviewDocument(docId, status, note)}
        />
        {ownershipAudit && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => setOwnershipAudit(null)}>
            <div
              className="w-full max-w-2xl bg-white dark:bg-[#171B21] rounded-2xl border border-stone-200 dark:border-[#2A313C] p-5 space-y-4 text-xs max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold">
                  {t(`فحص ملكية التاجر: ${ownershipAudit.merchant.nameAr} (#${ownershipAudit.merchant.id})`, `Merchant Ownership Audit: ${ownershipAudit.merchant.nameEn} (#${ownershipAudit.merchant.id})`)}
                </h3>
                <button type="button" onClick={() => setOwnershipAudit(null)} className="px-2.5 py-1 rounded border border-stone-300 dark:border-[#2A313C] cursor-pointer">
                  {t('إغلاق', 'Close')}
                </button>
              </div>
              <div className="grid sm:grid-cols-2 gap-3 p-3 rounded-xl bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C]">
                <div>
                  <div className="text-stone-500">{t('المالك المرتبط حالياً', 'Linked Owner')}</div>
                  <div className="font-bold mt-1">{ownershipAudit.owner ? `${ownershipAudit.owner.fullName} (${ownershipAudit.owner.roleCode})` : t('غير مرتبط', 'Unlinked')}</div>
                  <div dir="ltr" className="font-mono text-[11px]">{ownershipAudit.owner?.email || '-'}</div>
                  <div dir="ltr" className="font-mono text-[11px] text-stone-500">{ownershipAudit.owner?.phone || '-'} · {ownershipAudit.owner?.isActive ? t('نشط', 'Active') : t('موقوف', 'Inactive')}</div>
                </div>
                <div>
                  <div className="text-stone-500">{t('السجل والتعارضات', 'CR & Conflict Flags')}</div>
                  <div className="font-mono font-bold mt-1">{ownershipAudit.merchant.crNumber || '-'} · {t(`مستندات: ${ownershipAudit.documentsCount}`, `Docs: ${ownershipAudit.documentsCount}`)}</div>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {ownershipAudit.conflictFlags.length === 0 ? (
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 font-bold">{t('لا توجد تعارضات', 'No conflicts')}</span>
                    ) : (
                      ownershipAudit.conflictFlags.map((flag) => (
                        <span key={flag} className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-300 font-mono font-bold">
                          {flag}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="font-bold">{t(`المتاجر المرتبطة (${ownershipAudit.stores.length})`, `Linked Stores (${ownershipAudit.stores.length})`)}</div>
                {ownershipAudit.stores.map((st) => (
                  <div key={st.id} className="p-2.5 rounded-lg border border-stone-200 dark:border-[#2A313C] flex flex-wrap justify-between gap-2">
                    <span><strong>{st.nameAr}</strong> (#{st.id}) · {st.city} · <span className="font-mono">{st.slug}</span></span>
                    <span className="text-stone-500">{t(`أقسام: ${st.categoriesCount} · وجبات: ${st.productsCount} · طلبات: ${st.ordersCount}`, `Cats: ${st.categoriesCount} · Items: ${st.productsCount} · Orders: ${st.ordersCount}`)}</span>
                  </div>
                ))}
              </div>
              {user?.roleCode === 'SUPER_ADMIN' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setRelinkBusy(true);
                    try {
                      await apiRequest(`/api/admin/merchants/${ownershipAudit.merchant.id}/link-owner`, {
                        method: 'POST',
                        body: { ownerEmail: relinkEmail.trim(), reason: relinkReason.trim() },
                      });
                      pushToast('success', t('تم تحديث ربط المالك وتوثيقه في سجل التدقيق', 'Owner linked and audited'));
                      const fresh = await apiRequest<NonNullable<typeof ownershipAudit>>(`/api/admin/merchants/${ownershipAudit.merchant.id}/ownership-audit`);
                      setOwnershipAudit(fresh);
                      setRelinkReason('');
                      await loadAdminData(false);
                    } catch (err) {
                      pushToast('error', (err as Error).message);
                    } finally {
                      setRelinkBusy(false);
                    }
                  }}
                  className="p-3 rounded-xl border border-sky-200 dark:border-sky-900 bg-sky-50/50 dark:bg-sky-950/20 space-y-2"
                >
                  <div className="font-bold">{t('تعديل ربط المالك بالبريد الإلكتروني الدقيق فقط (SUPER_ADMIN)', 'Relink Owner by Exact Email Only (SUPER_ADMIN)')}</div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    <input
                      required
                      type="email"
                      dir="ltr"
                      value={relinkEmail}
                      onChange={(e) => setRelinkEmail(e.target.value)}
                      placeholder="owner@example.com"
                      className="px-3 py-1.5 rounded border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216]"
                    />
                    <input
                      required
                      minLength={5}
                      value={relinkReason}
                      onChange={(e) => setRelinkReason(e.target.value)}
                      placeholder={t('سبب التدقيق (5 أحرف على الأقل)', 'Audit reason (min 5 chars)')}
                      className="px-3 py-1.5 rounded border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216]"
                    />
                  </div>
                  <button type="submit" disabled={relinkBusy} className="px-4 py-1.5 rounded bg-sky-700 text-white font-bold cursor-pointer disabled:opacity-50">
                    {relinkBusy ? t('جاري التحديث...', 'Updating...') : t('ربط المالك وتوثيقه', 'Relink & Audit')}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
