import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Building2,
  Check,
  ChefHat,
  FileCheck2,
  LocateFixed,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Moon,
  Package,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  Settings,
  ShoppingBag,
  Sun,
  Tag,
  Trash2,
  Upload,
  Users,
  Video,
  X,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedCsv, setInMemoryToken, subscribeRealtimeEvents, uploadFileToApi } from '../lib/apiClient';
import { playNotificationChime } from '../lib/soundAlert';
import { LiveMap } from '../components/LiveMap';
import { FloatingToastStack, type ToastItem } from '../components/FloatingToastStack';
import { InAppCallOverlay, type OutgoingCallTarget } from '../components/InAppCallOverlay';
import { PortalNotificationsDrawer } from '../components/PortalNotificationsDrawer';
import { PortalHeaderBar } from '../components/PortalHeaderBar';
import { ResponsivePortalDrawer, useEdgeSwipeToOpen } from '../components/ResponsivePortalDrawer';
import { DocumentPreviewModal, type PreviewableDocumentItem } from '../components/DocumentPreviewModal';
import type {
  AuthUserDto,
  CategoryDto,
  DeliveryZoneDto,
  NotificationDto,
  OrderDto,
  ProductDto,
  ProductOptionDto,
  SiteConfigDto,
  StoreDto,
} from '../types/ecosystem';
import { ORDER_STATUS_LABELS, type OrderStatus } from '../core/orderEngine';
import { formatMoney } from '../core/i18n';
import {
  isUnauthorizedHttpError,
  persistActiveTab,
  readPersistedTab,
} from '../core/portalStatePersistence';

type Lang = 'ar' | 'en';
type MerchantTab = 'orders' | 'kds' | 'products' | 'coupons' | 'staff' | 'documents' | 'settings' | 'reports';

const MERCHANT_TABS: readonly MerchantTab[] = [
  'orders',
  'kds',
  'products',
  'coupons',
  'staff',
  'documents',
  'settings',
  'reports',
];

interface KdsOrderDto extends OrderDto {
  elapsedSeconds: number;
  isLate: boolean;
}

function playKdsAlertSound() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch {
    // Audio playback blocked before interaction
  }
}

