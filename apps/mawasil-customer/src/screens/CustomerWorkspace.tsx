import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import {
  ApiError,
  apiRequest,
  enqueueOfflineAction,
  flushOfflineQueue,
  getApiBaseUrl,
  getOfflineQueueCount,
  invalidateApiCache,
  pingServerHealth,
  readCachedGet,
  subscribeConnectionState,
  subscribeRealtimeEvents,
  type RealtimeConnectionState,
} from '../api/client';
import {
  authenticateWithDeviceBiometrics,
  checkBiometricAvailability,
  disableDeviceBiometrics,
  enrollDeviceBiometrics,
  type BiometricAvailability,
} from '../services/biometrics';
import {
  createCoalescedRunner,
  filterCustomerMenuProducts,
  filterVisibleCustomerStores,
  isStoreDetailRemovedError,
  resolveStoreMenuViewState,
  shouldApplyCatalogResponse,
  syncOpenStoreStatus,
} from '../services/liveCatalogSync';
import {
  SUPPORT_ATTRIBUTION_AR,
  SUPPORT_ATTRIBUTION_EN,
  SUPPORT_PHONE,
  SUPPORT_TEL,
  SUPPORT_WHATSAPP,
  UI_IMAGES,
  formatYER,
  getThemeColors,
  resolveCatalogImage,
  type ThemeMode,
} from '../theme';
import type {
  AuthUser,
  CategoryItem,
  CouponOffer,
  CustomerAddress,
  DeliveryZone,
  NotificationItem,
  NotificationPreferences,
  OrderMessage,
  OrderRecord,
  ProductItem,
  PromoBanner,
  ReorderResponse,
  StoreItem,
  SupportTicket,
  WalletRecord,
  WalletTransaction,
} from '../types';
import { AuthGate } from './AuthGate';
import { AnimatedSideDrawer } from '../components/AnimatedSideDrawer';
import { LiveRouteMap } from '../components/LiveRouteMap';
import {
  isAlertSoundMuted,
  setAlertSoundMuted,
  triggerAlertFeedback,
} from '../services/alertFeedback';

type TabKey = 'home' | 'cart' | 'orders' | 'favorites' | 'account';

interface CartLine {
  store: StoreItem;
  product: ProductItem;
  quantity: number;
  selectedOptionIds: string[];
}

interface CustomerWorkspaceProps {
  user: AuthUser | null;
  lang: 'ar' | 'en';
  themeMode: ThemeMode;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onAuthenticated: (user: AuthUser) => void;
  onLogout: () => Promise<void>;
}

const STATUS_AR: Record<string, string> = {
  PENDING: 'بانتظار قبول المتجر',
  ACCEPTED: 'تم قبول الطلب',
  PREPARING: 'جاري التحضير',
  READY_FOR_PICKUP: 'جاهز لاستلام المندوب',
  COURIER_ASSIGNED: 'تم تعيين المندوب',
  PICKED_UP: 'تم استلام الطلب من المتجر',
  ON_THE_WAY: 'في الطريق إليك',
  DELIVERED: 'تم التسليم بنجاح',
  FAILED: 'تعذر التسليم',
  REFUND_PENDING: 'بانتظار الاسترداد',
  REFUNDED: 'تم الاسترداد',
  CANCELLED: 'ملغي',
  REJECTED: 'مرفوض',
};