export function MerchantPortalApp({ initialTab = 'orders' }: { initialTab?: MerchantTab }) {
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
  const [tab, setTab] = useState<MerchantTab>(() => {
    if (typeof window === 'undefined') return initialTab;
    return readPersistedTab(
      'merchant',
      MERCHANT_TABS,
      initialTab,
      window.location.hash,
      window.sessionStorage,
      window.localStorage,
    );
  });
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [siteConfig, setSiteConfig] = useState<SiteConfigDto | null>(null);
  const [zones, setZones] = useState<DeliveryZoneDto[]>([]);

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authForm, setAuthForm] = useState({
    email: '',
    password: '',
    fullName: '',
    phone: '',
    storeNameAr: '',
    storeNameEn: '',
    storeType: 'restaurant',
    crNumber: '',
    city: 'صنعاء',
    addressText: '',
    lat: 15.3694,
    lng: 44.191,
    locationPicked: false,
  });
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | null>(null);
  const [gpsFeedback, setGpsFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const storeEditDirtyRef = useRef(false);
  const lastLoadedStoreIdRef = useRef<number | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [busyOrderAction, setBusyOrderAction] = useState<string | null>(null);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [outgoingCall, setOutgoingCall] = useState<OutgoingCallTarget | null>(null);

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

  const [selectedStoreId, setSelectedStoreId] = useState<number | null>(null);
  const [storeData, setStoreData] = useState<{
    merchant: { id: number; verificationStatus: string; commissionRateBps: number } | null;
    store: StoreDto | null;
    stores: StoreDto[];
    categories: CategoryDto[];
    products: ProductDto[];
    coupons: Array<{ id: number; code: string; discountType: string; discountValue: string; usedCount: number; isActive: boolean }>;
    staff: Array<{ id: number; fullName: string; email: string; staffRole: string; isActive: boolean; permissionsJson?: string[] }>;
    stats: {
      totalOrders: number;
      pendingOrders: number;
      activeOrders: number;
      deliveredOrders: number;
      grossSales: number;
      totalCommission: number;
      netEarnings: number;
    } | null;
  } | null>(null);

  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [kdsOrders, setKdsOrders] = useState<KdsOrderDto[]>([]);
  const [kdsSoundEnabled, setKdsSoundEnabled] = useState(true);
  const [merchantDocs, setMerchantDocs] = useState<PreviewableDocumentItem[]>([]);
  const [previewDoc, setPreviewDoc] = useState<PreviewableDocumentItem | null>(null);
  const [activityLogs, setActivityLogs] = useState<Array<{ id: number; action: string; userName: string; createdAt: string }>>([]);
  const [settlements, setSettlements] = useState<Array<{ id: number; netPayout?: string; netAmount?: string; totalGross?: string; totalCommission?: string; status: string; createdAt: string }>>([]);
  const [availableBalance, setAvailableBalance] = useState<number>(0);
  const [payoutForm, setPayoutForm] = useState({ amount: '', method: 'BANK_TRANSFER', accountInfo: '' });
  const [payoutSubmitting, setPayoutSubmitting] = useState(false);

  const [prepInput, setPrepInput] = useState<Record<number, number>>({});
  const [rejectReason, setRejectReason] = useState<Record<number, string>>({});
  const [printOrder, setPrintOrder] = useState<OrderDto | null>(null);

  // Order chat modal
  const [chatOrder, setChatOrder] = useState<OrderDto | null>(null);
  const [chatMessages, setChatMessages] = useState<Array<{ id: number; senderName: string; senderRole: string; message: string }>>([]);
  const [chatInput, setChatInput] = useState('');

  // Branch create modal
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [newBranch, setNewBranch] = useState({
    nameAr: '',
    nameEn: '',
    type: 'restaurant',
    city: 'صنعاء',
    addressText: '',
    lat: 15.3694,
    lng: 44.191,
    deliveryFee: '1000',
    minOrderAmount: '1500',
  });

  // Product editor
  const [editingProductId, setEditingProductId] = useState<number | null>(null);
  const [productForm, setProductForm] = useState({
    nameAr: '',
    nameEn: '',
    descriptionAr: '',
    ingredientsAr: '',
    allergens: '',
    price: '',
    compareAtPrice: '',
    stockQty: '40',
    categoryId: '',
    imageUrl: '',
  });
  const [productOptions, setProductOptions] = useState<ProductOptionDto[]>([]);
  const [optDraft, setOptDraft] = useState({ nameAr: '', nameEn: '', priceDelta: '0' });

  const [newCatNameAr, setNewCatNameAr] = useState('');
  const [editingCatId, setEditingCatId] = useState<number | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [newCoupon, setNewCoupon] = useState({ code: '', discountType: 'PERCENT', discountValue: '15', minOrderAmount: '2000' });
  const [newStaff, setNewStaff] = useState({ fullName: '', email: '', password: '', staffRole: 'RECEPTION' });
  const [docType, setDocType] = useState('COMMERCIAL_REGISTRY');

  const [storeEdit, setStoreEdit] = useState({
    workingHours: '',
    deliveryFee: '',
    minOrderAmount: '',
    deliveryRadiusKm: '',
    city: 'صنعاء',
    district: '',
    addressText: '',
    lat: 15.3694,
    lng: 44.191,
    isOpen: true,
    isTemporarilyClosed: false,
    closureReason: '',
    imageUrl: '',
  });

  const isAr = lang === 'ar';
  const currency = storeData?.store?.currencyCode || siteConfig?.deliveryDefaults.currencyCode || 'YER';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);
  const swipeHandlers = useEdgeSwipeToOpen(isAr, () => setMobileDrawerOpen(true));

  const captureCurrentGps = useCallback(
    (onCoords: (lat: number, lng: number, accuracy: number | null) => void) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        const msg = t('المتصفح لا يدعم GPS التلقائي — انقر مباشرة على الخريطة لتثبيت الموقع.', 'Browser geolocation is unavailable — tap the map directly to pin your location.');
        setGpsFeedback({ kind: 'error', text: msg });
        pushToast('warning', msg);
        return;
      }
      setGpsBusy(true);
      setGpsFeedback(null);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Number(pos.coords.latitude.toFixed(6));
          const lng = Number(pos.coords.longitude.toFixed(6));
          const acc = Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null;
          setGpsAccuracyMeters(acc);
          setGpsBusy(false);
          onCoords(lat, lng, acc);
          const okText = acc
            ? t(`تم التقاط موقعك الحالي بنجاح بدقة ±${acc} متر.`, `GPS captured (±${acc}m accuracy).`)
            : t('تم تحديد موقعك الحالي بنجاح على الخريطة.', 'Current GPS location pinned on map.');
          setGpsFeedback({ kind: 'ok', text: okText });
          pushToast('success', okText);
        },
        (geoErr) => {
          setGpsBusy(false);
          const msg =
            geoErr.code === 1
              ? t('تم رفض صلاحية الموقع — فعّل إذن الموقع أو انقر على الخريطة لتحديد المتجر.', 'Location permission denied — allow access or tap the map to pin your store.')
              : t('تعذر التقاط إشارة GPS بسرعة — يمكنك التحرك أو النقر على الخريطة لتحديد الموقع.', 'Could not get fast GPS fix — tap the map to set the exact store pin.');
          setGpsFeedback({ kind: 'error', text: msg });
          pushToast('warning', msg);
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 },
      );
    },
    [t, pushToast],
  );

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
    persistActiveTab('merchant', tab, window.sessionStorage, window.localStorage);
    const targetHash = tab === 'orders' ? '' : `#tab=${encodeURIComponent(tab)}`;
    if (window.location.hash !== targetHash) {
      try {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${targetHash}`);
      } catch {
        // ignore
      }
    }
  }, [tab]);

  const resetMerchantSessionState = useCallback(() => {
    setUser(null);
    setStoreData(null);
    setSelectedStoreId(null);
    setOrders([]);
    setKdsOrders([]);
    setMerchantDocs([]);
    setActivityLogs([]);
    setSettlements([]);
    setAvailableBalance(0);
    setNotifications([]);
  }, []);

  const loadMerchantWorkspace = useCallback(async (showFeedback = false) => {
    if (showFeedback) setRefreshing(true);
    try {
      const [cfgRes, zonesRes, session] = await Promise.all([
        apiRequest<SiteConfigDto>('/api/public/site-config').catch(() => null),
        apiRequest<{ zones: DeliveryZoneDto[] }>('/api/public/zones').catch(() => null),
        apiRequest<{ authenticated: boolean; user: AuthUserDto | null }>('/api/auth/session', { bypassCache: true }),
      ]);
      if (cfgRes) setSiteConfig(cfgRes);
      if (zonesRes) setZones(zonesRes.zones ?? []);

      if (!session.authenticated || !session.user || !['MERCHANT', 'MERCHANT_STAFF'].includes(session.user.roleCode)) {
        setInMemoryToken(null);
        resetMerchantSessionState();
        setLoading(false);
        return;
      }
      setUser(session.user);

      const storeQuery = selectedStoreId ? `?storeId=${selectedStoreId}` : '';
      const [myStore, myOrders, kdsRes, docsRes, actRes, finRes, notifRes] = await Promise.all([
        apiRequest<NonNullable<typeof storeData>>(`/api/merchant/my-store${storeQuery}`, { bypassCache: true }),
        apiRequest<{ orders: OrderDto[] }>(`/api/merchant/orders${storeQuery}`, { bypassCache: true }).catch(() => null),
        apiRequest<{ orders: KdsOrderDto[] }>(`/api/merchant/kds${storeQuery}`, { bypassCache: true }).catch(() => null),
        apiRequest<{ documents: typeof merchantDocs }>('/api/merchant/documents', { bypassCache: true }).catch(() => null),
        apiRequest<{ logs: typeof activityLogs }>(`/api/merchant/activity${storeQuery}`, { bypassCache: true }).catch(() => null),
        apiRequest<{ settlements: typeof settlements; availableBalance?: number }>(`/api/merchant/finance${storeQuery}`, { bypassCache: true }).catch(() => null),
        apiRequest<{ notifications: NotificationDto[] }>('/api/notifications', { bypassCache: true }).catch(() => null),
      ]);

      setStoreData(myStore);
      if (myOrders) setOrders(myOrders.orders ?? []);
      if (kdsRes) setKdsOrders(kdsRes.orders ?? []);
      if (docsRes) setMerchantDocs(docsRes.documents ?? []);
      if (actRes) setActivityLogs(actRes.logs ?? []);
      if (finRes) {
        setSettlements(finRes.settlements ?? []);
        setAvailableBalance(Number(finRes.availableBalance ?? 0));
      }
      if (notifRes) setNotifications(notifRes.notifications ?? []);
      setLastSyncedAt(new Date());

      if (showFeedback) {
        if (kdsSoundEnabled) playNotificationChime('success');
        pushToast('success', isAr ? 'تم تحديث بيانات المتجر والطلبات بنجاح' : 'Store orders & metrics refreshed');
      }

      if (myStore.store) {
        const storeChanged = lastLoadedStoreIdRef.current !== myStore.store.id;
        setSelectedStoreId((prev) => prev || myStore.store!.id);
        if (storeChanged || !storeEditDirtyRef.current) {
          lastLoadedStoreIdRef.current = myStore.store.id;
          setStoreEdit({
            workingHours: myStore.store.workingHours,
            deliveryFee: myStore.store.deliveryFee,
            minOrderAmount: myStore.store.minOrderAmount,
            deliveryRadiusKm: String(myStore.store.deliveryRadiusKm),
            city: myStore.store.city,
            district: myStore.store.district || '',
            addressText: myStore.store.addressText,
            lat: myStore.store.lat,
            lng: myStore.store.lng,
            isOpen: myStore.store.isOpen,
            isTemporarilyClosed: Boolean(myStore.store.isTemporarilyClosed),
            closureReason: myStore.store.closureReason || '',
            imageUrl: myStore.store.imageUrl || '',
          });
        }
      }
    } catch (err) {
      if (isUnauthorizedHttpError(err)) {
        setInMemoryToken(null);
        resetMerchantSessionState();
      } else if (showFeedback) {
        pushToast('error', (err as Error).message);
      }
    } finally {
      setLoading(false);
      if (showFeedback) setRefreshing(false);
    }
  }, [selectedStoreId, isAr, kdsSoundEnabled, pushToast, resetMerchantSessionState]);

  useEffect(() => {
    loadMerchantWorkspace();
  }, [loadMerchantWorkspace]);

  useEffect(() => {
    if (!user) return;
    let wsRefreshTimer: number | null = null;
    const scheduleWorkspaceRefresh = () => {
      if (wsRefreshTimer !== null) return;
      wsRefreshTimer = window.setTimeout(() => {
        wsRefreshTimer = null;
        void loadMerchantWorkspace();
      }, 280);
    };
    const unsub = subscribeRealtimeEvents((eventName, payload) => {
      if (eventName.startsWith('call:')) return;
      if (
        (eventName === 'session:revoked' || (eventName === 'user:updated' && payload?.isActive === false)) &&
        Number(payload?.userId) === user.id
      ) {
        setInMemoryToken(null);
        resetMerchantSessionState();
        setErrorMsg(
          isAr
            ? 'تم إيقاف حسابك مؤقتاً من قبل الإدارة. يرجى التواصل مع الدعم الفني.'
            : 'Your account has been suspended by an administrator. Please contact support.',
        );
        return;
      }
      if (eventName === 'order:created' && kdsSoundEnabled) {
        playKdsAlertSound();
      }
      if (eventName === 'order:delay_alarm' || eventName === 'order:delay_alert') {
        if (kdsSoundEnabled) playNotificationChime('alert');
        const orderNo = typeof payload?.orderNumber === 'string' ? payload.orderNumber : `#${payload?.orderId ?? ''}`;
        const noteAr = typeof payload?.messageAr === 'string' ? payload.messageAr : '';
        const noteEn = typeof payload?.messageEn === 'string' ? payload.messageEn : '';
        setErrorMsg(
          isAr
            ? `تنبيه تأخير (${orderNo}): ${noteAr || 'يرجى تسريع التحضير أو إبلاغ العميل'}`
            : `Delay Alert (${orderNo}): ${noteEn || 'Please expedite prep or notify customer'}`,
        );
      }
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
          setKdsSoundEnabled(payload.soundEnabled);
        }
        return;
      }
      if (
        [
          'order:created',
          'order:status_changed',
          'order:reassigned',
          'catalog:updated',
          'order:delay_alert',
          'order:delay_alarm',
          'notification:created',
          'kyc:updated',
          'settlement:updated',
          'wallet:updated',
        ].includes(eventName)
      ) {
        if (eventName === 'kyc:updated' && payload?.status === 'APPROVED') {
          if (kdsSoundEnabled) playNotificationChime('success');
          pushToast('success', isAr ? 'تم اعتماد متجرك/مستنداتك وتفعيل الظهور في الموقع والتطبيقات!' : 'Your store/document was approved and is now live!');
        }
        scheduleWorkspaceRefresh();
      }
    });
    return () => {
      if (wsRefreshTimer !== null) window.clearTimeout(wsRefreshTimer);
      unsub();
    };
  }, [user, isAr, kdsSoundEnabled, loadMerchantWorkspace, pushToast]);

  useEffect(() => {
    if (!user) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadMerchantWorkspace(false);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [user, loadMerchantWorkspace]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authSubmitting) return;
    setErrorMsg('');
    setAuthSubmitting(true);
    try {
      setInMemoryToken(null);
      if (authMode === 'login') {
        const res = await apiRequest<{ token: string }>('/api/auth/login', {
          method: 'POST',
          body: {
            email: authForm.email.trim(),
            password: authForm.password,
            expectedPortal: 'MERCHANT',
          },
        });
        if (!res?.token) throw new Error(t('تعذر إتمام تسجيل الدخول حالياً، يرجى المحاولة مجدداً.', 'Unable to complete sign in right now.'));
        setInMemoryToken(res.token);
      } else {
        const res = await apiRequest<{ token: string }>('/api/auth/register', {
          method: 'POST',
          body: {
            email: authForm.email.trim(),
            password: authForm.password,
            fullName: authForm.fullName,
            phone: authForm.phone,
            role: 'MERCHANT',
            preferredLang: lang,
            storeNameAr: authForm.storeNameAr,
            storeNameEn: authForm.storeNameEn,
            storeType: authForm.storeType,
            crNumber: authForm.crNumber,
            city: authForm.city,
            addressText: authForm.addressText,
            lat: authForm.lat,
            lng: authForm.lng,
          },
        });
        if (!res?.token) throw new Error(t('تعذر إنشاء الحساب حالياً، يرجى المحاولة مجدداً.', 'Unable to create account right now.'));
        setInMemoryToken(res.token);
      }
      await loadMerchantWorkspace();
    } catch (err) {
      setInMemoryToken(null);
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('تعذر إتمام العملية، يرجى المحاولة مرة أخرى.', 'Unable to complete request. Please try again.'),
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setInMemoryToken(null);
    resetMerchantSessionState();
  };

  const handleOrderAction = async (orderId: number, action: 'accept' | 'reject' | 'preparing' | 'ready') => {
    const actionKey = `${orderId}:${action}`;
    setBusyOrderAction(actionKey);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const body =
        action === 'accept'
          ? { prepMinutes: prepInput[orderId] || 20 }
          : action === 'reject'
            ? { reason: rejectReason[orderId] || t('اعتذر المتجر عن الطلب حالياً', 'Store unavailable') }
            : {};
      const res = await apiRequest<{ order?: { status?: string; orderNumber?: string } }>(
        `/api/merchant/orders/${orderId}/${action}`,
        { method: 'POST', body },
      );
      const nextStatus =
        res.order?.status ||
        (action === 'accept' ? 'ACCEPTED' : action === 'reject' ? 'REJECTED' : action === 'preparing' ? 'PREPARING' : 'READY_FOR_PICKUP');
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: nextStatus } : o)));
      setKdsOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: nextStatus } : o)));
      const label = ORDER_STATUS_LABELS[nextStatus as OrderStatus]?.[lang] ?? nextStatus;
      const ordNo = res.order?.orderNumber || `#${orderId}`;
      const msg = t(`تم تحديث الطلب ${ordNo} إلى: ${label}`, `Order ${ordNo} updated to: ${label}`);
      if (kdsSoundEnabled) playNotificationChime(action === 'reject' ? 'alert' : 'success');
      pushToast(action === 'reject' ? 'warning' : 'success', msg);
      await loadMerchantWorkspace();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setBusyOrderAction(null);
    }
  };

  const reportOrderDelay = async (orderId: number, extraMinutes = 10) => {
    const actionKey = `${orderId}:delay`;
    setBusyOrderAction(actionKey);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await apiRequest(`/api/orders/${orderId}/delay-alert`, {
        method: 'POST',
        body: { kind: 'KITCHEN_CONGESTION', extraMinutes },
      });
      if (kdsSoundEnabled) playNotificationChime('alert');
      pushToast('warning', t(`تم إرسال إشعار ضغط المطبخ للعميل والمندوب (+${extraMinutes} د)`, `Kitchen congestion alert sent (+${extraMinutes} min)`));
      await loadMerchantWorkspace();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setBusyOrderAction(null);
    }
  };

  const openChat = async (ord: OrderDto) => {
    setChatOrder(ord);
    try {
      const res = await apiRequest<{ messages: typeof chatMessages }>(`/api/orders/${ord.id}/messages`);
      setChatMessages(res.messages ?? []);
    } catch (err) {
      pushToast('error', (err as Error).message);
    }
  };

  const sendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatOrder || !chatInput.trim()) return;
    try {
      const res = await apiRequest<{ message: (typeof chatMessages)[number] }>(`/api/orders/${chatOrder.id}/messages`, {
        method: 'POST',
        body: { message: chatInput.trim() },
      });
      setChatMessages((prev) => [...prev, res.message]);
      setChatInput('');
    } catch (err) {
      pushToast('error', (err as Error).message);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0D0E11] text-[#FAF9F7] flex items-center justify-center">
        <p className="text-sm">{t('جاري تحميل بوابة التاجر...', 'Loading WESAL MERCHANT...')}</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="wesal-portal min-h-screen bg-[#F6F7F9] dark:bg-[#101216] text-[#20242B] dark:text-[#F8FAFC] flex flex-col justify-between p-6 transition-colors">
        <header className="max-w-5xl w-full mx-auto flex items-center justify-between gap-2">
          <span className="text-base sm:text-xl font-bold whitespace-nowrap text-[#101216] dark:text-[#D4AF37]">{t('وِصَال للتجار', 'WESAL MERCHANT')}</span>
          <div className="flex items-center gap-2 sm:gap-3 text-xs shrink-0">
            <a href="/" className="whitespace-nowrap text-[#697386] dark:text-[#A7B0BE] hover:text-[#101216] dark:hover:text-white">
              {t('العملاء', 'Store')}
            </a>
            <a href="/admin" className="hidden sm:inline whitespace-nowrap text-[#697386] dark:text-[#A7B0BE] hover:text-[#101216] dark:hover:text-white">
              {t('بوابة الإدارة', 'Admin Portal')}
            </a>
            <button
              type="button"
              onClick={() => setThemeMode((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={t('تبديل المظهر', 'Toggle theme')}
              className="p-2 rounded border border-[#E5E7EB] dark:border-[#2A313C] cursor-pointer"
            >
              {themeMode === 'dark' ? <Sun className="w-3.5 h-3.5 text-[#D4AF37]" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setLang(isAr ? 'en' : 'ar')}
              className="px-2.5 sm:px-3 py-1.5 whitespace-nowrap rounded border border-[#E5E7EB] dark:border-[#2A313C] cursor-pointer"
            >
              {isAr ? 'English' : 'العربية'}
            </button>
          </div>
        </header>

        <main className="max-w-md w-full mx-auto bg-white dark:bg-[#1C2128] text-[#141519] dark:text-[#F8FAFC] border border-[#E5E7EB] dark:border-[#2A313C] rounded-2xl p-8 space-y-6 my-8 shadow-lg">
          <div>
            <h1 className="text-2xl font-bold text-[#101216] dark:text-[#F8FAFC]">
              {authMode === 'login' ? t('دخول لوحة التاجر والمطبخ', 'Merchant & KDS Portal Sign In') : t('تسجيل متجر شريك جديد', 'Register Partner Store')}
            </h1>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
              {t('بوابة مستقلة لإدارة الفروع، شاشة المطبخ (KDS)، المنتجات، والتسويات المالية', 'Dedicated store, KDS kitchen display, catalog, and ledger portal')}
            </p>
          </div>

          {errorMsg && <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 text-xs">{errorMsg}</div>}

          <form onSubmit={handleAuth} className="space-y-3">
            {authMode === 'register' && (
              <>
                <input
                  required
                  value={authForm.fullName}
                  onChange={(e) => setAuthForm({ ...authForm, fullName: e.target.value })}
                  placeholder={t('اسم المسؤول الكامل', 'Owner Full Name')}
                  className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
                />
                <input
                  required
                  value={authForm.phone}
                  onChange={(e) => setAuthForm({ ...authForm, phone: e.target.value })}
                  placeholder={t('رقم الجوال (+967...)', 'Phone (+967...)')}
                  className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
                />
                <input
                  required
                  value={authForm.storeNameAr}
                  onChange={(e) => setAuthForm({ ...authForm, storeNameAr: e.target.value })}
                  placeholder={t('اسم المتجر (بالعربية)', 'Store Name (Arabic)')}
                  className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
                />
                <input
                  value={authForm.storeNameEn}
                  onChange={(e) => setAuthForm({ ...authForm, storeNameEn: e.target.value })}
                  placeholder={t('اسم المتجر (بالإنجليزية)', 'Store Name (English)')}
                  className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={authForm.storeType}
                    onChange={(e) => setAuthForm({ ...authForm, storeType: e.target.value })}
                    className="px-3 py-2.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
                  >
                    <option value="restaurant">{t('مطعم', 'Restaurant')}</option>
                    <option value="grocery">{t('تموينات', 'Grocery')}</option>
                    <option value="pharmacy">{t('صيدلية', 'Pharmacy')}</option>
                    <option value="retail">{t('متجر تجزئة', 'Retail')}</option>
                  </select>
                  <input
                    value={authForm.city}
                    onChange={(e) => setAuthForm({ ...authForm, city: e.target.value })}
                    placeholder={t('المدينة (مثل: صنعاء)', 'City')}
                    className="px-3 py-2.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
                  />
                </div>
                <input
                  value={authForm.crNumber}
                  onChange={(e) => setAuthForm({ ...authForm, crNumber: e.target.value })}
                  placeholder={t('رقم السجل التجاري / الرخصة', 'Commercial Registration')}
                  className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
                />
                <input
                  required
                  value={authForm.addressText}
                  onChange={(e) => setAuthForm({ ...authForm, addressText: e.target.value })}
                  placeholder={t('العنوان التفصيلي للمتجر', 'Store Address')}
                  className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
                />
                <div className="space-y-2 p-3 rounded-xl border border-stone-200 dark:border-[#2A313C] bg-stone-50 dark:bg-[#101216]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-[#141519] dark:text-[#F8FAFC] flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>{t('موقع المتجر الجغرافي (GPS أو الخريطة)', 'Store GPS / Map Location')}</span>
                    </div>
                    <button
                      type="button"
                      disabled={gpsBusy}
                      onClick={() =>
                        captureCurrentGps((lat, lng) => {
                          setAuthForm((prev) => ({ ...prev, lat, lng, locationPicked: true }));
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      <LocateFixed className="w-3.5 h-3.5" />
                      <span>
                        {gpsBusy
                          ? t('جاري تحديد الموقع...', 'Locating...')
                          : t('تحديد موقعي الحالي بالـ GPS', 'Use My Current GPS')}
                      </span>
                    </button>
                  </div>
                  <div className="text-[11px] text-stone-600 dark:text-stone-400 flex flex-wrap items-center justify-between gap-1">
                    <span dir="ltr" className="font-mono">
                      {authForm.lat.toFixed(6)}, {authForm.lng.toFixed(6)}
                    </span>
                    <span className={authForm.locationPicked ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-amber-600 dark:text-amber-400'}>
                      {authForm.locationPicked
                        ? gpsAccuracyMeters
                          ? t(`تم تثبيت الموقع (±${gpsAccuracyMeters}م)`, `Location pinned (±${gpsAccuracyMeters}m)`)
                          : t('تم تثبيت الموقع بدقة', 'Location pinned')
                        : t('اضغط زر GPS أو انقر على الخريطة لتثبيت موقع متجرك', 'Tap GPS or click map to pin your store')}
                    </span>
                  </div>
                  {gpsFeedback && (
                    <div className={`text-[11px] ${gpsFeedback.kind === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                      {gpsFeedback.text}
                    </div>
                  )}
                  <LiveMap
                    center={[authForm.lat, authForm.lng]}
                    markers={[
                      {
                        id: 'register-store-pin',
                        lat: authForm.lat,
                        lng: authForm.lng,
                        label: authForm.storeNameAr || t('موقع المتجر', 'Store Pin'),
                        kind: 'branch',
                      },
                    ]}
                    lang={lang}
                    heightClass="h-44"
                    interactivePick
                    onPickLocation={(lat, lng) => {
                      setAuthForm((prev) => ({ ...prev, lat, lng, locationPicked: true }));
                      setGpsAccuracyMeters(null);
                      setGpsFeedback({
                        kind: 'ok',
                        text: t('تم تثبيت الدبوس على الخريطة — سيُحفظ مع طلب المتجر.', 'Pin placed on map — will be saved with registration.'),
                      });
                    }}
                  />
                </div>
              </>
            )}

            <input
              type="email"
              required
              value={authForm.email}
              onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
              placeholder={t('البريد الإلكتروني للتاجر', 'Merchant Email')}
              className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
            />
            <input
              type="password"
              required
              minLength={authMode === 'register' ? 6 : undefined}
              value={authForm.password}
              onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
              placeholder={t('كلمة المرور', 'Password')}
              className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
            />

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full py-3 rounded-xl bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold text-sm hover:opacity-95 disabled:opacity-60 transition-opacity cursor-pointer"
            >
              {authSubmitting
                ? t('جاري التحقق...', 'Verifying...')
                : authMode === 'login'
                  ? t('دخول التاجر', 'Sign In to Store')
                  : t('إنشاء حساب المتجر', 'Register Store')}
            </button>
          </form>

          <div className="text-center text-xs text-stone-600 dark:text-stone-300">
            <button
              type="button"
              onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}
              className="underline cursor-pointer"
            >
              {authMode === 'login' ? t('انضم كتاجر جديد في وِصَال', 'New merchant? Register your store') : t('لديك متجر مسجل؟ سجل الدخول', 'Already registered? Sign in')}
            </button>
          </div>
        </main>

        <footer className="text-center text-xs text-stone-500">WESAL MERCHANT · Standalone Partner Portal</footer>
      </div>
    );
  }

  const navItems: Array<{ id: MerchantTab; labelAr: string; labelEn: string; icon: React.ReactNode }> = [
    { id: 'orders', labelAr: 'الطلبات الواردة', labelEn: 'Incoming Orders', icon: <ShoppingBag className="w-4 h-4" /> },
    { id: 'kds', labelAr: 'شاشة المطبخ (KDS)', labelEn: 'Kitchen Display (KDS)', icon: <ChefHat className="w-4 h-4" /> },
    { id: 'products', labelAr: 'المنتجات والقائمة', labelEn: 'Menu & Products', icon: <Package className="w-4 h-4" /> },
    { id: 'coupons', labelAr: 'الكوبونات', labelEn: 'Store Coupons', icon: <Tag className="w-4 h-4" /> },
    { id: 'staff', labelAr: 'فريق العمل والسجل', labelEn: 'Staff & Activity', icon: <Users className="w-4 h-4" /> },
    { id: 'documents', labelAr: 'مستندات التوثيق', labelEn: 'KYC Documents', icon: <FileCheck2 className="w-4 h-4" /> },
    { id: 'settings', labelAr: 'إعدادات المتجر', labelEn: 'Store Settings', icon: <Settings className="w-4 h-4" /> },
    { id: 'reports', labelAr: 'المالية والعمولات', labelEn: 'Ledger & CSV', icon: <Activity className="w-4 h-4" /> },
  ];

  return (
    <div className="wesal-portal min-h-screen bg-[#F6F7F9] dark:bg-[#101216] text-[#20242B] dark:text-[#F8FAFC] flex flex-col lg:flex-row transition-colors">
      <ResponsivePortalDrawer
        isAr={isAr}
        mobileOpen={mobileDrawerOpen}
        desktopCollapsed={sidebarCollapsed}
        onCloseMobile={() => setMobileDrawerOpen(false)}
        asideClassName="bg-[#101216] text-[#F8FAFC] p-5 flex flex-col justify-between print:hidden border-e border-[#2A313C]"
      >
        <div className="space-y-6">
          <div>
            <div className="text-lg font-bold text-[#D4AF37]">{t('وِصَال للتجار', 'WESAL MERCHANT')}</div>
            <div className="text-xs text-stone-400 mt-1">{user.fullName}</div>
          </div>

          {/* Multi-store / branch selector */}
          <div className="space-y-2">
            <label className="block text-[11px] text-stone-400">{t('الفرع / المتجر النشط', 'Active Branch / Store')}</label>
            <select
              value={selectedStoreId ?? storeData?.store?.id ?? ''}
              onChange={(e) => setSelectedStoreId(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-[#171B21] border border-[#2A313C] text-xs text-white"
            >
              {(storeData?.stores ?? []).map((st) => (
                <option key={st.id} value={st.id}>
                  {isAr ? st.nameAr : st.nameEn} ({st.city})
                </option>
              ))}
            </select>
            {(!storeData?.store || storeData?.merchant?.verificationStatus === 'APPROVED') && (
              <button
                type="button"
                onClick={() => {
                  setBranchModalOpen(true);
                  setMobileDrawerOpen(false);
                }}
                className="w-full py-1.5 rounded-lg border border-[#2A313C] text-[11px] text-[#D4AF37] flex items-center justify-center gap-1 cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>{t('إضافة فرع / متجر جديد', 'New Branch / Store')}</span>
              </button>
            )}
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
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  tab === item.id ? 'bg-[#D4AF37] text-[#101216] font-bold' : 'text-stone-300 hover:bg-white/10'
                }`}
              >
                {item.icon}
                <span>{isAr ? item.labelAr : item.labelEn}</span>
              </button>
            ))}
          </nav>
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
          <button
            type="button"
            onClick={handleLogout}
            className="w-full py-2 rounded bg-white/10 hover:bg-white/20 flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t('خروج', 'Sign Out')}</span>
          </button>
        </div>
      </ResponsivePortalDrawer>

      <main
        className="flex-1 p-4 sm:p-6 lg:p-8 space-y-6 overflow-y-auto print:hidden"
        onTouchStart={swipeHandlers.onTouchStart}
        onTouchEnd={swipeHandlers.onTouchEnd}
      >
        <PortalHeaderBar
          isAr={isAr}
          portalBadge={t('بوابة التاجر', 'WESAL MERCHANT')}
          sectionTitle={(() => {
            const active = navItems.find((item) => item.id === tab);
            return active ? (isAr ? active.labelAr : active.labelEn) : t('العمليات', 'Operations');
          })()}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
          onOpenMobileMenu={() => setMobileDrawerOpen(true)}
          onRefresh={() => void loadMerchantWorkspace(true)}
          refreshing={refreshing}
          lastSyncedAt={lastSyncedAt}
          themeMode={themeMode}
          onToggleTheme={() => setThemeMode((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          onToggleLang={() => setLang(isAr ? 'en' : 'ar')}
          unreadNotifications={notifications.filter((n) => !n.isRead).length}
          onOpenNotifications={() => setNotifDrawerOpen(true)}
          currency={currency}
          refreshTestId="merchant-refresh-btn"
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
          onRefresh={() => loadMerchantWorkspace(false)}
          onToast={(k, m) => pushToast(k, m)}
          onStartCall={(target) => setOutgoingCall(target)}
          onOpenOrder={(oid) => {
            setTab('orders');
            const found = orders.find((o) => o.id === oid);
            if (found) void openChat(found);
          }}
          onNavigateNotification={(notif) => {
            const route = String(notif.targetRoute || '').toLowerCase();
            if (route.includes('kds')) setTab('kds');
            else if (route.includes('document') || route.includes('kyc')) setTab('documents');
            else if (route.includes('report') || route.includes('finance') || route.includes('settlement')) setTab('reports');
            else if (route.includes('setting')) setTab('settings');
            else setTab('orders');
          }}
        />

        {storeData?.merchant?.verificationStatus === 'PENDING' && (
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-200 text-sm">
            {t(
              'متجرك قيد المراجعة والاعتماد من الإدارة العليا. أضف وجباتك ومنتجاتك هنا بشكل طبيعي الآن — تُحفظ خاصة بمتجرك، وتظهر جميعها تلقائياً ولحظياً في الموقع والتطبيق فور اعتماد المتجر دون أي نسخ أو لصق.',
              'Your store is pending Admin verification. Add your meals naturally here — they are saved privately to your store and go live automatically on web and mobile the moment Admin approves your store.',
            )}
          </div>
        )}

        {storeData && !storeData.store && (
          <div className="p-4 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-300 dark:border-sky-800 text-sky-950 dark:text-sky-200 text-sm">
            {storeData.merchant
              ? t(
                  `حسابك مسجل ومرتبط بسجل التاجر (#${storeData.merchant.id})، لكن لا يوجد متجر مرتبط به حالياً. يرجى عدم إنشاء حساب مكرر والتواصل مع الإدارة لربط متجرك الحقيقي أو إضافة فرع جديد.`,
                  `Your account is linked to merchant (#${storeData.merchant.id}), with no store attached yet. Do not create a duplicate account; contact Admin to link your existing store.`,
                )
              : t(
                  'حسابك مسجل بالفعل ولا يوجد متجر مرتبط به حالياً. يرجى عدم إنشاء حساب مكرر والتواصل مع الإدارة لربط متجرك الحقيقي بحسابك.',
                  'Your account is already registered with no store linked yet. Do not create a duplicate account; contact Admin to link your store.',
                )}
          </div>
        )}

        {(errorMsg || successMsg) && (
          <div className="space-y-2">
            {errorMsg && <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300 text-xs">{errorMsg}</div>}
            {successMsg && <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs">{successMsg}</div>}
          </div>
        )}

        {storeData?.stats && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C]">
              <div className="text-xs text-stone-500 dark:text-stone-400">{t('طلبات بانتظار القبول', 'Pending Orders')}</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">{storeData.stats.pendingOrders}</div>
            </div>
            <div className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C]">
              <div className="text-xs text-stone-500 dark:text-stone-400">{t('الطلبات النشطة', 'Active Orders')}</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">{storeData.stats.activeOrders}</div>
            </div>
            <div className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C]">
              <div className="text-xs text-stone-500 dark:text-stone-400">{t('إجمالي المبيعات المكتملة', 'Delivered Gross Sales')}</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">{formatMoney(storeData.stats.grossSales, lang, currency)}</div>
            </div>
            <div className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C]">
              <div className="text-xs text-stone-500 dark:text-stone-400">{t('صافي مستحقات المتجر', 'Net Store Payout')}</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#A67812] dark:text-[#D4AF37]">
                {formatMoney(storeData.stats.netEarnings, lang, currency)}
              </div>
            </div>
          </div>
        )}

        {/* ORDERS TAB */}
        {tab === 'orders' && (
          <div className="space-y-4">
            <h1 className="text-xl font-bold">{t('إدارة طلبات المتجر الفورية', 'Live Store Orders')}</h1>
            {orders.length === 0 ? (
              <div className="p-8 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] text-center text-sm text-stone-500 dark:text-stone-400">
                {t('لا توجد طلبات واردة لهذا المتجر بعد.', 'No incoming orders yet.')}
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((ord) => (
                  <div key={ord.id} className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <span className="font-mono tabular-nums font-bold text-sm">{ord.orderNumber}</span>
                        <span className="mx-2 text-stone-400">·</span>
                        <span className="text-xs font-semibold text-[#A67812] dark:text-[#D4AF37]">
                          {ORDER_STATUS_LABELS[ord.status as OrderStatus]?.[lang] ?? ord.status}
                        </span>
                        <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">{ord.deliveryAddressText}</div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono tabular-nums font-bold text-base">
                          {formatMoney(ord.totalAmount, lang, ord.currencyCode || currency)} ({ord.paymentMethod})
                        </span>
                        <button
                          type="button"
                          onClick={() => openChat(ord)}
                          className="p-2 rounded-lg border border-stone-200 dark:border-[#2A313C] text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-[#101216] cursor-pointer"
                          title={t('محادثة الطلب', 'Order Chat')}
                        >
                          <MessageSquare className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPrintOrder(ord)}
                          className="p-2 rounded-lg border border-stone-200 dark:border-[#2A313C] text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-[#101216] cursor-pointer"
                          title={t('طباعة الفاتورة', 'Print Receipt')}
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="text-xs text-stone-700 dark:text-stone-200 space-y-1 bg-stone-50 dark:bg-[#101216] p-3 rounded-lg">
                      {(ord.items ?? []).map((it) => (
                        <div key={it.id} className="flex justify-between">
                          <span>
                            {it.quantity} × {isAr ? it.productNameAr : it.productNameEn}
                          </span>
                          <span className="font-mono tabular-nums">{formatMoney(it.lineTotal, lang, ord.currencyCode || currency)}</span>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      {ord.status === 'PENDING' && (
                        <>
                          <input
                            type="number"
                            min={5}
                            max={90}
                            value={prepInput[ord.id] ?? 20}
                            onChange={(e) => setPrepInput({ ...prepInput, [ord.id]: Number(e.target.value) })}
                            className="w-24 px-2.5 py-1.5 border border-stone-300 rounded-lg text-xs font-mono"
                            aria-label="Prep minutes"
                          />
                          <button
                            type="button"
                            disabled={busyOrderAction === `${ord.id}:accept`}
                            onClick={() => handleOrderAction(ord.id, 'accept')}
                            className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all disabled:opacity-60"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{busyOrderAction === `${ord.id}:accept` ? t('جاري القبول...', 'Accepting...') : t('قبول الطلب', 'Accept Order')}</span>
                          </button>
                          <input
                            type="text"
                            value={rejectReason[ord.id] ?? ''}
                            onChange={(e) => setRejectReason({ ...rejectReason, [ord.id]: e.target.value })}
                            placeholder={t('سبب الرفض...', 'Rejection reason...')}
                            className="px-3 py-1.5 border border-stone-300 rounded-lg text-xs"
                          />
                          <button
                            type="button"
                            disabled={busyOrderAction === `${ord.id}:reject`}
                            onClick={() => handleOrderAction(ord.id, 'reject')}
                            className="px-4 py-2 rounded-lg border border-red-300 text-red-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-all disabled:opacity-60"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>{busyOrderAction === `${ord.id}:reject` ? t('جاري الرفض...', 'Rejecting...') : t('رفض', 'Reject')}</span>
                          </button>
                        </>
                      )}

                      {ord.status === 'ACCEPTED' && (
                        <button
                          type="button"
                          disabled={busyOrderAction === `${ord.id}:preparing`}
                          onClick={() => handleOrderAction(ord.id, 'preparing')}
                          className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-white dark:text-[#101216] text-xs font-bold cursor-pointer active:scale-95 transition-all disabled:opacity-60"
                        >
                          {busyOrderAction === `${ord.id}:preparing` ? t('جاري التحديث...', 'Updating...') : t('بدء التحضير', 'Start Preparing')}
                        </button>
                      )}

                      {ord.status === 'PREPARING' && (
                        <button
                          type="button"
                          disabled={busyOrderAction === `${ord.id}:ready`}
                          onClick={() => handleOrderAction(ord.id, 'ready')}
                          className="px-4 py-2 rounded-lg bg-[#C59B27] text-[#0D0E11] text-xs font-bold cursor-pointer active:scale-95 transition-all disabled:opacity-60"
                        >
                          {busyOrderAction === `${ord.id}:ready` ? t('جاري التوجيه...', 'Dispatching...') : t('جاهز للاستلام وتوجيه المندوب', 'Mark Ready & Dispatch Driver')}
                        </button>
                      )}

                      {['ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP'].includes(ord.status) && (
                        <button
                          type="button"
                          disabled={busyOrderAction === `${ord.id}:delay`}
                          onClick={() => reportOrderDelay(ord.id, 10)}
                          className="px-3 py-2 rounded-lg border border-amber-400/70 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-300 text-xs font-bold hover:bg-amber-100 cursor-pointer active:scale-95 transition-all disabled:opacity-60"
                        >
                          {busyOrderAction === `${ord.id}:delay` ? t('جاري الإرسال...', 'Sending...') : t('ضغط مطبخ +10د', 'Kitchen Rush +10m')}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* KDS KITCHEN DISPLAY TAB */}
        {tab === 'kds' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-bold">{t('شاشة المطبخ والتجهيز المباشر (KDS)', 'Kitchen & Prep Display System (KDS)')}</h1>
                <p className="text-xs text-stone-500">
                  {t('متابعة زمن التحضير الفعلي ومؤشر التأخير وتوجيه المندوب فور الجاهزية', 'Live prep timers, SLA delay indicators, and one-click dispatch')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setKdsSoundEnabled((v) => !v)}
                className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                  kdsSoundEnabled ? 'bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] border-[#0D0E11] dark:border-[#D4AF37]' : 'bg-white dark:bg-[#171B21] text-stone-600 dark:text-stone-300 border-stone-300 dark:border-[#2A313C]'
                }`}
              >
                <Bell className="w-3.5 h-3.5" />
                <span>{kdsSoundEnabled ? t('التنبيه الصوتي مفعّل', 'Sound Alert ON') : t('التنبيه الصوتي صامت', 'Sound Alert OFF')}</span>
              </button>
            </div>

            {kdsOrders.length === 0 ? (
              <div className="p-10 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] text-center text-sm text-stone-500 dark:text-stone-400">
                {t('لا توجد تذاكر تحضير نشطة حالياً في المطبخ.', 'No active KDS tickets right now.')}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {kdsOrders.map((ko) => (
                  <div
                    key={ko.id}
                    className={`p-5 rounded-xl border-2 space-y-3 bg-white dark:bg-[#171B21] ${
                      ko.isLate ? 'border-red-500' : 'border-stone-200 dark:border-[#2A313C]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-sm">{ko.orderNumber}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-mono font-bold ${
                          ko.isLate ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {Math.floor(ko.elapsedSeconds / 60)}m {String(ko.elapsedSeconds % 60).padStart(2, '0')}s
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-[#A67812] dark:text-[#D4AF37]">
                      {ORDER_STATUS_LABELS[ko.status as OrderStatus]?.[lang] ?? ko.status}
                    </div>
                    <div className="bg-stone-50 dark:bg-[#101216] p-3 rounded-lg space-y-1 text-xs">
                      {(ko.items ?? []).map((it) => (
                        <div key={it.id} className="font-semibold">
                          {it.quantity} × {isAr ? it.productNameAr : it.productNameEn}
                        </div>
                      ))}
                    </div>
                    {!!ko.notes && (
                      <div className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 p-2 rounded">
                        {t('ملاحظة:', 'Note:')} {ko.notes}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {ko.status === 'PENDING' && (
                        <button
                          type="button"
                          disabled={busyOrderAction === `${ko.id}:accept`}
                          onClick={() => handleOrderAction(ko.id, 'accept')}
                          className="flex-1 min-w-[100px] py-2 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-xs font-bold cursor-pointer active:scale-95 transition-transform disabled:opacity-60"
                        >
                          {busyOrderAction === `${ko.id}:accept` ? t('جاري القبول...', 'Accepting...') : t('قبول', 'Accept')}
                        </button>
                      )}
                      {ko.status === 'ACCEPTED' && (
                        <button
                          type="button"
                          disabled={busyOrderAction === `${ko.id}:preparing`}
                          onClick={() => handleOrderAction(ko.id, 'preparing')}
                          className="flex-1 min-w-[100px] py-2 rounded-lg bg-[#0D0E11] text-white text-xs font-bold cursor-pointer active:scale-95 transition-transform disabled:opacity-60"
                        >
                          {busyOrderAction === `${ko.id}:preparing` ? t('جاري البدء...', 'Starting...') : t('بدء التحضير', 'Start Prep')}
                        </button>
                      )}
                      {ko.status === 'PREPARING' && (
                        <button
                          type="button"
                          disabled={busyOrderAction === `${ko.id}:ready`}
                          onClick={() => handleOrderAction(ko.id, 'ready')}
                          className="flex-1 min-w-[120px] py-2 rounded-lg bg-[#C59B27] text-[#0D0E11] text-xs font-bold cursor-pointer active:scale-95 transition-transform disabled:opacity-60"
                        >
                          {busyOrderAction === `${ko.id}:ready` ? t('جاري التوجيه...', 'Dispatching...') : t('جاهز وتوجيه المندوب', 'Ready & Dispatch')}
                        </button>
                      )}
                      {['ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP'].includes(ko.status) && (
                        <button
                          type="button"
                          disabled={busyOrderAction === `${ko.id}:delay`}
                          onClick={() => reportOrderDelay(ko.id, 10)}
                          title={t('إرسال تنبيه ضغط مطبخ +10د', 'Send Kitchen Delay Alert +10m')}
                          className="px-2.5 py-2 rounded-lg border border-amber-400 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-300 text-[11px] font-bold cursor-pointer active:scale-95 transition-transform disabled:opacity-60"
                        >
                          {busyOrderAction === `${ko.id}:delay` ? '...' : '+10m'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPrintOrder(ko)}
                        className="p-2 rounded-lg border border-stone-300 cursor-pointer"
                      >
                        <Printer className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* PRODUCTS TAB */}
        {tab === 'products' && storeData && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    setErrorMsg('');
                    await apiRequest('/api/merchant/categories', {
                      method: 'POST',
                      body: { storeId: storeData.store?.id, nameAr: newCatNameAr, nameEn: newCatNameAr },
                    });
                    setNewCatNameAr('');
                    setSuccessMsg(t('تمت إضافة التصنيف بنجاح', 'Category added'));
                    await loadMerchantWorkspace();
                  } catch (err) {
                    setErrorMsg((err as Error).message);
                  }
                }}
                className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3"
              >
                <h2 className="text-sm font-bold">{t('إضافة تصنيف قائمة', 'Add Menu Category')}</h2>
                <div className="flex gap-2">
                  <input
                    required
                    value={newCatNameAr}
                    onChange={(e) => setNewCatNameAr(e.target.value)}
                    placeholder={t('اسم التصنيف', 'Category Name')}
                    className="flex-1 px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs"
                  />
                  <button type="submit" className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-white dark:text-[#101216] text-xs font-semibold cursor-pointer">
                    {t('إضافة', 'Add')}
                  </button>
                </div>
                {storeData.categories.length > 0 && (
                  <div className="pt-3 border-t border-stone-200 dark:border-[#2A313C] space-y-1.5">
                    {storeData.categories.map((cat) => (
                      <div key={cat.id} className="flex items-center gap-2 text-xs">
                        {editingCatId === cat.id ? (
                          <>
                            <input
                              value={editingCatName}
                              onChange={(e) => setEditingCatName(e.target.value)}
                              className="flex-1 px-2 py-1 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded text-xs"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  setErrorMsg('');
                                  await apiRequest(`/api/merchant/categories/${cat.id}`, {
                                    method: 'PATCH',
                                    body: { nameAr: editingCatName.trim(), nameEn: editingCatName.trim() },
                                  });
                                  setEditingCatId(null);
                                  setEditingCatName('');
                                  setSuccessMsg(t('تم تعديل التصنيف', 'Category updated'));
                                  await loadMerchantWorkspace();
                                } catch (err) {
                                  setErrorMsg((err as Error).message);
                                }
                              }}
                              className="px-2 py-1 rounded bg-emerald-700 text-white cursor-pointer"
                            >
                              {t('حفظ', 'Save')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCatId(null);
                                setEditingCatName('');
                              }}
                              className="px-2 py-1 rounded border border-stone-300 dark:border-[#2A313C] cursor-pointer"
                            >
                              {t('إلغاء', 'Cancel')}
                            </button>
                          </>
                        ) : (
                          <>
                            <span className={`flex-1 truncate ${cat.isActive ? '' : 'line-through text-stone-400'}`}>
                              {isAr ? cat.nameAr : cat.nameEn}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCatId(cat.id);
                                setEditingCatName(cat.nameAr);
                              }}
                              className="px-2 py-1 rounded border border-stone-300 dark:border-[#2A313C] cursor-pointer"
                            >
                              {t('تعديل', 'Edit')}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  setErrorMsg('');
                                  await apiRequest(`/api/merchant/categories/${cat.id}`, {
                                    method: 'PATCH',
                                    body: { isActive: !cat.isActive },
                                  });
                                  setSuccessMsg(
                                    cat.isActive
                                      ? t('تم إخفاء التصنيف عن العملاء', 'Category hidden from customers')
                                      : t('تم تفعيل التصنيف وإظهاره للعملاء', 'Category activated'),
                                  );
                                  await loadMerchantWorkspace();
                                } catch (err) {
                                  setErrorMsg((err as Error).message);
                                }
                              }}
                              className="px-2 py-1 rounded border border-stone-300 dark:border-[#2A313C] cursor-pointer"
                            >
                              {cat.isActive ? t('إخفاء', 'Hide') : t('إظهار', 'Show')}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  setErrorMsg('');
                                  await apiRequest(`/api/merchant/categories/${cat.id}`, { method: 'DELETE' });
                                  setSuccessMsg(t('تم حذف التصنيف الفارغ', 'Empty category deleted'));
                                  await loadMerchantWorkspace();
                                } catch (err) {
                                  setErrorMsg((err as Error).message);
                                }
                              }}
                              className="px-2 py-1 rounded border border-red-300 text-red-700 dark:border-red-900 dark:text-red-300 cursor-pointer"
                            >
                              {t('حذف', 'Delete')}
                            </button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </form>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setErrorMsg('');
                  try {
                    const payload = {
                      storeId: storeData.store?.id,
                      categoryId: productForm.categoryId ? Number(productForm.categoryId) : undefined,
                      nameAr: productForm.nameAr,
                      nameEn: productForm.nameEn || productForm.nameAr,
                      descriptionAr: productForm.descriptionAr,
                      ingredientsAr: productForm.ingredientsAr,
                      allergens: productForm.allergens,
                      price: Number(productForm.price),
                      compareAtPrice: productForm.compareAtPrice ? Number(productForm.compareAtPrice) : null,
                      stockQty: Number(productForm.stockQty),
                      imageUrl: productForm.imageUrl,
                      optionsJson: productOptions,
                    };
                    if (editingProductId) {
                      await apiRequest(`/api/merchant/products/${editingProductId}`, { method: 'PATCH', body: payload });
                      setSuccessMsg(t('تم تعديل المنتج بنجاح', 'Product updated'));
                    } else {
                      await apiRequest('/api/merchant/products', { method: 'POST', body: payload });
                      setSuccessMsg(t('تمت إضافة المنتج بنجاح', 'Product added'));
                    }
                    setEditingProductId(null);
                    setProductForm({
                      nameAr: '',
                      nameEn: '',
                      descriptionAr: '',
                      ingredientsAr: '',
                      allergens: '',
                      price: '',
                      compareAtPrice: '',
                      stockQty: '40',
                      categoryId: '',
                      imageUrl: '',
                    });
                    setProductOptions([]);
                    await loadMerchantWorkspace();
                  } catch (err) {
                    setErrorMsg((err as Error).message);
                  }
                }}
                className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3"
              >
                {storeData.products.length === 0 && (
                  <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs leading-relaxed">
                    {t(
                      'قائمة هذا المتجر فارغة حالياً (0 وجبات في قاعدة البيانات). أضف وجباتك الفعلية هنا لتظهر مباشرة للعملاء في الموقع والتطبيقات.',
                      'This store currently has 0 meals in this database. Add your real meals here to publish them immediately to web and mobile customers.',
                    )}
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold flex items-center gap-2">
                    <Plus className="w-4 h-4" />
                    <span>{editingProductId ? t('تعديل المنتج', 'Edit Product') : t('إضافة منتج متكامل', 'Add Advanced Product')}</span>
                  </h2>
                  {editingProductId && (
                    <button
                      type="button"
                      onClick={() => setEditingProductId(null)}
                      className="text-xs underline text-stone-500 cursor-pointer"
                    >
                      {t('إلغاء التعديل', 'Cancel')}
                    </button>
                  )}
                </div>

                <input
                  required
                  value={productForm.nameAr}
                  onChange={(e) => setProductForm({ ...productForm, nameAr: e.target.value })}
                  placeholder={t('اسم المنتج بالعربية', 'Product Name (AR)')}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
                />
                <input
                  value={productForm.nameEn}
                  onChange={(e) => setProductForm({ ...productForm, nameEn: e.target.value })}
                  placeholder={t('اسم المنتج بالإنجليزية', 'Product Name (EN)')}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
                />
                <select
                  value={productForm.categoryId}
                  onChange={(e) => setProductForm({ ...productForm, categoryId: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
                >
                  <option value="">{t('اختر التصنيف (تلقائي)', 'Select Category (Auto)')}</option>
                  {storeData.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {isAr ? c.nameAr : c.nameEn}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    required
                    type="number"
                    min="1"
                    value={productForm.price}
                    onChange={(e) => setProductForm({ ...productForm, price: e.target.value })}
                    placeholder={t(`السعر (${currency})`, `Price (${currency})`)}
                    className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm font-mono"
                  />
                  <input
                    type="number"
                    min="0"
                    value={productForm.compareAtPrice}
                    onChange={(e) => setProductForm({ ...productForm, compareAtPrice: e.target.value })}
                    placeholder={t('قبل الخصم', 'Compare Price')}
                    className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm font-mono"
                  />
                  <input
                    required
                    type="number"
                    min="0"
                    value={productForm.stockQty}
                    onChange={(e) => setProductForm({ ...productForm, stockQty: e.target.value })}
                    placeholder={t('المخزون', 'Stock')}
                    className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm font-mono"
                  />
                </div>
                <textarea
                  value={productForm.descriptionAr}
                  onChange={(e) => setProductForm({ ...productForm, descriptionAr: e.target.value })}
                  placeholder={t('وصف المنتج', 'Product description')}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={productForm.ingredientsAr}
                    onChange={(e) => setProductForm({ ...productForm, ingredientsAr: e.target.value })}
                    placeholder={t('المكونات', 'Ingredients')}
                    className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs"
                  />
                  <input
                    value={productForm.allergens}
                    onChange={(e) => setProductForm({ ...productForm, allergens: e.target.value })}
                    placeholder={t('مسببات الحساسية', 'Allergens')}
                    className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs"
                  />
                </div>

                {/* Upload product image */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold block">{t('صورة المنتج', 'Product Image')}</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        try {
                          const res = await uploadFileToApi(file, 'PRODUCT');
                          setProductForm((prev) => ({ ...prev, imageUrl: res.fileUrl }));
                          setSuccessMsg(t('تم رفع صورة المنتج', 'Product image uploaded'));
                        } catch (err) {
                          setErrorMsg((err as Error).message);
                        }
                      }}
                      className="text-xs flex-1"
                    />
                    {productForm.imageUrl && (
                      <button
                        type="button"
                        onClick={() => setProductForm((prev) => ({ ...prev, imageUrl: '' }))}
                        className="px-2 py-1 rounded border border-stone-300 dark:border-[#2A313C] text-[11px] cursor-pointer"
                      >
                        {t('إزالة', 'Clear')}
                      </button>
                    )}
                  </div>
                  {productForm.imageUrl && (
                    <img
                      src={productForm.imageUrl}
                      alt={productForm.nameAr || 'preview'}
                      className="w-20 h-20 rounded-lg object-cover border border-stone-200 dark:border-[#2A313C]"
                    />
                  )}
                </div>

                {/* Product options / add-ons builder */}
                <div className="p-3 bg-stone-50 dark:bg-[#101216] rounded-lg space-y-2 border border-stone-200 dark:border-[#2A313C]">
                  <div className="text-xs font-bold">{t('خيارات وإضافات المنتج (الحجم / الإضافات)', 'Product Options & Add-ons')}</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <input
                      value={optDraft.nameAr}
                      onChange={(e) => setOptDraft({ ...optDraft, nameAr: e.target.value })}
                      placeholder={t('اسم الإضافة', 'Option AR')}
                      className="px-2 py-1.5 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#171B21] rounded text-xs"
                    />
                    <input
                      type="number"
                      value={optDraft.priceDelta}
                      onChange={(e) => setOptDraft({ ...optDraft, priceDelta: e.target.value })}
                      placeholder={t('+ السعر', '+ Price')}
                      className="px-2 py-1.5 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#171B21] rounded text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!optDraft.nameAr.trim()) return;
                        setProductOptions((prev) => [
                          ...prev,
                          {
                            id: `opt-${Date.now()}`,
                            nameAr: optDraft.nameAr.trim(),
                            nameEn: optDraft.nameEn.trim() || optDraft.nameAr.trim(),
                            priceDelta: Number(optDraft.priceDelta) || 0,
                          },
                        ]);
                        setOptDraft({ nameAr: '', nameEn: '', priceDelta: '0' });
                      }}
                      className="px-2 py-1.5 rounded bg-stone-800 text-white text-xs cursor-pointer"
                    >
                      {t('إضافة خيار', 'Add Opt')}
                    </button>
                  </div>
                  {productOptions.map((o) => (
                    <div key={o.id} className="flex items-center justify-between text-xs bg-white dark:bg-[#171B21] px-2 py-1 rounded border border-stone-200 dark:border-[#2A313C]">
                      <span>{o.nameAr} (+{formatMoney(o.priceDelta, lang, currency)})</span>
                      <button
                        type="button"
                        onClick={() => setProductOptions((prev) => prev.filter((x) => x.id !== o.id))}
                        className="text-red-600 cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>

                <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold text-sm cursor-pointer">
                  {editingProductId ? t('تحديث المنتج', 'Update Product') : t('حفظ المنتج في المتجر', 'Save Product')}
                </button>
              </form>
            </div>

            <div className="lg:col-span-7 space-y-3">
              <h2 className="text-base font-bold">{t('قائمة المنتجات الحالية', 'Current Store Products')}</h2>
              {storeData.products.length === 0 ? (
                <div className="p-6 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-[#D4AF37]/40 space-y-2">
                  <div className="text-sm font-bold text-[#A67812] dark:text-[#D4AF37]">
                    {t('ابدأ بإضافة أول صنف لقائمة متجرك', 'Add Your First Menu Item')}
                  </div>
                  <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
                    {t(
                      'أضف الأصناف والأسعار والصور من النموذج المجاور لتظهر مباشرة للعملاء في الموقع وتطبيق العميل وتتمكن من استقبال الطلبات.',
                      'Create your items, prices, and photos using the form to publish them live to the customer web storefront and mobile app.',
                    )}
                  </p>
                </div>
              ) : null}
              {storeData.products.map((prod) => (
                <div key={prod.id} className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    {prod.imageUrl ? (
                      <img src={prod.imageUrl} alt={prod.nameAr} className="w-12 h-12 rounded-lg object-cover border border-stone-200 dark:border-[#2A313C]" />
                    ) : null}
                    <div>
                      <div className="font-bold text-sm">{isAr ? prod.nameAr : prod.nameEn}</div>
                      <div className="text-xs text-stone-500 dark:text-stone-400 font-mono tabular-nums">
                        {formatMoney(prod.price, lang, currency)} · {t('المخزون', 'Stock')}: {prod.stockQty} ·{' '}
                        {prod.isAvailable ? t('متاح', 'Available') : t('موقوف', 'Hidden')}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProductId(prod.id);
                        setProductForm({
                          nameAr: prod.nameAr,
                          nameEn: prod.nameEn,
                          descriptionAr: prod.descriptionAr,
                          ingredientsAr: prod.ingredientsAr || '',
                          allergens: prod.allergens || '',
                          price: prod.price,
                          compareAtPrice: prod.compareAtPrice || '',
                          stockQty: String(prod.stockQty),
                          categoryId: String(prod.categoryId),
                          imageUrl: prod.imageUrl || '',
                        });
                        setProductOptions(prod.optionsJson ?? []);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-stone-300 text-xs font-semibold cursor-pointer"
                    >
                      {t('تعديل', 'Edit')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        setErrorMsg('');
                        try {
                          await apiRequest(`/api/merchant/products/${prod.id}`, {
                            method: 'PATCH',
                            body: { isAvailable: !prod.isAvailable },
                          });
                          setSuccessMsg(
                            prod.isAvailable
                              ? t(`تم إيقاف توفر "${prod.nameAr}"`, `Disabled "${prod.nameEn}"`)
                              : t(`تم تفعيل توفر "${prod.nameAr}"`, `Enabled "${prod.nameEn}"`),
                          );
                          await loadMerchantWorkspace();
                        } catch (err) {
                          setErrorMsg((err as Error).message);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg border border-stone-300 dark:border-[#2A313C] text-xs font-semibold cursor-pointer"
                    >
                      {prod.isAvailable ? t('إيقاف', 'Disable') : t('تفعيل', 'Enable')}
                    </button>
                    <button
                      type="button"
                      data-testid={`merchant-delete-product-${prod.id}`}
                      onClick={async () => {
                        setErrorMsg('');
                        try {
                          await apiRequest(`/api/merchant/products/${prod.id}`, { method: 'DELETE' });
                          setSuccessMsg(t(`تم إلغاء وحذف "${prod.nameAr}" من قائمة المطعم فوراً`, `Removed "${prod.nameEn}" from menu`));
                          await loadMerchantWorkspace();
                        } catch (err) {
                          setErrorMsg((err as Error).message);
                        }
                      }}
                      aria-label={t(`إلغاء وحذف ${prod.nameAr}`, `Delete ${prod.nameEn}`)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-semibold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t('حذف', 'Delete')}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* COUPONS TAB */}
        {tab === 'coupons' && storeData && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  setErrorMsg('');
                  await apiRequest('/api/merchant/coupons', {
                    method: 'POST',
                    body: {
                      storeId: storeData.store?.id,
                      code: newCoupon.code,
                      discountType: newCoupon.discountType,
                      discountValue: Number(newCoupon.discountValue),
                      minOrderAmount: Number(newCoupon.minOrderAmount),
                    },
                  });
                  setNewCoupon({ code: '', discountType: 'PERCENT', discountValue: '15', minOrderAmount: '2000' });
                  setSuccessMsg(t('تم حفظ الكوبون بنجاح', 'Coupon created'));
                  await loadMerchantWorkspace();
                } catch (err) {
                  setErrorMsg((err as Error).message);
                }
              }}
              className="lg:col-span-5 p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3 h-fit"
            >
              <h2 className="text-base font-bold">{t('إنشاء كوبون خاص بالمتجر', 'Create Store Coupon')}</h2>
              <input
                required
                value={newCoupon.code}
                onChange={(e) => setNewCoupon({ ...newCoupon, code: e.target.value })}
                placeholder="STORE15"
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm font-mono uppercase"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newCoupon.discountType}
                  onChange={(e) => setNewCoupon({ ...newCoupon, discountType: e.target.value })}
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
                >
                  <option value="PERCENT">{t('نسبة %', 'Percent %')}</option>
                  <option value="FIXED">{t(`مبلغ ثابت (${currency})`, `Fixed (${currency})`)}</option>
                </select>
                <input
                  required
                  type="number"
                  value={newCoupon.discountValue}
                  onChange={(e) => setNewCoupon({ ...newCoupon, discountValue: e.target.value })}
                  className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm font-mono"
                />
              </div>
              <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold text-xs cursor-pointer">
                {t('حفظ الكوبون', 'Create Coupon')}
              </button>
            </form>

            <div className="lg:col-span-7 space-y-3">
              {storeData.coupons.map((c) => (
                <div key={c.id} className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] flex items-center justify-between text-sm">
                  <div>
                    <span className="font-mono font-bold">{c.code}</span>
                    <span className="mx-2 text-stone-400">·</span>
                    <span>
                      {c.discountValue} {c.discountType === 'PERCENT' ? '%' : currency}
                    </span>
                  </div>
                  <span className="text-xs text-stone-500 dark:text-stone-400 font-mono tabular-nums">
                    {t('مرات الاستخدام', 'Used')}: {c.usedCount}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* STAFF & ACTIVITY LOG TAB */}
        {tab === 'staff' && storeData && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  setErrorMsg('');
                  await apiRequest('/api/merchant/staff', {
                    method: 'POST',
                    body: { ...newStaff, storeId: storeData.store?.id },
                  });
                  setNewStaff({ fullName: '', email: '', password: '', staffRole: 'RECEPTION' });
                  setSuccessMsg(t('تمت إضافة الموظف بنجاح', 'Staff member added'));
                  await loadMerchantWorkspace();
                } catch (err) {
                  setErrorMsg((err as Error).message);
                }
              }}
              className="lg:col-span-5 p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3 h-fit"
            >
              <h2 className="text-base font-bold">{t('إضافة موظف بصلاحيات محددة', 'Add Store Staff & Role')}</h2>
              <input
                required
                value={newStaff.fullName}
                onChange={(e) => setNewStaff({ ...newStaff, fullName: e.target.value })}
                placeholder={t('اسم الموظف', 'Staff Name')}
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
              />
              <input
                required
                type="email"
                value={newStaff.email}
                onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })}
                placeholder={t('البريد الإلكتروني', 'Email')}
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
              />
              <input
                required
                type="password"
                minLength={6}
                value={newStaff.password}
                onChange={(e) => setNewStaff({ ...newStaff, password: e.target.value })}
                placeholder={t('كلمة المرور', 'Password')}
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
              />
              <select
                value={newStaff.staffRole}
                onChange={(e) => setNewStaff({ ...newStaff, staffRole: e.target.value })}
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
              >
                <option value="MANAGER">{t('مدير فرع', 'Branch Manager')}</option>
                <option value="KITCHEN">{t('مسؤول مطبخ KDS', 'Kitchen / KDS')}</option>
                <option value="RECEPTION">{t('استقبال الطلبات', 'Reception / Cashier')}</option>
                <option value="ACCOUNTANT">{t('محاسب', 'Accountant')}</option>
              </select>
              <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-white dark:text-[#101216] font-bold text-xs cursor-pointer">
                {t('إضافة الموظف', 'Add Staff')}
              </button>
            </form>

            <div className="lg:col-span-7 space-y-4">
              <div className="space-y-3">
                {storeData.staff.map((s) => (
                  <div key={s.id} className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] flex items-center justify-between text-sm">
                    <div>
                      <div className="font-bold">{s.fullName}</div>
                      <div className="text-xs text-stone-500 dark:text-stone-400">{s.email}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono">{s.staffRole}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            setErrorMsg('');
                            await apiRequest(`/api/merchant/staff/${s.id}`, {
                              method: 'PATCH',
                              body: { isActive: !s.isActive },
                            });
                            await loadMerchantWorkspace();
                          } catch (err) {
                            setErrorMsg((err as Error).message);
                          }
                        }}
                        className="px-2.5 py-1 rounded border border-stone-300 dark:border-[#2A313C] text-xs cursor-pointer"
                      >
                        {s.isActive ? t('تعطيل', 'Deactivate') : t('تفعيل', 'Activate')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-2">
                <h3 className="text-sm font-bold">{t('سجل نشاط موظفي الفرع', 'Branch Staff Activity Log')}</h3>
                {activityLogs.slice(0, 12).map((log) => (
                  <div key={log.id} className="text-xs text-stone-600 dark:text-stone-300 flex justify-between border-b border-stone-100 dark:border-[#2A313C] pb-1">
                    <span>{log.userName} — <strong className="font-mono">{log.action}</strong></span>
                    <span className="text-stone-400">{new Date(log.createdAt).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* KYC DOCUMENTS TAB */}
        {tab === 'documents' && (
          <div className="max-w-2xl p-6 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-4">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <Upload className="w-5 h-5 text-[#C59B27]" />
              <span>{t('رفع مستندات التوثيق الرسمية (KYC)', 'Upload Merchant KYC Documents')}</span>
            </h2>
            <div className="flex flex-wrap gap-3 items-center">
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
              >
                <option value="COMMERCIAL_REGISTRY">{t('السجل التجاري', 'Commercial Registry')}</option>
                <option value="TAX_CARD">{t('البطاقة الضريبية', 'Tax Card')}</option>
                <option value="OWNER_ID">{t('هوية المالك', 'Owner National ID')}</option>
                <option value="HEALTH_LICENSE">{t('رخصة صحية / بلدية', 'Health / Municipal Permit')}</option>
              </select>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,application/pdf"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const up = await uploadFileToApi(file, 'MERCHANT_KYC');
                    await apiRequest('/api/merchant/documents', {
                      method: 'POST',
                      body: { docType, fileUrl: up.fileUrl },
                    });
                    setSuccessMsg(t('تم رفع المستند بنجاح للمراجعة', 'Document uploaded for admin review'));
                    await loadMerchantWorkspace();
                  } catch (err) {
                    setErrorMsg((err as Error).message);
                  }
                }}
                className="text-xs"
              />
            </div>

            <div className="space-y-2 pt-2">
              {merchantDocs.map((d) => (
                <div key={d.id} className="p-3 rounded-lg bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <div>
                      <span className="font-bold">{d.docType}</span>
                      <button
                        type="button"
                        onClick={() => setPreviewDoc(d)}
                        className="mx-3 underline text-[#A67812] dark:text-[#E6C65A] font-semibold cursor-pointer"
                      >
                        {t('معاينة الملف', 'Preview File')}
                      </button>
                    </div>
                    {d.reviewNote && (
                      <div className="text-[11px] text-stone-500">{t('ملاحظة الإدارة:', 'Admin note:')} {d.reviewNote}</div>
                    )}
                  </div>
                  <span className="font-mono font-bold">{d.status}</span>
                </div>
              ))}
            </div>
            <DocumentPreviewModal doc={previewDoc} isAr={isAr} onClose={() => setPreviewDoc(null)} />
          </div>
        )}

        {/* SETTINGS TAB */}
        {tab === 'settings' && storeData?.store && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                setErrorMsg('');
                await apiRequest('/api/merchant/store', {
                  method: 'PATCH',
                  body: {
                    storeId: storeData.store?.id,
                    workingHours: storeEdit.workingHours,
                    deliveryFee: Number(storeEdit.deliveryFee),
                    minOrderAmount: Number(storeEdit.minOrderAmount),
                    deliveryRadiusKm: Number(storeEdit.deliveryRadiusKm),
                    city: storeEdit.city,
                    district: storeEdit.district,
                    addressText: storeEdit.addressText,
                    lat: storeEdit.lat,
                    lng: storeEdit.lng,
                    isOpen: storeEdit.isOpen,
                    isTemporarilyClosed: storeEdit.isTemporarilyClosed,
                    closureReason: storeEdit.closureReason,
                    imageUrl: storeEdit.imageUrl,
                  },
                });
                storeEditDirtyRef.current = false;
                const okMsg = t(
                  `تم حفظ إعدادات الفرع والموقع (${storeEdit.lat.toFixed(5)}, ${storeEdit.lng.toFixed(5)}) بنجاح`,
                  `Store settings & GPS saved (${storeEdit.lat.toFixed(5)}, ${storeEdit.lng.toFixed(5)})`,
                );
                setSuccessMsg(okMsg);
                pushToast('success', okMsg);
                await loadMerchantWorkspace();
              } catch (err) {
                setErrorMsg((err as Error).message);
              }
            }}
            className="max-w-3xl p-6 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-4"
          >
            <h2 className="text-lg font-bold">{t('إعدادات المتجر والموقع الجغرافي وساعات العمل', 'Store Location, Hours & Delivery Rules')}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs space-y-1">
                <span>{t('المدينة', 'City')}</span>
                <input
                  value={storeEdit.city}
                  onChange={(e) => setStoreEdit({ ...storeEdit, city: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
                />
              </label>
              <label className="text-xs space-y-1">
                <span>{t('المديرية / الحي', 'District')}</span>
                <input
                  value={storeEdit.district}
                  onChange={(e) => setStoreEdit({ ...storeEdit, district: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
                />
              </label>
            </div>
            <label className="block text-xs space-y-1">
              <span>{t('العنوان التفصيلي', 'Full Address')}</span>
              <input
                value={storeEdit.addressText}
                onChange={(e) => setStoreEdit({ ...storeEdit, addressText: e.target.value })}
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
              />
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="text-xs space-y-1">
                <span>{t('ساعات العمل', 'Working Hours')}</span>
                <input
                  value={storeEdit.workingHours}
                  onChange={(e) => setStoreEdit({ ...storeEdit, workingHours: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
                />
              </label>
              <label className="text-xs space-y-1">
                <span>{t(`رسوم التوصيل (${currency})`, `Delivery Fee (${currency})`)}</span>
                <input
                  type="number"
                  value={storeEdit.deliveryFee}
                  onChange={(e) => setStoreEdit({ ...storeEdit, deliveryFee: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm font-mono"
                />
              </label>
              <label className="text-xs space-y-1">
                <span>{t(`الحد الأدنى (${currency})`, `Min Order (${currency})`)}</span>
                <input
                  type="number"
                  value={storeEdit.minOrderAmount}
                  onChange={(e) => setStoreEdit({ ...storeEdit, minOrderAmount: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm font-mono"
                />
              </label>
              <label className="text-xs space-y-1">
                <span>{t('نطاق التوصيل كم', 'Radius KM')}</span>
                <input
                  type="number"
                  value={storeEdit.deliveryRadiusKm}
                  onChange={(e) => setStoreEdit({ ...storeEdit, deliveryRadiusKm: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm font-mono"
                />
              </label>
            </div>

            <div className="space-y-2 p-3.5 rounded-xl border border-stone-200 dark:border-[#2A313C] bg-stone-50 dark:bg-[#101216]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-[#D4AF37]" />
                  <span>{t('تحديد موقع الفرع (GPS سريع أو النقر على الخريطة)', 'Set branch location (Fast GPS or click map)')}</span>
                </div>
                <button
                  type="button"
                  disabled={gpsBusy}
                  onClick={() =>
                    captureCurrentGps((lat, lng) => {
                      storeEditDirtyRef.current = true;
                      setStoreEdit((prev) => ({ ...prev, lat, lng }));
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#0D0E11] text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  <LocateFixed className="w-3.5 h-3.5" />
                  <span>
                    {gpsBusy
                      ? t('جاري تحديد موقعك...', 'Locating...')
                      : t('تحديد موقعي الحالي بالـ GPS', 'Detect My GPS Location')}
                  </span>
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600 dark:text-stone-400">
                <span className="font-mono">
                  {t('الإحداثيات:', 'Coords:')}{' '}
                  <span dir="ltr" className="inline-block">
                    {Number(storeEdit.lat).toFixed(6)}, {Number(storeEdit.lng).toFixed(6)}
                  </span>
                </span>
                {gpsAccuracyMeters ? (
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    {t(`دقة GPS: ±${gpsAccuracyMeters}م`, `GPS Accuracy: ±${gpsAccuracyMeters}m`)}
                  </span>
                ) : Math.abs(storeEdit.lat - 15.3694) < 0.0005 && Math.abs(storeEdit.lng - 44.191) < 0.0005 ? (
                  <span className="text-amber-600 dark:text-amber-400 font-semibold">
                    {t('موقع افتراضي — يرجى التقاط GPS أو النقر على الخريطة ثم حفظ الإعدادات', 'Default pin — capture GPS or click map, then Save')}
                  </span>
                ) : null}
              </div>
              {gpsFeedback && (
                <div className={`text-[11px] ${gpsFeedback.kind === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                  {gpsFeedback.text}
                </div>
              )}
              <LiveMap
                center={[storeEdit.lat, storeEdit.lng]}
                markers={[{ id: 'store-pin', lat: storeEdit.lat, lng: storeEdit.lng, label: storeData.store.nameAr, kind: 'branch' }]}
                lang={lang}
                heightClass="h-60"
                interactivePick
                onPickLocation={(lat, lng) => {
                  storeEditDirtyRef.current = true;
                  setStoreEdit((prev) => ({ ...prev, lat, lng }));
                  setGpsAccuracyMeters(null);
                  setGpsFeedback({
                    kind: 'ok',
                    text: t(`تم تحديد الموقع (${lat.toFixed(5)}, ${lng.toFixed(5)}) — اضغط «حفظ الإعدادات» لتأكيده.`, `Pinned (${lat.toFixed(5)}, ${lng.toFixed(5)}) — press Save Changes.`),
                  });
                }}
              />
            </div>

            <div className="flex flex-wrap gap-6 pt-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={storeEdit.isOpen} onChange={(e) => setStoreEdit({ ...storeEdit, isOpen: e.target.checked })} />
                <span>{t('المتجر مفتوح ويستقبل الطلبات', 'Store is open')}</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={storeEdit.isTemporarilyClosed}
                  onChange={(e) => setStoreEdit({ ...storeEdit, isTemporarilyClosed: e.target.checked })}
                />
                <span>{t('إغلاق مؤقت (ذروة / جرد)', 'Temporary pause')}</span>
              </label>
            </div>

            {storeEdit.isTemporarilyClosed && (
              <input
                value={storeEdit.closureReason}
                onChange={(e) => setStoreEdit({ ...storeEdit, closureReason: e.target.value })}
                placeholder={t('سبب الإغلاق المؤقت (يظهر للعملاء)', 'Closure reason')}
                className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs"
              />
            )}

            <button type="submit" className="px-6 py-2.5 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold text-sm cursor-pointer">
              {t('حفظ الإعدادات', 'Save Changes')}
            </button>
          </form>
        )}

        {/* REPORTS & FINANCIAL LEDGER TAB */}
        {tab === 'reports' && storeData?.stats && (
          <div className="p-6 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">{t('السجل المالي والعمولات وطلبات السحب', 'Merchant Ledger, Payouts & CSV Export')}</h2>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const sid = storeData.store?.id ?? '';
                    await downloadAuthenticatedCsv(
                      `/api/merchant/finance?storeId=${sid}&format=csv`,
                      `wesal-merchant-ledger-${sid || 'store'}.csv`,
                    );
                  } catch (err) {
                    pushToast('error', (err as Error).message);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold cursor-pointer"
              >
                {t('تصدير كشف الحساب CSV', 'Export CSV Ledger')}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
              <div className="p-4 rounded-lg bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C]">
                <div className="text-xs text-stone-500 dark:text-stone-400">{t('إجمالي مبيعات الطلبات المسلمة', 'Delivered Gross Sales')}</div>
                <div className="text-xl font-bold font-mono tabular-nums mt-1">{formatMoney(storeData.stats.grossSales, lang, currency)}</div>
              </div>
              <div className="p-4 rounded-lg bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C]">
                <div className="text-xs text-stone-500 dark:text-stone-400">{t('عمولة المنصة', 'Platform Commission')}</div>
                <div className="text-xl font-bold font-mono tabular-nums mt-1">{formatMoney(storeData.stats.totalCommission, lang, currency)}</div>
              </div>
              <div className="p-4 rounded-lg bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C]">
                <div className="text-xs text-stone-500 dark:text-stone-400">{t('صافي التاجر المكتسب', 'Total Net Merchant Earnings')}</div>
                <div className="text-xl font-bold font-mono tabular-nums mt-1">{formatMoney(storeData.stats.netEarnings, lang, currency)}</div>
              </div>
              <div className="p-4 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-[#D4AF37]/50">
                <div className="text-xs text-stone-600 dark:text-amber-200/80">{t('الرصيد المتاح للسحب الآن', 'Available Balance for Payout')}</div>
                <div className="text-xl font-bold font-mono tabular-nums mt-1 text-[#A67812] dark:text-[#D4AF37]">{formatMoney(availableBalance, lang, currency)}</div>
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (payoutSubmitting) return;
                setErrorMsg('');
                setSuccessMsg('');
                const amountNum = Number(payoutForm.amount);
                if (!Number.isFinite(amountNum) || amountNum <= 0) {
                  setErrorMsg(t('يرجى إدخال مبلغ سحب صحيح', 'Please enter a valid payout amount'));
                  return;
                }
                setPayoutSubmitting(true);
                try {
                  await apiRequest('/api/merchant/payout-request', {
                    method: 'POST',
                    body: {
                      storeId: storeData.store?.id,
                      amount: amountNum,
                      method: payoutForm.method,
                      accountInfo: payoutForm.accountInfo,
                    },
                  });
                  setPayoutForm({ amount: '', method: 'BANK_TRANSFER', accountInfo: '' });
                  setSuccessMsg(t('تم إرسال طلب صرف المستحقات للإدارة للمراجعة والاعتماد', 'Payout request sent to Admin for approval'));
                  pushToast('success', t('تم إرسال طلب السحب للإدارة', 'Payout request submitted'));
                  await loadMerchantWorkspace();
                } catch (err) {
                  setErrorMsg((err as Error).message);
                } finally {
                  setPayoutSubmitting(false);
                }
              }}
              className="p-4 rounded-xl bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C] grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
            >
              <div>
                <label className="block text-xs font-semibold mb-1">{t(`مبلغ السحب (${currency})`, `Payout Amount (${currency})`)}</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={payoutForm.amount}
                  onChange={(e) => setPayoutForm((p) => ({ ...p, amount: e.target.value }))}
                  placeholder={String(availableBalance || 1000)}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#171B21] rounded-lg text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">{t('وسيلة الاستلام', 'Method')}</label>
                <select
                  value={payoutForm.method}
                  onChange={(e) => setPayoutForm((p) => ({ ...p, method: e.target.value }))}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#171B21] rounded-lg text-xs"
                >
                  <option value="BANK_TRANSFER">{t('تحويل بنكي / الكريمي', 'Bank / Kuraimi Transfer')}</option>
                  <option value="WALLET_TRANSFER">{t('حوالة محفظة إلكترونية', 'Wallet Transfer')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">{t('رقم الحساب أو الجوال', 'Account / Reference')}</label>
                <input
                  value={payoutForm.accountInfo}
                  onChange={(e) => setPayoutForm((p) => ({ ...p, accountInfo: e.target.value }))}
                  placeholder={t('مثال: 77xxxxxxx أو رقم الحساب', 'Account or phone')}
                  className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#171B21] rounded-lg text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={payoutSubmitting || availableBalance <= 0}
                className="py-2 px-4 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold cursor-pointer disabled:opacity-40"
              >
                {payoutSubmitting ? t('جاري الإرسال...', 'Sending...') : t('طلب سحب المستحقات', 'Request Payout')}
              </button>
            </form>

            {settlements.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-bold">{t('التسويات المالية وطلبات الصرف', 'Settlements & Payout Requests')}</h3>
                {settlements.map((st) => (
                  <div key={st.id} className="p-3 rounded-lg bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C] flex justify-between items-center text-xs">
                    <span>#{st.id} · {new Date(st.createdAt).toLocaleDateString()}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold">{formatMoney(st.netPayout ?? st.netAmount ?? 0, lang, currency)}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          st.status === 'PAID'
                            ? 'bg-emerald-100 text-emerald-800'
                            : st.status === 'REJECTED'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {st.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Printable Order Receipt (visible only on print or modal preview) */}
      {printOrder && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 print:static print:bg-white print:p-0">
          <div className="bg-white dark:bg-[#171B21] rounded-xl p-6 max-w-sm w-full space-y-3 border border-stone-200 dark:border-[#2A313C] print:border-none print:max-w-none print:bg-white print:text-black">
            <div className="text-center border-b border-dashed border-stone-300 dark:border-[#2A313C] pb-3">
              <div className="font-bold text-base">{storeData?.store?.nameAr}</div>
              <div className="text-xs text-stone-500 dark:text-stone-400">{printOrder.orderNumber}</div>
              <div className="text-[11px] text-stone-400">{new Date(printOrder.createdAt).toLocaleString()}</div>
            </div>
            <div className="space-y-1 text-xs">
              {(printOrder.items ?? []).map((it) => (
                <div key={it.id} className="flex justify-between">
                  <span>{it.quantity} × {it.productNameAr}</span>
                  <span className="font-mono">{formatMoney(it.lineTotal, lang, printOrder.currencyCode || currency)}</span>
                </div>
              ))}
            </div>
            <div className="border-t border-dashed border-stone-300 dark:border-[#2A313C] pt-2 text-xs space-y-1">
              <div className="flex justify-between font-bold">
                <span>{t('الإجمالي', 'Total')}</span>
                <span className="font-mono">{formatMoney(printOrder.totalAmount, lang, printOrder.currencyCode || currency)}</span>
              </div>
              <div>{t('الدفع:', 'Payment:')} {printOrder.paymentMethod}</div>
              <div>{t('العنوان:', 'Address:')} {printOrder.deliveryAddressText}</div>
            </div>
            <div className="flex gap-2 pt-3 print:hidden">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold cursor-pointer"
              >
                {t('طباعة الآن', 'Print')}
              </button>
              <button
                type="button"
                onClick={() => setPrintOrder(null)}
                className="px-4 py-2 rounded-lg border border-stone-300 dark:border-[#2A313C] text-xs cursor-pointer"
              >
                {t('إغلاق', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Order Chat Modal */}
      {chatOrder && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 print:hidden">
          <div className="bg-white dark:bg-[#171B21] border border-stone-200 dark:border-[#2A313C] rounded-xl p-5 max-w-md w-full space-y-3">
            <div className="flex justify-between items-center gap-2">
              <h3 className="font-bold text-sm truncate">{t('محادثة الطلب', 'Order Chat')} #{chatOrder.orderNumber}</h3>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  title={t('اتصال صوتي داخلي', 'In-app voice call')}
                  onClick={() => void triggerOrderCall(chatOrder.id, 'audio')}
                  className="p-1.5 rounded-lg border border-[#D4AF37]/60 text-[#9A7410] dark:text-[#E6C65A] cursor-pointer"
                >
                  <Phone className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title={t('مكالمة مرئية داخلية', 'In-app video call')}
                  onClick={() => void triggerOrderCall(chatOrder.id, 'video')}
                  className="p-1.5 rounded-lg bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] cursor-pointer"
                >
                  <Video className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => setChatOrder(null)} className="text-stone-500 p-1 cursor-pointer">✕</button>
              </div>
            </div>
            <div className="max-h-60 overflow-y-auto space-y-2 bg-stone-50 dark:bg-[#101216] p-3 rounded-lg text-xs">
              {chatMessages.map((m) => (
                <div key={m.id}>
                  <strong>{m.senderName} ({m.senderRole}):</strong> {m.message}
                </div>
              ))}
            </div>
            <form onSubmit={sendChat} className="flex gap-2">
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={t('اكتب رسالة...', 'Write a message...')}
                className="flex-1 px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-xs"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold cursor-pointer">
                {t('إرسال', 'Send')}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Create New Branch / Store Modal */}
      {branchModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 print:hidden">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                setErrorMsg('');
                await apiRequest('/api/merchant/stores', {
                  method: 'POST',
                  body: {
                    ...newBranch,
                    deliveryFee: Number(newBranch.deliveryFee),
                    minOrderAmount: Number(newBranch.minOrderAmount),
                    zoneId: zones.find((z) => z.city === newBranch.city)?.id,
                  },
                });
                setBranchModalOpen(false);
                setSuccessMsg(t('تم إنشاء الفرع الجديد بنجاح', 'New branch created'));
                await loadMerchantWorkspace();
              } catch (err) {
                setErrorMsg((err as Error).message);
              }
            }}
            className="bg-white dark:bg-[#171B21] border border-stone-200 dark:border-[#2A313C] rounded-xl p-6 max-w-lg w-full space-y-3"
          >
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-base">{t('إنشاء فرع أو متجر جديد', 'Create New Branch / Store')}</h3>
              <button type="button" onClick={() => setBranchModalOpen(false)} className="text-stone-500 cursor-pointer">✕</button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                value={newBranch.nameAr}
                onChange={(e) => setNewBranch({ ...newBranch, nameAr: e.target.value })}
                placeholder={t('اسم الفرع بالعربية', 'Branch Name (AR)')}
                className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
              />
              <input
                value={newBranch.nameEn}
                onChange={(e) => setNewBranch({ ...newBranch, nameEn: e.target.value })}
                placeholder={t('اسم الفرع بالإنجليزية', 'Branch Name (EN)')}
                className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={newBranch.city}
                onChange={(e) => setNewBranch({ ...newBranch, city: e.target.value })}
                className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
              >
                {zones.map((z) => (
                  <option key={z.id} value={z.city}>
                    {isAr ? z.nameAr : z.nameEn}
                  </option>
                ))}
              </select>
              <select
                value={newBranch.type}
                onChange={(e) => setNewBranch({ ...newBranch, type: e.target.value })}
                className="px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
              >
                <option value="restaurant">{t('مطعم', 'Restaurant')}</option>
                <option value="grocery">{t('تموينات', 'Grocery')}</option>
                <option value="pharmacy">{t('صيدلية', 'Pharmacy')}</option>
                <option value="retail">{t('متجر تجزئة', 'Retail')}</option>
              </select>
            </div>
            <input
              required
              value={newBranch.addressText}
              onChange={(e) => setNewBranch({ ...newBranch, addressText: e.target.value })}
              placeholder={t('العنوان التفصيلي للفرع', 'Branch address')}
              className="w-full px-3 py-2 border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] rounded-lg text-sm"
            />
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span dir="ltr" className="font-mono text-stone-600 dark:text-stone-400">
                  {Number(newBranch.lat).toFixed(6)}, {Number(newBranch.lng).toFixed(6)}
                </span>
                <button
                  type="button"
                  disabled={gpsBusy}
                  onClick={() =>
                    captureCurrentGps((lat, lng) => {
                      setNewBranch((prev) => ({ ...prev, lat, lng }));
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold cursor-pointer disabled:opacity-60"
                >
                  <LocateFixed className="w-3.5 h-3.5" />
                  <span>{gpsBusy ? t('جاري التحديد...', 'Locating...') : t('موقعي الحالي GPS', 'My GPS')}</span>
                </button>
              </div>
              <LiveMap
                center={[newBranch.lat, newBranch.lng]}
                markers={[{ id: 'new-br', lat: newBranch.lat, lng: newBranch.lng, label: newBranch.nameAr || 'New Branch', kind: 'branch' }]}
                lang={lang}
                heightClass="h-44"
                interactivePick
                onPickLocation={(lat, lng) => setNewBranch((prev) => ({ ...prev, lat, lng }))}
              />
            </div>
            <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold text-sm cursor-pointer">
              {t('إنشاء الفرع', 'Create Branch')}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