export function CustomerWorkspace({
  user,
  lang,
  themeMode,
  onToggleTheme,
  onToggleLang,
  onAuthenticated,
  onLogout,
}: CustomerWorkspaceProps) {
  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);
  const c = getThemeColors(themeMode);

  const [tab, setTab] = useState<TabKey>('home');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [bannerError, setBannerError] = useState('');
  const [bannerSuccess, setBannerSuccess] = useState('');
  const [serverOnline, setServerOnline] = useState(true);
  const [connState, setConnState] = useState<RealtimeConnectionState>('connecting');
  const [catalogNetworkError, setCatalogNetworkError] = useState('');
  const [ordersNetworkError, setOrdersNetworkError] = useState('');
  const [queuedCount, setQueuedCount] = useState(0);
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notifModalOpen, setNotifModalOpen] = useState(false);
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [soundMuted, setSoundMuted] = useState(false);
  const [delayAlertBanner, setDelayAlertBanner] = useState<{
    orderId: number;
    orderNumber: string;
    title: string;
    body: string;
  } | null>(null);

  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [coupons, setCoupons] = useState<CouponOffer[]>([]);
  const [promos, setPromos] = useState<PromoBanner[]>([]);

  const [searchQ, setSearchQ] = useState('');
  const [activeType, setActiveType] = useState<string>('all');
  const [selectedZoneId, setSelectedZoneId] = useState<number | null>(null);
  const [sortMode, setSortMode] = useState<'default' | 'fastest' | 'lowestFee' | 'topRated' | 'openNow'>('default');

  const [selectedStoreSlug, setSelectedStoreSlug] = useState<string | null>(null);
  const [storeDetail, setStoreDetail] = useState<{
    store: StoreItem;
    categories: CategoryItem[];
    products: ProductItem[];
  } | null>(null);
  const [activeStoreCatId, setActiveStoreCatId] = useState<number | 'all'>('all');
  const [menuSearch, setMenuSearch] = useState('');
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailRefreshing, setDetailRefreshing] = useState(false);
  const [detailLoadedSlug, setDetailLoadedSlug] = useState<string | null>(null);
  const [detailNetworkError, setDetailNetworkError] = useState('');
  const [catalogUpdateNotice, setCatalogUpdateNotice] = useState<string>('');
  const [optionProduct, setOptionProduct] = useState<ProductItem | null>(null);
  const [optionSelections, setOptionSelections] = useState<string[]>([]);
  const [optionQty, setOptionQty] = useState(1);
  const [optionNote, setOptionNote] = useState('');

  const [cart, setCart] = useState<CartLine[]>([]);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'COD' | 'WALLET'>('COD');
  const [deliveryPref, setDeliveryPref] = useState<'HAND_TO_ME' | 'LEAVE_AT_DOOR'>('HAND_TO_ME');
  const [noCutlery, setNoCutlery] = useState(false);
  const [tipAmount, setTipAmount] = useState<number>(0);
  const [scheduledSlot, setScheduledSlot] = useState<string>('ASAP');
  const [orderNotes, setOrderNotes] = useState('');
  const [claimingGuaranteeId, setClaimingGuaranteeId] = useState<number | null>(null);
  const [quoteData, setQuoteData] = useState<{
    distanceKm: number;
    promisedMinutes?: number;
    pricing: {
      subtotal: number;
      deliveryFee: number;
      discountAmount: number;
      tipAmount?: number;
      totalAmount: number;
      couponApplied?: boolean;
      couponError?: string;
    };
  } | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState<number | null>(null);
  const [inlineAddr, setInlineAddr] = useState({
    label: 'المنزل',
    city: 'صنعاء',
    district: 'حدة',
    street: 'شارع حدة الرئيسي',
    building: '',
    lat: 15.3547,
    lng: 44.2066,
  });
  const [placingOrder, setPlacingOrder] = useState(false);

  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [favorites, setFavorites] = useState<StoreItem[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [wallet, setWallet] = useState<WalletRecord | null>(null);
  const [walletTxs, setWalletTxs] = useState<WalletTransaction[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifCategory, setNotifCategory] = useState<'ALL' | 'ORDER' | 'DELAY' | 'OTHER'>('ALL');
  const [showNotifPrefs, setShowNotifPrefs] = useState(false);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>({
    ordersEnabled: true,
    delaysEnabled: true,
    chatEnabled: true,
    promotionsEnabled: true,
    walletEnabled: true,
    supportEnabled: true,
    systemAlertsEnabled: true,
    soundEnabled: true,
    pushEnabled: true,
  });
  const [loyalty, setLoyalty] = useState<{ loyaltyPoints: number; tier: string; nextTierAt: number | null; pointsToNextTier: number } | null>(null);
  const [sessionsList, setSessionsList] = useState<Array<{ id: number; userAgent?: string | null; ipAddress?: string | null; createdAt: string; revokedAt?: string | null }>>([]);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [bioAvail, setBioAvail] = useState<BiometricAvailability | null>(null);

  const [activeOrderModal, setActiveOrderModal] = useState<OrderRecord | null>(null);
  const [orderMessages, setOrderMessages] = useState<OrderMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  // Reorder diff warning modal
  const [reorderPreview, setReorderPreview] = useState<ReorderResponse | null>(null);

  // Security gate before sensitive profile changes when device has no enrolled biometrics
  const [profileVerifyOpen, setProfileVerifyOpen] = useState(false);
  const [profileVerifyPass, setProfileVerifyPass] = useState('');

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [addrFormVisible, setAddrFormVisible] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileForm, setProfileForm] = useState({ fullName: user?.fullName || '', phone: user?.phone || '', avatarUrl: user?.avatarUrl || '' });
  const [ticketForm, setTicketForm] = useState<{ subject: string; message: string; category: string; orderId?: number | null }>({
    subject: '',
    message: '',
    category: 'GENERAL',
    orderId: null,
  });
  const [submittingTicket, setSubmittingTicket] = useState(false);

  // Auto-dismissing sleek toast banners
  useEffect(() => {
    if (!bannerSuccess) return;
    const timer = setTimeout(() => setBannerSuccess(''), 3500);
    return () => clearTimeout(timer);
  }, [bannerSuccess]);

  useEffect(() => {
    if (!bannerError) return;
    const timer = setTimeout(() => setBannerError(''), 5500);
    return () => clearTimeout(timer);
  }, [bannerError]);

  const catalogLoadedFreshRef = useRef(false);
  const selectedStoreSlugRef = useRef<string | null>(null);
  const catalogReqSeqRef = useRef(0);
  const latestCatalogSeqRef = useRef(0);
  const detailReqSeqRef = useRef(0);
  const latestDetailSeqRef = useRef(0);
  const storesRef = useRef<StoreItem[]>([]);
  const catalogSyncRunnerRef = useRef<ReturnType<typeof createCoalescedRunner> | null>(null);

  useEffect(() => {
    selectedStoreSlugRef.current = selectedStoreSlug;
    if (selectedStoreSlug === null) {
      setDetailLoadedSlug(null);
      setDetailNetworkError('');
      setDetailLoading(false);
      setDetailRefreshing(false);
    }
  }, [selectedStoreSlug]);

  useEffect(() => {
    storesRef.current = stores;
  }, [stores]);

  const loadPublicCatalog = useCallback(async (forceFresh = true) => {
    if (forceFresh) {
      await invalidateApiCache('/api/public/');
    }
    const reqSeq = ++catalogReqSeqRef.current;
    const params = new URLSearchParams();
    if (searchQ.trim()) params.set('q', searchQ.trim());
    if (activeType !== 'all') params.set('type', activeType);
    if (selectedZoneId) params.set('zoneId', String(selectedZoneId));

    const reqOpts = { swr: !forceFresh };
    const queryStr = params.toString();
    const storesPath = queryStr ? `/api/public/stores?${queryStr}` : '/api/public/stores';
    try {
      const [zRes, sRes, oRes] = await Promise.all([
        apiRequest<{ zones: DeliveryZone[] }>('/api/public/zones', reqOpts),
        apiRequest<{ stores: StoreItem[] }>(storesPath, reqOpts),
        apiRequest<{ coupons: CouponOffer[]; promotions: PromoBanner[] }>('/api/public/offers', reqOpts),
      ]);
      if (!shouldApplyCatalogResponse(reqSeq, latestCatalogSeqRef.current)) return;
      latestCatalogSeqRef.current = reqSeq;
      catalogLoadedFreshRef.current = true;
      setCatalogNetworkError('');
      const visibleStores = filterVisibleCustomerStores(sRes.stores ?? []);
      setZones(zRes.zones ?? []);
      setStores(visibleStores);
      setStoreDetail((prev) => {
        if (!prev) return prev;
        const syncedStore = syncOpenStoreStatus(prev.store, visibleStores);
        return syncedStore === prev.store ? prev : { ...prev, store: syncedStore };
      });
      setCoupons(oRes.coupons ?? []);
      setPromos(oRes.promotions ?? []);
    } catch (err) {
      if (!shouldApplyCatalogResponse(reqSeq, latestCatalogSeqRef.current)) return;
      const msg = (err as Error)?.message || 'تعذر تحميل بيانات المتاجر، تحقق من الاتصال وحاول مجدداً.';
      setCatalogNetworkError(msg);
      throw err;
    }
  }, [searchQ, activeType, selectedZoneId]);

  const loadStoreDetailFresh = useCallback(
    async (slug: string, options: { silent?: boolean; manualRefresh?: boolean } = {}) => {
      const { silent = true, manualRefresh = false } = options;
      const reqSeq = ++detailReqSeqRef.current;
      if (manualRefresh) {
        setDetailRefreshing(true);
      } else if (!silent) {
        setDetailLoading(true);
      }
      if (!silent || manualRefresh) {
        setDetailNetworkError('');
      }
      try {
        await invalidateApiCache(`/api/public/stores/${encodeURIComponent(slug)}`);
        const res = await apiRequest<{ store: StoreItem; categories: CategoryItem[]; products: ProductItem[] }>(
          `/api/public/stores/${encodeURIComponent(slug)}`,
          { swr: false },
        );
        if (selectedStoreSlugRef.current !== slug) return;
        if (!shouldApplyCatalogResponse(reqSeq, latestDetailSeqRef.current)) return;
        latestDetailSeqRef.current = reqSeq;

        if (filterVisibleCustomerStores([res.store]).length === 0) {
          setStores((prev) => prev.filter((s) => s.slug !== slug && s.id !== res.store.id));
          selectedStoreSlugRef.current = null;
          setSelectedStoreSlug(null);
          setStoreDetail(null);
          setDetailLoadedSlug(null);
          setDetailNetworkError('');
          setBannerError(
            t('لم يعد هذا المتجر متاحاً أو معتمداً للطلب حالياً.', 'This store is no longer approved or available for ordering.'),
          );
          return;
        }

        const syncedStore = syncOpenStoreStatus(res.store, storesRef.current);
        const visibleProducts = filterCustomerMenuProducts(res.products ?? []);
        setDetailNetworkError('');
        setDetailLoadedSlug(slug);
        setStoreDetail({
          store: syncedStore,
          categories: res.categories ?? [],
          products: visibleProducts,
        });
      } catch (err) {
        if (selectedStoreSlugRef.current !== slug) return;
        if (!shouldApplyCatalogResponse(reqSeq, latestDetailSeqRef.current)) return;
        if (isStoreDetailRemovedError(err)) {
          setStores((prev) => prev.filter((s) => s.slug !== slug));
          selectedStoreSlugRef.current = null;
          setSelectedStoreSlug(null);
          setStoreDetail(null);
          setDetailLoadedSlug(null);
          setDetailNetworkError('');
          setBannerError(
            t('لم يعد هذا المتجر متاحاً أو معتمداً للطلب حالياً.', 'This store is no longer approved or available for ordering.'),
          );
          return;
        }
        const msg = (err as Error)?.message || t('تعذر تحميل قائمة المتجر، تحقق من الاتصال وحاول مجدداً.', 'Could not load store menu. Check your connection and retry.');
        setDetailNetworkError(msg);
      } finally {
        if (detailReqSeqRef.current === reqSeq || selectedStoreSlugRef.current !== slug) {
          setDetailLoading(false);
          setDetailRefreshing(false);
        }
      }
    },
    [t],
  );

  const loadCustomerData = useCallback(async (forceFresh = false) => {
    if (!user) {
      setAddresses([]);
      setSelectedAddressId(null);
      setFavorites([]);
      setOrders([]);
      setOrdersNetworkError('');
      setWallet(null);
      setWalletTxs([]);
      setLoyalty(null);
      setSessionsList([]);
      setBioAvail(null);
      setActiveOrderModal(null);
      setTickets([]);
      setNotifications([]);
      return;
    }
    if (forceFresh) {
      await Promise.all([
        invalidateApiCache('/api/customer/'),
        invalidateApiCache('/api/notifications'),
        invalidateApiCache('/api/support/'),
      ]);
    }
    const reqOpts = { swr: !forceFresh };
    let ordersFailedMsg = '';
    const [addrRes, favRes, ordRes, walRes, tktRes, notifRes, prefRes, loyRes, sessRes, bio] = await Promise.all([
      apiRequest<{ addresses: CustomerAddress[] }>('/api/customer/addresses', reqOpts).catch(() => ({ addresses: [] })),
      apiRequest<{ favorites: StoreItem[] }>('/api/customer/favorites', reqOpts).catch(() => ({ favorites: [] })),
      apiRequest<{ orders: OrderRecord[] }>('/api/customer/orders', reqOpts).catch((err) => {
        ordersFailedMsg = (err as Error)?.message || 'تعذر تحميل الطلبات، تحقق من الاتصال وحاول مجدداً.';
        return null;
      }),
      apiRequest<{ wallet: WalletRecord; transactions: WalletTransaction[]; loyaltyPoints?: number }>('/api/customer/wallet', reqOpts).catch(() => ({
        wallet: null,
        transactions: [],
        loyaltyPoints: 0,
      })),
      apiRequest<{ tickets: SupportTicket[] }>('/api/support/tickets', reqOpts).catch(() => ({ tickets: [] })),
      apiRequest<{ notifications: NotificationItem[] }>('/api/notifications', reqOpts).catch(() => ({ notifications: [] })),
      apiRequest<{ preferences?: NotificationPreferences }>('/api/notifications/preferences', reqOpts).catch(() => ({ preferences: undefined })),
      apiRequest<{ loyaltyPoints: number; tier: string; nextTierAt: number | null; pointsToNextTier: number }>('/api/customer/loyalty', reqOpts).catch(() => null),
      apiRequest<{ sessions: Array<{ id: number; userAgent?: string | null; ipAddress?: string | null; createdAt: string; revokedAt?: string | null }> }>('/api/auth/sessions', reqOpts).catch(() => ({ sessions: [] })),
      checkBiometricAvailability().catch(() => null),
    ]);
    setAddresses(addrRes.addresses ?? []);
    if (addrRes.addresses?.length) {
      const def = addrRes.addresses.find((a) => a.isDefault) ?? addrRes.addresses[0];
      setSelectedAddressId((prev) => prev || def.id);
    }
    setFavorites(favRes.favorites ?? []);
    if (ordRes) {
      setOrdersNetworkError('');
      setOrders(ordRes.orders ?? []);
    } else {
      setOrdersNetworkError(ordersFailedMsg);
    }
    setWallet(walRes.wallet);
    setWalletTxs(walRes.transactions ?? []);
    setTickets(tktRes.tickets ?? []);
    setNotifications(notifRes.notifications ?? []);
    if (prefRes?.preferences) {
      setNotifPrefs(prefRes.preferences);
      setSoundMuted(!prefRes.preferences.soundEnabled);
      void setAlertSoundMuted(!prefRes.preferences.soundEnabled);
    }
    setLoyalty(loyRes);
    setSessionsList((sessRes.sessions ?? []).filter((s) => !s.revokedAt).slice(0, 5));
    setBioAvail(bio);
  }, [user]);

  const syncOfflineAndHealth = useCallback(async () => {
    const alive = await pingServerHealth();
    setServerOnline(alive);
    if (alive) {
      const { flushed, remaining } = await flushOfflineQueue();
      setQueuedCount(remaining);
      if (flushed > 0) {
        setBannerSuccess(t(`تمت مزامنة ${flushed} إجراءً مؤجلاً بنجاح.`, `Synced ${flushed} queued action(s).`));
      }
    } else {
      setQueuedCount(await getOfflineQueueCount());
    }
  }, [t]);

  const refreshAll = useCallback(async () => {
    // Non-blocking health & offline queue flush so catalog & orders render immediately
    syncOfflineAndHealth().catch(() => {});
    try {
      await Promise.all([loadPublicCatalog(true), loadCustomerData(true)]);
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [syncOfflineAndHealth, loadPublicCatalog, loadCustomerData]);

  // Instant frame-0 hydration from local cache before/alongside live fetch (never overwrites fresh network data)
  useEffect(() => {
    let active = true;
    (async () => {
      const [cZones, cStores, cOffers] = await Promise.all([
        readCachedGet<{ zones: DeliveryZone[] }>('/api/public/zones'),
        readCachedGet<{ stores: StoreItem[] }>('/api/public/stores'),
        readCachedGet<{ coupons: CouponOffer[]; promotions: PromoBanner[] }>('/api/public/offers'),
      ]);
      if (!active || catalogLoadedFreshRef.current) return;
      if (cZones?.zones?.length) setZones((prev) => (prev.length ? prev : cZones.zones));
      if (cStores?.stores?.length) {
        const safeCachedStores = filterVisibleCustomerStores(cStores.stores);
        if (safeCachedStores.length) setStores((prev) => (prev.length ? prev : safeCachedStores));
      }
      if (cOffers?.coupons?.length) setCoupons((prev) => (prev.length ? prev : cOffers.coupons));
      if (cOffers?.promotions?.length) setPromos((prev) => (prev.length ? prev : cOffers.promotions));

      if (user) {
        const [cAddr, cFav, cOrd, cWal] = await Promise.all([
          readCachedGet<{ addresses: CustomerAddress[] }>('/api/customer/addresses'),
          readCachedGet<{ favorites: StoreItem[] }>('/api/customer/favorites'),
          readCachedGet<{ orders: OrderRecord[] }>('/api/customer/orders'),
          readCachedGet<{ wallet: WalletRecord; transactions: WalletTransaction[] }>('/api/customer/wallet'),
        ]);
        if (!active) return;
        if (cAddr?.addresses?.length) setAddresses((prev) => (prev.length ? prev : cAddr.addresses));
        if (cFav?.favorites?.length) setFavorites((prev) => (prev.length ? prev : cFav.favorites));
        if (cOrd?.orders?.length) setOrders((prev) => (prev.length ? prev : cOrd.orders));
        if (cWal?.wallet) setWallet((prev) => prev ?? cWal.wallet);
      }
    })();
    return () => {
      active = false;
    };
  }, [user]);

  useEffect(() => {
    void isAlertSoundMuted().then(setSoundMuted);
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    return subscribeConnectionState(setConnState);
  }, []);

  useEffect(() => {
    const runner = createCoalescedRunner(async () => {
      await invalidateApiCache('/api/public/');
      const activeSlug = selectedStoreSlugRef.current;
      await Promise.all([
        loadPublicCatalog(true).catch(() => {}),
        activeSlug ? loadStoreDetailFresh(activeSlug, { silent: true }) : Promise.resolve(),
      ]);
    }, 180, 700);
    catalogSyncRunnerRef.current = runner;
    return () => {
      runner.cancel();
      if (catalogSyncRunnerRef.current === runner) {
        catalogSyncRunnerRef.current = null;
      }
    };
  }, [loadPublicCatalog, loadStoreDetailFresh]);

  useEffect(() => {
    return subscribeRealtimeEvents(
      (eventName, payload) => {
        if (eventName === 'catalog:updated') {
          catalogSyncRunnerRef.current?.schedule();
          if (payload?.status === 'APPROVED' && (payload?.storeNameAr || payload?.storeNameEn)) {
            setBannerSuccess(
              isAr
                ? `تم اعتماد وتفعيل «${String(payload.storeNameAr || payload.storeNameEn)}» وأصبح متاحاً للطلب الآن`
                : `«${String(payload.storeNameEn || payload.storeNameAr)}» is now live for ordering`,
            );
          } else {
            setCatalogUpdateNotice(isAr ? 'يوجد تحديث جديد — تم تحديث البيانات تلقائياً' : 'Live update applied automatically');
            setTimeout(() => setCatalogUpdateNotice(''), 5500);
          }
          return;
        }
        if (!user) return;
        if (
          (eventName === 'session:revoked' || (eventName === 'user:updated' && payload?.isActive === false)) &&
          Number(payload?.userId) === user.id
        ) {
          setBannerError(
            isAr
              ? 'تم إيقاف حسابك مؤقتاً من قبل الإدارة. يرجى التواصل مع الدعم الفني.'
              : 'Your account was suspended by an administrator. Please contact support.',
          );
          void onLogout();
          return;
        }
        if (eventName === 'order:delay_alert' || eventName === 'order:delay_alarm') {
          void triggerAlertFeedback('alarm');
          setDelayAlertBanner({
            orderId: Number(payload.orderId || 0),
            orderNumber: String(payload.orderNumber || payload.orderId || ''),
            title: isAr
              ? String(payload.titleAr || 'تنبيه تأخر مباشر')
              : String(payload.titleEn || 'Live Delay Alert'),
            body: isAr
              ? String(payload.bodyAr || 'تم رصد ازدحام أو ضغط في التحضير على طلبك.')
              : String(payload.bodyEn || 'Traffic or kitchen delay detected on your active order.'),
          });
          invalidateApiCache('/api/customer/');
          invalidateApiCache('/api/notifications');
          loadCustomerData(true).catch(() => {});
          return;
        }
        if (eventName === 'notification:read') {
          const nid = Number(payload.notificationId || 0);
          const readAll = Boolean(payload.readAll);
          setNotifications((prev) =>
            prev.map((n) => (readAll || (nid && n.id === nid) ? { ...n, isRead: true } : n)),
          );
          invalidateApiCache('/api/notifications');
          return;
        }
        if (eventName === 'notification:preferences_updated') {
          if (typeof payload.soundEnabled === 'boolean') {
            setSoundMuted(!payload.soundEnabled);
            void setAlertSoundMuted(!payload.soundEnabled);
          }
          setNotifPrefs((prev) => ({ ...prev, ...(payload as Partial<NotificationPreferences>) }));
          return;
        }
        if (
          eventName === 'order:status_changed' ||
          eventName === 'driver:location_updated' ||
          eventName === 'order:message_created' ||
          eventName === 'order:reassigned' ||
          eventName === 'notification:created' ||
          eventName === 'wallet:updated' ||
          eventName === 'compensation:updated'
        ) {
          if (eventName === 'order:message_created') {
            void triggerAlertFeedback('message');
          } else if (
            eventName === 'order:status_changed' ||
            eventName === 'notification:created' ||
            eventName === 'wallet:updated' ||
            eventName === 'compensation:updated'
          ) {
            void triggerAlertFeedback('status');
          }
          invalidateApiCache('/api/customer/');
          invalidateApiCache('/api/notifications');
          loadCustomerData(true).catch(() => {});
          if (activeOrderModal && eventName === 'order:message_created') {
            apiRequest<{ messages: OrderMessage[] }>(`/api/orders/${activeOrderModal.id}/messages`)
              .then((r) => setOrderMessages(r.messages ?? []))
              .catch(() => {});
          } else if (
            activeOrderModal &&
            eventName === 'driver:location_updated' &&
            Number(payload.orderId || 0) === activeOrderModal.id &&
            Number.isFinite(Number(payload.lat)) &&
            Number.isFinite(Number(payload.lng))
          ) {
            setActiveOrderModal((prev) =>
              prev && prev.driver
                ? { ...prev, driver: { ...prev.driver, currentLat: Number(payload.lat), currentLng: Number(payload.lng) } }
                : prev,
            );
          }
        }
      },
      () => {
        refreshAll().catch(() => {});
        const activeSlug = selectedStoreSlugRef.current;
        if (activeSlug) {
          void loadStoreDetailFresh(activeSlug, { silent: true });
        }
      },
    );
  }, [user, isAr, activeOrderModal, loadCustomerData, loadPublicCatalog, loadStoreDetailFresh, refreshAll, onLogout]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        loadPublicCatalog(true).catch(() => {});
        const activeSlug = selectedStoreSlugRef.current;
        if (activeSlug) {
          void loadStoreDetailFresh(activeSlug, { silent: true });
        }
        if (user) {
          loadCustomerData(true).catch(() => {});
        }
      }
    });
    return () => sub.remove();
  }, [loadPublicCatalog, loadStoreDetailFresh, loadCustomerData, user]);

  // Automatic 12s live catalog & store detail sync for all users (guests & signed-in) while app is foregrounded
  useEffect(() => {
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      loadPublicCatalog(true).catch(() => {});
      const activeSlug = selectedStoreSlugRef.current;
      if (activeSlug) {
        void loadStoreDetailFresh(activeSlug, { silent: true });
      }
    }, 12_000);
    return () => clearInterval(timer);
  }, [loadPublicCatalog, loadStoreDetailFresh]);

  // Poll active orders status while user has an active order or modal open
  useEffect(() => {
    if (!user) return;
    const hasActive = orders.some((o) => !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status));
    if (!hasActive && !activeOrderModal) return;
    const timer = setInterval(() => {
      syncOfflineAndHealth().catch(() => {});
      loadCustomerData(true).catch(() => {});
      if (activeOrderModal) {
        apiRequest<{ messages: OrderMessage[] }>(`/api/orders/${activeOrderModal.id}/messages`)
          .then((r) => setOrderMessages(r.messages ?? []))
          .catch(() => {});
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [user, orders, activeOrderModal, loadCustomerData, syncOfflineAndHealth]);

  const openStore = async (slug: string, options: { manualRefresh?: boolean } = {}) => {
    const previewStore = storesRef.current.find((s) => s.slug === slug) ?? null;
    const isSwitchingStore = selectedStoreSlugRef.current !== slug;
    selectedStoreSlugRef.current = slug;
    setSelectedStoreSlug(slug);
    if (isSwitchingStore) {
      setStoreDetail(previewStore ? { store: previewStore, categories: [], products: [] } : null);
      setDetailLoadedSlug(null);
      setActiveStoreCatId('all');
      setMenuSearch('');
    }
    setDetailNetworkError('');
    await loadStoreDetailFresh(slug, { silent: false, manualRefresh: options.manualRefresh });
  };

  const toggleFavorite = async (storeId: number) => {
    if (!user) {
      setShowAuthModal(true);
      return;
    }
    try {
      const res = await apiRequest<{ isFavorite: boolean }>(`/api/customer/favorites/${storeId}`, { method: 'POST' });
      setBannerSuccess(
        res.isFavorite ? t('تمت إضافة المتجر إلى المفضلة', 'Store added to Favorites') : t('تمت الإزالة من المفضلة', 'Removed from Favorites'),
      );
      await loadCustomerData(true);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const addToCart = (
    product: ProductItem,
    store: StoreItem,
    selectedOptionIds: string[] = [],
    qtyToAdd = 1,
    itemNote?: string,
  ) => {
    setBannerError('');
    if (!product.isAvailable || Number(product.stockQty) <= 0) {
      setBannerError(t(`المنتج "${product.nameAr}" غير متوفر حالياً أو نفد مخزونه.`, `"${product.nameEn}" is currently unavailable or out of stock.`));
      return;
    }
    const qty = Math.max(1, qtyToAdd);
    setCart((prev) => {
      if (prev.length > 0 && prev[0].store.id !== store.id) {
        return [{ store, product, quantity: qty, selectedOptionIds }];
      }
      const key = `${product.id}:${[...selectedOptionIds].sort().join(',')}`;
      const idx = prev.findIndex((l) => `${l.product.id}:${[...l.selectedOptionIds].sort().join(',')}` === key);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + qty };
        return copy;
      }
      return [...prev, { store, product, quantity: qty, selectedOptionIds }];
    });
    if (itemNote?.trim()) {
      setOrderNotes((prev) => (prev ? `${prev} · ${itemNote.trim()}` : itemNote.trim()));
    }
    setBannerSuccess(t(`تمت إضافة "${product.nameAr}" للسلة`, `Added "${product.nameEn}" to cart`));
  };

  const updateCartQty = (idx: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((item, i) => (i === idx ? { ...item, quantity: item.quantity + delta } : item))
        .filter((item) => item.quantity > 0),
    );
  };

  const cartSummary = useMemo(() => {
    if (quoteData?.pricing) {
      return {
        subtotal: quoteData.pricing.subtotal,
        deliveryFee: quoteData.pricing.deliveryFee,
        discount: quoteData.pricing.discountAmount || 0,
        tipAmount: quoteData.pricing.tipAmount ?? tipAmount,
        total: quoteData.pricing.totalAmount,
        distanceKm: quoteData.distanceKm,
        promisedMinutes: quoteData.promisedMinutes ?? null,
      };
    }
    const subtotal = cart.reduce((sum, line) => {
      const opts = (line.product.optionsJson ?? [])
        .filter((o) => line.selectedOptionIds.includes(o.id))
        .reduce((s, o) => s + Number(o.priceDelta || 0), 0);
      return sum + (Number(line.product.price) + opts) * line.quantity;
    }, 0);
    const deliveryFee = cart[0] ? Number(cart[0].store.deliveryFee || 0) : 0;
    return { subtotal, deliveryFee, discount: 0, tipAmount, total: subtotal + deliveryFee + tipAmount, distanceKm: null as number | null, promisedMinutes: null as number | null };
  }, [cart, quoteData, tipAmount]);

  useEffect(() => {
    if (cart.length === 0) {
      setQuoteData(null);
      return;
    }
    const chosenAddr = addresses.find((a) => a.id === selectedAddressId);
    const deliveryLat = chosenAddr ? chosenAddr.lat : inlineAddr.lat;
    const deliveryLng = chosenAddr ? chosenAddr.lng : inlineAddr.lng;
    apiRequest<{
      distanceKm: number;
      promisedMinutes?: number;
      pricing: {
        subtotal: number;
        deliveryFee: number;
        discountAmount: number;
        tipAmount?: number;
        totalAmount: number;
        couponApplied?: boolean;
        couponError?: string;
      };
    }>('/api/public/quote', {
      method: 'POST',
      body: {
        storeId: cart[0].store.id,
        deliveryLat,
        deliveryLng,
        couponCode: appliedCoupon || undefined,
        tipAmount,
        items: cart.map((l) => ({
          productId: l.product.id,
          quantity: l.quantity,
          selectedOptionIds: l.selectedOptionIds,
        })),
      },
    })
      .then((res) => setQuoteData(res))
      .catch(() => {});
  }, [cart, selectedAddressId, addresses, inlineAddr.lat, inlineAddr.lng, appliedCoupon, tipAmount]);

  const displayedStores = useMemo(() => {
    let list = filterVisibleCustomerStores(stores);
    if (sortMode === 'openNow') {
      list = list.filter((s) => s.isOpen && !s.isTemporarilyClosed);
    } else if (sortMode === 'topRated') {
      list.sort((a, b) => Number(b.ratingAvg || 0) - Number(a.ratingAvg || 0));
    } else if (sortMode === 'lowestFee') {
      list.sort((a, b) => Number(a.deliveryFee || 0) - Number(b.deliveryFee || 0));
    } else if (sortMode === 'fastest') {
      list.sort((a, b) => Number(a.estimatedTotalMins || a.prepTimeMins || 0) - Number(b.estimatedTotalMins || b.prepTimeMins || 0));
    }
    return list;
  }, [stores, sortMode]);

  const activeAddressLabel = useMemo(() => {
    const found = addresses.find((a) => a.id === selectedAddressId);
    if (found) return `${found.label} · ${found.city} (${found.district})`;
    if (selectedZoneId) {
      const z = zones.find((zn) => zn.id === selectedZoneId);
      if (z) return z.city;
    }
    return `${inlineAddr.city} · ${inlineAddr.district}`;
  }, [addresses, selectedAddressId, selectedZoneId, zones, inlineAddr.city, inlineAddr.district]);

  const useCurrentGpsForAddress = async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setBannerError(t('يرجى السماح بصلاحية الموقع لتحديد إحداثياتك.', 'Please enable Location permission to pick coordinates.'));
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const acc = pos.coords.accuracy ? Math.round(pos.coords.accuracy) : null;
      setGpsAccuracyMeters(acc);
      setInlineAddr((prev) => ({
        ...prev,
        lat: Number(pos.coords.latitude.toFixed(6)),
        lng: Number(pos.coords.longitude.toFixed(6)),
      }));
      setBannerSuccess(
        acc
          ? t(`تم التقاط موقعك بدقة ±${acc} متر.`, `GPS location captured (±${acc}m accuracy).`)
          : t('تم التقاط موقعك الحالي بنجاح.', 'GPS location captured.'),
      );
    } catch {
      setBannerError(t('تعذر تحديد الموقع تلقائياً، تم اعتماد الإحداثيات الافتراضية.', 'Could not read GPS, keeping default coordinates.'));
    }
  };

  const saveNewAddress = async () => {
    if (!user) {
      setShowAuthModal(true);
      return;
    }
    if (!inlineAddr.city.trim() || !inlineAddr.district.trim() || !inlineAddr.street.trim()) {
      setBannerError(t('أدخل المدينة والحي والشارع.', 'City, district, and street are required.'));
      return;
    }
    try {
      const res = await apiRequest<{ address: CustomerAddress }>('/api/customer/addresses', {
        method: 'POST',
        body: { ...inlineAddr, isDefault: true },
      });
      setAddresses((prev) => [res.address, ...prev]);
      setSelectedAddressId(res.address.id);
      setAddrFormVisible(false);
      setBannerSuccess(t('تم حفظ عنوان التوصيل بنجاح.', 'Delivery address saved.'));
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const deleteAddress = async (addrId: number) => {
    try {
      await apiRequest(`/api/customer/addresses/${addrId}`, { method: 'DELETE' });
      setAddresses((prev) => prev.filter((a) => a.id !== addrId));
      if (selectedAddressId === addrId) setSelectedAddressId(null);
      setBannerSuccess(t('تم حذف العنوان.', 'Address removed.'));
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const commitProfileUpdate = async () => {
    try {
      const res = await apiRequest<{ user: AuthUser }>('/api/auth/profile', {
        method: 'PATCH',
        body: { fullName: profileForm.fullName.trim(), phone: profileForm.phone.trim(), avatarUrl: profileForm.avatarUrl.trim() },
      });
      onAuthenticated(res.user);
      setEditingProfile(false);
      setProfileVerifyOpen(false);
      setProfileVerifyPass('');
      setBannerSuccess(t('تم تحديث بيانات حسابك بعد التحقق الأمني.', 'Profile updated cleanly after verification.'));
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const saveProfileEdits = async () => {
    if (!profileForm.fullName.trim() || !user) return;
    setBannerError('');
    if (bioAvail?.hardwareSupported && bioAvail.isEnrolled) {
      const ok = await authenticateWithDeviceBiometrics(
        t('أكّد بالبصمة لتعديل بيانات حسابك الحساسة في وِصَال', 'Confirm with biometrics to modify your profile'),
      );
      if (!ok) {
        setBannerError(t('تعذر التحقق بالبصمة — لم يتم تعديل البيانات.', 'Biometric verification cancelled.'));
        return;
      }
      await commitProfileUpdate();
      return;
    }
    setProfileVerifyOpen(true);
  };

  const confirmProfileWithPassword = async () => {
    if (!user || !profileVerifyPass) {
      setBannerError(t('أدخل كلمة المرور الحالية لتأكيد التعديل.', 'Enter your current password to confirm.'));
      return;
    }
    try {
      await apiRequest('/api/auth/login', {
        method: 'POST',
        body: { identifier: user.email, password: profileVerifyPass, expectedPortal: 'CUSTOMER_APP', rememberMe: true },
      });
      await commitProfileUpdate();
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const markNotifRead = async (notifId: number) => {
    try {
      await apiRequest(`/api/notifications/${notifId}/read`, { method: 'POST' });
      setNotifications((prev) => prev.map((n) => (n.id === notifId ? { ...n, isRead: true } : n)));
    } catch {
      // ignore
    }
  };

  const applyReorderToCart = (res: ReorderResponse) => {
    setCart(
      res.cartItems.map((it) => ({
        store: res.store,
        product: it.product,
        quantity: it.quantity,
        selectedOptionIds: it.selectedOptionIds || [],
      })),
    );
    setReorderPreview(null);
    setActiveOrderModal(null);
    setSelectedStoreSlug(null);
    setTab('cart');
    setBannerSuccess(t('تمت إعادة تعبئة السلة من طلبك السابق!', 'Cart filled from previous order!'));
  };

  const handleReorder = async (orderId: number) => {
    try {
      const res = await apiRequest<ReorderResponse>(`/api/customer/orders/${orderId}/reorder`, { method: 'POST' });
      if (!res.store || (!res.cartItems?.length && !res.unavailableItems?.length)) {
        setBannerError(t('منتجات هذا الطلب غير متوفرة حالياً.', 'Items from this order are currently unavailable.'));
        return;
      }
      if (res.hasWarnings || !res.storeOpen || res.priceChanges?.length || res.unavailableItems?.length) {
        setReorderPreview(res);
        return;
      }
      applyReorderToCart(res);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const placeOrder = async () => {
    if (!user) {
      setShowAuthModal(true);
      return;
    }
    if (cart.length === 0) return;
    const store = cart[0].store;
    if (cartSummary.subtotal < Number(store.minOrderAmount || 0)) {
      setBannerError(
        t(
          `الحد الأدنى للطلب من هذا المتجر هو ${formatYER(store.minOrderAmount, lang)}`,
          `Minimum order amount for this store is ${formatYER(store.minOrderAmount, lang)}`,
        ),
      );
      return;
    }

    setPlacingOrder(true);
    setBannerError('');
    const idempotencyKey = `cust_${user.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const prefTags = [
      deliveryPref === 'LEAVE_AT_DOOR' ? t('اتركه عند الباب', 'Leave at door') : t('تسليم باليد', 'Hand to me'),
      noCutlery ? t('بدون أدوات بلاستيكية', 'No cutlery') : '',
      orderNotes.trim(),
    ]
      .filter(Boolean)
      .join(' | ');
    const payload: Record<string, unknown> = {
      storeId: store.id,
      paymentMethod,
      couponCode: (appliedCoupon || couponInput).trim() || undefined,
      tipAmount: tipAmount > 0 ? tipAmount : undefined,
      scheduledSlot: scheduledSlot !== 'ASAP' ? scheduledSlot : undefined,
      notes: prefTags || undefined,
      idempotencyKey,
      items: cart.map((line) => ({
        productId: line.product.id,
        quantity: line.quantity,
        selectedOptionIds: line.selectedOptionIds,
      })),
    };
    if (selectedAddressId) {
      payload.addressId = selectedAddressId;
    } else {
      if (!inlineAddr.district.trim() || !inlineAddr.street.trim()) {
        setPlacingOrder(false);
        setBannerError(t('يرجى إدخال الحي والشارع أو اختيار عنوان محفوظ.', 'Please enter district and street or pick a saved address.'));
        return;
      }
      payload.deliveryAddressText = [
        inlineAddr.city.trim() || 'صنعاء',
        inlineAddr.district.trim(),
        inlineAddr.street.trim(),
        inlineAddr.building.trim(),
      ]
        .filter(Boolean)
        .join(' - ');
      payload.deliveryLat = Number.isFinite(Number(inlineAddr.lat)) ? Number(inlineAddr.lat) : 15.3547;
      payload.deliveryLng = Number.isFinite(Number(inlineAddr.lng)) ? Number(inlineAddr.lng) : 44.2066;
    }

    try {
      const res = await apiRequest<{ order: OrderRecord }>('/api/customer/orders', {
        method: 'POST',
        body: payload,
        idempotencyKey,
      });
      setCart([]);
      setCouponInput('');
      setAppliedCoupon('');
      setTipAmount(0);
      setScheduledSlot('ASAP');
      setOrderNotes('');
      setQuoteData(null);
      setBannerSuccess(
        t(`تم تأكيد الطلب #${res.order.orderNumber} بنجاح!`, `Order #${res.order.orderNumber} confirmed!`),
      );
      await loadCustomerData(true);
      setTab('orders');
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'OFFLINE' || err.code === 'TIMEOUT')) {
        await enqueueOfflineAction({ path: '/api/customer/orders', method: 'POST', body: payload, idempotencyKey });
        setQueuedCount(await getOfflineQueueCount());
        setBannerSuccess(t('انقطع الاتصال مؤقتاً — حُفظ الطلب في طابور المزامنة وسيُرسل فور عودة الشبكة.', 'Offline — order queued for automatic retry.'));
      } else {
        setBannerError((err as Error).message);
      }
    } finally {
      setPlacingOrder(false);
    }
  };

  const openOrderDetails = async (order: OrderRecord) => {
    setActiveOrderModal(order);
    try {
      const res = await apiRequest<{ messages: OrderMessage[] }>(`/api/orders/${order.id}/messages`);
      setOrderMessages(res.messages ?? []);
    } catch {
      setOrderMessages([]);
    }
  };

  const sendOrderChat = async (presetText?: string) => {
    const content = (presetText ?? chatText).trim();
    if (!activeOrderModal || !content) return;
    try {
      await apiRequest(`/api/orders/${activeOrderModal.id}/messages`, {
        method: 'POST',
        body: { message: content },
      });
      if (!presetText) setChatText('');
      const res = await apiRequest<{ messages: OrderMessage[] }>(`/api/orders/${activeOrderModal.id}/messages`);
      setOrderMessages(res.messages ?? []);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const cancelOrder = async (orderId: number) => {
    try {
      await apiRequest(`/api/customer/orders/${orderId}/cancel`, { method: 'POST' });
      setBannerSuccess(t('تم إلغاء الطلب واسترداد المبلغ إذا كان مدفوعاً من المحفظة.', 'Order cancelled cleanly.'));
      setActiveOrderModal(null);
      await loadCustomerData(true);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const claimOrderGuarantee = async (orderId: number) => {
    setClaimingGuaranteeId(orderId);
    setBannerError('');
    try {
      const res = await apiRequest<{ status?: string; compensationAmount: number; messageAr?: string; messageEn?: string }>(
        `/api/customer/orders/${orderId}/guarantee-claim`,
        { method: 'POST' },
      );
      setBannerSuccess(
        res.messageAr ||
          t(
            `تم رفع طلب التعويض (${formatYER(res.compensationAmount, lang)}) للإدارة للمراجعة والاعتماد.`,
            `Compensation claim (${formatYER(res.compensationAmount, lang)}) submitted for admin review.`,
          ),
      );
      await loadCustomerData(true);
      setActiveOrderModal((prev) =>
        prev && prev.id === orderId && prev.onTimeGuarantee
          ? { ...prev, onTimeGuarantee: { ...prev.onTimeGuarantee, claimStatus: 'PENDING' } }
          : prev,
      );
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setClaimingGuaranteeId(null);
    }
  };

  const submitReview = async (orderId: number) => {
    try {
      await apiRequest(`/api/customer/orders/${orderId}/review`, {
        method: 'POST',
        body: { merchantRating: reviewRating, courierRating: reviewRating, comment: reviewComment.trim() || 'ممتاز' },
      });
      setBannerSuccess(t('شكراً لتقييمك!', 'Thank you for your rating!'));
      setReviewComment('');
      setActiveOrderModal(null);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const submitSupportTicket = async (): Promise<boolean> => {
    if (submittingTicket) return false;
    const subject = ticketForm.subject.trim();
    const message = ticketForm.message.trim();
    if (!subject || !message) {
      setBannerError(t('أدخل عنوان التذكرة وتفاصيل المشكلة.', 'Enter ticket subject and message.'));
      return false;
    }
    if (!user) {
      setShowAuthModal(true);
      return false;
    }
    setSubmittingTicket(true);
    setBannerError('');
    try {
      const res = await apiRequest<{ ticket: SupportTicket }>('/api/support/tickets', {
        method: 'POST',
        idempotencyKey: `tkt_${user.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        body: {
          orderId: ticketForm.orderId ?? undefined,
          category: ticketForm.category || 'GENERAL',
          subject,
          message,
          priority: ticketForm.category === 'MISSING_ITEM' || ticketForm.category === 'REFUND' ? 'HIGH' : 'NORMAL',
        },
      });
      if (res?.ticket) {
        setTickets((prev) => [res.ticket, ...prev.filter((item) => item.id !== res.ticket.id)]);
      }
      setTicketForm({ subject: '', message: '', category: 'GENERAL', orderId: null });
      setBannerSuccess(t('تم إرسال تذكرة الدعم الفني بنجاح وسيرد الفريق المختص قريباً.', 'Support ticket submitted successfully.'));
      await loadCustomerData(true);
      return true;
    } catch (err) {
      setBannerError((err as Error).message || t('تعذر إرسال التذكرة، تحقق من الاتصال بالإنترنت.', 'Failed to submit ticket. Please check your connection.'));
      return false;
    } finally {
      setSubmittingTicket(false);
    }
  };

  const openOrderSupportTicket = (ord: OrderRecord) => {
    setTicketForm({
      orderId: ord.id,
      category: 'ORDER_ISSUE',
      subject: t(`مساعدة بخصوص الطلب #${ord.orderNumber}`, `Support for Order #${ord.orderNumber}`),
      message: '',
    });
    setActiveOrderModal(null);
    setSelectedStoreSlug(null);
    setTab('account');
  };

  const handleToggleBiometric = async () => {
    if (!user) return;
    setBannerError('');
    try {
      if (bioAvail?.enrolledCred) {
        await disableDeviceBiometrics();
        setBannerSuccess(t('تم إلغاء ربط البصمة على هذا الجهاز.', 'Biometrics disabled on this device.'));
      } else {
        await enrollDeviceBiometrics(user.email);
        setBannerSuccess(t('تم تفعيل البصمة للدخول السريع بنجاح!', 'Biometric quick sign-in activated!'));
      }
      setBioAvail(await checkBiometricAvailability());
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const totalCartCount = cart.reduce((s, cLine) => s + cLine.quantity, 0);
  const unreadNotifCount = notifications.filter((n) => !n.isRead).length;

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: c.headerBg }]} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={c.headerBg} translucent={false} />

      {/* Sleek Vector-Icon Top Navigation Bar */}
      <View style={[styles.header, { backgroundColor: c.headerBg }]}>
        <View style={styles.headerActions}>
          <Pressable
            onPress={onToggleTheme}
            accessibilityRole="button"
            accessibilityLabel={t('تبديل المظهر', 'Toggle theme')}
            style={styles.headerIconBtn}
          >
            <Ionicons name={themeMode === 'dark' ? 'sunny-outline' : 'moon-outline'} size={18} color="#E8C962" />
          </Pressable>
          <Pressable
            onPress={onToggleLang}
            accessibilityRole="button"
            accessibilityLabel={t('تبديل اللغة', 'Switch language')}
            style={styles.headerIconBtn}
          >
            <Text style={{ color: '#F5F4F0', fontSize: 11, fontWeight: '800' }}>{isAr ? 'EN' : 'ع'}</Text>
          </Pressable>
          <Pressable
            onPress={() => setNotifModalOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={t('الإشعارات', 'Notifications')}
            style={styles.headerIconBtn}
          >
            <Ionicons name="notifications-outline" size={19} color="#E8C962" />
            {unreadNotifCount > 0 ? (
              <View style={styles.headerBadge}>
                <Text style={styles.headerBadgeText}>{unreadNotifCount > 99 ? '99+' : unreadNotifCount}</Text>
              </View>
            ) : null}
          </Pressable>
          <Pressable
            onPress={() => { setSelectedStoreSlug(null); setTab('cart'); }}
            accessibilityRole="button"
            accessibilityLabel={t('السلة', 'Cart')}
            style={[styles.cartHeaderBtn, { backgroundColor: c.gold }]}
          >
            <Ionicons name="bag-handle-outline" size={15} color={c.obsidian} />
            <Text style={[styles.cartHeaderText, { color: c.obsidian }]}>
              {totalCartCount}
            </Text>
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, justifyContent: isAr ? 'flex-end' : 'flex-start' }}>
          <View style={{ alignItems: isAr ? 'flex-end' : 'flex-start', flex: 1 }}>
            <Text style={[styles.headerBrand, { color: c.goldBright }]} numberOfLines={1}>
              {t('وِصَال | WESAL', 'WESAL | وِصَال')}
            </Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              {user ? user.fullName : t('تصفح المتاجر المعتمدة', 'Verified Stores & Delivery')}
            </Text>
          </View>
          <Pressable
            onPress={() => setDrawerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={t('القائمة الجانبية', 'Side menu')}
            style={styles.headerIconBtn}
          >
            <Ionicons name="menu-outline" size={20} color="#E8C962" />
          </Pressable>
        </View>
      </View>

      {/* Top Horizontal Quick-Switch Bar (Zero Bottom Tabs) */}
      <View style={[styles.topNavBar, { backgroundColor: c.card, borderBottomColor: c.border }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.topNavScroll}>
          {(
            [
              { key: 'home', ar: 'المتاجر', en: 'Stores', icon: 'storefront-outline' },
              { key: 'cart', ar: 'السلة', en: 'Cart', icon: 'bag-handle-outline', badge: totalCartCount },
              {
                key: 'orders',
                ar: 'طلباتي',
                en: 'Orders',
                icon: 'receipt-outline',
                badge: orders.filter((o) => !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status)).length,
              },
              { key: 'favorites', ar: 'المفضلة', en: 'Saved', icon: 'heart-outline' },
              { key: 'account', ar: 'حسابي', en: 'Account', icon: 'person-outline' },
            ] as Array<{ key: TabKey; ar: string; en: string; icon: keyof typeof Ionicons.glyphMap; badge?: number }>
          ).map((item) => {
            const active = !selectedStoreSlug && tab === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => {
                  setSelectedStoreSlug(null);
                  setTab(item.key);
                }}
                style={[
                  styles.topNavItem,
                  {
                    backgroundColor: active ? c.obsidian : c.cardAlt,
                    borderColor: active ? c.gold : c.border,
                    flexDirection: isAr ? 'row-reverse' : 'row',
                  },
                ]}
              >
                <Ionicons name={item.icon} size={15} color={active ? c.goldBright : c.muted} />
                <Text style={[styles.topNavLabel, { color: active ? c.goldBright : c.ink }]}>
                  {isAr ? item.ar : item.en}
                </Text>
                {item.badge && item.badge > 0 ? (
                  <View style={[styles.topNavBadge, { backgroundColor: c.gold }]}>
                    <Text style={styles.topNavBadgeText}>{item.badge > 99 ? '99+' : item.badge}</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Connectivity / Fallback / Queued Actions Banner (shown only when actually degraded or offline) */}
      {!serverOnline || queuedCount > 0 || connState === 'polling' || connState === 'offline' ? (
        <View style={[styles.offlineBar, { backgroundColor: c.warningBg, borderBottomColor: c.border }]}>
          <Text style={[styles.offlineBarText, { color: c.warning }]}>
            {!serverOnline || connState === 'offline'
              ? t('انقطاع مؤقت في الاتصال — نعيد المحاولة تلقائياً.', 'Connection lost — retrying automatically.')
              : connState === 'polling'
                ? t('اتصال متقطع — تم تفعيل المزامنة الاحتياطية تلقائياً كل 12 ثانية.', 'Unstable connection — backup sync active every 12s.')
                : t(`يوجد ${queuedCount} إجراء بانتظار المزامنة`, `${queuedCount} action(s) queued`)}
          </Text>
          <Pressable onPress={() => refreshAll()} style={[styles.miniSyncBtn, { backgroundColor: c.obsidian }]}>
            <Text style={{ color: c.goldBright, fontSize: 11, fontWeight: '700' }}>{t('مزامنة', 'Sync')}</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Sleek Auto-Dismiss Toasts */}
      {delayAlertBanner ? (
        <View
          style={[
            styles.offlineBar,
            {
              backgroundColor: 'rgba(180,83,9,0.16)',
              borderBottomColor: c.gold,
              flexDirection: isAr ? 'row-reverse' : 'row',
              gap: 8,
            },
          ]}
        >
          <Ionicons name="alert-circle" size={18} color={c.goldTextOnBg} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.goldTextOnBg, fontSize: 12, fontWeight: '800', textAlign: isAr ? 'right' : 'left' }}>
              {delayAlertBanner.title}
            </Text>
            <Text style={{ color: c.ink, fontSize: 11, textAlign: isAr ? 'right' : 'left' }}>
              {delayAlertBanner.body}
            </Text>
          </View>
          {delayAlertBanner.orderId > 0 ? (
            <Pressable
              onPress={() => {
                const found = orders.find((o) => o.id === delayAlertBanner.orderId);
                setDelayAlertBanner(null);
                if (found) {
                  void openOrderDetails(found);
                } else {
                  setTab('orders');
                }
              }}
              style={[styles.miniSyncBtn, { backgroundColor: c.obsidian }]}
            >
              <Text style={{ color: c.goldBright, fontSize: 11, fontWeight: '800' }}>{t('متابعة', 'Track')}</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={() => setDelayAlertBanner(null)} style={{ padding: 4 }}>
            <Ionicons name="close" size={16} color={c.muted} />
          </Pressable>
        </View>
      ) : null}
      {bannerError ? (
        <Pressable onPress={() => setBannerError('')} style={[styles.errBanner, { backgroundColor: c.dangerBg }]}>
          <Text style={[styles.errBannerText, { color: c.danger }]}>{bannerError}</Text>
        </Pressable>
      ) : null}
      {bannerSuccess ? (
        <Pressable onPress={() => setBannerSuccess('')} style={[styles.okBanner, { backgroundColor: c.successBg }]}>
          <Text style={[styles.okBannerText, { color: c.success }]}>{bannerSuccess}</Text>
        </Pressable>
      ) : null}

      {/* Main Content */}
      <View style={[styles.body, { backgroundColor: c.bg }]}>
        {loading && stores.length === 0 ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={c.gold} />
          </View>
        ) : selectedStoreSlug && storeDetail ? (
          /* STORE MENU DETAIL OVERLAY */
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollPad}
            refreshControl={
              <RefreshControl
                refreshing={detailRefreshing}
                onRefresh={() => {
                  if (selectedStoreSlug) {
                    void openStore(selectedStoreSlug, { manualRefresh: true });
                  }
                }}
              />
            }
          >
            <Pressable
              onPress={() => {
                selectedStoreSlugRef.current = null;
                setSelectedStoreSlug(null);
                setStoreDetail(null);
                setDetailLoadedSlug(null);
                setDetailNetworkError('');
                setDetailLoading(false);
                setDetailRefreshing(false);
              }}
              style={[styles.backBtn, { backgroundColor: c.card, borderColor: c.border }]}
            >
              <Text style={[styles.backBtnText, { color: c.ink }]}>← {t('العودة للمتاجر', 'Back to Stores')}</Text>
            </Pressable>

            <View style={[styles.storeHero, { backgroundColor: c.card, borderColor: c.border }]}>
              <Image
                key={`${storeDetail.store.id}-${storeDetail.store.imageUrl || ''}`}
                source={resolveCatalogImage(storeDetail.store.imageUrl, storeDetail.store.type)}
                style={styles.storeHeroImg}
              />
              <View style={styles.storeHeroMeta}>
                <Text style={[styles.storeTitle, { color: c.ink }]}>{isAr ? storeDetail.store.nameAr : storeDetail.store.nameEn}</Text>
                <Text style={[styles.openTag, { color: storeDetail.store.isOpen && !storeDetail.store.isTemporarilyClosed ? c.success : c.danger }]}>
                  {storeDetail.store.isOpen && !storeDetail.store.isTemporarilyClosed ? t('مفتوح الآن', 'Open') : t('مغلق', 'Closed')}
                </Text>
                <Text style={[styles.mutedText, { color: c.muted }]}>
                  {storeDetail.store.city} · ★ {storeDetail.store.ratingAvg} · {t('التوصيل', 'Delivery')}:{' '}
                  {formatYER(storeDetail.store.deliveryFee, lang)} · {storeDetail.store.estimatedTotalMins ?? storeDetail.store.prepTimeMins} {t('د', 'm')}
                </Text>
                <Text style={[styles.descText, { color: c.muted }]}>
                  {isAr ? storeDetail.store.descriptionAr : storeDetail.store.descriptionEn}
                </Text>
              </View>
            </View>

            <TextInput
              value={menuSearch}
              onChangeText={setMenuSearch}
              placeholder={t('ابحث داخل قائمة هذا المتجر...', 'Search items in this menu...')}
              placeholderTextColor="#8E94A0"
              style={[styles.searchInput, { backgroundColor: c.card, color: c.ink, borderColor: c.border }]}
            />

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catChipsRow}>
              <Pressable
                onPress={() => setActiveStoreCatId('all')}
                style={[styles.chip, { backgroundColor: c.card, borderColor: c.border }, activeStoreCatId === 'all' && { backgroundColor: c.obsidian, borderColor: c.obsidian }]}
              >
                <Text style={[styles.chipText, { color: activeStoreCatId === 'all' ? c.goldBright : c.ink }]}>
                  {t('الكل', 'All')}
                </Text>
              </Pressable>
              {storeDetail.categories.map((cat) => (
                <Pressable
                  key={cat.id}
                  onPress={() => setActiveStoreCatId(cat.id)}
                  style={[styles.chip, { backgroundColor: c.card, borderColor: c.border }, activeStoreCatId === cat.id && { backgroundColor: c.obsidian, borderColor: c.obsidian }]}
                >
                  <Text style={[styles.chipText, { color: activeStoreCatId === cat.id ? c.goldBright : c.ink }]}>
                    {isAr ? cat.nameAr : cat.nameEn}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            {(() => {
              const visibleMenuProducts = filterCustomerMenuProducts(storeDetail.products);
              const filteredMenuProducts = visibleMenuProducts
                .filter((p) => activeStoreCatId === 'all' || p.categoryId === activeStoreCatId)
                .filter((p) => {
                  const q = menuSearch.trim().toLowerCase();
                  if (!q) return true;
                  return `${p.nameAr} ${p.nameEn} ${p.descriptionAr} ${p.descriptionEn}`.toLowerCase().includes(q);
                });

              const menuViewState = resolveStoreMenuViewState({
                selectedStoreSlug,
                detailLoadedSlug,
                detailLoading,
                detailNetworkError,
                visibleProductsCount: visibleMenuProducts.length,
                filteredProductsCount: filteredMenuProducts.length,
              });

              if (menuViewState === 'error') {
                return (
                  <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.danger, gap: 10 }]}>
                    <Ionicons name="cloud-offline-outline" size={26} color={c.danger} />
                    <Text style={[styles.mutedText, { color: c.danger, fontWeight: '700', textAlign: 'center' }]}>
                      {t('تعذر تحميل قائمة المتجر بسبب خطأ في الاتصال أو الخادم.', 'Could not load store menu due to a connection or server error.')}
                    </Text>
                    <Text style={[styles.mutedText, { color: c.muted, fontSize: 11, textAlign: 'center' }]}>
                      {detailNetworkError}
                    </Text>
                    <Pressable
                      onPress={() => {
                        if (selectedStoreSlug) {
                          void openStore(selectedStoreSlug, { manualRefresh: false });
                        }
                      }}
                      style={[styles.primaryBtn, { backgroundColor: c.gold }]}
                    >
                      <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>{t('إعادة المحاولة', 'Retry')}</Text>
                    </Pressable>
                  </View>
                );
              }
              if (menuViewState === 'loading') {
                return (
                  <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.border, gap: 8 }]}>
                    <ActivityIndicator color={c.gold} />
                    <Text style={[styles.mutedText, { color: c.muted }]}>{t('جاري جلب قائمة الوجبات المباشرة...', 'Loading live menu...')}</Text>
                  </View>
                );
              }
              if (menuViewState === 'empty') {
                return (
                  <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.border, gap: 8 }]}>
                    <Text style={[styles.mutedText, { color: c.muted, textAlign: 'center' }]}>
                      {t('لا توجد وجبات متاحة في قائمة هذا المتجر حالياً.', 'No available meals in this store menu right now.')}
                    </Text>
                  </View>
                );
              }
              if (menuViewState === 'filtered_empty') {
                return (
                  <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.border, gap: 10 }]}>
                    <Text style={[styles.mutedText, { color: c.muted }]}>
                      {t('لا توجد وجبات مطابقة للبحث أو التصنيف المحدد.', 'No items match the current search or category.')}
                    </Text>
                    <Pressable
                      onPress={() => {
                        setActiveStoreCatId('all');
                        setMenuSearch('');
                      }}
                      style={[styles.addBtn, { backgroundColor: c.obsidian, alignSelf: 'center', paddingHorizontal: 16 }]}
                    >
                      <Text style={[styles.addBtnText, { color: c.goldBright }]}>
                        {t('عرض جميع الأصناف', 'Show All Items')}
                      </Text>
                    </Pressable>
                  </View>
                );
              }
              return (
                <View style={styles.listGap}>
                  {filteredMenuProducts.map((product) => (
                    <View key={product.id} style={[styles.productCard, { backgroundColor: c.card, borderColor: c.border }]}>
                      <Image
                        key={`${product.id}-${product.imageUrl || ''}`}
                        source={resolveCatalogImage(product.imageUrl || storeDetail.store.imageUrl, storeDetail.store.type)}
                        style={styles.productImg}
                      />
                      <View style={styles.productInfo}>
                        <View style={styles.orderHeader}>
                          <Text style={[styles.productName, { color: c.ink, flex: 1 }]}>{isAr ? product.nameAr : product.nameEn}</Text>
                          {product.oneTimeDiscountPercent ? (
                            <Text style={[styles.discountPill, { backgroundColor: c.successBg, color: c.success }]}>
                              −{product.oneTimeDiscountPercent}%
                            </Text>
                          ) : null}
                        </View>
                        <Text style={[styles.productDesc, { color: c.muted }]} numberOfLines={2}>
                          {isAr ? product.descriptionAr : product.descriptionEn}
                        </Text>
                        {product.ingredientsAr ? (
                          <Text style={[styles.ingredientsText, { color: c.muted }]} numberOfLines={1}>
                            {isAr ? product.ingredientsAr : product.ingredientsEn || product.ingredientsAr}
                          </Text>
                        ) : null}
                        <View style={styles.productBottom}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <Text style={[styles.priceText, { color: c.ink }]}>{formatYER(product.price, lang)}</Text>
                            {product.compareAtPrice && Number(product.compareAtPrice) > Number(product.price) ? (
                              <Text style={[styles.comparePrice, { color: c.muted }]}>{formatYER(product.compareAtPrice, lang)}</Text>
                            ) : null}
                          </View>
                          <Pressable
                            disabled={!product.isAvailable || Number(product.stockQty) <= 0 || !storeDetail.store.isOpen || storeDetail.store.isTemporarilyClosed}
                            onPress={() => {
                              setOptionProduct(product);
                              setOptionSelections([]);
                              setOptionQty(1);
                              setOptionNote('');
                            }}
                            style={[styles.addBtn, { backgroundColor: c.gold }, (!product.isAvailable || Number(product.stockQty) <= 0 || !storeDetail.store.isOpen || storeDetail.store.isTemporarilyClosed) && { opacity: 0.45 }]}
                          >
                            <Text style={[styles.addBtnText, { color: c.obsidian }]}>
                              {!storeDetail.store.isOpen || storeDetail.store.isTemporarilyClosed
                                ? t('مغلق', 'Closed')
                                : !product.isAvailable || Number(product.stockQty) <= 0
                                  ? t('نفد المخزون', 'Out')
                                  : product.optionsJson?.length
                                    ? t('إضافات +', 'Customize +')
                                    : t('أضف للسلة', 'Add +')}
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    </View>
                  ))}
                </View>
              );
            })()}

            {totalCartCount > 0 ? (
              <Pressable onPress={() => { setSelectedStoreSlug(null); setTab('cart'); }} style={[styles.stickyCartBar, { backgroundColor: c.obsidian, borderColor: c.gold }]}>
                <Text style={[styles.stickyCartCount, { backgroundColor: c.gold, color: c.obsidian }]}>{totalCartCount}</Text>
                <Text style={styles.stickyCartLabel}>{t('عرض السلة وإتمام الطلب', 'View Cart & Checkout')}</Text>
                <Text style={[styles.stickyCartTotal, { color: c.goldBright }]}>{formatYER(cartSummary.total, lang)}</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        ) : tab === 'home' ? (
          /* HOME STOREFRONT */
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollPad}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); refreshAll(); }} />}
          >
            <Pressable onPress={() => setTab(user ? 'account' : 'cart')} style={[styles.addrQuickBar, { backgroundColor: c.card, borderColor: c.border, flexDirection: isAr ? 'row-reverse' : 'row' }]}>
              <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                <Ionicons name="location-outline" size={16} color={c.goldTextOnBg} />
                <Text style={[styles.addrQuickText, { color: c.ink, flex: 1 }]} numberOfLines={1}>
                  {t('التوصيل إلى:', 'Deliver to:')} {activeAddressLabel}
                </Text>
              </View>
              <Text style={[styles.linkGold, { color: c.goldTextOnBg }]}>{t('تغيير', 'Change')}</Text>
            </Pressable>

            <View style={styles.homeHero}>
              <Image source={UI_IMAGES.hero} style={styles.homeHeroImg} />
              <View style={styles.homeHeroOverlay}>
                <Text style={[styles.heroBadge, { color: c.goldBright }]}>{t('وِصَال | ضمان الموعد وسرعة التوصيل', 'WESAL · ON-TIME GUARANTEE')}</Text>
                <Text style={styles.homeHeroTitle}>
                  {t('مطاعم، تموينات، وصيدليات معتمدة لباب بيتك', 'Restaurants, Groceries & Pharmacies to Your Door')}
                </Text>
              </View>
            </View>

            <View style={[styles.searchCard, { backgroundColor: c.card, borderColor: c.border }]}>
              <TextInput
                value={searchQ}
                onChangeText={setSearchQ}
                placeholder={t('ابحث عن مطعم، وجبة، صيدلية أو تموينات...', 'Search restaurants, dishes, pharmacy...')}
                placeholderTextColor="#8E94A0"
                style={[styles.searchInput, { backgroundColor: c.cardAlt, color: c.ink }]}
              />

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catChipsRow}>
                {[
                  { id: 'all', ar: 'الكل', en: 'All' },
                  { id: 'restaurant', ar: 'المطاعم', en: 'Restaurants' },
                  { id: 'grocery', ar: 'التموينات', en: 'Groceries' },
                  { id: 'pharmacy', ar: 'الصيدليات', en: 'Pharmacies' },
                  { id: 'retail', ar: 'التجزئة والبن', en: 'Coffee & Retail' },
                ].map((cat) => (
                  <Pressable
                    key={cat.id}
                    onPress={() => setActiveType(cat.id)}
                    style={[styles.chip, { backgroundColor: c.cardAlt, borderColor: c.border }, activeType === cat.id && { backgroundColor: c.obsidian, borderColor: c.obsidian }]}
                  >
                    <Text style={[styles.chipText, { color: activeType === cat.id ? c.goldBright : c.ink }]}>
                      {isAr ? cat.ar : cat.en}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catChipsRow}>
                {(
                  [
                    { id: 'default', ar: 'المميزة', en: 'Featured' },
                    { id: 'fastest', ar: 'الأسرع توصيلاً', en: 'Fastest ETA' },
                    { id: 'lowestFee', ar: 'أقل رسوم توصيل', en: 'Lowest Fee' },
                    { id: 'topRated', ar: 'الأعلى تقييماً +4.5', en: 'Top Rated' },
                    { id: 'openNow', ar: 'مفتوح الآن', en: 'Open Now' },
                  ] as const
                ).map((s) => (
                  <Pressable
                    key={s.id}
                    onPress={() => setSortMode(s.id)}
                    style={[styles.zoneChip, { backgroundColor: c.card, borderColor: c.borderStrong }, sortMode === s.id && { borderColor: c.gold, backgroundColor: c.goldSoft }]}
                  >
                    <Text style={[styles.zoneChipText, { color: sortMode === s.id ? c.ink : c.muted }]}>
                      {isAr ? s.ar : s.en}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>

              {zones.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catChipsRow}>
                  <Pressable
                    onPress={() => setSelectedZoneId(null)}
                    style={[styles.zoneChip, { backgroundColor: c.card, borderColor: c.borderStrong }, selectedZoneId === null && { borderColor: c.gold, backgroundColor: c.goldSoft }]}
                  >
                    <Text style={[styles.zoneChipText, { color: selectedZoneId === null ? c.ink : c.muted }]}>
                      {t('كل المدن', 'All Cities')}
                    </Text>
                  </Pressable>
                  {zones.map((z) => (
                    <Pressable
                      key={z.id}
                      onPress={() => setSelectedZoneId(z.id)}
                      style={[styles.zoneChip, { backgroundColor: c.card, borderColor: c.borderStrong }, selectedZoneId === z.id && { borderColor: c.gold, backgroundColor: c.goldSoft }]}
                    >
                      <Text style={[styles.zoneChipText, { color: selectedZoneId === z.id ? c.ink : c.muted }]}>
                        {z.city}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
            </View>

            {coupons.length > 0 || promos.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                {coupons.map((cp) => (
                  <Pressable
                    key={cp.id}
                    onPress={() => {
                      setCouponInput(cp.code);
                      setAppliedCoupon(cp.code);
                      setBannerSuccess(t(`تم تفعيل كود الخصم ${cp.code} وتطبيقه على السلة`, `Coupon ${cp.code} activated in Cart`));
                    }}
                    style={[styles.couponCard, { backgroundColor: c.obsidian, borderColor: c.gold }]}
                  >
                    <Text style={[styles.couponCode, { color: c.goldBright }]}>{cp.code}</Text>
                    <Text style={styles.couponDesc}>
                      {cp.discountType === 'PERCENT' ? `${cp.discountValue}%` : formatYER(cp.discountValue, lang)} {t('خصم · اضغط للتطبيق', 'OFF · Tap to apply')}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}

            <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <Text style={[styles.sectionHeading, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>
                {t('المتاجر والمطاعم المعتمدة', 'Verified Stores & Restaurants')} ({displayedStores.length})
              </Text>
              {catalogUpdateNotice ? (
                <Pressable
                  onPress={() => setCatalogUpdateNotice('')}
                  style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: '#DCFCE7', borderWidth: 1, borderColor: '#86EFAC' }}
                >
                  <Text style={{ color: '#166534', fontSize: 11, fontWeight: '700' }}>{catalogUpdateNotice}</Text>
                </Pressable>
              ) : null}
            </View>

            {displayedStores.length === 0 ? (
              catalogNetworkError ? (
                <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.danger, gap: 10 }]}>
                  <Ionicons name="cloud-offline-outline" size={28} color={c.danger} />
                  <Text style={[styles.mutedText, { color: c.danger, fontWeight: '700', textAlign: 'center' }]}>
                    {t('تعذر تحميل المتاجر حالياً بسبب ضعف أو انقطاع الاتصال بالشبكة.', 'Could not load stores due to a network issue.')}
                  </Text>
                  <Text style={[styles.mutedText, { color: c.muted, fontSize: 11, textAlign: 'center' }]}>
                    {catalogNetworkError}
                  </Text>
                  <Pressable onPress={() => { setRefreshing(true); refreshAll(); }} style={[styles.primaryBtn, { backgroundColor: c.gold }]}>
                    <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>{t('إعادة المحاولة', 'Retry')}</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.border }]}>
                  <Text style={[styles.mutedText, { color: c.muted }]}>{t('لا توجد متاجر مطابقة للبحث الحالي.', 'No stores match the current filter.')}</Text>
                </View>
              )
            ) : (
              <View style={styles.listGap}>
                {displayedStores.map((store) => {
                  const isFav = favorites.some((f) => f.id === store.id);
                  const etaMin = Math.max(15, Number(store.estimatedTotalMins ?? store.prepTimeMins ?? 20));
                  const busyLabel =
                    store.busynessStatus === 'PEAK'
                      ? t('ضغط طلبات مرتفع', 'Peak Load')
                      : store.busynessStatus === 'BUSY'
                        ? t('مزدحم', 'Busy')
                        : t('عادي', 'Normal');
                  const busyColor = store.busynessStatus === 'PEAK' ? c.danger : store.busynessStatus === 'BUSY' ? c.warning : c.success;
                  return (
                    <Pressable key={store.id} onPress={() => openStore(store.slug)} style={[styles.storeCard, { backgroundColor: c.card, borderColor: c.border }]}>
                      <View style={styles.storeImgWrap}>
                        <Image
                          key={`${store.id}-${store.imageUrl || ''}`}
                          source={resolveCatalogImage(store.imageUrl, store.type)}
                          style={styles.storeCardImg}
                        />
                        <Pressable onPress={() => toggleFavorite(store.id)} style={styles.favFloat}>
                          <Ionicons
                            name={isFav ? 'heart' : 'heart-outline'}
                            size={18}
                            color={isFav ? '#F87171' : '#FFFFFF'}
                          />
                        </Pressable>
                        <View style={[styles.etaBadge, { borderColor: c.gold, flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', gap: 4 }]}>
                          <Ionicons name="flash" size={11} color={c.goldBright} />
                          <Text style={[styles.etaBadgeText, { color: c.goldBright }]}>
                            {etaMin}-{etaMin + 10} {t('د', 'm')}
                          </Text>
                        </View>
                      </View>
                      <View style={styles.storeCardBody}>
                        <View style={[styles.storeMetaRow, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
                          <Text style={[styles.cityTag, { color: c.muted }]}>{store.city}</Text>
                          <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', gap: 3 }}>
                            <Ionicons name="star" size={12} color={c.goldTextOnBg} />
                            <Text style={[styles.ratingTag, { color: c.goldTextOnBg }]}>{store.ratingAvg}</Text>
                          </View>
                          <Text style={[styles.openTag, { color: store.isOpen && !store.isTemporarilyClosed ? c.success : c.danger }]}>
                            {store.isOpen && !store.isTemporarilyClosed ? t('مفتوح الآن', 'Open') : t('مغلق', 'Closed')}
                          </Text>
                          <Text style={[styles.busyTag, { color: busyColor }]}>• {busyLabel}</Text>
                          {typeof (store as { availableProductsCount?: number }).availableProductsCount === 'number' ? (
                            <Text style={[styles.busyTag, { color: ((store as { availableProductsCount?: number }).availableProductsCount ?? 0) > 0 ? c.goldTextOnBg : c.muted }]}>
                              • {((store as { availableProductsCount?: number }).availableProductsCount ?? 0) > 0
                                ? t(`${(store as { availableProductsCount?: number }).availableProductsCount} وجبة`, `${(store as { availableProductsCount?: number }).availableProductsCount} meals`)
                                : t('قيد التحديث', 'Updating')}
                            </Text>
                          ) : null}
                        </View>
                        <Text style={[styles.storeCardTitle, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{isAr ? store.nameAr : store.nameEn}</Text>
                        <Text style={[styles.descText, { color: c.muted, textAlign: isAr ? 'right' : 'left' }]} numberOfLines={2}>
                          {isAr ? store.descriptionAr : store.descriptionEn}
                        </Text>
                        <View style={[styles.storeFooter, { borderTopColor: c.cardAlt, flexDirection: isAr ? 'row-reverse' : 'row' }]}>
                          <Text style={[styles.feeLabel, { color: c.muted }]}>
                            {t('التوصيل', 'Fee')}: {formatYER(store.deliveryFee, lang)} · {t('أدنى طلب', 'Min')}: {formatYER(store.minOrderAmount, lang)}
                          </Text>
                          <View style={[styles.browsePill, { backgroundColor: c.obsidian }]}>
                            <Text style={[styles.browsePillText, { color: c.goldBright }]}>{t('تصفح القائمة', 'Menu')}</Text>
                          </View>
                        </View>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </ScrollView>
        ) : tab === 'cart' ? (
          /* CART & CHECKOUT */
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad}>
            <Text style={[styles.sectionHeading, { color: c.ink }]}>{t('سلة المشتريات وإتمام الطلب', 'Cart & Checkout')}</Text>
            {cart.length === 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.border }]}>
                <Text style={[styles.mutedText, { color: c.muted }]}>{t('سلة المشتريات فارغة حالياً.', 'Your shopping cart is empty.')}</Text>
                <Pressable onPress={() => setTab('home')} style={[styles.primaryBtn, { backgroundColor: c.gold }]}>
                  <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>{t('استعراض المطاعم والمتاجر', 'Browse Stores')}</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.listGap}>
                <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
                  <Text style={[styles.cardTitle, { color: c.ink }]}>
                    {t('الطلب من:', 'Ordering from:')} {isAr ? cart[0].store.nameAr : cart[0].store.nameEn}
                  </Text>
                  {cart.map((line, idx) => (
                    <View key={`${line.product.id}-${idx}`} style={[styles.cartRow, { borderBottomColor: c.cardAlt }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.productName, { color: c.ink }]}>{isAr ? line.product.nameAr : line.product.nameEn}</Text>
                        <Text style={[styles.mutedText, { color: c.muted }]}>{formatYER(line.product.price, lang)}</Text>
                      </View>
                      <View style={styles.qtyRow}>
                        <Pressable onPress={() => updateCartQty(idx, -1)} style={[styles.qtyBtn, { backgroundColor: c.cardAlt }]}>
                          <Text style={[styles.qtyBtnText, { color: c.ink }]}>−</Text>
                        </Pressable>
                        <Text style={[styles.qtyVal, { color: c.ink }]}>{line.quantity}</Text>
                        <Pressable onPress={() => updateCartQty(idx, 1)} style={[styles.qtyBtn, { backgroundColor: c.cardAlt }]}>
                          <Text style={[styles.qtyBtnText, { color: c.ink }]}>+</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>

                <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
                  <Text style={[styles.cardTitle, { color: c.ink }]}>{t('عنوان التوصيل', 'Delivery Address')}</Text>
                  {addresses.map((addr) => (
                    <Pressable
                      key={addr.id}
                      onPress={() => setSelectedAddressId(addr.id)}
                      style={[
                        styles.addrOption,
                        { borderColor: c.border, backgroundColor: c.cardAlt },
                        selectedAddressId === addr.id && { borderColor: c.gold, backgroundColor: c.goldSoft },
                      ]}
                    >
                      <Text style={[styles.addrTitle, { color: c.ink }]}>
                        {addr.label} — {addr.city} / {addr.district}
                      </Text>
                      <Text style={[styles.mutedText, { color: c.muted }]}>{addr.street}</Text>
                    </Pressable>
                  ))}
                  <Pressable onPress={() => setSelectedAddressId(null)} style={styles.linkBtn}>
                    <Text style={[styles.linkGold, { color: c.goldTextOnBg }]}>+ {t('إدخال عنوان جديد أو تحديد موقعي', 'Use custom address or current GPS')}</Text>
                  </Pressable>
                  {!selectedAddressId ? (
                    <View style={styles.listGap}>
                      <TextInput
                        value={inlineAddr.city}
                        onChangeText={(v) => setInlineAddr({ ...inlineAddr, city: v })}
                        placeholder={t('المدينة', 'City')}
                        placeholderTextColor="#8E94A0"
                        style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                      />
                      <TextInput
                        value={inlineAddr.district}
                        onChangeText={(v) => setInlineAddr({ ...inlineAddr, district: v })}
                        placeholder={t('الحي', 'District')}
                        placeholderTextColor="#8E94A0"
                        style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                      />
                      <TextInput
                        value={inlineAddr.street}
                        onChangeText={(v) => setInlineAddr({ ...inlineAddr, street: v })}
                        placeholder={t('الشارع / أقرب معلم', 'Street / Landmark')}
                        placeholderTextColor="#8E94A0"
                        style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                      />
                      <Pressable onPress={useCurrentGpsForAddress} style={[styles.secondaryBtn, { backgroundColor: c.obsidian }]}>
                        <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>
                          {t(`التقاط إحداثياتي الحالية (${inlineAddr.lat.toFixed(4)}, ${inlineAddr.lng.toFixed(4)})`, `Capture GPS (${inlineAddr.lat.toFixed(4)}, ${inlineAddr.lng.toFixed(4)})`)}
                        </Text>
                      </Pressable>
                      <LiveRouteMap
                        theme={c}
                        isAr={isAr}
                        interactivePick
                        accuracyMeters={gpsAccuracyMeters}
                        store={
                          cart[0]?.store
                            ? {
                                lat: Number(cart[0].store.lat || 15.3547),
                                lng: Number(cart[0].store.lng || 44.2066),
                                label: isAr ? cart[0].store.nameAr : cart[0].store.nameEn,
                              }
                            : null
                        }
                        dropoff={{
                          lat: inlineAddr.lat,
                          lng: inlineAddr.lng,
                          label: t('موقع التسليم', 'Dropoff Pin'),
                        }}
                        onPickCoordinate={(lat, lng) => {
                          setInlineAddr((prev) => ({ ...prev, lat, lng }));
                          setBannerSuccess(t('تم تحديد موقع التسليم على الخريطة بدقة.', 'Delivery pin updated on map.'));
                        }}
                        height={195}
                      />
                    </View>
                  ) : null}
                </View>

                <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
                  <Text style={[styles.cardTitle, { color: c.ink }]}>{t('الدفع وكود الخصم', 'Payment & Promo Code')}</Text>
                  <View style={styles.payRow}>
                    <Pressable
                      onPress={() => setPaymentMethod('COD')}
                      style={[styles.payChip, { borderColor: c.borderStrong }, paymentMethod === 'COD' && { backgroundColor: c.obsidian, borderColor: c.obsidian }]}
                    >
                      <Text style={[styles.payChipText, { color: paymentMethod === 'COD' ? c.goldBright : c.ink }]}>
                        {t('الدفع عند الاستلام', 'Cash on Delivery')}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setPaymentMethod('WALLET')}
                      style={[styles.payChip, { borderColor: c.borderStrong }, paymentMethod === 'WALLET' && { backgroundColor: c.obsidian, borderColor: c.obsidian }]}
                    >
                      <Text style={[styles.payChipText, { color: paymentMethod === 'WALLET' ? c.goldBright : c.ink }]}>
                        {t('المحفظة', 'Wallet')} ({formatYER(wallet?.balance ?? 0, lang)})
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.payRow}>
                    <Pressable
                      onPress={() => setDeliveryPref('HAND_TO_ME')}
                      style={[styles.zoneChip, { borderColor: c.borderStrong, flex: 1, alignItems: 'center' }, deliveryPref === 'HAND_TO_ME' && { borderColor: c.gold, backgroundColor: c.goldSoft }]}
                    >
                      <Text style={[styles.zoneChipText, { color: deliveryPref === 'HAND_TO_ME' ? c.ink : c.muted }]}>
                        {t('تسليم باليد', 'Hand to Me')}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setDeliveryPref('LEAVE_AT_DOOR')}
                      style={[styles.zoneChip, { borderColor: c.borderStrong, flex: 1, alignItems: 'center' }, deliveryPref === 'LEAVE_AT_DOOR' && { borderColor: c.gold, backgroundColor: c.goldSoft }]}
                    >
                      <Text style={[styles.zoneChipText, { color: deliveryPref === 'LEAVE_AT_DOOR' ? c.ink : c.muted }]}>
                        {t('اتركه عند الباب', 'Leave at Door')}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setNoCutlery((v) => !v)}
                      style={[styles.zoneChip, { borderColor: c.borderStrong }, noCutlery && { borderColor: c.gold, backgroundColor: c.goldSoft }]}
                    >
                      <Text style={[styles.zoneChipText, { color: noCutlery ? c.ink : c.muted }]}>
                        {t('بدون أدوات', 'No Cutlery')}
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.payRow}>
                    <TextInput
                      value={couponInput}
                      onChangeText={setCouponInput}
                      autoCapitalize="characters"
                      placeholder={t('كود الخصم (مثل WESAL15)', 'Coupon code (e.g. WESAL15)')}
                      placeholderTextColor="#8E94A0"
                      style={[styles.input, { flex: 1, backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                    />
                    <Pressable
                      onPress={() => {
                        setAppliedCoupon(couponInput.trim().toUpperCase());
                      }}
                      style={[styles.secondaryBtn, { backgroundColor: c.obsidian }]}
                    >
                      <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>{t('تطبيق الكود', 'Apply')}</Text>
                    </Pressable>
                  </View>
                  {quoteData?.pricing?.couponError ? (
                    <Text style={{ color: c.danger, fontSize: 12, fontWeight: '700' }}>{quoteData.pricing.couponError}</Text>
                  ) : quoteData?.pricing?.couponApplied ? (
                    <Text style={{ color: c.success, fontSize: 12, fontWeight: '700' }}>
                      ✓ {t(`تم تطبيق الكود وخصم ${formatYER(cartSummary.discount, lang)}`, `Coupon applied (-${formatYER(cartSummary.discount, lang)})`)}
                    </Text>
                  ) : null}

                  {/* Delivery Timing / Scheduling (Keeta) */}
                  <View style={{ gap: 6 }}>
                    <Text style={[styles.label, { color: c.ink }]}>{t('توقيت التوصيل', 'Delivery Timing')}</Text>
                    <View style={styles.payRow}>
                      {[
                        { key: 'ASAP', ar: 'فوري الآن', en: 'ASAP' },
                        { key: '30-45m', ar: 'بعد 30-45د', en: '30-45m' },
                        { key: '18:00-20:00', ar: 'مساءً 6-8', en: '6-8 PM' },
                        { key: '20:00-22:00', ar: 'ليلاً 8-10', en: '8-10 PM' },
                      ].map((slot) => {
                        const active = scheduledSlot === slot.key;
                        return (
                          <Pressable
                            key={slot.key}
                            onPress={() => setScheduledSlot(slot.key)}
                            style={[
                              styles.zoneChip,
                              { borderColor: c.borderStrong, flex: 1, alignItems: 'center' },
                              active && { borderColor: c.gold, backgroundColor: c.goldSoft },
                            ]}
                          >
                            <Text style={[styles.zoneChipText, { color: active ? c.ink : c.muted }]}>
                              {isAr ? slot.ar : slot.en}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  {/* Courier Tipping (100% direct to driver) */}
                  <View style={{ gap: 6 }}>
                    <Text style={[styles.label, { color: c.ink }]}>
                      {t('إكرامية المندوب (تصل 100% للمندوب)', 'Courier Tip (100% goes to courier)')}
                    </Text>
                    <View style={styles.payRow}>
                      {[0, 200, 500, 1000].map((amt) => {
                        const active = tipAmount === amt;
                        return (
                          <Pressable
                            key={amt}
                            onPress={() => setTipAmount(amt)}
                            style={[
                              styles.zoneChip,
                              { borderColor: c.borderStrong, flex: 1, alignItems: 'center' },
                              active && { borderColor: c.gold, backgroundColor: c.goldSoft },
                            ]}
                          >
                            <Text style={[styles.zoneChipText, { color: active ? c.ink : c.muted }]}>
                              {amt === 0 ? t('بدون', 'None') : formatYER(amt, lang)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <TextInput
                    value={orderNotes}
                    onChangeText={setOrderNotes}
                    placeholder={t('ملاحظات للمطعم أو المندوب', 'Delivery notes (optional)')}
                    placeholderTextColor="#8E94A0"
                    style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                  />

                  <View style={[styles.summaryBlock, { borderTopColor: c.border }]}>
                    {cartSummary.promisedMinutes ? (
                      <View style={[styles.otpBox, { backgroundColor: c.goldSoft, borderColor: c.gold, marginBottom: 4 }]}>
                        <Text style={{ color: c.ink, fontSize: 12, fontWeight: '700' }}>
                          ⏱ {t('ضمان الموعد — كيتا:', 'On-Time Guarantee:')}
                        </Text>
                        <Text style={{ color: c.goldTextOnBg, fontSize: 12, fontWeight: '900' }}>
                          {t(`خلال ${cartSummary.promisedMinutes} دقيقة`, `Within ${cartSummary.promisedMinutes} min`)}
                        </Text>
                      </View>
                    ) : null}
                    <View style={styles.summaryRow}>
                      <Text style={[styles.mutedText, { color: c.muted }]}>{t('المجموع الفرعي', 'Subtotal')}</Text>
                      <Text style={[styles.priceText, { color: c.ink }]}>{formatYER(cartSummary.subtotal, lang)}</Text>
                    </View>
                    <View style={styles.summaryRow}>
                      <Text style={[styles.mutedText, { color: c.muted }]}>
                        {t('رسوم التوصيل', 'Delivery Fee')}
                        {cartSummary.distanceKm ? ` (${cartSummary.distanceKm.toFixed(1)} ${t('كم', 'km')})` : ''}
                      </Text>
                      <Text style={[styles.priceText, { color: c.ink }]}>{formatYER(cartSummary.deliveryFee, lang)}</Text>
                    </View>
                    {cartSummary.tipAmount > 0 ? (
                      <View style={styles.summaryRow}>
                        <Text style={{ color: c.goldTextOnBg, fontSize: 12, fontWeight: '700' }}>{t('إكرامية المندوب', 'Courier Tip')}</Text>
                        <Text style={{ color: c.goldTextOnBg, fontSize: 13, fontWeight: '800' }}>+{formatYER(cartSummary.tipAmount, lang)}</Text>
                      </View>
                    ) : null}
                    {cartSummary.discount > 0 ? (
                      <View style={styles.summaryRow}>
                        <Text style={{ color: c.success, fontSize: 12, fontWeight: '700' }}>{t('الخصم الفوري', 'Promo Discount')}</Text>
                        <Text style={{ color: c.success, fontSize: 13, fontWeight: '800' }}>−{formatYER(cartSummary.discount, lang)}</Text>
                      </View>
                    ) : null}
                    <View style={styles.summaryRow}>
                      <Text style={[styles.cardTitle, { color: c.ink }]}>{t('الإجمالي النهائي', 'Final Total')}</Text>
                      <Text style={[styles.totalGold, { color: c.goldTextOnBg }]}>{formatYER(cartSummary.total, lang)}</Text>
                    </View>
                  </View>

                  <Pressable onPress={placeOrder} disabled={placingOrder} style={[styles.primaryBtn, { backgroundColor: c.gold }]}>
                    {placingOrder ? (
                      <ActivityIndicator color={c.obsidian} />
                    ) : (
                      <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>
                        {user ? t('تأكيد وإرسال الطلب الآن', 'Confirm & Place Order') : t('سجل دخولك لإتمام الطلب', 'Sign In to Checkout')}
                      </Text>
                    )}
                  </Pressable>
                </View>
              </View>
            )}
          </ScrollView>
        ) : tab === 'orders' ? (
          /* ORDERS TAB */
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollPad}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); refreshAll(); }} />}
          >
            <Text style={[styles.sectionHeading, { color: c.ink }]}>{t('طلباتي وتتبع التوصيل', 'My Orders & Live Tracking')}</Text>
            {!user ? (
              <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.border }]}>
                <Text style={[styles.mutedText, { color: c.muted }]}>{t('سجل الدخول لمتابعة طلباتك المباشرة ورمز التسليم.', 'Sign in to view active orders and OTP codes.')}</Text>
                <Pressable onPress={() => setShowAuthModal(true)} style={[styles.primaryBtn, { backgroundColor: c.gold }]}>
                  <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>{t('تسجيل الدخول / حساب جديد', 'Sign In / Register')}</Text>
                </Pressable>
              </View>
            ) : orders.length === 0 ? (
              ordersNetworkError ? (
                <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.danger, gap: 10 }]}>
                  <Ionicons name="cloud-offline-outline" size={28} color={c.danger} />
                  <Text style={[styles.mutedText, { color: c.danger, fontWeight: '700', textAlign: 'center' }]}>
                    {t('تعذر جلب طلباتك بسبب مشكلة في الشبكة.', 'Could not load your orders due to a network issue.')}
                  </Text>
                  <Text style={[styles.mutedText, { color: c.muted, fontSize: 11, textAlign: 'center' }]}>
                    {ordersNetworkError}
                  </Text>
                  <Pressable onPress={() => { setRefreshing(true); refreshAll(); }} style={[styles.primaryBtn, { backgroundColor: c.gold }]}>
                    <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>{t('إعادة المحاولة', 'Retry')}</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.border }]}>
                  <Text style={[styles.mutedText, { color: c.muted }]}>{t('لا توجد طلبات حتى الآن.', 'No orders placed yet.')}</Text>
                </View>
              )
            ) : (
              <View style={styles.listGap}>
                {orders.map((ord) => {
                  // Strict sequential flow: Customer submits -> Restaurant accepts -> Kitchen prepares -> Ready/Driver -> Delivered
                  const stepIdx =
                    ord.status === 'PENDING'
                      ? 1
                      : ord.status === 'ACCEPTED'
                        ? 2
                        : ord.status === 'PREPARING' || ord.status === 'READY_FOR_PICKUP'
                          ? 3
                          : ord.status === 'COURIER_ASSIGNED' || ord.status === 'PICKED_UP' || ord.status === 'ON_THE_WAY'
                            ? 4
                            : ord.status === 'DELIVERED'
                              ? 5
                              : 0;
                  return (
                    <Pressable key={ord.id} onPress={() => openOrderDetails(ord)} style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
                      <View style={styles.orderHeader}>
                        <Text style={[styles.orderNum, { color: c.ink }]}>#{ord.orderNumber}</Text>
                        <Text style={[styles.statusBadge, { color: c.goldTextOnBg, backgroundColor: c.goldSoft }]}>
                          {isAr ? STATUS_AR[ord.status] || ord.status : ord.status}
                        </Text>
                      </View>
                      <Text style={[styles.cardTitle, { color: c.ink }]}>
                        {ord.store ? (isAr ? ord.store.nameAr : ord.store.nameEn) : t('متجر وِصَال', 'WESAL Store')}
                      </Text>
                      {stepIdx > 0 ? (
                        <View style={[styles.stepperRow, { backgroundColor: c.cardAlt }]}>
                          {[
                            t('إرسال', 'Sent'),
                            t('قبول المطعم', 'Accepted'),
                            t('التجهيز', 'Prep'),
                            t('المندوب', 'Driver'),
                            t('وصل', 'Done'),
                          ].map((lbl, idx) => {
                            const filled = idx + 1 <= stepIdx;
                            return (
                              <View key={lbl} style={styles.stepItem}>
                                <View style={[styles.stepDot, { backgroundColor: filled ? c.gold : c.borderStrong }]} />
                                <Text style={[styles.stepText, { color: filled ? c.ink : c.muted }]} numberOfLines={1}>{lbl}</Text>
                              </View>
                            );
                          })}
                        </View>
                      ) : null}
                      <Text style={[styles.mutedText, { color: c.muted }]}>
                        {formatYER(ord.totalAmount, lang)} · {ord.paymentMethod}
                        {ord.tipAmount && ord.tipAmount > 0 ? ` · ${t('إكرامية', 'Tip')}: ${formatYER(ord.tipAmount, lang)}` : ''}
                        {ord.scheduledSlot ? ` · 🗓 ${ord.scheduledSlot}` : ''}
                      </Text>
                      {ord.onTimeGuarantee ? (
                        <View
                          style={[
                            styles.otpBox,
                            {
                              backgroundColor: ord.onTimeGuarantee.isLate ? c.warningBg : c.goldSoft,
                              borderColor: ord.onTimeGuarantee.isLate ? c.warning : c.gold,
                            },
                          ]}
                        >
                          <Text style={{ color: c.ink, fontSize: 11, fontWeight: '700', flex: 1 }}>
                            {ord.onTimeGuarantee.claimStatus === 'APPROVED' || ord.onTimeGuarantee.claimed
                              ? t('تم اعتماد وصرف تعويض ضمان الموعد ✓', 'On-Time compensation approved & credited ✓')
                              : ord.onTimeGuarantee.claimStatus === 'PENDING'
                                ? t('طلب التعويض بانتظار مراجعة واعتماد الإدارة', 'Claim pending admin review')
                                : ord.onTimeGuarantee.claimStatus === 'REJECTED'
                                  ? t('تم رفض طلب التعويض من الإدارة', 'Compensation claim rejected')
                                  : ord.onTimeGuarantee.guaranteeEligible
                                    ? t(`تأخر ${ord.onTimeGuarantee.lateMinutes}د — مستحق لطلب تعويض +${formatYER(ord.onTimeGuarantee.compensationAmount, lang)}`, `Late ${ord.onTimeGuarantee.lateMinutes}m — Eligible for +${formatYER(ord.onTimeGuarantee.compensationAmount, lang)}`)
                                    : ord.onTimeGuarantee.remainingMinutes > 0
                                      ? t(`ضمان الموعد: متبقي ${ord.onTimeGuarantee.remainingMinutes}د`, `On-Time Guarantee: ${ord.onTimeGuarantee.remainingMinutes}m left`)
                                      : t(`الوقت الموعود: ${ord.onTimeGuarantee.promisedMinutes}د`, `Promised ETA: ${ord.onTimeGuarantee.promisedMinutes}m`)}
                          </Text>
                          {ord.onTimeGuarantee.guaranteeEligible &&
                          !ord.onTimeGuarantee.claimed &&
                          (!ord.onTimeGuarantee.claimStatus || ord.onTimeGuarantee.claimStatus === 'NONE') ? (
                            <Pressable
                              onPress={() => claimOrderGuarantee(ord.id)}
                              disabled={claimingGuaranteeId === ord.id}
                              style={[styles.browsePill, { backgroundColor: c.obsidian }]}
                            >
                              <Text style={[styles.browsePillText, { color: c.goldBright }]}>
                                {claimingGuaranteeId === ord.id ? '...' : t('رفع طلب تعويض', 'Request Claim')}
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>
                      ) : null}
                      {ord.deliveryOtpCode && ord.status !== 'DELIVERED' && ord.status !== 'CANCELLED' ? (
                        <View style={[styles.otpBox, { backgroundColor: c.goldSoft, borderColor: c.gold }]}>
                          <Text style={[styles.otpLabel, { color: c.ink }]}>{t('رمز تأكيد التسليم للمندوب:', 'Delivery Verification OTP:')}</Text>
                          <Text style={[styles.otpValue, { color: c.goldTextOnBg }]}>{ord.deliveryOtpCode}</Text>
                        </View>
                      ) : null}
                      <View style={[styles.storeFooter, { borderTopColor: c.cardAlt }]}>
                        <Text style={[styles.linkGold, { color: c.goldTextOnBg }]}>{t('التفاصيل والتتبع ←', 'Details & Track →')}</Text>
                        <Pressable onPress={() => handleReorder(ord.id)} style={[styles.browsePill, { backgroundColor: c.obsidian }]}>
                          <Text style={[styles.browsePillText, { color: c.goldBright }]}>{t('إعادة الطلب ↻', 'Reorder ↻')}</Text>
                        </Pressable>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </ScrollView>
        ) : tab === 'favorites' ? (
          /* FAVORITES TAB */
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad}>
            <Text style={[styles.sectionHeading, { color: c.ink }]}>{t('المتاجر المفضلة', 'Favorite Stores')}</Text>
            {!user ? (
              <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.border }]}>
                <Text style={[styles.mutedText, { color: c.muted }]}>{t('سجل الدخول لحفظ متاجرك ومطاعمك المفضلة.', 'Sign in to save favorite stores.')}</Text>
                <Pressable onPress={() => setShowAuthModal(true)} style={[styles.primaryBtn, { backgroundColor: c.gold }]}>
                  <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>{t('تسجيل الدخول', 'Sign In')}</Text>
                </Pressable>
              </View>
            ) : favorites.length === 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.border }]}>
                <Text style={[styles.mutedText, { color: c.muted }]}>{t('لم تضف أي متجر إلى المفضلة بعد.', 'No favorite stores added yet.')}</Text>
              </View>
            ) : (
              <View style={styles.listGap}>
                {favorites.map((st) => (
                  <Pressable key={st.id} onPress={() => openStore(st.slug)} style={[styles.productCard, { backgroundColor: c.card, borderColor: c.border }]}>
                    <Image source={resolveCatalogImage(st.imageUrl, st.type)} style={styles.productImg} />
                    <View style={styles.productInfo}>
                      <Text style={[styles.productName, { color: c.ink }]}>{isAr ? st.nameAr : st.nameEn}</Text>
                      <Text style={[styles.mutedText, { color: c.muted }]}>
                        {st.city} · ★ {st.ratingAvg}
                      </Text>
                      <Pressable onPress={() => toggleFavorite(st.id)} style={{ marginTop: 6 }}>
                        <Text style={{ color: c.danger, fontSize: 12, fontWeight: '700' }}>
                          {t('إزالة من المفضلة', 'Remove')}
                        </Text>
                      </Pressable>
                    </View>
                  </Pressable>
                ))}
              </View>
            )}
          </ScrollView>
        ) : (
          /* ACCOUNT & WALLET & BIOMETRICS & TICKETS */
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad}>
            <Text style={[styles.sectionHeading, { color: c.ink }]}>{t('حسابي والمحفظة والأمان', 'Account, Wallet & Security')}</Text>
            {!user ? (
              <View style={[styles.emptyCard, { backgroundColor: c.card, borderColor: c.border }]}>
                <Text style={[styles.mutedText, { color: c.muted }]}>{t('سجل الدخول للوصول للمحفظة والعناوين والبصمة وتذاكر الدعم.', 'Sign in to manage wallet, addresses, biometrics & support.')}</Text>
                <Pressable onPress={() => setShowAuthModal(true)} style={[styles.primaryBtn, { backgroundColor: c.gold }]}>
                  <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>{t('دخول / إنشاء حساب عميل', 'Sign In / Register Customer')}</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.listGap}>
                <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
                  <View style={styles.orderHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                      {user.avatarUrl ? (
                        <Image
                          source={{ uri: user.avatarUrl.startsWith('/') ? `${getApiBaseUrl()}${user.avatarUrl}` : user.avatarUrl }}
                          style={{ width: 46, height: 46, borderRadius: 23, borderWidth: 1, borderColor: c.gold }}
                        />
                      ) : null}
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.cardTitle, { color: c.ink }]}>{user.fullName}</Text>
                        <Text style={[styles.mutedText, { color: c.muted }]}>{user.email}</Text>
                        {user.phone ? <Text style={[styles.mutedText, { color: c.muted }]}>{user.phone}</Text> : null}
                      </View>
                    </View>
                    <Pressable
                      onPress={() => {
                        setProfileForm({ fullName: user.fullName, phone: user.phone || '', avatarUrl: user.avatarUrl || '' });
                        setEditingProfile((v) => !v);
                      }}
                    >
                      <Text style={[styles.linkGold, { color: c.goldTextOnBg }]}>{editingProfile ? t('إلغاء', 'Cancel') : t('تعديل', 'Edit')}</Text>
                    </Pressable>
                  </View>
                  {editingProfile ? (
                    <View style={styles.listGap}>
                      <TextInput
                        value={profileForm.fullName}
                        onChangeText={(v) => setProfileForm({ ...profileForm, fullName: v })}
                        placeholder={t('الاسم الكامل', 'Full Name')}
                        placeholderTextColor="#8E94A0"
                        style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                      />
                      <TextInput
                        value={profileForm.phone}
                        onChangeText={(v) => setProfileForm({ ...profileForm, phone: v })}
                        placeholder={t('رقم الجوال', 'Phone')}
                        placeholderTextColor="#8E94A0"
                        style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                      />
                      <TextInput
                        value={profileForm.avatarUrl}
                        onChangeText={(v) => setProfileForm({ ...profileForm, avatarUrl: v })}
                        placeholder={t('رابط الصورة الشخصية (https:// أو /api/uploads/...)', 'Avatar URL (https:// or /api/uploads/...)')}
                        placeholderTextColor="#8E94A0"
                        autoCapitalize="none"
                        style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                      />
                      <Pressable onPress={saveProfileEdits} style={[styles.primaryBtn, { backgroundColor: c.gold }]}>
                        <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>{t('حفظ التعديلات بالتحقق الآمن', 'Verify & Save Profile')}</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>

                <View style={[styles.walletCard, { backgroundColor: c.obsidian }]}>
                  <Text style={styles.walletLabel}>{t('رصيد محفظة وِصَال', 'WESAL Wallet Balance')}</Text>
                  <Text style={[styles.walletBalance, { color: c.goldBright }]}>{formatYER(wallet?.balance ?? 0, lang)}</Text>
                  {walletTxs.slice(0, 3).map((tx) => (
                    <Text key={tx.id} style={styles.walletTx}>
                      {tx.type}: {formatYER(tx.amount, lang)} — {tx.note}
                    </Text>
                  ))}
                </View>

                <View style={[styles.card, { backgroundColor: c.card, borderColor: c.gold }]}>
                  <View style={styles.orderHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Ionicons name="sparkles-outline" size={18} color={c.gold} />
                      <Text style={[styles.cardTitle, { color: c.ink }]}>{t('نقاط الولاء ومكافآت وِصَال', 'WESAL Loyalty Rewards')}</Text>
                    </View>
                    <Text style={{ color: c.goldTextOnBg, fontWeight: '800', fontSize: 12 }}>
                      {loyalty?.tier ?? 'BRONZE'}
                    </Text>
                  </View>
                  <Text style={[styles.walletBalance, { color: c.goldTextOnBg, fontSize: 22 }]}>
                    {loyalty?.loyaltyPoints ?? 0} {t('نقطة', 'pts')}
                  </Text>
                  <Text style={[styles.mutedText, { color: c.muted }]}>
                    {loyalty?.nextTierAt
                      ? t(`متبقي ${loyalty.pointsToNextTier} نقطة للترقية للمستوى التالي (+10 نقاط لكل طلب مُسلّم).`, `${loyalty.pointsToNextTier} pts to next tier (+10 pts per delivered order).`)
                      : t('أنت في أعلى مستوى ولاء في وِصَال!', 'You reached the highest WESAL loyalty tier!')}
                  </Text>
                </View>

                <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
                  <Text style={[styles.cardTitle, { color: c.ink }]}>{t('أمان البصمة وحفظ الدخول', 'Biometric Security Lock')}</Text>
                  <Text style={[styles.mutedText, { color: c.muted }]}>
                    {bioAvail?.enrolledCred
                      ? t('البصمة مفعّلة لهذا الجهاز لتسجيل الدخول الفوري واستعادة كلمة المرور.', 'Fingerprint / Face ID is active on this device.')
                      : t('فعّل البصمة للدخول السريع دون إعادة كتابة كلمة المرور.', 'Enable Fingerprint / Face ID for instant sign-in.')}
                  </Text>
                  <Pressable onPress={handleToggleBiometric} style={[styles.secondaryBtn, { backgroundColor: c.obsidian }]}>
                    <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>
                      {bioAvail?.enrolledCred ? t('إلغاء ربط البصمة', 'Disable Biometrics') : t('تفعيل الدخول بالبصمة الآن', 'Enable Biometrics Now')}
                    </Text>
                  </Pressable>
                </View>

                <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
                  <View style={styles.orderHeader}>
                    <Text style={[styles.cardTitle, { color: c.ink }]}>{t('عناوين التوصيل المحفوظة', 'Saved Addresses')} ({addresses.length})</Text>
                    <Pressable onPress={() => setAddrFormVisible((v) => !v)}>
                      <Text style={[styles.linkGold, { color: c.goldTextOnBg }]}>+ {t('جديد', 'Add')}</Text>
                    </Pressable>
                  </View>
                  {addrFormVisible ? (
                    <View style={styles.listGap}>
                      <TextInput
                        value={inlineAddr.label}
                        onChangeText={(v) => setInlineAddr({ ...inlineAddr, label: v })}
                        placeholder={t('الاسم (المنزل / العمل)', 'Label (Home / Office)')}
                        placeholderTextColor="#8E94A0"
                        style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                      />
                      <TextInput
                        value={inlineAddr.city}
                        onChangeText={(v) => setInlineAddr({ ...inlineAddr, city: v })}
                        placeholder={t('المدينة', 'City')}
                        placeholderTextColor="#8E94A0"
                        style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                      />
                      <TextInput
                        value={inlineAddr.district}
                        onChangeText={(v) => setInlineAddr({ ...inlineAddr, district: v })}
                        placeholder={t('الحي', 'District')}
                        placeholderTextColor="#8E94A0"
                        style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                      />
                      <TextInput
                        value={inlineAddr.street}
                        onChangeText={(v) => setInlineAddr({ ...inlineAddr, street: v })}
                        placeholder={t('الشارع', 'Street')}
                        placeholderTextColor="#8E94A0"
                        style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                      />
                      <Pressable onPress={useCurrentGpsForAddress} style={[styles.secondaryBtn, { backgroundColor: c.obsidian }]}>
                        <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>{t('تحديث إحداثيات GPS الحالية', 'Update GPS Coordinates')}</Text>
                      </Pressable>
                      <LiveRouteMap
                        theme={c}
                        isAr={isAr}
                        interactivePick
                        accuracyMeters={gpsAccuracyMeters}
                        dropoff={{ lat: inlineAddr.lat, lng: inlineAddr.lng, label: inlineAddr.label || t('موقعي', 'Pin') }}
                        onPickCoordinate={(lat, lng) => setInlineAddr((prev) => ({ ...prev, lat, lng }))}
                        height={180}
                      />
                      <Pressable onPress={saveNewAddress} style={[styles.primaryBtn, { backgroundColor: c.gold }]}>
                        <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>{t('حفظ العنوان', 'Save Address')}</Text>
                      </Pressable>
                    </View>
                  ) : null}
                  {addresses.map((a) => (
                    <View
                      key={a.id}
                      style={[
                        styles.addrOption,
                        { borderColor: c.border, backgroundColor: c.cardAlt },
                        selectedAddressId === a.id && { borderColor: c.gold, backgroundColor: c.goldSoft },
                      ]}
                    >
                      <View style={styles.orderHeader}>
                        <Pressable onPress={() => setSelectedAddressId(a.id)} style={{ flex: 1 }}>
                          <Text style={[styles.addrTitle, { color: c.ink }]}>{a.label} — {a.city}</Text>
                          <Text style={[styles.mutedText, { color: c.muted }]}>{a.district} / {a.street}</Text>
                        </Pressable>
                        <Pressable onPress={() => deleteAddress(a.id)}>
                          <Text style={{ color: c.danger, fontSize: 12, fontWeight: '700' }}>{t('حذف', 'Remove')}</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>

                <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
                  <Text style={[styles.cardTitle, { color: c.ink }]}>{t('الدعم الفني والتواصل المباشر', 'Technical Support & Contact')}</Text>
                  <Text style={[styles.mutedText, { color: c.muted, lineHeight: 19 }]}>
                    {isAr ? SUPPORT_ATTRIBUTION_AR : SUPPORT_ATTRIBUTION_EN}
                  </Text>
                  <View style={styles.payRow}>
                    <Pressable onPress={() => Linking.openURL(SUPPORT_TEL).catch(() => {})} style={[styles.payChip, { borderColor: c.gold }]}>
                      <Text style={[styles.payChipText, { color: c.ink }]}>📞 {SUPPORT_PHONE}</Text>
                    </Pressable>
                    <Pressable onPress={() => Linking.openURL(SUPPORT_WHATSAPP).catch(() => {})} style={[styles.payChip, { borderColor: c.success }]}>
                      <Text style={[styles.payChipText, { color: c.success }]}>{t('واتساب الدعم', 'WhatsApp')}</Text>
                    </Pressable>
                  </View>

                  {ticketForm.orderId ? (
                    <Text style={{ color: c.goldTextOnBg, fontSize: 12, fontWeight: '700' }}>
                      {t(`مرتبطة بالطلب رقم #${ticketForm.orderId}`, `Linked to Order #${ticketForm.orderId}`)}
                    </Text>
                  ) : null}
                  <TextInput
                    value={ticketForm.subject}
                    onChangeText={(v) => setTicketForm({ ...ticketForm, subject: v })}
                    placeholder={t('موضوع التذكرة', 'Subject')}
                    placeholderTextColor="#8E94A0"
                    style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                  />
                  <TextInput
                    value={ticketForm.message}
                    onChangeText={(v) => setTicketForm({ ...ticketForm, message: v })}
                    placeholder={t('اكتب تفاصيل استفسارك هنا...', 'Describe your issue or inquiry...')}
                    placeholderTextColor="#8E94A0"
                    multiline
                    style={[styles.input, { minHeight: 70, backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                  />
                  <Pressable
                    disabled={submittingTicket}
                    onPress={() => {
                      void submitSupportTicket();
                    }}
                    style={[styles.secondaryBtn, { backgroundColor: c.obsidian, opacity: submittingTicket ? 0.65 : 1 }]}
                  >
                    <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>
                      {submittingTicket ? t('جاري الإرسال...', 'Submitting...') : t('إرسال تذكرة دعم', 'Submit Support Ticket')}
                    </Text>
                  </Pressable>
                  {tickets.slice(0, 3).map((tk) => (
                    <View key={tk.id} style={[styles.ticketRow, { borderTopColor: c.cardAlt }]}>
                      <Text style={[styles.addrTitle, { color: c.ink }]}>#{tk.id} {tk.subject} ({tk.status})</Text>
                      {tk.adminReply ? <Text style={[styles.okBannerText, { color: c.success }]}>{t('رد الدعم:', 'Reply:')} {tk.adminReply}</Text> : null}
                    </View>
                  ))}
                </View>

                <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
                  <Text style={[styles.cardTitle, { color: c.ink }]}>{t('الأجهزة والجلسات النشطة', 'Active Sessions & Devices')} ({sessionsList.length})</Text>
                  {sessionsList.map((s) => (
                    <View key={s.id} style={[styles.ticketRow, { borderTopColor: c.cardAlt, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.addrTitle, { color: c.ink }]} numberOfLines={1}>{s.userAgent || t('جهاز وِصَال', 'WESAL Device')}</Text>
                        <Text style={[styles.mutedText, { color: c.muted }]}>{s.ipAddress || '—'} · {new Date(s.createdAt).toLocaleDateString(isAr ? 'ar-YE' : 'en-US')}</Text>
                      </View>
                      <Pressable
                        onPress={async () => {
                          await apiRequest(`/api/auth/sessions/${s.id}/revoke`, { method: 'POST' }).catch(() => {});
                          setSessionsList((prev) => prev.filter((x) => x.id !== s.id));
                          setBannerSuccess(t('تم إنهاء الجلسة بنجاح.', 'Session revoked.'));
                        }}
                      >
                        <Text style={{ color: c.danger, fontSize: 12, fontWeight: '700' }}>{t('إنهاء', 'Revoke')}</Text>
                      </Pressable>
                    </View>
                  ))}
                </View>

                <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
                  <Text style={[styles.cardTitle, { color: c.ink }]}>{t('الخصوصية والشروط القانونية', 'Privacy & Legal Policies')}</Text>
                  <View style={styles.payRow}>
                    <Pressable onPress={() => Linking.openURL('https://mawasil-ultimate-enterprise-ecosystem.ai.studio/privacy').catch(() => {})} style={[styles.payChip, { borderColor: c.border }]}>
                      <Text style={[styles.payChipText, { color: c.ink }]}>{t('سياسة الخصوصية', 'Privacy')}</Text>
                    </Pressable>
                    <Pressable onPress={() => Linking.openURL('https://mawasil-ultimate-enterprise-ecosystem.ai.studio/terms').catch(() => {})} style={[styles.payChip, { borderColor: c.border }]}>
                      <Text style={[styles.payChipText, { color: c.ink }]}>{t('الشروط والأحكام', 'Terms')}</Text>
                    </Pressable>
                    <Pressable onPress={() => Linking.openURL('https://mawasil-ultimate-enterprise-ecosystem.ai.studio/refund-policy').catch(() => {})} style={[styles.payChip, { borderColor: c.border }]}>
                      <Text style={[styles.payChipText, { color: c.ink }]}>{t('سياسة الاسترجاع', 'Refunds')}</Text>
                    </Pressable>
                  </View>
                </View>

                <Pressable onPress={() => setDeleteOpen(true)} style={[styles.secondaryBtn, { borderColor: c.danger, borderWidth: 1, backgroundColor: 'transparent' }]}>
                  <Text style={[styles.secondaryBtnText, { color: c.danger }]}>{t('حذف الحساب نهائياً', 'Delete Account')}</Text>
                </Pressable>

                <Pressable onPress={onLogout} style={[styles.logoutBtn, { backgroundColor: c.dangerBg }]}>
                  <Text style={[styles.logoutBtnText, { color: c.danger }]}>{t('تسجيل الخروج من الحساب', 'Sign Out')}</Text>
                </Pressable>
              </View>
            )}
          </ScrollView>
        )}
      </View>

      {/* Bottom tabs removed cleanly: top horizontal quick-switch strip + side drawer provide instant seamless navigation */}

      {/* Side-Anchored Gold Notifications Drawer (Right in Arabic / Left in English, folds on backdrop tap) */}
      <Modal visible={notifModalOpen} transparent animationType="fade" onRequestClose={() => setNotifModalOpen(false)}>
        <View style={[styles.sideModalRoot, { justifyContent: isAr ? 'flex-end' : 'flex-start' }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('إغلاق الإشعارات', 'Close notifications')}
            style={styles.sideBackdropScrim}
            onPress={() => setNotifModalOpen(false)}
          />
          <View
            style={[
              styles.sideDrawerPanel,
              {
                backgroundColor: c.card,
                borderColor: c.gold,
                borderLeftWidth: isAr ? 1.5 : 0,
                borderRightWidth: isAr ? 0 : 1.5,
              },
            ]}
          >
            <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: c.border }}>
              <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="notifications-outline" size={20} color={c.gold} />
                <Text style={[styles.cardTitle, { color: c.ink }]}>
                  {t('مركز الإشعارات', 'Notifications')} ({unreadNotifCount > 0 ? unreadNotifCount : notifications.length})
                </Text>
              </View>
              <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', gap: 6 }}>
                <Pressable
                  onPress={() => setShowNotifPrefs((v) => !v)}
                  style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: showNotifPrefs ? c.gold : c.cardAlt, borderWidth: 1, borderColor: c.border }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: showNotifPrefs ? '#101216' : c.goldTextOnBg }}>
                    {showNotifPrefs ? t('الإشعارات', 'Inbox') : t('التفضيلات', 'Prefs')}
                  </Text>
                </Pressable>
                <Pressable onPress={() => setNotifModalOpen(false)} style={{ padding: 4 }}>
                  <Ionicons name="close" size={20} color={c.goldTextOnBg} />
                </Pressable>
              </View>
            </View>
            {showNotifPrefs ? (
              <ScrollView style={{ flex: 1, marginTop: 8 }} showsVerticalScrollIndicator={false}>
                <Text style={[styles.mutedText, { color: c.muted, marginBottom: 10, textAlign: isAr ? 'right' : 'left' }]}>
                  {t('التنبيهات الحرجة والأمنية تبقى مفعلة تلقائياً لحماية حسابك وطلباتك.', 'Critical order and security alerts remain active at all times.')}
                </Text>
                {(
                  [
                    { key: 'ordersEnabled', ar: 'تحديثات الطلبات', en: 'Order Updates' },
                    { key: 'delaysEnabled', ar: 'تنبيهات التأخير وETA', en: 'Delay & ETA Alerts' },
                    { key: 'chatEnabled', ar: 'رسائل المحادثة', en: 'Order Messages' },
                    { key: 'walletEnabled', ar: 'المحفظة والرصيد', en: 'Wallet Activity' },
                    { key: 'supportEnabled', ar: 'ردود الدعم الفني', en: 'Support Replies' },
                    { key: 'promotionsEnabled', ar: 'العروض والخصومات', en: 'Promotions' },
                    { key: 'pushEnabled', ar: 'الإشعارات الفورية Push', en: 'Push Notifications' },
                    { key: 'soundEnabled', ar: 'الصوت التنبيهي', en: 'Alert Chime' },
                  ] as Array<{ key: keyof NotificationPreferences; ar: string; en: string }>
                ).map((item) => (
                  <View
                    key={item.key}
                    style={{
                      flexDirection: isAr ? 'row-reverse' : 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingVertical: 10,
                      borderBottomWidth: 1,
                      borderBottomColor: c.border,
                    }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>{t(item.ar, item.en)}</Text>
                    <Switch
                      value={Boolean(notifPrefs[item.key])}
                      trackColor={{ false: c.border, true: c.gold }}
                      onValueChange={async (val) => {
                        setNotifPrefs((prev) => ({ ...prev, [item.key]: val }));
                        if (item.key === 'soundEnabled') {
                          setSoundMuted(!val);
                          await setAlertSoundMuted(!val);
                        }
                        await apiRequest('/api/notifications/preferences', {
                          method: 'PUT',
                          body: { [item.key]: val },
                        }).catch(() => {});
                      }}
                    />
                  </View>
                ))}
              </ScrollView>
            ) : (
              <>
                <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginVertical: 8, flexWrap: 'wrap' }}>
                  <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', gap: 4 }}>
                    {(
                      [
                        { id: 'ALL', ar: 'الكل', en: 'All' },
                        { id: 'ORDER', ar: 'الطلبات', en: 'Orders' },
                        { id: 'DELAY', ar: 'التأخير', en: 'Delays' },
                        { id: 'OTHER', ar: 'أخرى', en: 'More' },
                      ] as const
                    ).map((cat) => (
                      <Pressable
                        key={cat.id}
                        onPress={() => setNotifCategory(cat.id)}
                        style={{
                          paddingHorizontal: 9,
                          paddingVertical: 4,
                          borderRadius: 8,
                          backgroundColor: notifCategory === cat.id ? c.gold : c.cardAlt,
                          borderWidth: 1,
                          borderColor: c.border,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '700', color: notifCategory === cat.id ? '#101216' : c.muted }}>
                          {t(cat.ar, cat.en)}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  {unreadNotifCount > 0 ? (
                    <Pressable
                      onPress={async () => {
                        await apiRequest('/api/notifications/read-all', { method: 'POST' }).catch(() => {});
                        setNotifications((prev) => prev.map((x) => ({ ...x, isRead: true })));
                      }}
                    >
                      <Text style={{ color: c.goldTextOnBg, fontSize: 11, fontWeight: '700' }}>
                        {t('تعليم الكل كمقروء', 'Mark all read')}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
                <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
                  {notifications.length === 0 ? (
                    <View style={{ alignItems: 'center', paddingVertical: 36, gap: 8 }}>
                      <Ionicons name="notifications-off-outline" size={30} color={c.muted} />
                      <Text style={[styles.mutedText, { color: c.muted }]}>{t('لا توجد إشعارات جديدة حالياً.', 'No notifications yet.')}</Text>
                    </View>
                  ) : (
                    notifications
                      .filter((n) => {
                        if (notifCategory === 'ALL') return true;
                        const cat = String(n.category || n.type || '').toUpperCase();
                        if (notifCategory === 'ORDER') return ['ORDER', 'DELIVERY', 'DISPATCH'].includes(cat);
                        if (notifCategory === 'DELAY') return cat === 'DELAY' || String(n.type || '').includes('DELAY');
                        return !['ORDER', 'DELIVERY', 'DISPATCH', 'DELAY'].includes(cat);
                      })
                      .slice(0, 25)
                      .map((n) => (
                        <Pressable
                          key={n.id}
                          onPress={() => {
                            void markNotifRead(n.id);
                            if (n.orderId) {
                              const foundOrder = orders.find((o) => o.id === n.orderId);
                              if (foundOrder) {
                                setNotifModalOpen(false);
                                void openOrderDetails(foundOrder);
                                return;
                              }
                              setNotifModalOpen(false);
                              setTab('orders');
                              return;
                            }
                            const route = String(n.targetRoute || '').toLowerCase();
                            if (route.includes('support') || route.includes('ticket')) {
                              setNotifModalOpen(false);
                              setSupportModalOpen(true);
                            } else if (route.includes('wallet') || route.includes('account') || route.includes('security')) {
                              setNotifModalOpen(false);
                              setTab('account');
                            }
                          }}
                          style={[
                            styles.ticketRow,
                            {
                              borderTopColor: c.border,
                              backgroundColor: !n.isRead ? c.goldSoft : c.cardAlt,
                              borderRadius: 12,
                              paddingHorizontal: 10,
                              paddingVertical: 10,
                              marginBottom: 8,
                              borderWidth: 1,
                              borderColor: !n.isRead ? c.gold : c.border,
                            },
                          ]}
                        >
                          <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                            <Text style={[styles.addrTitle, { flex: 1, color: !n.isRead ? c.goldTextOnBg : c.ink, textAlign: isAr ? 'right' : 'left' }]}>
                              {isAr ? n.titleAr : n.titleEn}
                            </Text>
                            {n.severity && n.severity !== 'INFO' ? (
                              <Text style={{ fontSize: 10, fontWeight: '800', color: '#DC2626' }}>{n.severity}</Text>
                            ) : null}
                          </View>
                          <Text style={[styles.mutedText, { color: c.muted, textAlign: isAr ? 'right' : 'left' }]}>{isAr ? n.bodyAr : n.bodyEn}</Text>
                        </Pressable>
                      ))
                  )}
                </ScrollView>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Keeta-Style Gold Side Support & Help Desk Drawer */}
      <Modal visible={supportModalOpen} transparent animationType="fade" onRequestClose={() => setSupportModalOpen(false)}>
        <View style={[styles.sideModalRoot, { justifyContent: isAr ? 'flex-end' : 'flex-start' }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('إغلاق الدعم', 'Close support desk')}
            style={styles.sideBackdropScrim}
            onPress={() => setSupportModalOpen(false)}
          />
          <View
            style={[
              styles.sideDrawerPanel,
              {
                backgroundColor: c.card,
                borderColor: c.gold,
                borderLeftWidth: isAr ? 1.5 : 0,
                borderRightWidth: isAr ? 0 : 1.5,
              },
            ]}
          >
            <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: c.border }}>
              <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="headset-outline" size={20} color={c.gold} />
                <Text style={[styles.cardTitle, { color: c.ink }]}>{t('مركز دعم وِصَال المباشر', 'WESAL Live Support')}</Text>
              </View>
              <Pressable onPress={() => setSupportModalOpen(false)} style={{ padding: 4 }}>
                <Ionicons name="close" size={20} color={c.goldTextOnBg} />
              </Pressable>
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 10 }} showsVerticalScrollIndicator={false}>
              <Text style={[styles.mutedText, { color: c.muted, textAlign: isAr ? 'right' : 'left' }]}>
                {isAr ? SUPPORT_ATTRIBUTION_AR : SUPPORT_ATTRIBUTION_EN}
              </Text>
              <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', gap: 8 }}>
                <Pressable onPress={() => Linking.openURL(SUPPORT_TEL).catch(() => {})} style={[styles.primaryBtn, { flex: 1, backgroundColor: c.gold }]}>
                  <Text style={[styles.primaryBtnText, { color: c.obsidian, fontSize: 12 }]}>📞 {SUPPORT_PHONE}</Text>
                </Pressable>
                <Pressable onPress={() => Linking.openURL(SUPPORT_WHATSAPP).catch(() => {})} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderWidth: 1, borderColor: c.gold }]}>
                  <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>WhatsApp</Text>
                </Pressable>
              </View>

              <Text style={[styles.label, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{t('قوالب بلاغات سريعة', 'Quick Support Topics')}</Text>
              <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 6 }}>
                {[
                  { cat: 'DELAY', ar: 'تأخر الطلب عن الموعد', en: 'Order delivery delayed' },
                  { cat: 'MISSING_ITEM', ar: 'صنف ناقص أو مختلف', en: 'Missing or wrong item' },
                  { cat: 'REFUND', ar: 'طلب استرداد للمحفظة', en: 'Wallet refund request' },
                  { cat: 'ADDRESS', ar: 'مشكلة في عنوان التوصيل', en: 'Delivery address issue' },
                ].map((tpl) => {
                  const selected = ticketForm.category === tpl.cat;
                  return (
                    <Pressable
                      key={tpl.en}
                      onPress={() => setTicketForm((f) => ({ ...f, category: tpl.cat, subject: isAr ? tpl.ar : tpl.en }))}
                      style={[
                        styles.zoneChip,
                        { backgroundColor: selected ? c.goldSoft : c.cardAlt, borderColor: c.gold },
                      ]}
                    >
                      <Text style={{ color: selected ? c.goldTextOnBg : c.ink, fontSize: 11, fontWeight: '700' }}>
                        {isAr ? tpl.ar : tpl.en}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {orders.length > 0 ? (
                <View style={{ gap: 6 }}>
                  <Text style={[styles.mutedText, { color: c.muted, textAlign: isAr ? 'right' : 'left' }]}>
                    {t('ربط بطلب معين (اختياري)', 'Link to an order (optional)')}
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    <Pressable
                      onPress={() => setTicketForm((f) => ({ ...f, orderId: null }))}
                      style={[
                        styles.zoneChip,
                        { backgroundColor: !ticketForm.orderId ? c.goldSoft : c.cardAlt, borderColor: !ticketForm.orderId ? c.gold : c.border },
                      ]}
                    >
                      <Text style={{ color: c.ink, fontSize: 11, fontWeight: '700' }}>{t('بدون طلب', 'General')}</Text>
                    </Pressable>
                    {orders.slice(0, 6).map((ord) => {
                      const activeOrd = ticketForm.orderId === ord.id;
                      return (
                        <Pressable
                          key={ord.id}
                          onPress={() => setTicketForm((f) => ({ ...f, orderId: ord.id, category: f.category === 'GENERAL' ? 'ORDER_ISSUE' : f.category }))}
                          style={[
                            styles.zoneChip,
                            { backgroundColor: activeOrd ? c.goldSoft : c.cardAlt, borderColor: activeOrd ? c.gold : c.border },
                          ]}
                        >
                          <Text style={{ color: c.ink, fontSize: 11, fontWeight: '700' }}>#{ord.orderNumber}</Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}

              <TextInput
                value={ticketForm.subject}
                onChangeText={(v) => setTicketForm((f) => ({ ...f, subject: v }))}
                placeholder={t('عنوان التذكرة', 'Ticket Subject')}
                placeholderTextColor="#8E94A0"
                style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left' }]}
              />
              <TextInput
                value={ticketForm.message}
                onChangeText={(v) => setTicketForm((f) => ({ ...f, message: v }))}
                multiline
                placeholder={t('اشرح تفاصيل المشكلة ليتم الرد عليك فوراً...', 'Describe your issue...')}
                placeholderTextColor="#8E94A0"
                style={[styles.input, { minHeight: 84, textAlignVertical: 'top', backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left' }]}
              />
              <Pressable
                disabled={submittingTicket}
                onPress={async () => {
                  const ok = await submitSupportTicket();
                  if (ok) {
                    setSupportModalOpen(false);
                  }
                }}
                style={[styles.primaryBtn, { backgroundColor: c.gold, opacity: submittingTicket ? 0.65 : 1 }]}
              >
                <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>
                  {submittingTicket ? t('جاري الإرسال...', 'Submitting...') : t('إرسال تذكرة الدعم الآن', 'Submit Support Ticket')}
                </Text>
              </Pressable>
              {tickets.length > 0 ? (
                <View style={{ marginTop: 6, gap: 6 }}>
                  <Text style={[styles.label, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>
                    {t('تذاكرك الأخيرة', 'Recent Tickets')}
                  </Text>
                  {tickets.slice(0, 3).map((tk) => (
                    <View key={tk.id} style={[styles.ticketRow, { borderTopColor: c.border }]}>
                      <Text style={[styles.addrTitle, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>
                        #{tk.id} {tk.subject} ({tk.status})
                      </Text>
                      {tk.adminReply ? (
                        <Text style={[styles.okBannerText, { color: c.success, textAlign: isAr ? 'right' : 'left' }]}>
                          {t('رد الدعم:', 'Reply:')} {tk.adminReply}
                        </Text>
                      ) : null}
                    </View>
                  ))}
                </View>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Delete Account Confirmation Modal */}
      <Modal visible={deleteOpen} transparent animationType="fade" onRequestClose={() => setDeleteOpen(false)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setDeleteOpen(false)} />
          <View style={[styles.modalSheet, { backgroundColor: c.card, borderColor: c.gold }]}>
            <Text style={[styles.cardTitle, { color: c.danger, textAlign: isAr ? 'right' : 'left' }]}>{t('تأكيد حذف الحساب', 'Confirm Account Deletion')}</Text>
            <Text style={[styles.mutedText, { color: c.muted, textAlign: isAr ? 'right' : 'left' }]}>
              {t('سيتم تعطيل حسابك وإلغاء جميع الجلسات والبصمة فوراً. اكتب DELETE للتأكيد.', 'Your account will be deactivated and all sessions revoked. Type DELETE to confirm.')}
            </Text>
            <TextInput
              value={deleteConfirmText}
              onChangeText={setDeleteConfirmText}
              autoCapitalize="characters"
              placeholder="DELETE"
              placeholderTextColor="#8E94A0"
              style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.danger, color: c.ink }]}
            />
            <View style={styles.payRow}>
              <Pressable onPress={() => { setDeleteOpen(false); setDeleteConfirmText(''); }} style={[styles.secondaryBtn, { backgroundColor: c.obsidian }]}>
                <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>{t('إلغاء', 'Cancel')}</Text>
              </Pressable>
              <Pressable
                disabled={deletingAccount || deleteConfirmText.trim().toUpperCase() !== 'DELETE'}
                onPress={async () => {
                  setDeletingAccount(true);
                  try {
                    await apiRequest('/api/auth/account', { method: 'DELETE', body: { confirmText: deleteConfirmText.trim() } });
                    setDeleteOpen(false);
                    onLogout();
                  } catch (e) {
                    setBannerError((e as Error).message);
                  } finally {
                    setDeletingAccount(false);
                  }
                }}
                style={[styles.logoutBtn, { flex: 1, backgroundColor: c.dangerBg, opacity: deleteConfirmText.trim().toUpperCase() === 'DELETE' ? 1 : 0.45 }]}
              >
                <Text style={[styles.logoutBtnText, { color: c.danger }]}>{deletingAccount ? t('جاري الحذف...', 'Deleting...') : t('تأكيد الحذف', 'Confirm Delete')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Pre-Checkout Reorder Warning / Diff Modal */}
      <Modal visible={Boolean(reorderPreview)} transparent animationType="fade" onRequestClose={() => setReorderPreview(null)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setReorderPreview(null)} />
          <View style={[styles.modalSheet, { backgroundColor: c.card, borderColor: c.gold }]}>
            <Text style={[styles.cardTitle, { color: c.warning, textAlign: isAr ? 'right' : 'left' }]}>{t('تنبيه قبل إعادة تعبئة السلة', 'Notice Before Reordering')}</Text>
            {reorderPreview && !reorderPreview.storeOpen ? (
              <Text style={{ color: c.danger, fontWeight: '700', fontSize: 13 }}>
                • {t('المتجر مغلق حالياً ولا يستقبل طلبات فورية.', 'Store is currently closed.')}
              </Text>
            ) : null}
            {reorderPreview?.priceChanges?.length ? (
              <View style={{ gap: 4 }}>
                <Text style={[styles.label, { color: c.ink }]}>{t('تغيرات في الأسعار الحالية:', 'Price changes detected:')}</Text>
                {reorderPreview.priceChanges.map((pc) => (
                  <Text key={pc.productId} style={[styles.mutedText, { color: c.muted }]}>
                    • {isAr ? pc.nameAr : pc.nameEn}: {formatYER(pc.oldPrice, lang)} ← {formatYER(pc.newPrice, lang)}
                  </Text>
                ))}
              </View>
            ) : null}
            {reorderPreview?.unavailableItems?.length ? (
              <View style={{ gap: 4 }}>
                <Text style={[styles.label, { color: c.danger }]}>{t('أصناف غير متوفرة تم استبعادها:', 'Unavailable items excluded:')}</Text>
                {reorderPreview.unavailableItems.map((un) => (
                  <Text key={un.productId} style={{ color: c.danger, fontSize: 12 }}>
                    • {isAr ? un.nameAr : un.nameEn}
                  </Text>
                ))}
              </View>
            ) : null}
            <View style={styles.payRow}>
              <Pressable onPress={() => setReorderPreview(null)} style={[styles.secondaryBtn, { backgroundColor: c.obsidian }]}>
                <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>{t('إلغاء', 'Cancel')}</Text>
              </Pressable>
              {reorderPreview && reorderPreview.cartItems.length > 0 ? (
                <Pressable onPress={() => applyReorderToCart(reorderPreview)} style={[styles.primaryBtn, { flex: 1, backgroundColor: c.gold }]}>
                  <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>{t('موافقة وإضافة المتوفر للسلة', 'Accept & Fill Cart')}</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>
      </Modal>

      {/* Password Fallback Verification Modal for Sensitive Profile Edits */}
      <Modal visible={profileVerifyOpen} transparent animationType="fade" onRequestClose={() => setProfileVerifyOpen(false)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setProfileVerifyOpen(false)} />
          <View style={[styles.modalSheet, { backgroundColor: c.card, borderColor: c.gold }]}>
            <Text style={[styles.cardTitle, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{t('تأكيد أمني لحفظ التعديلات', 'Security Confirmation Required')}</Text>
            <Text style={[styles.mutedText, { color: c.muted, textAlign: isAr ? 'right' : 'left' }]}>
              {t('أدخل كلمة المرور الحالية لتأكيد تعديل اسمك أو رقم جوالك.', 'Enter your current password to authorize profile updates.')}
            </Text>
            <TextInput
              value={profileVerifyPass}
              onChangeText={setProfileVerifyPass}
              secureTextEntry
              placeholder="••••••••"
              placeholderTextColor="#8E94A0"
              style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
            />
            <View style={styles.payRow}>
              <Pressable onPress={() => { setProfileVerifyOpen(false); setProfileVerifyPass(''); }} style={[styles.secondaryBtn, { backgroundColor: c.obsidian }]}>
                <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>{t('إلغاء', 'Cancel')}</Text>
              </Pressable>
              <Pressable onPress={confirmProfileWithPassword} style={[styles.primaryBtn, { flex: 1, backgroundColor: c.gold }]}>
                <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>{t('تأكيد وحفظ', 'Confirm & Save')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Product Options & Quantity Modal */}
      <Modal visible={Boolean(optionProduct)} transparent animationType="fade" onRequestClose={() => setOptionProduct(null)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOptionProduct(null)} />
          <View style={[styles.modalSheet, { backgroundColor: c.card, borderColor: c.gold }]}>
            <Text style={[styles.cardTitle, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{isAr ? optionProduct?.nameAr : optionProduct?.nameEn}</Text>
            <Text style={[styles.mutedText, { color: c.muted, textAlign: isAr ? 'right' : 'left' }]}>
              {optionProduct ? (isAr ? optionProduct.descriptionAr : optionProduct.descriptionEn) : ''}
            </Text>
            {(optionProduct?.optionsJson?.length ?? 0) > 0 ? (
              <>
                <Text style={[styles.label, { color: c.ink }]}>{t('اختر الإضافات الاختيارية:', 'Select optional add-ons:')}</Text>
                {(optionProduct?.optionsJson ?? []).map((opt) => {
                  const checked = optionSelections.includes(opt.id);
                  return (
                    <Pressable
                      key={opt.id}
                      onPress={() =>
                        setOptionSelections((prev) =>
                          prev.includes(opt.id) ? prev.filter((id) => id !== opt.id) : [...prev, opt.id],
                        )
                      }
                      style={[styles.addrOption, { borderColor: c.border, backgroundColor: c.cardAlt }, checked && { borderColor: c.gold, backgroundColor: c.goldSoft }]}
                    >
                      <Text style={[styles.addrTitle, { color: c.ink }]}>{isAr ? opt.nameAr : opt.nameEn}</Text>
                      <Text style={[styles.priceText, { color: c.ink }]}>+{formatYER(opt.priceDelta, lang)}</Text>
                    </Pressable>
                  );
                })}
              </>
            ) : null}
            <View style={styles.summaryRow}>
              <Text style={[styles.label, { color: c.ink }]}>{t('الكمية المطلوبة:', 'Quantity:')}</Text>
              <View style={styles.qtyRow}>
                <Pressable onPress={() => setOptionQty((q) => Math.max(1, q - 1))} style={[styles.qtyBtn, { backgroundColor: c.cardAlt }]}>
                  <Text style={[styles.qtyBtnText, { color: c.ink }]}>−</Text>
                </Pressable>
                <Text style={[styles.qtyVal, { color: c.ink }]}>{optionQty}</Text>
                <Pressable onPress={() => setOptionQty((q) => q + 1)} style={[styles.qtyBtn, { backgroundColor: c.cardAlt }]}>
                  <Text style={[styles.qtyBtnText, { color: c.ink }]}>+</Text>
                </Pressable>
              </View>
            </View>
            <TextInput
              value={optionNote}
              onChangeText={setOptionNote}
              placeholder={t('ملاحظات خاصة لهذا الصنف (مثال: بدون بصل)', 'Item instructions (optional)')}
              placeholderTextColor="#8E94A0"
              style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left' }]}
            />
            <View style={styles.payRow}>
              <Pressable onPress={() => setOptionProduct(null)} style={[styles.secondaryBtn, { backgroundColor: c.obsidian }]}>
                <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>{t('إلغاء', 'Cancel')}</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  if (optionProduct && storeDetail) {
                    addToCart(optionProduct, storeDetail.store, optionSelections, optionQty, optionNote);
                  }
                  setOptionProduct(null);
                }}
                style={[styles.primaryBtn, { flex: 1, backgroundColor: c.gold }]}
              >
                <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>{t(`إضافة (${optionQty}) للسلة`, `Add (${optionQty}) to Cart`)}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Order Detail, Live Tracking & Chat Modal */}
      <Modal visible={Boolean(activeOrderModal)} transparent animationType="fade" onRequestClose={() => setActiveOrderModal(null)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setActiveOrderModal(null)} />
          <ScrollView style={[styles.modalSheetScroll, { backgroundColor: c.card, borderColor: c.gold }]} contentContainerStyle={{ gap: 10 }}>
            <Text style={[styles.cardTitle, { color: c.ink }]}>
              {t('تفاصيل الطلب', 'Order')} #{activeOrderModal?.orderNumber}
            </Text>
            <Text style={[styles.statusBadge, { color: c.goldTextOnBg, backgroundColor: c.goldSoft }]}>
              {isAr ? STATUS_AR[activeOrderModal?.status || ''] || activeOrderModal?.status : activeOrderModal?.status}
            </Text>

            {activeOrderModal?.onTimeGuarantee ? (
              <View style={[styles.otpBox, { backgroundColor: c.goldSoft, borderColor: c.gold }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.addrTitle, { color: c.ink }]}>{t('ضمان الموعد — كيتا', 'Keeta On-Time Guarantee')}</Text>
                  <Text style={[styles.mutedText, { color: c.muted }]}>
                    {activeOrderModal.onTimeGuarantee.claimed
                      ? t('تمت إضافة تعويض التأخير لمحفظتك بنجاح ✓', 'Compensation already added to your wallet ✓')
                      : activeOrderModal.onTimeGuarantee.isLate
                        ? t(
                            `تأخر ${activeOrderModal.onTimeGuarantee.lateMinutes} دقيقة عن الموعد (${activeOrderModal.onTimeGuarantee.promisedMinutes}د)`,
                            `${activeOrderModal.onTimeGuarantee.lateMinutes}m past promised ${activeOrderModal.onTimeGuarantee.promisedMinutes}m`,
                          )
                        : t(
                            `الموعد الموعود: ${activeOrderModal.onTimeGuarantee.promisedMinutes}د · المتبقي ${activeOrderModal.onTimeGuarantee.remainingMinutes}د`,
                            `Promised: ${activeOrderModal.onTimeGuarantee.promisedMinutes}m · ${activeOrderModal.onTimeGuarantee.remainingMinutes}m left`,
                          )}
                  </Text>
                </View>
                {activeOrderModal.onTimeGuarantee.guaranteeEligible &&
                !activeOrderModal.onTimeGuarantee.claimed &&
                (!activeOrderModal.onTimeGuarantee.claimStatus || activeOrderModal.onTimeGuarantee.claimStatus === 'NONE') ? (
                  <Pressable
                    onPress={() => claimOrderGuarantee(activeOrderModal.id)}
                    disabled={claimingGuaranteeId === activeOrderModal.id}
                    style={[styles.browsePill, { backgroundColor: c.obsidian }]}
                  >
                    <Text style={[styles.browsePillText, { color: c.goldBright }]}>
                      {claimingGuaranteeId === activeOrderModal.id
                        ? '...'
                        : t(`طلب تعويض +${formatYER(activeOrderModal.onTimeGuarantee.compensationAmount, lang)}`, `Request +${formatYER(activeOrderModal.onTimeGuarantee.compensationAmount, lang)}`)}
                    </Text>
                  </Pressable>
                ) : activeOrderModal.onTimeGuarantee.claimStatus === 'PENDING' ? (
                  <Text style={{ color: c.warning, fontSize: 11, fontWeight: '700' }}>
                    {t('قيد مراجعة الإدارة', 'Pending admin')}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {(activeOrderModal?.items?.length ?? 0) > 0 ? (
              <View style={[styles.addrOption, { borderColor: c.border, backgroundColor: c.cardAlt }]}>
                <Text style={[styles.label, { color: c.ink }]}>{t('محتويات الطلب', 'Order Items')}</Text>
                {activeOrderModal?.items?.map((it) => (
                  <View key={it.id} style={styles.summaryRow}>
                    <Text style={[styles.mutedText, { color: c.ink, flex: 1 }]}>
                      {it.quantity}× {isAr ? it.productNameAr : it.productNameEn}
                    </Text>
                    <Text style={[styles.priceText, { color: c.ink }]}>{formatYER(it.lineTotal, lang)}</Text>
                  </View>
                ))}
                {activeOrderModal?.tipAmount && activeOrderModal.tipAmount > 0 ? (
                  <View style={styles.summaryRow}>
                    <Text style={[styles.mutedText, { color: c.goldTextOnBg }]}>{t('إكرامية المندوب', 'Courier Tip')}</Text>
                    <Text style={[styles.priceText, { color: c.goldTextOnBg }]}>+{formatYER(activeOrderModal.tipAmount, lang)}</Text>
                  </View>
                ) : null}
              </View>
            ) : null}

            {activeOrderModal ? (
              <LiveRouteMap
                theme={c}
                isAr={isAr}
                store={
                  activeOrderModal.store?.lat
                    ? {
                        lat: Number(activeOrderModal.store.lat),
                        lng: Number(activeOrderModal.store.lng),
                        label: isAr ? activeOrderModal.store.nameAr : activeOrderModal.store.nameEn,
                      }
                    : null
                }
                driver={
                  activeOrderModal.driver?.currentLat !== null && activeOrderModal.driver?.currentLat !== undefined
                    ? {
                        lat: Number(activeOrderModal.driver.currentLat),
                        lng: Number(activeOrderModal.driver.currentLng),
                        label: activeOrderModal.driver.fullName,
                      }
                    : null
                }
                dropoff={
                  Number.isFinite(Number(activeOrderModal.deliveryLat))
                    ? {
                        lat: Number(activeOrderModal.deliveryLat),
                        lng: Number(activeOrderModal.deliveryLng),
                        label: t('موقعي', 'Dropoff'),
                      }
                    : null
                }
                height={190}
              />
            ) : null}

            {activeOrderModal?.store?.phone ? (
              <View style={[styles.addrOption, { borderColor: c.border, backgroundColor: c.cardAlt, flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.addrTitle, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>
                    {isAr ? activeOrderModal.store.nameAr : activeOrderModal.store.nameEn}
                  </Text>
                  <Text style={[styles.mutedText, { color: c.muted, textAlign: isAr ? 'right' : 'left' }]}>
                    {activeOrderModal.store.phone}
                  </Text>
                </View>
                <Pressable
                  onPress={() => Linking.openURL(`tel:${activeOrderModal.store!.phone}`).catch(() => {})}
                  style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderWidth: 1, borderColor: c.gold }]}
                >
                  <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>📞 {t('اتصال بالمتجر', 'Call Store')}</Text>
                </Pressable>
              </View>
            ) : null}

            {activeOrderModal?.driver ? (
              <View style={[styles.addrOption, { borderColor: c.border, backgroundColor: c.cardAlt, gap: 8 }]}>
                <Text style={[styles.addrTitle, { color: c.ink }]}>
                  {t('المندوب:', 'Courier:')} {activeOrderModal.driver.fullName} · {activeOrderModal.driver.phone}
                </Text>
                <Text style={[styles.mutedText, { color: c.muted }]}>
                  {activeOrderModal.driver.vehicleType} ({activeOrderModal.driver.plateNumber})
                  {activeOrderModal.driver.currentLat !== null
                    ? ` · GPS (${activeOrderModal.driver.currentLat?.toFixed(4)}, ${activeOrderModal.driver.currentLng?.toFixed(4)})`
                    : ''}
                </Text>
                <View style={styles.payRow}>
                  {activeOrderModal.driver.phone ? (
                    <Pressable
                      onPress={() => Linking.openURL(`tel:${activeOrderModal.driver!.phone}`).catch(() => {})}
                      style={[styles.secondaryBtn, { flex: 1, backgroundColor: c.obsidian }]}
                    >
                      <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>📞 {t('اتصال بالمندوب', 'Call Courier')}</Text>
                    </Pressable>
                  ) : null}
                  {activeOrderModal.driver.currentLat !== null && activeOrderModal.driver.currentLng !== null ? (
                    <Pressable
                      onPress={() =>
                        Linking.openURL(
                          `https://www.google.com/maps/search/?api=1&query=${activeOrderModal.driver!.currentLat},${activeOrderModal.driver!.currentLng}`,
                        ).catch(() => {})
                      }
                      style={[styles.secondaryBtn, { flex: 1, backgroundColor: c.goldSoft, borderWidth: 1, borderColor: c.gold }]}
                    >
                      <Text style={[styles.secondaryBtnText, { color: c.ink }]}>📍 {t('فتح في الخرائطة', 'Open Maps')}</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}

            {activeOrderModal?.proofOfDeliveryUrl ? (
              <View style={[styles.addrOption, { borderColor: c.border, backgroundColor: c.cardAlt }]}>
                <Text style={[styles.label, { color: c.success }]}>✓ {t('صورة إثبات التسليم', 'Proof of Delivery')}</Text>
                <Image
                  source={resolveCatalogImage(activeOrderModal.proofOfDeliveryUrl, 'retail')}
                  style={{ width: '100%', height: 150, borderRadius: 10 }}
                />
              </View>
            ) : null}

            {(activeOrderModal?.history?.length ?? 0) > 0 ? (
              <View style={[styles.addrOption, { borderColor: c.border, backgroundColor: c.cardAlt }]}>
                <Text style={[styles.label, { color: c.ink }]}>{t('سجل مراحل الطلب', 'Timeline')}</Text>
                {activeOrderModal?.history?.slice(0, 6).map((h) => (
                  <Text key={h.id} style={[styles.mutedText, { color: c.muted }]}>
                    • {isAr ? STATUS_AR[h.toStatus] || h.toStatus : h.toStatus} {h.note ? `(${h.note})` : ''}
                  </Text>
                ))}
              </View>
            ) : null}

            <Text style={[styles.label, { color: c.ink }]}>{t('محادثة الطلب المباشرة', 'Order Chat')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {[
                { ar: 'وين وصلت يا كابتن؟', en: 'Where are you now?' },
                { ar: 'أنا عند الباب', en: 'I am at the door' },
                { ar: 'الرجاء الاتصال عند الوصول', en: 'Please call upon arrival' },
              ].map((qr) => (
                <Pressable
                  key={qr.en}
                  onPress={() => void sendOrderChat(isAr ? qr.ar : qr.en)}
                  style={[styles.zoneChip, { backgroundColor: c.cardAlt, borderColor: c.borderStrong }]}
                >
                  <Text style={{ color: c.ink, fontSize: 11, fontWeight: '700' }}>{isAr ? qr.ar : qr.en}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <View style={[styles.chatBox, { backgroundColor: c.cardAlt }]}>
              {orderMessages.length === 0 ? (
                <Text style={[styles.mutedText, { color: c.muted }]}>{t('لا توجد رسائل بعد.', 'No messages yet.')}</Text>
              ) : (
                orderMessages.map((m) => (
                  <View key={m.id} style={[styles.chatBubble, { backgroundColor: c.card, borderColor: c.border }]}>
                    <Text style={[styles.chatSender, { color: c.goldTextOnBg }]}>
                      {m.senderName} {m.senderRole ? `(${m.senderRole})` : ''}
                    </Text>
                    <Text style={[styles.chatMsg, { color: c.ink }]}>{m.message}</Text>
                  </View>
                ))
              )}
            </View>
            <View style={styles.payRow}>
              <TextInput
                value={chatText}
                onChangeText={setChatText}
                placeholder={t('أرسل رسالة للمندوب أو المتجر...', 'Message courier or store...')}
                placeholderTextColor="#8E94A0"
                style={[styles.input, { flex: 1, backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
              />
              <Pressable onPress={() => void sendOrderChat()} style={[styles.addBtn, { backgroundColor: c.gold }]}>
                <Text style={[styles.addBtnText, { color: c.obsidian }]}>{t('إرسال', 'Send')}</Text>
              </Pressable>
            </View>

            {activeOrderModal ? (
              <Pressable onPress={() => openOrderSupportTicket(activeOrderModal)} style={[styles.secondaryBtn, { backgroundColor: c.obsidian }]}>
                <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>{t('فتح تذكرة دعم مرتبطة بهذا الطلب', 'Open Order Support Ticket')}</Text>
              </Pressable>
            ) : null}

            {activeOrderModal?.status === 'PENDING' ? (
              <Pressable onPress={() => activeOrderModal && cancelOrder(activeOrderModal.id)} style={[styles.logoutBtn, { backgroundColor: c.dangerBg }]}>
                <Text style={[styles.logoutBtnText, { color: c.danger }]}>{t('إلغاء الطلب', 'Cancel Order')}</Text>
              </Pressable>
            ) : null}

            {activeOrderModal?.status === 'DELIVERED' ? (
              <View style={[styles.card, { backgroundColor: c.cardAlt, borderColor: c.border }]}>
                <Text style={[styles.cardTitle, { color: c.ink }]}>{t('تقييم التجربة (من 1 إلى 5)', 'Rate Your Order')}</Text>
                <View style={styles.payRow}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Pressable
                      key={n}
                      onPress={() => setReviewRating(n)}
                      style={[styles.chip, { backgroundColor: c.card, borderColor: c.border }, reviewRating === n && { backgroundColor: c.obsidian, borderColor: c.obsidian }]}
                    >
                      <Text style={[styles.chipText, { color: reviewRating === n ? c.goldBright : c.ink }]}>{n} ★</Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput
                  value={reviewComment}
                  onChangeText={setReviewComment}
                  placeholder={t('تعليقك على الجودة وسرعة التوصيل', 'Optional feedback...')}
                  placeholderTextColor="#8E94A0"
                  style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                />
                <Pressable onPress={() => submitReview(activeOrderModal.id)} style={[styles.primaryBtn, { backgroundColor: c.gold }]}>
                  <Text style={[styles.primaryBtnText, { color: c.obsidian }]}>{t('إرسال التقييم', 'Submit Rating')}</Text>
                </Pressable>
              </View>
            ) : null}

            <Pressable onPress={() => setActiveOrderModal(null)} style={[styles.secondaryBtn, { backgroundColor: c.obsidian }]}>
              <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>{t('إغلاق', 'Close')}</Text>
            </Pressable>
          </ScrollView>
        </View>
      </Modal>

      {/* Sign-In Modal for Guests */}
      <Modal visible={showAuthModal} animationType="slide" onRequestClose={() => setShowAuthModal(false)}>
        <View style={{ flex: 1 }}>
          <AuthGate
            lang={lang}
            themeMode={themeMode}
            onToggleTheme={onToggleTheme}
            onToggleLang={onToggleLang}
            onAuthenticated={(u) => {
              setShowAuthModal(false);
              onAuthenticated(u);
            }}
            onGuestBrowse={() => setShowAuthModal(false)}
          />
        </View>
      </Modal>
      <AnimatedSideDrawer
        visible={drawerOpen}
        isAr={isAr}
        theme={c}
        userName={user ? user.fullName : t('زائر وِصَال', 'WESAL Guest')}
        userSubtitle={user ? user.email : t('سجل الدخول لمزايا الولاء والتتبع', 'Sign in for loyalty & tracking')}
        isGuest={!user}
        stats={[
          { label: t('نقاط الولاء', 'Loyalty'), value: String(loyalty?.loyaltyPoints ?? 0) },
          { label: t('الطلبات', 'Orders'), value: String(orders.length) },
          { label: t('السلة', 'Cart'), value: String(totalCartCount) },
        ]}
        sections={[
          {
            title: t('التنقل السريع', 'Quick Navigation'),
            items: [
              { id: 'home', label: t('الرئيسية والمتاجر', 'Home & Stores'), icon: 'home-outline', active: tab === 'home', onPress: () => { setSelectedStoreSlug(null); setTab('home'); } },
              { id: 'cart', label: t('سلة المشتريات', 'Shopping Cart'), icon: 'bag-handle-outline', active: tab === 'cart', badge: totalCartCount, onPress: () => { setSelectedStoreSlug(null); setTab('cart'); } },
              { id: 'orders', label: t('طلباتي والتتبع المباشر', 'Orders & Tracking'), icon: 'receipt-outline', active: tab === 'orders', badge: orders.filter((o) => !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status)).length, onPress: () => { setSelectedStoreSlug(null); setTab('orders'); } },
              { id: 'favorites', label: t('المتاجر المفضلة', 'Saved Favorites'), icon: 'heart-outline', active: tab === 'favorites', onPress: () => { setSelectedStoreSlug(null); setTab('favorites'); } },
              { id: 'account', label: t('المحفظة والولاء والأمان', 'Wallet, Loyalty & Security'), icon: 'person-outline', active: tab === 'account', onPress: () => { setSelectedStoreSlug(null); setTab('account'); } },
            ],
          },
        ]}
        onClose={() => setDrawerOpen(false)}
        onToggleTheme={onToggleTheme}
        onToggleLang={onToggleLang}
        soundMuted={soundMuted}
        onToggleSound={() => {
          const next = !soundMuted;
          setSoundMuted(next);
          void setAlertSoundMuted(next);
        }}
        onOpenSupport={() => setSupportModalOpen(true)}
        onAuthAction={() => {
          if (user) {
            void onLogout();
          } else {
            setShowAuthModal(true);
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  header: {
    backgroundColor: '#14171F',
    paddingHorizontal: 14,
    paddingTop: Platform.OS === 'android' ? 8 : 6,
    paddingBottom: 10,
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#232836',
  },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#D4AF37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBadgeText: { color: '#0E121A', fontSize: 10, fontWeight: '900' },
  cartHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    height: 38,
    borderRadius: 11,
  },
  cartHeaderText: { fontSize: 13, fontWeight: '900' },
  headerBrand: { fontSize: 15, fontWeight: '800' },
  headerSub: { color: '#A3A8B4', fontSize: 11 },
  offlineBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1 },
  offlineBarText: { fontSize: 11, fontWeight: '700', flex: 1 },
  miniSyncBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  errBanner: { padding: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(185,28,28,0.25)' },
  errBannerText: { fontSize: 12, fontWeight: '700', textAlign: 'center' },
  okBanner: { padding: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(21,128,61,0.25)' },
  okBannerText: { fontSize: 12, fontWeight: '700', textAlign: 'center' },
  body: { flex: 1 },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  scroll: { flex: 1 },
  scrollPad: { padding: 14, paddingBottom: 30, gap: 14 },
  homeHero: { borderRadius: 18, overflow: 'hidden', height: 150, backgroundColor: '#14171F' },
  homeHeroImg: { width: '100%', height: '100%', opacity: 0.55 },
  homeHeroOverlay: {
    position: 'absolute',
    inset: 0,
    padding: 16,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(20,23,31,0.44)',
  },
  heroBadge: { fontSize: 11, fontWeight: '800' },
  homeHeroTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '800', marginTop: 4 },
  searchCard: { borderRadius: 16, padding: 12, gap: 10, borderWidth: 1 },
  searchInput: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, borderWidth: 1, borderColor: 'transparent' },
  catChipsRow: { gap: 8, paddingVertical: 2 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  chipText: { fontSize: 12, fontWeight: '700' },
  zoneChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
  zoneChipText: { fontSize: 12, fontWeight: '600' },
  couponCard: { borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12, borderWidth: 1 },
  couponCode: { fontSize: 15, fontWeight: '800' },
  couponDesc: { color: '#E5E2DC', fontSize: 11, marginTop: 2 },
  sectionHeading: { fontSize: 16, fontWeight: '800' },
  listGap: { gap: 12 },
  storeCard: { borderRadius: 16, overflow: 'hidden', borderWidth: 1 },
  storeImgWrap: { height: 160, backgroundColor: '#2D3445' },
  storeCardImg: { width: '100%', height: '100%' },
  favFloat: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  favFloatText: { fontSize: 18, color: '#17191E' },
  storeCardBody: { padding: 14, gap: 6 },
  storeMetaRow: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  cityTag: { fontSize: 11, fontWeight: '700' },
  ratingTag: { fontSize: 12, fontWeight: '800' },
  openTag: { fontSize: 11, fontWeight: '700' },
  busyTag: { fontSize: 11, fontWeight: '700' },
  storeCardTitle: { fontSize: 16, fontWeight: '800' },
  descText: { fontSize: 12, lineHeight: 18 },
  storeFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, paddingTop: 8, borderTopWidth: 1 },
  feeLabel: { fontSize: 12, fontWeight: '600', flex: 1 },
  browsePill: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 10 },
  browsePillText: { fontSize: 12, fontWeight: '700' },
  backBtn: { alignSelf: 'flex-start', paddingVertical: 6, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1 },
  backBtnText: { fontWeight: '700', fontSize: 12 },
  storeHero: { borderRadius: 16, overflow: 'hidden', borderWidth: 1 },
  storeHeroImg: { width: '100%', height: 180 },
  storeHeroMeta: { padding: 14, gap: 6 },
  storeTitle: { fontSize: 18, fontWeight: '800' },
  productCard: { flexDirection: 'row', borderRadius: 14, padding: 10, gap: 12, borderWidth: 1 },
  productImg: { width: 88, height: 88, borderRadius: 12, backgroundColor: '#2D3445' },
  productInfo: { flex: 1, justifyContent: 'space-between', gap: 4 },
  productName: { fontSize: 14, fontWeight: '800' },
  discountPill: { fontSize: 10, fontWeight: '800', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  productDesc: { fontSize: 12 },
  ingredientsText: { fontSize: 11 },
  productBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  priceText: { fontSize: 13, fontWeight: '800' },
  addBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 9 },
  addBtnText: { fontSize: 12, fontWeight: '800' },
  card: { borderRadius: 16, padding: 14, gap: 10, borderWidth: 1 },
  cardTitle: { fontSize: 15, fontWeight: '800' },
  emptyCard: { borderRadius: 16, padding: 24, alignItems: 'center', gap: 12, borderWidth: 1 },
  mutedText: { fontSize: 12 },
  cartRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, borderBottomWidth: 1 },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  qtyBtn: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  qtyBtnText: { fontSize: 16, fontWeight: '800' },
  qtyVal: { fontSize: 14, fontWeight: '800', minWidth: 18, textAlign: 'center' },
  addrOption: { padding: 10, borderRadius: 12, borderWidth: 1, gap: 2 },
  addrTitle: { fontSize: 13, fontWeight: '700' },
  linkBtn: { paddingVertical: 4 },
  linkGold: { fontSize: 12, fontWeight: '800' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13 },
  payRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  payChip: { flex: 1, paddingVertical: 10, borderRadius: 10, borderWidth: 1, alignItems: 'center' },
  payChipText: { fontSize: 12, fontWeight: '700' },
  summaryBlock: { gap: 6, paddingTop: 8, borderTopWidth: 1 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totalGold: { fontSize: 16, fontWeight: '800' },
  primaryBtn: { borderRadius: 12, paddingVertical: 13, paddingHorizontal: 16, alignItems: 'center' },
  primaryBtnText: { fontSize: 14, fontWeight: '800' },
  secondaryBtn: { borderRadius: 12, paddingVertical: 11, paddingHorizontal: 14, alignItems: 'center' },
  secondaryBtnText: { fontSize: 12, fontWeight: '700' },
  orderHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  orderNum: { fontSize: 14, fontWeight: '800' },
  statusBadge: { fontSize: 12, fontWeight: '800', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, alignSelf: 'flex-start' },
  otpBox: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 1, borderRadius: 10, padding: 10 },
  otpLabel: { fontSize: 12, fontWeight: '700' },
  otpValue: { fontSize: 18, fontWeight: '900', letterSpacing: 3 },
  walletCard: { borderRadius: 16, padding: 16, gap: 6 },
  walletLabel: { color: '#A3A8B4', fontSize: 12 },
  walletBalance: { fontSize: 24, fontWeight: '900' },
  walletTx: { color: '#E5E2DC', fontSize: 11 },
  ticketRow: { paddingVertical: 6, borderTopWidth: 1, gap: 2 },
  logoutBtn: { borderRadius: 12, paddingVertical: 13, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(185,28,28,0.35)' },
  logoutBtnText: { fontSize: 13, fontWeight: '800' },
  topNavBar: {
    borderBottomWidth: 1,
    paddingVertical: 6,
  },
  topNavScroll: {
    paddingHorizontal: 12,
    gap: 8,
    alignItems: 'center',
  },
  topNavItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  topNavLabel: { fontSize: 12, fontWeight: '800' },
  topNavBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topNavBadgeText: { color: '#0E121A', fontSize: 10, fontWeight: '900' },
  sideModalRoot: { flex: 1, flexDirection: 'row' },
  sideBackdropScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(10,12,16,0.52)' },
  sideDrawerPanel: {
    width: '84%',
    maxWidth: 332,
    height: '100%',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? 42 : 52,
    paddingBottom: 24,
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 20,
    elevation: 18,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,16,0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalSheet: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 18,
    gap: 12,
    width: '100%',
    maxWidth: 460,
  },
  modalSheetScroll: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 18,
    maxHeight: '86%',
    width: '100%',
    maxWidth: 480,
  },
  label: { fontSize: 13, fontWeight: '800', marginTop: 4 },
  chatBox: { borderRadius: 12, padding: 10, gap: 8, minHeight: 80 },
  chatBubble: { borderRadius: 10, padding: 8, borderWidth: 1 },
  chatSender: { fontSize: 11, fontWeight: '800' },
  chatMsg: { fontSize: 13 },
  addrQuickBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
  addrQuickText: { flex: 1, fontSize: 12, fontWeight: '700' },
  etaBadge: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    backgroundColor: 'rgba(20,23,31,0.88)',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
  },
  etaBadgeText: { fontSize: 11, fontWeight: '800' },
  comparePrice: { fontSize: 11, textDecorationLine: 'line-through', marginTop: 1 },
  stickyCartBar: {
    marginTop: 8,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
  },
  stickyCartCount: {
    fontWeight: '900',
    fontSize: 13,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 8,
  },
  stickyCartLabel: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  stickyCartTotal: { fontWeight: '900', fontSize: 14 },
  stepperRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 10,
  },
  stepItem: { alignItems: 'center', gap: 4, flex: 1 },
  stepDot: { width: 10, height: 10, borderRadius: 5 },
  stepText: { fontSize: 10, fontWeight: '700' },
  drawerRoot: { flex: 1, flexDirection: 'row', backgroundColor: 'rgba(0,0,0,0.52)' },
  drawerBackdrop: { flex: 1 },
  drawerPanel: { width: '78%', maxWidth: 320, padding: 18, paddingTop: 48, gap: 12, borderLeftWidth: 1, justifyContent: 'flex-start' },
  drawerItem: { paddingVertical: 12, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1 },
  drawerSupportBox: { padding: 12, borderRadius: 12, borderWidth: 1, gap: 8, marginTop: 6 },
});
