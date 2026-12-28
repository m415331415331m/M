import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  Building2,
  CheckCircle2,
  ChevronDown,
  Clock,
  Compass,
  Copy,
  CreditCard,
  Download,
  Headphones,
  Heart,
  HelpCircle,
  Home,
  KeyRound,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Minus,
  Monitor,
  Moon,
  PackageCheck,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShoppingBag,
  Smartphone,
  Star,
  Store,
  Sun,
  Tag,
  Trash2,
  User,
  Video,
  Volume2,
  VolumeX,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { GoogleAuthProvider, signInWithPopup } from '@firebase/auth';
import heroDeliveryImg from '../assets/images/hero_mawasil_delivery_1797203239677.jpg';
import { auth as firebaseAuth } from '../lib/firebase';
import { apiRequest, readNetworkProfile, setInMemoryToken, subscribeNetworkStatus, subscribeRealtimeEvents } from '../lib/apiClient';
import { isSoundMuted, playNotificationChime, setSoundMuted } from '../lib/soundAlert';
import { isWebSystemPortalsEnabled } from '../core/webPortalMode';
import { localizeCityName } from '../core/i18n';
import type { NetworkProfile } from '../core/networkResilience';
import type {
  AddressDto,
  AuthUserDto,
  CategoryDto,
  DeliveryZoneDto,
  NotificationDto,
  OrderDto,
  OrderMessageDto,
  ProductDto,
  SessionRecordDto,
  SiteConfigDto,
  StatusHistoryDto,
  StoreDto,
  SupportTicketDto,
  WalletDto,
  WalletTransactionDto,
} from '../types/ecosystem';
import { LiveMap, type MapMarkerPoint } from '../components/LiveMap';
import { InAppCallOverlay, type OutgoingCallTarget } from '../components/InAppCallOverlay';
import { PortalNotificationsDrawer } from '../components/PortalNotificationsDrawer';
import { ORDER_LIFECYCLE_STEPS, ORDER_STATUS_LABELS, type OrderStatus } from '../core/orderEngine';

type Lang = 'ar' | 'en';
type CustomerView =
  | 'home'
  | 'stores'
  | 'categories'
  | 'store'
  | 'product'
  | 'search'
  | 'offers'
  | 'cart'
  | 'checkout'
  | 'orders'
  | 'order-detail'
  | 'favorites'
  | 'account'
  | 'support'
  | 'login'
  | 'register'
  | 'forgot-password'
  | 'faq'
  | 'contact'
  | 'privacy'
  | 'terms'
  | 'refund-policy'
  | 'downloads';

interface CartLine {
  product: ProductDto;
  store: StoreDto;
  quantity: number;
  selectedOptionIds: string[];
}

interface OfferCouponDto {
  id: number;
  code: string;
  discountType: string;
  discountValue: string;
  minOrderAmount: string;
  maxDiscount: string;
  expiresAt?: string | null;
}

interface PromotionDto {
  id: number;
  titleAr: string;
  titleEn: string;
  subtitleAr: string;
  subtitleEn: string;
  badgeText?: string;
}

function parseCustomerRoute(pathname: string): {
  view: CustomerView;
  slug: string;
  productId: number | null;
  orderId: number | null;
} {
  if (pathname === '/stores') return { view: 'stores', slug: '', productId: null, orderId: null };
  if (pathname === '/categories') return { view: 'categories', slug: '', productId: null, orderId: null };
  if (pathname.startsWith('/store/')) {
    return { view: 'store', slug: decodeURIComponent(pathname.slice('/store/'.length).split('/')[0] || ''), productId: null, orderId: null };
  }
  if (pathname.startsWith('/product/')) {
    const pid = Number(pathname.slice('/product/'.length).split('/')[0]);
    return { view: 'product', slug: '', productId: Number.isInteger(pid) && pid > 0 ? pid : null, orderId: null };
  }
  if (pathname === '/search') return { view: 'search', slug: '', productId: null, orderId: null };
  if (pathname === '/offers') return { view: 'offers', slug: '', productId: null, orderId: null };
  if (pathname === '/cart') return { view: 'cart', slug: '', productId: null, orderId: null };
  if (pathname === '/checkout') return { view: 'checkout', slug: '', productId: null, orderId: null };
  if (pathname.startsWith('/track/')) {
    const oid = Number(pathname.slice('/track/'.length).split('/')[0]);
    return { view: 'order-detail', slug: '', productId: null, orderId: Number.isInteger(oid) && oid > 0 ? oid : null };
  }
  if (pathname.startsWith('/orders/')) {
    const oid = Number(pathname.slice('/orders/'.length).split('/')[0]);
    return { view: 'order-detail', slug: '', productId: null, orderId: Number.isInteger(oid) && oid > 0 ? oid : null };
  }
  if (pathname === '/orders') return { view: 'orders', slug: '', productId: null, orderId: null };
  if (pathname === '/favorites') return { view: 'favorites', slug: '', productId: null, orderId: null };
  if (pathname === '/account') return { view: 'account', slug: '', productId: null, orderId: null };
  if (pathname === '/support') return { view: 'support', slug: '', productId: null, orderId: null };
  if (pathname === '/login') return { view: 'login', slug: '', productId: null, orderId: null };
  if (pathname === '/register') return { view: 'register', slug: '', productId: null, orderId: null };
  if (pathname === '/forgot-password') return { view: 'forgot-password', slug: '', productId: null, orderId: null };
  if (pathname === '/faq') return { view: 'faq', slug: '', productId: null, orderId: null };
  if (pathname === '/contact') return { view: 'contact', slug: '', productId: null, orderId: null };
  if (pathname === '/privacy') return { view: 'privacy', slug: '', productId: null, orderId: null };
  if (pathname === '/terms') return { view: 'terms', slug: '', productId: null, orderId: null };
  if (pathname === '/refund-policy') return { view: 'refund-policy', slug: '', productId: null, orderId: null };
  if (pathname === '/downloads') return { view: 'downloads', slug: '', productId: null, orderId: null };
  return { view: 'home', slug: '', productId: null, orderId: null };
}

export function CustomerWebsiteApp() {
  const initialRoute = useMemo(
    () => (typeof window !== 'undefined' ? parseCustomerRoute(window.location.pathname) : { view: 'home' as CustomerView, slug: '', productId: null, orderId: null }),
    [],
  );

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
  const [notifDrawerOpen, setNotifDrawerOpen] = useState<boolean>(false);
  const [outgoingCall, setOutgoingCall] = useState<OutgoingCallTarget | null>(null);
  const [sideNavOpen, setSideNavOpen] = useState<boolean>(false);
  const [supportDrawerOpen, setSupportDrawerOpen] = useState<boolean>(false);
  const [supportDrawerSending, setSupportDrawerSending] = useState<boolean>(false);
  const [delayAlertBanner, setDelayAlertBanner] = useState<{
    orderId: number;
    orderNumber: string;
    reason: string;
    extraMinutes?: number;
  } | null>(null);
  const [systemPortalsMenuOpen, setSystemPortalsMenuOpen] = useState<boolean>(false);
  const [mobilePortalsOpen, setMobilePortalsOpen] = useState<boolean>(false);
  const portalsEnabledOnWeb = isWebSystemPortalsEnabled();
  const [networkProfile, setNetworkProfile] = useState<NetworkProfile>(() => readNetworkProfile());
  const [offlineDismissed, setOfflineDismissed] = useState<boolean>(false);
  const [soundMuted, setSoundMutedState] = useState<boolean>(() => isSoundMuted());
  const seenNotifIdsRef = useRef<Set<number>>(new Set());
  const hasSeededNotifsRef = useRef<boolean>(false);
  const [view, setView] = useState<CustomerView>(initialRoute.view);
  const [selectedSlug, setSelectedSlug] = useState<string>(initialRoute.slug);
  const [selectedProductId, setSelectedProductId] = useState<number | null>(initialRoute.productId);
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(initialRoute.orderId);

  const initialCatalogCache = useMemo(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem('wesal_web_catalog_cache_v1');
      return raw ? (JSON.parse(raw) as { zones?: DeliveryZoneDto[]; stores?: StoreDto[]; offers?: { promotions: PromotionDto[]; coupons: OfferCouponDto[] } }) : null;
    } catch {
      return null;
    }
  }, []);

  const [siteConfig, setSiteConfig] = useState<SiteConfigDto | null>(null);
  const [downloadsRefreshing, setDownloadsRefreshing] = useState<boolean>(false);
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [zones, setZones] = useState<DeliveryZoneDto[]>(() => initialCatalogCache?.zones ?? []);
  const [selectedZoneId, setSelectedZoneId] = useState<number | ''>('');
  const [stores, setStores] = useState<StoreDto[]>(() => initialCatalogCache?.stores ?? []);
  const [activeType, setActiveType] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<string>('rating');
  const [openOnly, setOpenOnly] = useState<boolean>(false);
  const [loadingStores, setLoadingStores] = useState<boolean>(() => !(initialCatalogCache?.stores?.length));
  const storesCountRef = useRef<number>(initialCatalogCache?.stores?.length ?? 0);
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | null>(null);
  const [searchResults, setSearchResults] = useState<{
    stores: StoreDto[];
    products: Array<ProductDto & { storeNameAr: string; storeNameEn: string; storeSlug: string }>;
  }>({ stores: [], products: [] });

  const [offers, setOffers] = useState<{ promotions: PromotionDto[]; coupons: OfferCouponDto[] }>(() =>
    initialCatalogCache?.offers ?? { promotions: [], coupons: [] },
  );

  const [storeDetail, setStoreDetail] = useState<{
    store: StoreDto;
    categories: CategoryDto[];
    products: ProductDto[];
    reviews: Array<{ id: number; merchantRating: number; comment: string; createdAt: string }>;
  } | null>(null);
  const [activeCategoryId, setActiveCategoryId] = useState<number | 'all'>('all');

  const [productDetail, setProductDetail] = useState<{
    product: ProductDto;
    category: CategoryDto | null;
    store: StoreDto;
    relatedProducts: ProductDto[];
  } | null>(null);
  const [productSelectedOptions, setProductSelectedOptions] = useState<string[]>([]);
  const [productQty, setProductQty] = useState<number>(1);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartOpen, setCartOpen] = useState<boolean>(false);
  const [couponInput, setCouponInput] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'COD' | 'WALLET'>('COD');
  const [tipAmount, setTipAmount] = useState<number>(0);
  const [scheduledSlot, setScheduledSlot] = useState<string>('ASAP');
  const [claimingGuarantee, setClaimingGuarantee] = useState<boolean>(false);
  const [quoteData, setQuoteData] = useState<{
    distanceKm: number;
    promisedMinutes?: number;
    currencyCode: string;
    pricing: {
      subtotal: number;
      deliveryFee: number;
      discountAmount: number;
      tipAmount?: number;
      totalAmount: number;
      appliedCouponCode: string | null;
      couponMessageAr?: string;
      couponMessageEn?: string;
    };
  } | null>(null);

  const [addresses, setAddresses] = useState<AddressDto[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<number | ''>('');
  const [inlineAddress, setInlineAddress] = useState({
    label: 'العنوان الحالي',
    city: 'صنعاء',
    district: '',
    street: '',
    building: '',
    lat: 15.3694,
    lng: 44.191,
  });
  const [orderNotes, setOrderNotes] = useState('');
  const [checkoutBusy, setCheckoutBusy] = useState(false);

  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [orderDetail, setOrderDetail] = useState<{
    order: OrderDto;
    items: Array<{ id: number; productNameAr: string; productNameEn: string; quantity: number; lineTotal: string }>;
    history: StatusHistoryDto[];
    store: StoreDto | null;
    driver: OrderDto['driver'];
    review: { id: number; merchantRating: number; comment: string } | null;
  } | null>(null);
  const [orderMessages, setOrderMessages] = useState<OrderMessageDto[]>([]);
  const [chatInput, setChatInput] = useState('');

  const [favorites, setFavorites] = useState<StoreDto[]>([]);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [wallet, setWallet] = useState<WalletDto | null>(null);
  const [walletTxs, setWalletTxs] = useState<WalletTransactionDto[]>([]);
  const [loyaltyPoints, setLoyaltyPoints] = useState<number>(0);
  const [userSessions, setUserSessions] = useState<SessionRecordDto[]>([]);
  const [currentJti, setCurrentJti] = useState<string | null>(null);
  const [tickets, setTickets] = useState<SupportTicketDto[]>([]);

  const [profileForm, setProfileForm] = useState({ fullName: '', phone: '', avatarUrl: '' });
  const [otpPhone, setOtpPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authForm, setAuthForm] = useState({
    email: '',
    password: '',
    fullName: '',
    phone: '',
    role: 'CUSTOMER' as 'CUSTOMER' | 'MERCHANT' | 'DRIVER',
    storeNameAr: '',
    plateNumber: '',
  });
  const [resetForm, setResetForm] = useState({ email: '', token: '', newPassword: '' });
  const [resetRequestedMsg, setResetRequestedMsg] = useState('');
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [bannerError, setBannerError] = useState('');
  const [bannerSuccess, setBannerSuccess] = useState('');
  const [reorderPreview, setReorderPreview] = useState<{
    store: StoreDto;
    storeOpen: boolean;
    cartItems: Array<{ product: ProductDto; quantity: number; selectedOptionIds: string[] }>;
    priceChanges: Array<{
      productId: number;
      nameAr: string;
      nameEn: string;
      previousUnitPrice: number;
      currentUnitPrice: number;
      quantity: number;
    }>;
    unavailableItems: Array<{
      productId: number;
      nameAr: string;
      nameEn: string;
      reason: 'OUT_OF_STOCK' | 'UNAVAILABLE' | 'PARTIAL_STOCK';
      availableQty: number;
      requestedQty: number;
    }>;
  } | null>(null);

  const [reviewForm, setReviewForm] = useState({ merchantRating: 5, courierRating: 5, comment: '' });
  const [supportForm, setSupportForm] = useState({ subject: '', message: '', orderId: '' });
  const [contactForm, setContactForm] = useState({ contactName: '', contactEmail: '', subject: '', message: '' });

  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  const currencyCode = siteConfig?.deliveryDefaults?.currencyCode || 'YER';
  const currencyLabel = useMemo(() => {
    if (currencyCode === 'YER') return t('ر.ي', 'YER');
    if (currencyCode === 'SAR') return t('ر.س', 'SAR');
    if (currencyCode === 'USD') return '$';
    return currencyCode;
  }, [currencyCode, t]);

  const formatMoney = useCallback(
    (value: number | string | null | undefined, customCurr?: string) => {
      const n = Number(value ?? 0);
      const code = (customCurr || currencyCode).toUpperCase();
      const decimals = code === 'YER' ? 0 : 2;
      const lbl = code === 'YER' ? t('ر.ي', 'YER') : code;
      return `${Number.isFinite(n) ? n.toFixed(decimals) : '0'} ${lbl}`;
    },
    [currencyCode, t],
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
    return subscribeNetworkStatus((next) => {
      setNetworkProfile(next);
      if (next.quality !== 'offline') {
        setOfflineDismissed(false);
      }
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSystemPortalsMenuOpen(false);
        setMobilePortalsOpen(false);
        setNotifDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!bannerError && !bannerSuccess) return;
    const ms = bannerError ? 4200 : 3000;
    const timer = setTimeout(() => {
      setBannerError('');
      setBannerSuccess('');
    }, ms);
    return () => clearTimeout(timer);
  }, [bannerError, bannerSuccess]);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseCustomerRoute(window.location.pathname);
      setView(parsed.view);
      setSelectedSlug(parsed.slug);
      setSelectedProductId(parsed.productId);
      setSelectedOrderId(parsed.orderId);
      setMobilePortalsOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const mapTitles: Partial<Record<CustomerView, [string, string]>> = {
      home: ['وِصَال | WESAL — المتاجر والمطاعم والصيدليات', 'WESAL — Storefront & Local Delivery'],
      stores: ['تصفح المتاجر المعتمدة | وِصَال WESAL', 'Verified Stores | WESAL'],
      categories: ['الأقسام والتصنيفات | وِصَال WESAL', 'Categories | WESAL'],
      search: ['البحث في المتاجر والمنتجات | وِصَال WESAL', 'Search Stores & Products | WESAL'],
      offers: ['العروض وأكواد الخصم | وِصَال WESAL', 'Offers & Promo Codes | WESAL'],
      cart: ['سلة المشتريات | وِصَال WESAL', 'Shopping Cart | WESAL'],
      checkout: ['إتمام الطلب والدفع | وِصَال WESAL', 'Checkout | WESAL'],
      orders: ['طلباتي والتتبع | وِصَال WESAL', 'My Orders & Tracking | WESAL'],
      'order-detail': ['تتبع الطلب المباشر | وِصَال WESAL', 'Live Order Tracking | WESAL'],
      favorites: ['المفضلة | وِصَال WESAL', 'Favorites | WESAL'],
      account: ['حسابي والمحفظة والعناوين | وِصَال WESAL', 'Account, Wallet & Addresses | WESAL'],
      support: ['تذاكر الدعم الفني | وِصَال WESAL', 'Support Tickets | WESAL'],
      downloads: ['تحميل التطبيقات وحالة الإصدارات | وِصَال WESAL', 'App Downloads & Release Status | WESAL'],
      privacy: ['سياسة الخصوصية | وِصَال WESAL', 'Privacy Policy | WESAL'],
      terms: ['الشروط والأحكام | وِصَال WESAL', 'Terms of Service | WESAL'],
      'refund-policy': ['سياسة الاسترجاع والاسترداد | وِصَال WESAL', 'Refund Policy | WESAL'],
    };
    const pair = mapTitles[view] ?? ['وِصَال | WESAL', 'WESAL'];
    document.title = isAr ? pair[0] : pair[1];
  }, [view, isAr]);

  const navigate = useCallback((nextPath: string, nextView: CustomerView) => {
    window.history.pushState({}, '', nextPath);
    setView(nextView);
    setSystemPortalsMenuOpen(false);
    setMobilePortalsOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const loadSiteConfig = useCallback(async () => {
    try {
      const cfg = await apiRequest<SiteConfigDto>('/api/public/site-config', {
        swrCacheKey: 'site-config',
      });
      setSiteConfig(cfg);
      if (cfg.deliveryDefaults) {
        setInlineAddress((prev) => ({
          ...prev,
          city: prev.city === 'صنعاء' && cfg.deliveryDefaults.defaultCity ? cfg.deliveryDefaults.defaultCity : prev.city,
          lat: prev.lat === 15.3694 && cfg.deliveryDefaults.defaultLat ? cfg.deliveryDefaults.defaultLat : prev.lat,
          lng: prev.lng === 44.191 && cfg.deliveryDefaults.defaultLng ? cfg.deliveryDefaults.defaultLng : prev.lng,
        }));
      }
    } catch {
      // ignore initial config failure
    }
  }, []);

  const resetCustomerSessionState = useCallback(() => {
    seenNotifIdsRef.current = new Set();
    hasSeededNotifsRef.current = false;
    setUser(null);
    setOrders([]);
    setFavorites([]);
    setAddresses([]);
    setSelectedAddressId('');
    setWallet(null);
    setWalletTxs([]);
    setLoyaltyPoints(0);
    setNotifications([]);
    setUserSessions([]);
    setCurrentJti(null);
    setTickets([]);
    setOrderDetail(null);
    setOrderMessages([]);
    setProfileForm({ fullName: '', phone: '', avatarUrl: '' });
    setOtpPhone('');
    setReorderPreview(null);
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const session = await apiRequest<{
        authenticated: boolean;
        user: AuthUserDto | null;
        addresses: AddressDto[];
      }>('/api/auth/session', { bypassCache: true });
      if (!session.authenticated || !session.user || session.user.roleCode !== 'CUSTOMER') {
        setInMemoryToken(null);
        resetCustomerSessionState();
        return;
      }
      setUser(session.user);
      setProfileForm({ fullName: session.user.fullName, phone: session.user.phone || '', avatarUrl: session.user.avatarUrl || '' });
      setOtpPhone(session.user.phone || '');
      setAddresses(session.addresses ?? []);
      if (session.addresses?.length) {
        const firstAddrId = session.addresses[0].id;
        setSelectedAddressId((prev) => prev || firstAddrId);
      }

      const [ordRes, favRes, notifRes, walletRes, sessRes, ticketRes] = await Promise.all([
        apiRequest<{ orders: OrderDto[] }>('/api/customer/orders', { bypassCache: true }).catch(() => null),
        apiRequest<{ favorites: StoreDto[] }>('/api/customer/favorites', { bypassCache: true }).catch(() => null),
        apiRequest<{ notifications: NotificationDto[] }>('/api/notifications', { bypassCache: true }).catch(() => null),
        apiRequest<{ wallet: WalletDto; transactions: WalletTransactionDto[]; loyaltyPoints: number }>('/api/customer/wallet', { bypassCache: true }).catch(() => null),
        apiRequest<{ sessions: SessionRecordDto[]; currentJti: string | null }>('/api/auth/sessions', { bypassCache: true }).catch(() => null),
        apiRequest<{ tickets: SupportTicketDto[] }>('/api/support/tickets', { bypassCache: true }).catch(() => null),
      ]);
      if (ordRes) setOrders(ordRes.orders ?? []);
      if (favRes) setFavorites(favRes.favorites ?? []);
      if (notifRes) {
        const initialNotifs = notifRes.notifications ?? [];
        seenNotifIdsRef.current = new Set(initialNotifs.map((n) => n.id));
        hasSeededNotifsRef.current = true;
        setNotifications(initialNotifs);
      }
      if (walletRes) {
        setWallet(walletRes.wallet ?? null);
        setWalletTxs(walletRes.transactions ?? []);
        setLoyaltyPoints(walletRes.loyaltyPoints ?? 0);
      }
      if (sessRes) {
        setUserSessions(sessRes.sessions ?? []);
        setCurrentJti(sessRes.currentJti ?? null);
      }
      if (ticketRes) setTickets(ticketRes.tickets ?? []);
    } catch {
      resetCustomerSessionState();
    }
  }, [resetCustomerSessionState]);

  const loadMarketplace = useCallback(async (forceFresh = true) => {
    if (storesCountRef.current === 0) {
      setLoadingStores(true);
    }
    try {
      const params = new URLSearchParams();
      if (activeType !== 'all') params.set('type', activeType);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      if (selectedZoneId) params.set('zoneId', String(selectedZoneId));

      const storeCacheKey = `stores:${params.toString() || 'all'}`;
      const [zonesRes, storesRes, offersRes] = await Promise.all([
        apiRequest<{ zones: DeliveryZoneDto[] }>('/api/public/zones', {
          swrCacheKey: forceFresh ? undefined : 'zones',
          bypassCache: forceFresh,
        }),
        apiRequest<{ stores: StoreDto[] }>(`/api/public/stores?${params.toString()}`, {
          swrCacheKey: forceFresh ? undefined : storeCacheKey,
          bypassCache: forceFresh,
        }),
        apiRequest<{ promotions: PromotionDto[]; coupons: OfferCouponDto[] }>('/api/public/offers', {
          swrCacheKey: forceFresh ? undefined : 'offers',
          bypassCache: forceFresh,
        }).catch(() => ({
          promotions: [],
          coupons: [],
        })),
      ]);
      const nextZones = Array.isArray(zonesRes?.zones) ? zonesRes.zones : [];
      setZones(nextZones);
      let list = Array.isArray(storesRes?.stores) ? storesRes.stores : [];
      if (openOnly) list = list.filter((s) => s.isOpen && !s.isTemporarilyClosed);
      if (sortBy === 'deliveryFee') list = [...list].sort((a, b) => Number(a.deliveryFee) - Number(b.deliveryFee));
      else if (sortBy === 'prepTime') list = [...list].sort((a, b) => a.prepTimeMins - b.prepTimeMins);
      else if (sortBy === 'minOrder') list = [...list].sort((a, b) => Number(a.minOrderAmount) - Number(b.minOrderAmount));
      else list = [...list].sort((a, b) => Number(b.ratingAvg) - Number(a.ratingAvg));

      const nextOffers = {
        promotions: Array.isArray(offersRes?.promotions) ? offersRes.promotions : [],
        coupons: Array.isArray(offersRes?.coupons) ? offersRes.coupons : [],
      };
      storesCountRef.current = list.length;
      setStores(list);
      setOffers(nextOffers);

      if (activeType === 'all' && !searchQuery.trim() && !selectedZoneId && !openOnly) {
        try {
          if (list.length === 0) {
            localStorage.removeItem('wesal_web_catalog_cache_v1');
          } else {
            localStorage.setItem(
              'wesal_web_catalog_cache_v1',
              JSON.stringify({ zones: nextZones, stores: list, offers: nextOffers }),
            );
          }
        } catch {
          // ignore quota issues
        }
      }
    } catch (err) {
      if (!forceFresh) {
        setBannerError((err as Error).message);
      }
    } finally {
      setLoadingStores(false);
    }
  }, [activeType, searchQuery, selectedZoneId, openOnly, sortBy]);

  const loadStoreDetail = useCallback(async (slug: string, forceFresh = true) => {
    if (!slug) return;
    try {
      const data = await apiRequest<{
        store: StoreDto;
        categories: CategoryDto[];
        products: ProductDto[];
        reviews: Array<{ id: number; merchantRating: number; comment: string; createdAt: string }>;
      }>(`/api/public/stores/${encodeURIComponent(slug)}`, {
        swrCacheKey: forceFresh ? undefined : `store:${slug}`,
        bypassCache: forceFresh,
      });
      setStoreDetail(data);
      setActiveCategoryId('all');
      setCart((prev) => {
        if (prev.length === 0 || prev[0].store.id !== data.store.id) return prev;
        return prev
          .map((item) => {
            const latest = data.products.find((p) => p.id === item.product.id);
            if (!latest || !latest.isAvailable || latest.stockQty <= 0) return null;
            return {
              ...item,
              product: latest,
              store: data.store,
              quantity: Math.min(item.quantity, Math.max(1, latest.stockQty)),
            };
          })
          .filter((x): x is NonNullable<typeof x> => Boolean(x));
      });
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }, []);

  const loadProductDetail = useCallback(async (pid: number) => {
    try {
      const data = await apiRequest<NonNullable<typeof productDetail>>(`/api/public/products/${pid}`);
      setProductDetail(data);
      setProductSelectedOptions([]);
      setProductQty(1);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }, []);

  const refreshLatestReleases = useCallback(async (showFeedback = false) => {
    setDownloadsRefreshing(true);
    try {
      const fresh = await apiRequest<SiteConfigDto>('/api/public/site-config?refresh=1');
      setSiteConfig(fresh);
      if (showFeedback) {
        const tag = String(fresh.appVersions?.latestTag || '').trim();
        setBannerSuccess(
          t(
            tag ? `تم التحقق من أحدث إصدار رسمي (${tag})` : 'تم التحقق من أحدث الإصدارات الرسمية',
            tag ? `Verified latest official release (${tag})` : 'Verified latest official releases',
          ),
        );
      }
    } catch {
      if (showFeedback) {
        setBannerError(t('تعذر تحديث بيانات الإصدارات حالياً، حاول مجدداً.', 'Could not refresh release metadata right now. Please try again.'));
      }
    } finally {
      setDownloadsRefreshing(false);
    }
  }, [t]);

  useEffect(() => {
    if (view === 'downloads') {
      void refreshLatestReleases(false);
    }
  }, [view, refreshLatestReleases]);

  const loadOrderDetail = useCallback(async (orderId: number) => {
    try {
      const [data, msgRes] = await Promise.all([
        apiRequest<NonNullable<typeof orderDetail>>(`/api/customer/orders/${orderId}`),
        apiRequest<{ messages: OrderMessageDto[] }>(`/api/orders/${orderId}/messages`).catch(() => ({ messages: [] })),
      ]);
      setOrderDetail(data);
      setOrderMessages(msgRes.messages ?? []);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }, []);

  const runUnifiedSearch = useCallback(async (q: string) => {
    try {
      const p = new URLSearchParams();
      if (q.trim()) p.set('q', q.trim());
      if (activeType !== 'all') p.set('type', activeType);
      if (openOnly) p.set('openNow', 'true');
      p.set('sort', sortBy);
      const data = await apiRequest<typeof searchResults>(`/api/public/search?${p.toString()}`);
      setSearchResults(data);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }, [activeType, openOnly, sortBy]);

  useEffect(() => {
    loadSiteConfig();
    loadSession();
  }, [loadSiteConfig, loadSession]);

  useEffect(() => {
    loadMarketplace(true);
  }, [loadMarketplace]);

  useEffect(() => {
    if (view === 'store' && selectedSlug) loadStoreDetail(selectedSlug, true);
  }, [view, selectedSlug, loadStoreDetail]);

  useEffect(() => {
    if (view === 'product' && selectedProductId) loadProductDetail(selectedProductId);
  }, [view, selectedProductId, loadProductDetail]);

  useEffect(() => {
    if (view === 'order-detail' && selectedOrderId) loadOrderDetail(selectedOrderId);
  }, [view, selectedOrderId, loadOrderDetail]);

  useEffect(() => {
    if (view === 'search') runUnifiedSearch(searchQuery);
  }, [view, searchQuery, runUnifiedSearch]);

  useEffect(() => {
    const unsub = subscribeRealtimeEvents((eventName, payload) => {
      if (eventName.startsWith('call:')) return;
      if (
        (eventName === 'session:revoked' || (eventName === 'user:updated' && payload?.isActive === false)) &&
        user &&
        Number(payload?.userId) === user.id
      ) {
        setInMemoryToken(null);
        resetCustomerSessionState();
        setBannerError(
          isAr
            ? 'تم إيقاف حسابك مؤقتاً من قبل الإدارة. يرجى التواصل مع الدعم الفني.'
            : 'Your account has been suspended by an administrator. Please contact support.',
        );
        return;
      }
      if (eventName === 'user:updated' && user && Number(payload?.userId) === user.id && payload?.isActive !== false) {
        setUser((prev) =>
          prev
            ? {
                ...prev,
                fullName: typeof payload.fullName === 'string' && payload.fullName ? payload.fullName : prev.fullName,
                phone: typeof payload.phone === 'string' ? payload.phone : prev.phone,
                avatarUrl: typeof payload.avatarUrl === 'string' ? payload.avatarUrl : prev.avatarUrl,
                preferredLang:
                  payload.preferredLang === 'ar' || payload.preferredLang === 'en'
                    ? payload.preferredLang
                    : prev.preferredLang,
              }
            : prev,
        );
        setProfileForm((prev) => ({
          fullName: typeof payload.fullName === 'string' && payload.fullName ? payload.fullName : prev.fullName,
          phone: typeof payload.phone === 'string' ? payload.phone : prev.phone,
          avatarUrl: typeof payload.avatarUrl === 'string' ? payload.avatarUrl : prev.avatarUrl,
        }));
      }
      if (eventName === 'order:delay_alert' || eventName === 'order:delay_alarm') {
        playNotificationChime('alert');
        const orderId = Number(payload?.orderId ?? 0);
        const orderNumber = typeof payload?.orderNumber === 'string' && payload.orderNumber ? payload.orderNumber : `#${orderId || ''}`;
        const msg = isAr
          ? (typeof payload?.messageAr === 'string' && payload.messageAr) || 'تنبيه: قد يتأخر الطلب قليلاً بسبب الازدحام أو التحضير'
          : (typeof payload?.messageEn === 'string' && payload.messageEn) || 'Notice: Order ETA updated due to kitchen or traffic congestion';
        const extraMinutes = typeof payload?.extraMinutes === 'number' ? payload.extraMinutes : undefined;
        setDelayAlertBanner({ orderId, orderNumber, reason: msg, extraMinutes });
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
          setSoundMuted(!payload.soundEnabled);
        }
        return;
      }
      if (
        eventName === 'order:status_changed' ||
        eventName === 'driver:location_updated' ||
        eventName === 'order:reassigned' ||
        eventName === 'order:message_created' ||
        eventName === 'order:delay_alert' ||
        eventName === 'order:delay_alarm' ||
        eventName === 'notification:created'
      ) {
        if (user) {
          Promise.all([
            apiRequest<{ orders: OrderDto[] }>('/api/customer/orders'),
            apiRequest<{ notifications: NotificationDto[] }>('/api/notifications'),
          ])
            .then(([ordRes, notifRes]) => {
              setOrders(ordRes.orders ?? []);
              const nextNotifs = notifRes.notifications ?? [];
              if (hasSeededNotifsRef.current) {
                const newestUnread = nextNotifs.find((n) => !n.isRead && !seenNotifIdsRef.current.has(n.id));
                if (newestUnread) {
                  playNotificationChime(
                    eventName === 'order:delay_alert' || eventName === 'order:delay_alarm' ? 'alert' : 'order',
                  );
                  setBannerSuccess(isAr ? newestUnread.titleAr : newestUnread.titleEn);
                }
              }
              seenNotifIdsRef.current = new Set(nextNotifs.map((n) => n.id));
              hasSeededNotifsRef.current = true;
              setNotifications(nextNotifs);
            })
            .catch(() => {});
          if (view === 'order-detail' && selectedOrderId) {
            if (!payload.orderId || Number(payload.orderId) === selectedOrderId || eventName === 'driver:location_updated') {
              loadOrderDetail(selectedOrderId);
            }
          }
        }
      } else if (eventName === 'wallet:updated' || eventName === 'compensation:updated') {
        if (user) {
          apiRequest<{ wallet: WalletDto; transactions: WalletTransactionDto[]; loyaltyPoints: number }>('/api/customer/wallet')
            .then((walletRes) => {
              setWallet(walletRes.wallet ?? null);
              setWalletTxs(walletRes.transactions ?? []);
              setLoyaltyPoints(walletRes.loyaltyPoints ?? 0);
            })
            .catch(() => {});
          if (eventName === 'compensation:updated') {
            apiRequest<{ orders: OrderDto[] }>('/api/customer/orders')
              .then((ordRes) => setOrders(ordRes.orders ?? []))
              .catch(() => {});
            if (view === 'order-detail' && selectedOrderId) {
              loadOrderDetail(selectedOrderId);
            }
          }
          const delta = Number(payload?.delta ?? 0);
          if (eventName === 'wallet:updated' && Number.isFinite(delta) && delta !== 0 && payload?.reason === 'ADMIN_ADJUSTMENT') {
            playNotificationChime('order');
            setBannerSuccess(
              isAr
                ? delta > 0
                  ? `تم إيداع ${delta.toFixed(0)} في محفظتك وتحديث الرصيد فوراً`
                  : `تم خصم ${Math.abs(delta).toFixed(0)} من محفظتك وتحديث الرصيد فوراً`
                : delta > 0
                  ? `Wallet credited with ${delta.toFixed(0)}`
                  : `Wallet debited by ${Math.abs(delta).toFixed(0)}`,
            );
          }
        }
      } else if (eventName === 'catalog:updated') {
        void loadMarketplace(true);
        if (view === 'store' && selectedSlug) void loadStoreDetail(selectedSlug, true);
        if (view === 'search') void runUnifiedSearch(searchQuery);
        if (payload?.status === 'APPROVED' && (payload?.storeNameAr || payload?.storeNameEn)) {
          setBannerSuccess(
            isAr
              ? `تم اعتماد وتفعيل «${String(payload.storeNameAr || payload.storeNameEn)}» وأصبح متاحاً للطلب الآن`
              : `«${String(payload.storeNameEn || payload.storeNameAr)}» is now approved and live for ordering`,
          );
        }
      }
    });
    return unsub;
  }, [user, isAr, view, selectedOrderId, selectedSlug, searchQuery, loadOrderDetail, loadMarketplace, loadStoreDetail, runUnifiedSearch, resetCustomerSessionState]);

  useEffect(() => {
    const refreshIfVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadMarketplace(true);
      if (view === 'store' && selectedSlug) void loadStoreDetail(selectedSlug, true);
      if (view === 'search') void runUnifiedSearch(searchQuery);
    };
    window.addEventListener('focus', refreshIfVisible);
    document.addEventListener('visibilitychange', refreshIfVisible);
    const intervalId = window.setInterval(refreshIfVisible, 12_000);
    return () => {
      window.removeEventListener('focus', refreshIfVisible);
      document.removeEventListener('visibilitychange', refreshIfVisible);
      window.clearInterval(intervalId);
    };
  }, [view, selectedSlug, searchQuery, loadMarketplace, loadStoreDetail, runUnifiedSearch]);

  useEffect(() => {
    if (cart.length === 0) {
      setQuoteData(null);
      return;
    }
    const storeId = cart[0].store.id;
    const chosenAddr = addresses.find((a) => a.id === selectedAddressId);
    const lat = chosenAddr ? chosenAddr.lat : inlineAddress.lat;
    const lng = chosenAddr ? chosenAddr.lng : inlineAddress.lng;

    const timer = setTimeout(() => {
      apiRequest<typeof quoteData>('/api/public/quote', {
        method: 'POST',
        body: {
          storeId,
          items: cart.map((c) => ({
            productId: c.product.id,
            quantity: c.quantity,
            selectedOptionIds: c.selectedOptionIds,
          })),
          couponCode: couponInput.trim() || undefined,
          tipAmount: tipAmount > 0 ? tipAmount : undefined,
          deliveryLat: lat,
          deliveryLng: lng,
        },
      })
        .then((q) => setQuoteData(q))
        .catch(() => {});
    }, 180);

    return () => clearTimeout(timer);
  }, [cart, couponInput, tipAmount, addresses, selectedAddressId, inlineAddress.lat, inlineAddress.lng]);

  const addToCart = (product: ProductDto, store: StoreDto, selectedOptionIds: string[] = [], qty = 1) => {
    if (!product.isAvailable || Number(product.stockQty) <= 0) {
      setBannerError(t(`المنتج "${product.nameAr}" غير متوفر حالياً أو نفد مخزونه.`, `"${product.nameEn}" is currently unavailable or out of stock.`));
      return;
    }
    const keySig = (arr: string[]) => [...arr].sort().join(',');
    if (cart.length > 0 && cart[0].store.id !== store.id) {
      setCart([{ product, store, quantity: Math.min(qty, Math.max(1, Number(product.stockQty) || qty)), selectedOptionIds }]);
      setBannerSuccess(
        t('تم تحديث السلة لمتجر واحد: ', 'Cart switched to single store: ') + (isAr ? store.nameAr : store.nameEn),
      );
      setCartOpen(true);
      return;
    }

    setCart((prev) => {
      const idx = prev.findIndex((p) => p.product.id === product.id && keySig(p.selectedOptionIds) === keySig(selectedOptionIds));
      if (idx >= 0) {
        return prev.map((item, i) => (i === idx ? { ...item, quantity: item.quantity + qty } : item));
      }
      return [...prev, { product, store, quantity: qty, selectedOptionIds }];
    });
    setCartOpen(true);
  };

  const updateCartQty = (idx: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((c, i) => (i === idx ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0),
    );
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authSubmitting) return;
    setAuthError('');
    setAuthSubmitting(true);
    try {
      const activeMode = view === 'register' ? 'register' : view === 'login' ? 'login' : authMode;
      if (activeMode === 'login') {
        setInMemoryToken(null);
        const res = await apiRequest<{ token: string; user: AuthUserDto }>('/api/auth/login', {
          method: 'POST',
          body: { email: authForm.email.trim(), password: authForm.password, expectedPortal: 'WEB' },
        });
        if (!res?.token) throw new Error(t('تعذر إتمام تسجيل الدخول حالياً، يرجى المحاولة مجدداً.', 'Unable to complete sign in right now.'));
        setInMemoryToken(res.token);
      } else {
        setInMemoryToken(null);
        const res = await apiRequest<{ token: string; user: AuthUserDto }>('/api/auth/register', {
          method: 'POST',
          body: {
            email: authForm.email.trim(),
            password: authForm.password,
            fullName: authForm.fullName,
            phone: authForm.phone,
            role: 'CUSTOMER',
            preferredLang: lang,
          },
        });
        if (!res?.token) throw new Error(t('تعذر إنشاء الحساب حالياً، يرجى المحاولة مجدداً.', 'Unable to create account right now.'));
        setInMemoryToken(res.token);
      }
      setAuthModalOpen(false);
      await loadSession();
      if (view === 'login' || view === 'register' || view === 'forgot-password') navigate('/', 'home');
    } catch (err) {
      setInMemoryToken(null);
      setAuthError(
        err instanceof Error && err.message
          ? err.message
          : t('تعذر إتمام العملية، يرجى المحاولة مرة أخرى.', 'Unable to complete request. Please try again.'),
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (authSubmitting) return;
    setAuthError('');
    setAuthSubmitting(true);
    try {
      const provider = new GoogleAuthProvider();
      const cred = await signInWithPopup(firebaseAuth, provider);
      const idToken = await cred.user.getIdToken();
      const res = await apiRequest<{ token: string }>('/api/auth/firebase', {
        method: 'POST',
        body: { idToken, expectedPortal: 'WEB' },
      });
      if (!res?.token) throw new Error(t('تعذر إتمام تسجيل الدخول حالياً، يرجى المحاولة مجدداً.', 'Unable to complete sign in right now.'));
      setInMemoryToken(res.token);
      setAuthModalOpen(false);
      await loadSession();
      if (view === 'login' || view === 'register' || view === 'forgot-password') navigate('/', 'home');
    } catch (err) {
      setInMemoryToken(null);
      setAuthError(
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
    resetCustomerSessionState();
    setCart([]);
    setQuoteData(null);
    navigate('/', 'home');
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (cart.length === 0) return;

    const useSaved = Boolean(selectedAddressId);
    if (!useSaved && (!inlineAddress.district.trim() || !inlineAddress.street.trim())) {
      setBannerError(t('يرجى إدخال الحي والشارع أو اختيار عنوان محفوظ.', 'Please enter district and street or pick a saved address.'));
      return;
    }

    setCheckoutBusy(true);
    setBannerError('');
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `web-${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const res = await apiRequest<{ order: OrderDto }>('/api/customer/orders', {
        method: 'POST',
        idempotencyKey,
        body: {
          storeId: cart[0].store.id,
          addressId: useSaved ? Number(selectedAddressId) : undefined,
          deliveryAddressText: useSaved
            ? undefined
            : `${inlineAddress.city} - ${inlineAddress.district} - ${inlineAddress.street} ${inlineAddress.building}`,
          deliveryLat: useSaved ? undefined : inlineAddress.lat,
          deliveryLng: useSaved ? undefined : inlineAddress.lng,
          paymentMethod,
          couponCode: couponInput.trim() || undefined,
          tipAmount: tipAmount > 0 ? tipAmount : undefined,
          scheduledSlot: scheduledSlot !== 'ASAP' ? scheduledSlot : undefined,
          notes: orderNotes.trim() || undefined,
          idempotencyKey,
          items: cart.map((c) => ({
            productId: c.product.id,
            quantity: c.quantity,
            selectedOptionIds: c.selectedOptionIds,
          })),
        },
      });

      setCart([]);
      setCartOpen(false);
      setTipAmount(0);
      setScheduledSlot('ASAP');
      setOrderNotes('');
      setSelectedOrderId(res.order.id);
      await loadSession();
      await loadOrderDetail(res.order.id);
      navigate(`/track/${res.order.id}`, 'order-detail');
      setBannerSuccess(t(`تم إنشاء الطلب ${res.order.orderNumber} بنجاح`, `Order ${res.order.orderNumber} created`));
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setCheckoutBusy(false);
    }
  };

  const applyReorderToCart = (
    store: StoreDto,
    cartItems: Array<{ product: ProductDto; quantity: number; selectedOptionIds: string[] }>,
  ) => {
    setCart(
      cartItems.map((ci) => ({
        product: ci.product,
        store,
        quantity: ci.quantity,
        selectedOptionIds: ci.selectedOptionIds,
      })),
    );
    setReorderPreview(null);
    setCartOpen(true);
  };

  const handleReorder = async (orderId: number) => {
    try {
      const data = await apiRequest<{
        store: StoreDto;
        storeOpen?: boolean;
        cartItems: Array<{ product: ProductDto; quantity: number; selectedOptionIds: string[] }>;
        priceChanges?: Array<{
          productId: number;
          nameAr: string;
          nameEn: string;
          previousUnitPrice: number;
          currentUnitPrice: number;
          quantity: number;
        }>;
        unavailableItems?: Array<{
          productId: number;
          nameAr: string;
          nameEn: string;
          reason: 'OUT_OF_STOCK' | 'UNAVAILABLE' | 'PARTIAL_STOCK';
          availableQty: number;
          requestedQty: number;
        }>;
      }>(`/api/customer/orders/${orderId}/reorder`, { method: 'POST' });
      if (!data.store || data.cartItems.length === 0) {
        setBannerError(t('المنتجات غير متوفرة حالياً لإعادة الطلب', 'Items are currently unavailable for reorder'));
        return;
      }
      const hasWarnings =
        (data.priceChanges?.length ?? 0) > 0 || (data.unavailableItems?.length ?? 0) > 0 || data.storeOpen === false;
      if (hasWarnings) {
        setReorderPreview({
          store: data.store,
          storeOpen: data.storeOpen !== false,
          cartItems: data.cartItems,
          priceChanges: data.priceChanges ?? [],
          unavailableItems: data.unavailableItems ?? [],
        });
        return;
      }
      applyReorderToCart(data.store, data.cartItems);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/customer/addresses', {
        method: 'POST',
        body: { ...inlineAddress, isDefault: addresses.length === 0 },
      });
      await loadSession();
      setBannerSuccess(t('تم حفظ العنوان بنجاح', 'Address saved'));
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const toggleFavorite = async (storeId: number) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      await apiRequest(`/api/customer/favorites/${storeId}`, { method: 'POST' });
      const favRes = await apiRequest<{ favorites: StoreDto[] }>('/api/customer/favorites');
      setFavorites(favRes.favorites ?? []);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  };

  const filteredProducts = useMemo(() => {
    if (!storeDetail) return [];
    if (activeCategoryId === 'all') return storeDetail.products;
    return storeDetail.products.filter((p) => p.categoryId === activeCategoryId);
  }, [storeDetail, activeCategoryId]);

  const totalCartItems = cart.reduce((sum, item) => sum + item.quantity, 0);

  const mapMarkers: MapMarkerPoint[] = useMemo(() => {
    if (!orderDetail) return [];
    const list: MapMarkerPoint[] = [];
    if (orderDetail.store) {
      list.push({
        id: 'store',
        lat: orderDetail.store.lat,
        lng: orderDetail.store.lng,
        label: isAr ? orderDetail.store.nameAr : orderDetail.store.nameEn,
        kind: 'branch',
      });
    }
    list.push({
      id: 'dropoff',
      lat: orderDetail.order.deliveryLat,
      lng: orderDetail.order.deliveryLng,
      label: t('عنوان التسليم', 'Dropoff'),
      kind: 'customer',
    });
    if (orderDetail.driver && orderDetail.driver.currentLat !== null && orderDetail.driver.currentLng !== null) {
      list.push({
        id: 'driver',
        lat: orderDetail.driver.currentLat,
        lng: orderDetail.driver.currentLng,
        label: `${orderDetail.driver.fullName} (GPS)`,
        kind: 'courier',
      });
    }
    return list;
  }, [orderDetail, isAr, t]);

  const typeTabs = [
    { id: 'all', ar: 'الكل', en: 'All', descAr: 'جميع المتاجر المعتمدة', descEn: 'All verified stores' },
    { id: 'restaurant', ar: 'المطاعم', en: 'Restaurants', descAr: 'مطاعم ومقاهي محلية', descEn: 'Local restaurants & cafes' },
    { id: 'grocery', ar: 'التموينات', en: 'Groceries', descAr: 'بقالات وسوبرماركت طازجة', descEn: 'Fresh groceries & supermarkets' },
    { id: 'pharmacy', ar: 'الصيدليات', en: 'Pharmacies', descAr: 'صيدليات وعناية صحية', descEn: 'Pharmacies & wellness' },
    { id: 'retail', ar: 'التجزئة', en: 'Retail', descAr: 'متاجر متنوعة وهدايا', descEn: 'Retail & specialty shops' },
  ];

  const defaultCountry = isAr
    ? siteConfig?.deliveryDefaults?.countryNameAr || 'اليمن'
    : siteConfig?.deliveryDefaults?.countryNameEn || 'Yemen';
  const defaultCity = localizeCityName(siteConfig?.deliveryDefaults?.defaultCity || 'صنعاء', isAr ? 'ar' : 'en');
  const maintenance = siteConfig?.maintenanceMode;

  const StoreCard = ({ store }: { store: StoreDto }) => {
    const isFav = favorites.some((f) => f.id === store.id);
    const closed = !store.isOpen || store.isTemporarilyClosed;
    const busyStatus = store.busynessStatus;
    const estMins = store.estimatedTotalMins ?? store.prepTimeMins + 15;
    return (
      <article className="bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 overflow-hidden flex flex-col hover:border-[#C59B27] transition-colors">
        <div className="aspect-[4/3] relative bg-stone-100 dark:bg-[#14171F] overflow-hidden flex items-center justify-center">
          <img
            src={
              store.imageUrl ||
              (store.type === 'restaurant'
                ? '/assets/catalog/yemeni-cuisine.jpg'
                : store.type === 'grocery'
                  ? '/assets/catalog/grocery-market.jpg'
                  : store.type === 'pharmacy'
                    ? '/assets/catalog/pharmacy-care.jpg'
                    : '/assets/catalog/coffee-retail.jpg')
            }
            alt={isAr ? store.nameAr : store.nameEn}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <button
            type="button"
            onClick={() => toggleFavorite(store.id)}
            aria-label={t('إضافة إلى المفضلة', 'Toggle favorite')}
            className="absolute top-3 end-3 w-9 h-9 rounded-full bg-white/95 dark:bg-[#0D0E11]/90 flex items-center justify-center border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:text-red-600 cursor-pointer"
          >
            <Heart className={`w-4 h-4 ${isFav ? 'fill-red-600 text-red-600' : ''}`} />
          </button>
          {!closed && busyStatus && (
            <span
              className={`absolute top-3 start-3 px-2.5 py-1 rounded-md text-[11px] font-bold shadow-sm ${
              busyStatus === 'PEAK' || busyStatus === 'VERY_BUSY'
                ? 'bg-red-600 text-white'
                : busyStatus === 'BUSY'
                  ? 'bg-amber-500 text-[#0D0E11]'
                  : 'bg-emerald-600 text-white'
            }`}
          >
            {busyStatus === 'PEAK' || busyStatus === 'VERY_BUSY'
              ? t('ذروة الطلبات', 'Peak Load')
              : busyStatus === 'BUSY'
                ? t('مزدحم نسبياً', 'Busy')
                : t('تجهيز سريع', 'Fast Prep')}
          </span>
        )}
      </div>

      <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
        <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
              <span>{localizeCityName(store.city, isAr ? 'ar' : 'en')}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{store.ratingAvg} ★</span>
              <span aria-hidden="true">·</span>
              <span className={closed ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-emerald-700 dark:text-emerald-400 font-semibold'}>
                {closed ? t('مغلق مؤقتاً', 'Closed') : t('مفتوح الآن', 'Open Now')}
              </span>
              {typeof store.availableProductsCount === 'number' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className={store.availableProductsCount > 0 ? 'text-[#9A7818] dark:text-[#E5C358] font-semibold tabular-nums' : 'text-stone-400 font-medium'}>
                    {store.availableProductsCount > 0
                      ? t(`${store.availableProductsCount} وجبة متاحة`, `${store.availableProductsCount} meals`)
                      : t('قيد إضافة الأصناف', 'Menu updating')}
                  </span>
                </>
              )}
            </div>
            <h3 className="text-lg font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{isAr ? store.nameAr : store.nameEn}</h3>
            <p className="text-sm text-stone-600 dark:text-stone-300 line-clamp-2">{isAr ? store.descriptionAr : store.descriptionEn}</p>
          </div>

          <div className="pt-3 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between gap-4">
            <div className="text-xs text-stone-500 dark:text-stone-400 font-mono tabular-nums">
              {t('توصيل', 'Fee')}: {formatMoney(store.deliveryFee, store.currencyCode)} · {estMins} {t('د', 'min')}
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedSlug(store.slug);
                navigate(`/store/${store.slug}`, 'store');
              }}
              className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#C59B27] text-[#FAF9F7] dark:text-[#0D0E11] text-xs font-semibold hover:bg-[#C59B27] hover:text-[#0D0E11] dark:hover:bg-[#D4AF37] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t('تصفح القائمة', 'Browse Menu')}
            </button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F6F7F9] dark:bg-[#101216] text-[#20242B] dark:text-[#F8FAFC] flex flex-col transition-colors">
      {/* Maintenance Notice */}
      {maintenance?.enabled && (
        <div className="bg-amber-100 dark:bg-amber-950/70 border-b border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100 px-4 py-2.5 text-center text-xs font-semibold flex items-center justify-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{isAr ? maintenance.messageAr || 'المنصة في وضع الصيانة المؤقتة؛ استقبال الطلبات الجديدة متوقف حالياً.' : maintenance.messageEn || 'Maintenance mode active; new orders are temporarily paused.'}</span>
        </div>
      )}

      {/* 3-Zone Top Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#101216]/95 backdrop-blur border-b border-[#E5E7EB] dark:border-[#2A313C]">
        <div className="max-w-7xl mx-auto px-3 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 shrink-0 min-w-0">
            <button
              type="button"
              data-testid="gold-menu-trigger"
              onClick={() => setSideNavOpen(true)}
              aria-label={t('فتح القائمة الجانبية الذهبية', 'Open Gold Side Menu')}
              className="p-2 rounded-xl border border-[#D4AF37]/60 bg-[#101216] dark:bg-[#1C2128] text-[#D4AF37] hover:bg-[#1C2128] dark:hover:bg-[#252C35] transition-colors cursor-pointer shrink-0 shadow-sm"
            >
              <Menu className="w-4 h-4" />
            </button>
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                navigate('/', 'home');
              }}
              className="text-base sm:text-xl font-bold tracking-tight text-[#101216] dark:text-[#D4AF37] whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">{t('وِصَال', 'WESAL')}</span>
              <span className="hidden sm:inline">{t('وِصَال | WESAL', 'WESAL | وِصَال')}</span>
            </a>
          </div>

          <nav className="hidden lg:flex items-center gap-5 text-sm font-medium text-[#697386] dark:text-[#A7B0BE]">
            {[
              { path: '/stores', view: 'stores' as CustomerView, ar: 'المتاجر', en: 'Stores' },
              { path: '/categories', view: 'categories' as CustomerView, ar: 'التصنيفات', en: 'Categories' },
              { path: '/offers', view: 'offers' as CustomerView, ar: 'العروض', en: 'Offers' },
              { path: '/orders', view: 'orders' as CustomerView, ar: 'طلباتي', en: 'My Orders' },
              { path: '/favorites', view: 'favorites' as CustomerView, ar: 'المفضلة', en: 'Favorites' },
              { path: '/downloads', view: 'downloads' as CustomerView, ar: 'التطبيقات', en: 'Apps' },
            ].map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => navigate(item.path, item.view)}
                className={`hover:text-[#101216] dark:hover:text-[#D4AF37] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === item.view ? 'text-[#101216] dark:text-[#F8FAFC] font-bold underline underline-offset-8 decoration-[#D4AF37]' : ''
                }`}
              >
                {isAr ? item.ar : item.en}
              </button>
            ))}

            {portalsEnabledOnWeb && (
              <div className="relative shrink-0">
                <button
                  type="button"
                  data-testid="system-portals-trigger"
                  onClick={() => setSystemPortalsMenuOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4AF37]/60 bg-[#F4E7B2]/45 dark:bg-[#D4AF37]/15 text-[#101216] dark:text-[#E6C65A] text-xs font-bold hover:bg-[#F4E7B2]/80 dark:hover:bg-[#D4AF37]/25 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>{t('دخول الأنظمة', 'System Portals')}</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${systemPortalsMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {systemPortalsMenuOpen && (
                  <div
                    role="menu"
                    className="absolute end-0 mt-2 w-60 rounded-xl bg-white dark:bg-[#1C2128] border border-[#E5E7EB] dark:border-[#2A313C] shadow-xl p-1.5 z-40 space-y-1"
                  >
                    <a
                      href="/merchant"
                      role="menuitem"
                      className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-semibold text-[#20242B] dark:text-[#F8FAFC] hover:bg-[#F0F2F5] dark:hover:bg-[#252C35]"
                    >
                      <Store className="w-4 h-4 text-[#D4AF37]" />
                      <span>{t('دخول التاجر والمطبخ (KDS)', 'Merchant & KDS Portal')}</span>
                    </a>
                    <a
                      href="/admin"
                      role="menuitem"
                      className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-semibold text-[#20242B] dark:text-[#F8FAFC] hover:bg-[#F0F2F5] dark:hover:bg-[#252C35]"
                    >
                      <Shield className="w-4 h-4 text-[#D4AF37]" />
                      <span>{t('دخول الإدارة والعمليات', 'Operations Admin Portal')}</span>
                    </a>
                    <a
                      href="/sysadmin"
                      role="menuitem"
                      className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-semibold text-[#20242B] dark:text-[#F8FAFC] hover:bg-[#F0F2F5] dark:hover:bg-[#252C35]"
                    >
                      <Monitor className="w-4 h-4 text-[#D4AF37]" />
                      <span>{t('إدارة النظام التقنية', 'System Admin Console')}</span>
                    </a>
                  </div>
                )}
              </div>
            )}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {portalsEnabledOnWeb && (
              <div className="relative lg:hidden">
                <button
                  type="button"
                  onClick={() => setMobilePortalsOpen((prev) => !prev)}
                  aria-label={t('دخول الأنظمة', 'System Portals')}
                  className="p-1.5 rounded-lg border border-[#D4AF37]/60 bg-[#F4E7B2]/45 dark:bg-[#D4AF37]/15 text-[#101216] dark:text-[#E6C65A] cursor-pointer"
                >
                  <Shield className="w-4 h-4" />
                </button>
                {mobilePortalsOpen && (
                  <div className="absolute end-0 mt-2 w-56 rounded-xl bg-white dark:bg-[#1C2128] border border-[#E5E7EB] dark:border-[#2A313C] shadow-xl p-1.5 z-40 space-y-1">
                    <a href="/merchant" className="block px-3 py-2 rounded-lg text-xs font-semibold text-[#20242B] dark:text-[#F8FAFC] hover:bg-[#F0F2F5] dark:hover:bg-[#252C35]">
                      {t('دخول التاجر والمطبخ (KDS)', 'Merchant & KDS')}
                    </a>
                    <a href="/admin" className="block px-3 py-2 rounded-lg text-xs font-semibold text-[#20242B] dark:text-[#F8FAFC] hover:bg-[#F0F2F5] dark:hover:bg-[#252C35]">
                      {t('دخول الإدارة والعمليات', 'Operations Admin')}
                    </a>
                    <a href="/sysadmin" className="block px-3 py-2 rounded-lg text-xs font-semibold text-[#20242B] dark:text-[#F8FAFC] hover:bg-[#F0F2F5] dark:hover:bg-[#252C35]">
                      {t('إدارة النظام التقنية', 'System Admin')}
                    </a>
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => setSupportDrawerOpen(true)}
              aria-label={t('مركز المساعدة والدعم', 'Support Desk')}
              title={t('الدعم والمساعدة', 'Support Desk')}
              className="hidden sm:inline-flex p-1.5 sm:p-2 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-[#D4AF37] hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer"
            >
              <Headphones className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setNotifDrawerOpen(true)}
              aria-label={t('الإشعارات والتنبيهات', 'Notifications & Alerts')}
              className="relative p-1.5 sm:p-2 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-[#D4AF37] hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {notifications.filter((n) => !n.isRead).length > 0 && (
                <span className="absolute -top-1 -end-1 min-w-[16px] h-4 px-1 rounded-full bg-[#C59B27] text-[#0D0E11] text-[10px] font-bold flex items-center justify-center font-mono tabular-nums">
                  {notifications.filter((n) => !n.isRead).length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setThemeMode((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={themeMode === 'dark' ? t('تفعيل الوضع النهاري', 'Switch to Light Mode') : t('تفعيل الوضع الليلي', 'Switch to Dark Mode')}
              className="hidden sm:inline-flex p-1.5 sm:p-2 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-[#D4AF37] hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer"
            >
              {themeMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setLang(isAr ? 'en' : 'ar')}
              className="hidden sm:inline-flex px-2 sm:px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-semibold hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer"
            >
              {isAr ? 'EN' : 'عربي'}
            </button>
            <button
              type="button"
              onClick={() => (user ? navigate('/account', 'account') : navigate('/login', 'login'))}
              className="hidden sm:inline-flex px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-semibold hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap"
            >
              {user ? user.fullName : t('دخول / تسجيل', 'Sign In')}
            </button>
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label={t(`السلة (${totalCartItems})`, `Cart (${totalCartItems})`)}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#C59B27] text-[#FAF9F7] dark:text-[#0D0E11] text-xs sm:text-sm font-semibold hover:bg-[#1E2027] dark:hover:bg-[#D4AF37] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4 text-[#D4AF37] dark:text-[#0D0E11]" />
              <span className="hidden sm:inline">{t('السلة', 'Cart')}</span>
              <span className="font-mono tabular-nums text-[#D4AF37] dark:text-[#0D0E11]">({totalCartItems})</span>
            </button>
          </div>
        </div>

        {/* Mobile Top Horizontal Quick-Switch Bar (Zero Bottom Tabs) */}
        <div className="lg:hidden border-t border-[#E5E7EB] dark:border-[#2A313C] bg-[#F8F9FB] dark:bg-[#14171F]">
          <div className="max-w-7xl mx-auto px-3 py-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'home', path: '/', label: t('الرئيسية', 'Home'), Icon: Home, active: view === 'home', badge: 0 },
                { id: 'stores', path: '/stores', label: t('المتاجر', 'Stores'), Icon: Store, active: view === 'stores', badge: 0 },
                { id: 'offers', path: '/offers', label: t('العروض', 'Offers'), Icon: Tag, active: view === 'offers', badge: 0 },
                {
                  id: 'orders',
                  path: '/orders',
                  label: t('طلباتي', 'Orders'),
                  Icon: PackageCheck,
                  active: view === 'orders' || view === 'order-detail',
                  badge: orders.filter((o) => !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status)).length,
                },
                { id: 'favorites', path: '/favorites', label: t('المفضلة', 'Saved'), Icon: Heart, active: view === 'favorites', badge: 0 },
                {
                  id: 'account',
                  path: user ? '/account' : '/login',
                  label: user ? t('حسابي', 'Account') : t('دخول', 'Sign In'),
                  Icon: User,
                  active: view === 'account' || view === 'login' || view === 'register',
                  badge: 0,
                },
              ] as const
            ).map(({ id, path, label, Icon, active, badge }) => (
              <button
                key={id}
                type="button"
                onClick={() => navigate(path, id === 'account' && !user ? 'login' : id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#101216] dark:bg-[#D4AF37] text-[#E6C65A] dark:text-[#101216] border-[#D4AF37]'
                    : 'bg-white dark:bg-[#1C2128] text-[#20242B] dark:text-[#F8FAFC] border-[#E5E7EB] dark:border-[#2A313C]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
                {badge > 0 && (
                  <span className="min-w-[16px] h-4 px-1 rounded-full bg-[#D4AF37] text-[#101216] text-[10px] font-bold flex items-center justify-center leading-none">
                    {badge > 9 ? '9+' : badge}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Gold Side Navigation Drawer (Opens RIGHT in Arabic, LEFT in English; click outside page folds immediately) */}
      {sideNavOpen && (
        <div
          dir={isAr ? 'rtl' : 'ltr'}
          data-testid="gold-side-nav-backdrop"
          className="fixed inset-0 z-50 bg-[#0B0D12]/52 dark:bg-[#05070A]/68 backdrop-blur-[2px] flex justify-start"
          onClick={() => setSideNavOpen(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={t('القائمة الجانبية الذهبية', 'Gold Navigation Drawer')}
            data-testid="gold-side-nav-drawer"
            className="w-[268px] sm:w-[300px] max-w-[78vw] h-full bg-white dark:bg-[#171B21] text-[#141519] dark:text-[#F8FAFC] rounded-e-2xl border-e border-stone-200 dark:border-[#2A313C] shadow-2xl flex flex-col justify-between overflow-y-auto overflow-x-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <div className="p-5 bg-gradient-to-l from-[#101216] via-[#181B22] to-[#261E0D] text-[#FAF9F7] border-b border-[#D4AF37]/45 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-bold tracking-widest uppercase text-[#D4AF37]">WESAL</div>
                  <div className="text-sm font-bold truncate">
                    {user ? user.fullName : t('وِصَال للتوصيل الذكي', 'WESAL Smart Delivery')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSideNavOpen(false)}
                  aria-label={t('طي القائمة', 'Fold menu')}
                  className="p-1.5 rounded-lg border border-[#D4AF37]/40 bg-white/5 hover:bg-white/15 text-[#D4AF37] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <nav className="p-3 space-y-1">
                {(
                  [
                    { path: '/', viewName: 'home' as CustomerView, label: t('الرئيسية', 'Home'), Icon: Home },
                    { path: '/stores', viewName: 'stores' as CustomerView, label: t('المتاجر والمطاعم', 'Stores & Dining'), Icon: Store },
                    { path: '/categories', viewName: 'categories' as CustomerView, label: t('التصنيفات', 'Categories'), Icon: Compass },
                    { path: '/offers', viewName: 'offers' as CustomerView, label: t('العروض والكوبونات', 'Offers & Coupons'), Icon: Tag },
                    { path: '/orders', viewName: 'orders' as CustomerView, label: t('طلباتي والتتبع', 'My Orders'), Icon: PackageCheck },
                    { path: '/favorites', viewName: 'favorites' as CustomerView, label: t('المفضلة', 'Favorites'), Icon: Heart },
                    { path: '/downloads', viewName: 'downloads' as CustomerView, label: t('تطبيقات الجوال والكمبيوتر', 'Mobile & Desktop Apps'), Icon: Download },
                    {
                      path: user ? '/account' : '/login',
                      viewName: (user ? 'account' : 'login') as CustomerView,
                      label: user ? t('حسابي والمحفظة', 'Account & Wallet') : t('تسجيل الدخول / حساب جديد', 'Sign In / Register'),
                      Icon: User,
                    },
                  ] as const
                ).map(({ path, viewName, label, Icon }) => {
                  const isActive = view === viewName || (viewName === 'orders' && view === 'order-detail');
                  return (
                    <button
                      key={path}
                      type="button"
                      onClick={() => {
                        setSideNavOpen(false);
                        navigate(path, viewName);
                      }}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] border border-[#D4AF37]/60'
                          : 'text-[#20242B] dark:text-[#E2E8F0] hover:bg-[#F4E7B2]/40 dark:hover:bg-[#222833]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => {
                    setSideNavOpen(false);
                    setSupportDrawerOpen(true);
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold text-[#9A7818] dark:text-[#E5C358] bg-[#F4E7B2]/35 dark:bg-[#D4AF37]/10 border border-[#D4AF37]/40 hover:bg-[#F4E7B2]/60 cursor-pointer mt-2"
                >
                  <Headphones className="w-4 h-4 shrink-0" />
                  <span>{t('خدمة العملاء والدعم السريع', 'Quick Support Desk')}</span>
                </button>
              </nav>
            </div>

            <div className="p-4 border-t border-[#E5E7EB] dark:border-[#2A313C] space-y-2.5">
              <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setThemeMode((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                  className="py-2 px-2 rounded-lg border border-stone-200 dark:border-[#2A313C] flex items-center justify-center gap-1 font-semibold cursor-pointer"
                >
                  {themeMode === 'dark' ? <Sun className="w-3.5 h-3.5 text-[#D4AF37]" /> : <Moon className="w-3.5 h-3.5" />}
                  <span>{themeMode === 'dark' ? t('نهاري', 'Light') : t('ليلي', 'Dark')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLang(isAr ? 'en' : 'ar')}
                  className="py-2 px-2 rounded-lg border border-stone-200 dark:border-[#2A313C] font-bold cursor-pointer"
                >
                  {isAr ? 'EN' : 'عربي'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !soundMuted;
                    setSoundMutedState(next);
                    setSoundMuted(next);
                    if (!next) playNotificationChime('success');
                  }}
                  className="py-2 px-2 rounded-lg border border-stone-200 dark:border-[#2A313C] flex items-center justify-center gap-1 font-semibold cursor-pointer"
                >
                  {soundMuted ? <VolumeX className="w-3.5 h-3.5 text-stone-400" /> : <Volume2 className="w-3.5 h-3.5 text-[#D4AF37]" />}
                  <span>{soundMuted ? t('صامت', 'Mute') : t('نغمة', 'Tone')}</span>
                </button>
              </div>
              {user && (
                <button
                  type="button"
                  onClick={async () => {
                    setSideNavOpen(false);
                    await handleLogout();
                  }}
                  className="w-full py-2 rounded-lg border border-red-300/60 text-red-700 dark:text-red-300 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{t('تسجيل الخروج', 'Sign Out')}</span>
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Keeta-Style Gold Side Support Desk Drawer */}
      {supportDrawerOpen && (
        <div
          dir={isAr ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-50 bg-[#0B0D12]/52 dark:bg-[#05070A]/68 backdrop-blur-[2px] flex justify-start"
          onClick={() => setSupportDrawerOpen(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={t('مركز الدعم السريع', 'Quick Support Desk')}
            className="w-80 sm:w-96 max-w-[86vw] h-full bg-white dark:bg-[#171B21] text-[#141519] dark:text-[#F8FAFC] rounded-e-2xl border-e border-stone-200 dark:border-[#2A313C] shadow-2xl flex flex-col justify-between overflow-y-auto overflow-x-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 bg-gradient-to-l from-[#101216] via-[#181B22] to-[#261E0D] text-[#FAF9F7] border-b border-[#D4AF37]/45 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Headphones className="w-4 h-4 text-[#D4AF37]" />
                <span className="font-bold text-sm">{t('خدمة العملاء — وِصَال', 'WESAL Support Desk')}</span>
              </div>
              <button
                type="button"
                onClick={() => setSupportDrawerOpen(false)}
                aria-label={t('إغلاق الدعم', 'Close support')}
                className="p-1.5 rounded-lg hover:bg-white/10 text-[#D4AF37] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 p-4 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-2 gap-2">
                {siteConfig?.companyProfile?.supportPhone && (
                  <a
                    href={`tel:${siteConfig.companyProfile.supportPhone}`}
                    className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#101216] text-[#D4AF37] border border-[#D4AF37]/50 text-xs font-bold"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>{t('اتصال مباشر', 'Call Support')}</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSupportDrawerOpen(false);
                    navigate('/support', 'support');
                  }}
                  className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-[#D4AF37]/50 bg-[#F4E7B2]/35 dark:bg-[#D4AF37]/10 text-[#101216] dark:text-[#E5C358] text-xs font-bold cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>{t('سجل التذاكر', 'All Tickets')}</span>
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-stone-500 dark:text-stone-400">{t('قوالب سريعة', 'Quick Topics')}</div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { ar: 'تأخر الطلب عن الموعد', en: 'Order delayed past ETA' },
                    { ar: 'تغيير موقع التسليم', en: 'Update delivery pin' },
                    { ar: 'صنف ناقص أو غير مطابق', en: 'Missing or wrong item' },
                  ].map((tpl) => (
                    <button
                      key={tpl.en}
                      type="button"
                      onClick={() => setSupportForm((prev) => ({ ...prev, subject: isAr ? tpl.ar : tpl.en }))}
                      className="px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-[#2A313C] bg-stone-50 dark:bg-[#101216] text-[11px] font-semibold hover:border-[#D4AF37] cursor-pointer"
                    >
                      {isAr ? tpl.ar : tpl.en}
                    </button>
                  ))}
                </div>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!user) {
                    setSupportDrawerOpen(false);
                    navigate('/contact', 'contact');
                    return;
                  }
                  setSupportDrawerSending(true);
                  try {
                    await apiRequest('/api/support/tickets', {
                      method: 'POST',
                      body: {
                        subject: supportForm.subject.trim(),
                        message: supportForm.message.trim(),
                        orderId: supportForm.orderId ? Number(supportForm.orderId) : undefined,
                      },
                    });
                    setSupportForm({ subject: '', message: '', orderId: '' });
                    setSupportDrawerOpen(false);
                    setBannerSuccess(t('تم فتح تذكرة الدعم وسيتواصل معك الفريق فوراً', 'Support ticket opened'));
                    await loadSession();
                  } catch (err) {
                    setBannerError((err as Error).message);
                  } finally {
                    setSupportDrawerSending(false);
                  }
                }}
                className="space-y-2.5"
              >
                {user && orders.length > 0 && (
                  <select
                    value={supportForm.orderId}
                    onChange={(e) => setSupportForm({ ...supportForm, orderId: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-xs"
                  >
                    <option value="">{t('استفسار عام', 'General Inquiry')}</option>
                    {orders.slice(0, 10).map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.orderNumber}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  required
                  value={supportForm.subject}
                  onChange={(e) => setSupportForm({ ...supportForm, subject: e.target.value })}
                  placeholder={t('عنوان البلاغ أو الاستفسار', 'Issue Subject')}
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-xs"
                />
                <textarea
                  required
                  rows={4}
                  value={supportForm.message}
                  onChange={(e) => setSupportForm({ ...supportForm, message: e.target.value })}
                  placeholder={t('اشرح التفاصيل ليتم حلها بسرعة...', 'Describe the issue...')}
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-xs"
                />
                <button
                  type="submit"
                  disabled={supportDrawerSending}
                  className="w-full py-2.5 rounded-xl bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {supportDrawerSending ? t('جاري الإرسال...', 'Sending...') : user ? t('إرسال البلاغ الآن', 'Submit Ticket') : t('متابعة إلى صفحة اتصل بنا', 'Continue to Contact')}
                </button>
              </form>
            </div>
          </aside>
        </div>
      )}

      <InAppCallOverlay
        currentUserId={user?.id}
        isAr={isAr}
        outgoingRequest={outgoingCall}
        onClearOutgoing={() => setOutgoingCall(null)}
        onToast={(kind, msg) => {
          if (kind === 'error') setBannerError(msg);
          else setBannerSuccess(msg);
        }}
      />
      {/* Live Notifications & Alerts Slide-Over (Opens RIGHT in Arabic, LEFT in English) */}
      {notifDrawerOpen && user && (
        <PortalNotificationsDrawer
          open={notifDrawerOpen}
          isAr={isAr}
          notifications={notifications}
          onClose={() => setNotifDrawerOpen(false)}
          onRefresh={async () => {
            const res = await apiRequest<{ notifications: NotificationDto[] }>('/api/notifications').catch(() => ({ notifications: [] }));
            setNotifications(res.notifications ?? []);
          }}
          onToast={(kind, msg) => {
            if (kind === 'error') {
              setBannerError(msg);
            } else {
              setBannerSuccess(msg);
            }
          }}
          onOpenOrder={(orderId) => {
            setSelectedOrderId(orderId);
            navigate(`/orders/${orderId}`, 'order-detail');
          }}
          onNavigateNotification={(notif) => {
            if (notif.orderId) {
              setSelectedOrderId(notif.orderId);
              navigate(`/orders/${notif.orderId}`, 'order-detail');
              return;
            }
            const route = String(notif.targetRoute || '').toLowerCase();
            if (route.includes('support') || route.includes('ticket')) {
              navigate('/support', 'support');
            } else if (route.includes('offer') || route.includes('promo')) {
              navigate('/offers', 'offers');
            } else {
              navigate('/account', 'account');
            }
          }}
          onStartCall={(target) => setOutgoingCall(target)}
        />
      )}
      {notifDrawerOpen && !user && (
        <div
          dir={isAr ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-50 bg-[#0B0D12]/52 dark:bg-[#05070A]/68 backdrop-blur-[2px] flex justify-start"
          onClick={() => setNotifDrawerOpen(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={t('مركز الإشعارات والتنبيهات', 'Notifications & Alerts Center')}
            className="w-80 max-w-[86vw] h-full bg-white dark:bg-[#171B21] text-[#141519] dark:text-[#FAF9F7] rounded-e-2xl border-e border-stone-200 dark:border-[#2A313C] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 bg-gradient-to-l from-[#101216] via-[#181B22] to-[#261E0D] text-white border-b border-[#D4AF37]/45 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#D4AF37]" />
                <span className="font-bold text-sm">{t('مركز الإشعارات والتنبيهات', 'Notifications & Alerts')}</span>
              </div>
              <button
                type="button"
                onClick={() => setNotifDrawerOpen(false)}
                aria-label={t('إغلاق الإشعارات', 'Close notifications')}
                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              <div className="p-6 text-center space-y-3 rounded-xl bg-stone-50 dark:bg-[#1D202A] border border-stone-200 dark:border-stone-800">
                <Bell className="w-8 h-8 text-[#C59B27] mx-auto" />
                <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
                  {t('سجّل الدخول لتتبع إشعارات طلباتك وتحديثات المندوب المباشرة والرد عليها فوراً.', 'Sign in to view live order alerts, reply directly, and call your courier.')}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setNotifDrawerOpen(false);
                    navigate('/login', 'login');
                  }}
                  className="w-full py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-xs font-bold cursor-pointer"
                >
                  {t('تسجيل الدخول', 'Sign In')}
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Bottom nav removed: mobile navigation sits cleanly in the top sticky quick-switch bar */}

      {/* Subtle Floating Auto-Dismiss Toasts & Live Delay Alarms (Zero layout shift) */}
      {(bannerError || bannerSuccess || delayAlertBanner) && (
        <div
          aria-live="polite"
          className="fixed top-[72px] inset-x-3 sm:inset-x-auto sm:end-5 sm:max-w-sm z-40 space-y-2 pointer-events-none"
        >
          {delayAlertBanner && (
            <div className="pointer-events-auto flex items-center justify-between gap-2.5 px-4 py-3 rounded-xl shadow-xl bg-[#1A1405]/95 backdrop-blur border border-[#D4AF37]/70 text-[#FEF3C7] text-xs font-medium">
              <div className="min-w-0">
                <div className="font-bold text-[#D4AF37]">
                  ⏱ {t(`تنبيه وقت التوصيل (${delayAlertBanner.orderNumber})`, `ETA Update (${delayAlertBanner.orderNumber})`)}
                </div>
                <div className="text-[11px] truncate">{delayAlertBanner.reason}</div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {delayAlertBanner.orderId > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const oid = delayAlertBanner.orderId;
                      setDelayAlertBanner(null);
                      setSelectedOrderId(oid);
                      navigate(`/track/${oid}`, 'order-detail');
                    }}
                    className="px-2 py-1 rounded bg-[#D4AF37] text-[#101216] text-[10px] font-bold cursor-pointer"
                  >
                    {t('متابعة', 'Track')}
                  </button>
                )}
                <button type="button" onClick={() => setDelayAlertBanner(null)} aria-label="Dismiss delay alert" className="cursor-pointer opacity-80 hover:opacity-100">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
          {bannerError && (
            <div className="pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 rounded-xl shadow-xl bg-[#1A0E0E]/95 backdrop-blur border border-red-500/40 text-red-100 text-xs sm:text-sm font-medium">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                <span className="truncate">{bannerError}</span>
              </div>
              <button type="button" onClick={() => setBannerError('')} aria-label="Dismiss error" className="cursor-pointer shrink-0 opacity-80 hover:opacity-100">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {bannerSuccess && (
            <div className="pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 rounded-xl shadow-xl bg-[#0D0E11]/95 backdrop-blur border border-[#D4AF37]/50 text-[#FAF9F7] text-xs sm:text-sm font-medium">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-[#D4AF37] shrink-0" />
                <span className="truncate">{bannerSuccess}</span>
              </div>
              <button type="button" onClick={() => setBannerSuccess('')} aria-label="Dismiss notice" className="cursor-pointer shrink-0 opacity-80 hover:opacity-100">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Dismissible floating indicator only when completely offline */}
      {networkProfile.quality === 'offline' && !offlineDismissed && (
        <div
          role="status"
          className="fixed bottom-5 start-4 z-40 max-w-xs flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-stone-900/95 backdrop-blur text-amber-200 border border-amber-700/60 shadow-xl text-xs font-medium"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0 text-amber-400" />
          <span className="truncate">{t('أنت غير متصل — التصفح من المحفوظ', 'Offline — viewing saved data')}</span>
          <button
            type="button"
            onClick={() => setOfflineDismissed(true)}
            aria-label={t('إخفاء', 'Dismiss')}
            className="cursor-pointer opacity-80 hover:opacity-100 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-8 pb-12">
        {/* HOME STOREFRONT */}
        {view === 'home' && (
          <div className="space-y-12">
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-[#0D0E11] text-[#FAF9F7] rounded-2xl overflow-hidden border border-stone-800">
              <div className="lg:col-span-7 p-8 sm:p-12 flex flex-col justify-center space-y-6">
                <p className="text-xs font-medium tracking-wide text-[#D4AF37]">
                  {defaultCountry} · {defaultCity} · {t(`التعامل بالعملة المحلية (${currencyLabel})`, `Local pricing (${currencyLabel})`)}
                </p>
                <h1 className="text-3xl sm:text-5xl font-bold leading-tight text-balance">
                  {t(
                    'كل ما تحتاجه من المطاعم والتموينات والصيدليات المعتمدة إلى بابك',
                    'Verified restaurants, fresh markets, and pharmacies delivered to your door',
                  )}
                </h1>
                <p className="text-stone-300 text-base max-w-xl leading-relaxed">
                  {t(
                    'اطلب بالدفع عند الاستلام أو من محفظتك وتابع مراحل التحضير وموقع المندوب الحقيقي حتى تأكيد التسليم بالرمز.',
                    'Order using Cash on Delivery or Wallet balance and track live kitchen prep and real courier GPS to your doorstep.',
                  )}
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    navigate('/search', 'search');
                  }}
                  className="flex flex-col sm:flex-row gap-3 pt-2"
                >
                  <div className="relative flex-[1.8] min-w-[230px]">
                    <Search className="w-4 h-4 text-stone-400 absolute top-1/2 -translate-y-1/2 start-3.5" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t('ابحث عن متجر أو وجبة أو منتج...', 'Search stores or dishes...')}
                      className="w-full ps-10 pe-4 py-3 rounded-lg bg-white text-[#141519] text-sm focus:outline-none focus:ring-2 focus:ring-[#D4AF37]"
                    />
                  </div>
                  <div className="relative w-full sm:w-auto sm:max-w-[200px]">
                    <select
                      aria-label={t('نطاق التوصيل', 'Delivery Zone')}
                      value={selectedZoneId}
                      onChange={(e) => setSelectedZoneId(e.target.value ? Number(e.target.value) : '')}
                      className="w-full appearance-none ps-3.5 pe-9 py-3 rounded-lg bg-white text-[#141519] text-sm focus:outline-none focus:ring-2 focus:ring-[#D4AF37]"
                    >
                      <option value="">{t('جميع المدن والنطاقات', 'All Cities & Zones')}</option>
                      {zones.map((z) => (
                        <option key={z.id} value={z.id}>
                          {isAr ? z.nameAr : z.nameEn}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-stone-500 pointer-events-none absolute top-1/2 -translate-y-1/2 end-3" />
                  </div>
                  <button
                    type="submit"
                    className="px-5 py-3 rounded-lg bg-[#D4AF37] text-[#0D0E11] text-sm font-bold hover:bg-[#C59B27] cursor-pointer whitespace-nowrap"
                  >
                    {t('بحث شامل', 'Search')}
                  </button>
                </form>
              </div>

              <div className="lg:col-span-5 min-h-[260px] lg:min-h-full relative">
                <img
                  src={heroDeliveryImg}
                  alt={t('توصيل وِصَال WESAL', 'WESAL Delivery')}
                  className="w-full h-full object-cover"
                />
              </div>
            </section>

            {/* Active Offers Highlight Slider */}
            {(offers.promotions.length > 0 || offers.coupons.length > 0) && (
              <section className="p-5 sm:p-6 bg-white dark:bg-[#1D202A] rounded-2xl border border-stone-200 dark:border-stone-800 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{t('العروض وأكواد الخصم الفعالة', 'Active Offers & Coupons')}</h2>
                  <button type="button" onClick={() => navigate('/offers', 'offers')} className="text-xs font-bold text-[#C59B27] hover:underline cursor-pointer">
                    {t('عرض الكل', 'View All')}
                  </button>
                </div>
                <div className="flex md:grid md:grid-cols-3 gap-4 overflow-x-auto pb-1 snap-x snap-mandatory">
                  {offers.coupons.slice(0, 3).map((c) => (
                    <div
                      key={c.id}
                      className="min-w-[260px] md:min-w-0 snap-start p-4 rounded-xl bg-gradient-to-br from-stone-50 via-white to-amber-50/70 dark:from-[#151822] dark:via-[#191C26] dark:to-[#241F14] border border-stone-200 dark:border-[#D4AF37]/25 flex items-center justify-between gap-3 transition-shadow hover:shadow-md"
                    >
                      <div className="space-y-0.5">
                        <div className="font-mono font-bold text-sm text-[#0D0E11] dark:text-[#D4AF37]">{c.code}</div>
                        <div className="text-xs text-stone-600 dark:text-stone-300">
                          {c.discountType === 'PERCENT' ? `${Number(c.discountValue)}%` : formatMoney(c.discountValue)} {t('خصم', 'off')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setCouponInput(c.code);
                          setBannerSuccess(t(`تم تطبيق الكود ${c.code} على السلة`, `Coupon ${c.code} applied to cart`));
                        }}
                        className="px-3.5 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#0D0E11] text-xs font-bold hover:opacity-90 cursor-pointer shrink-0"
                      >
                        {t('تطبيق', 'Apply')}
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Verified Stores Section */}
            <section className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-200 dark:border-stone-800 pb-4">
                <div>
                  <h2 className="text-2xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{t('المتاجر المعتمدة', 'Verified Partner Stores')}</h2>
                  <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
                    {t('تُعرض المتاجر هنا فور تسجيلها واعتمادها من الإدارة فقط.', 'Only verified and approved stores appear here.')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 self-start">
                  <div className="flex flex-wrap items-center gap-1 p-1 bg-stone-100 dark:bg-[#1D202A] rounded-lg border border-stone-200/70 dark:border-stone-800">
                    {typeTabs.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveType(tab.id)}
                        className={`px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          activeType === tab.id
                            ? 'bg-white dark:bg-[#0D0E11] text-[#0D0E11] dark:text-[#D4AF37] shadow-sm'
                            : 'text-stone-600 dark:text-stone-300 hover:text-[#0D0E11] dark:hover:text-white'
                        }`}
                      >
                        {isAr ? tab.ar : tab.en}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {loadingStores && stores.length === 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-72 rounded-xl bg-stone-200/70 dark:bg-[#1D202A] border border-stone-200/60 dark:border-stone-800" />
                  ))}
                </div>
              ) : stores.length === 0 ? (
                <div className="p-12 text-center bg-white dark:bg-[#1D202A] rounded-2xl border border-stone-200 dark:border-stone-800 space-y-4">
                  <Store className="w-10 h-10 text-[#C59B27] mx-auto" />
                  <h3 className="text-lg font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{t('لا توجد متاجر معتمدة متاحة حالياً', 'No Approved Stores Available Yet')}</h3>
                  <p className="text-sm text-stone-600 dark:text-stone-300 max-w-md mx-auto">
                    {t(
                      'قاعدة البيانات خالية من المتاجر الوهمية. يمكن للتجار التسجيل عبر برنامج WESAL Desktop المستقل واعتمادهم من الإدارة ليظهروا هنا فوراً.',
                      'No fabricated stores exist. Real merchants onboard via the WESAL Desktop Console and appear immediately once approved by Admin.',
                    )}
                  </p>
                  <div className="flex justify-center gap-3 pt-2">
                    <a href="/downloads" className="px-5 py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-xs font-bold">
                      {t('برنامج التجار (WESAL Desktop)', 'Download Merchant Console')}
                    </a>
                    <a href="/company" className="px-5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs font-semibold">
                      {t('تعرف على المنظومة', 'Corporate Portal')}
                    </a>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {stores.map((store) => (
                    <StoreCard key={store.id} store={store} />
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* STORES DIRECTORY (/stores) */}
        {view === 'stores' && (
          <div className="space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white dark:bg-[#1D202A] p-5 rounded-xl border border-stone-200 dark:border-stone-800">
              <div className="flex flex-wrap items-center gap-3 flex-1">
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('ابحث باسم المتجر...', 'Filter by store name...')}
                  className="px-3.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm flex-1 min-w-[200px]"
                />
                <select
                  value={selectedZoneId}
                  onChange={(e) => setSelectedZoneId(e.target.value ? Number(e.target.value) : '')}
                  className="px-3.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
                >
                  <option value="">{t('كل المدن', 'All Cities')}</option>
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {isAr ? z.nameAr : z.nameEn}
                    </option>
                  ))}
                </select>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="px-3.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
                >
                  <option value="rating">{t('الأعلى تقييماً', 'Top Rated')}</option>
                  <option value="deliveryFee">{t('الأقل رسوم توصيل', 'Lowest Delivery Fee')}</option>
                  <option value="prepTime">{t('الأسرع تحضيراً', 'Fastest Prep')}</option>
                  <option value="minOrder">{t('الأقل حد أدنى', 'Lowest Min Order')}</option>
                </select>
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
                  <span>{t('مفتوح الآن فقط', 'Open Now Only')}</span>
                </label>
              </div>
            </div>

            {stores.length === 0 ? (
              <div className="p-10 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 text-center text-stone-600 text-sm">
                {t('لا توجد متاجر مطابقة للفلاتر المحددة.', 'No stores match the selected filters.')}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {stores.map((store) => (
                  <StoreCard key={store.id} store={store} />
                ))}
              </div>
            )}
          </div>
        )}

        {/* CATEGORIES PAGE (/categories) */}
        {view === 'categories' && (
          <div className="space-y-6">
            <h1 className="text-2xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{t('أقسام المتاجر والخدمات', 'Store Categories')}</h1>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {typeTabs
                .filter((x) => x.id !== 'all')
                .map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setActiveType(cat.id);
                      navigate('/stores', 'stores');
                    }}
                    className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 text-start hover:border-[#C59B27] space-y-2 cursor-pointer"
                  >
                    <h2 className="text-lg font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{isAr ? cat.ar : cat.en}</h2>
                    <p className="text-sm text-stone-600 dark:text-stone-300">{isAr ? cat.descAr : cat.descEn}</p>
                    <div className="text-xs font-bold text-[#C59B27] pt-2">{t('استعراض المتاجر ←', 'Browse Stores →')}</div>
                  </button>
                ))}
            </div>
          </div>
        )}

        {/* UNIFIED SEARCH (/search) */}
        {view === 'search' && (
          <div className="space-y-8">
            <div className="bg-white dark:bg-[#1D202A] p-6 rounded-xl border border-stone-200 dark:border-stone-800 space-y-4">
              <h1 className="text-2xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{t('البحث في المتاجر والمنتجات', 'Search Stores & Products')}</h1>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('اكتب اسم المتجر أو المنتج...', 'Enter store or product name...')}
                  className="flex-1 px-4 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
                />
                <button
                  type="button"
                  onClick={() => runUnifiedSearch(searchQuery)}
                  className="px-5 py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-sm font-bold cursor-pointer"
                >
                  {t('بحث', 'Search')}
                </button>
              </div>
            </div>

            <section className="space-y-4">
              <h2 className="text-lg font-bold">{t('نتائج المتاجر', 'Matching Stores')} ({searchResults.stores.length})</h2>
              {searchResults.stores.length === 0 ? (
                <p className="text-sm text-stone-500">{t('لا توجد متاجر مطابقة.', 'No matching stores found.')}</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {searchResults.stores.map((s) => (
                    <StoreCard key={s.id} store={s} />
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-4">
              <h2 className="text-lg font-bold">{t('نتائج المنتجات', 'Matching Products')} ({searchResults.products.length})</h2>
              {searchResults.products.length === 0 ? (
                <p className="text-sm text-stone-500">
                  {searchQuery.trim()
                    ? t('لا توجد منتجات مطابقة لكلمة البحث.', 'No products match your search.')
                    : t('اكتب كلمة بحث لعرض المنتجات المطابقة.', 'Enter a keyword to search products.')}
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {searchResults.products.map((p) => (
                    <div key={p.id} className="p-5 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 flex flex-col justify-between space-y-3">
                      <div>
                        <div className="text-xs text-stone-500 dark:text-stone-400">{isAr ? p.storeNameAr : p.storeNameEn}</div>
                        <h3 className="font-bold text-base text-[#0D0E11] dark:text-[#FAF9F7] mt-1">{isAr ? p.nameAr : p.nameEn}</h3>
                        <p className="text-xs text-stone-600 dark:text-stone-300 line-clamp-2 mt-1">{isAr ? p.descriptionAr : p.descriptionEn}</p>
                      </div>
                      <div className="flex items-center justify-between pt-3 border-t border-stone-100 dark:border-stone-800">
                        <span className="font-mono font-bold text-sm">{formatMoney(p.price)}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedProductId(p.id);
                            navigate(`/product/${p.id}`, 'product');
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-white dark:text-[#0D0E11] text-xs font-semibold cursor-pointer"
                        >
                          {t('تفاصيل المنتج', 'View Product')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* OFFERS & PROMOS (/offers) */}
        {view === 'offers' && (
          <div className="space-y-8">
            <h1 className="text-2xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{t('العروض وأكواد الخصم المعتمدة', 'Verified Offers & Promo Codes')}</h1>
            {offers.promotions.length === 0 && offers.coupons.length === 0 ? (
              <div className="p-10 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 text-center text-sm text-stone-600 dark:text-stone-300">
                {t('لا توجد حملات ترويجية أو كوبونات نشطة حالياً.', 'No active promotions or coupons right now.')}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {offers.promotions.map((pr) => (
                  <div key={pr.id} className="p-6 bg-[#0D0E11] text-white rounded-xl border border-stone-800 space-y-2">
                    <span className="text-xs font-bold text-[#D4AF37]">{pr.badgeText || t('عرض خاص', 'PROMO')}</span>
                    <h2 className="text-xl font-bold">{isAr ? pr.titleAr : pr.titleEn}</h2>
                    <p className="text-sm text-stone-300">{isAr ? pr.subtitleAr : pr.subtitleEn}</p>
                  </div>
                ))}
                {offers.coupons.map((cp) => (
                  <div key={cp.id} className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 flex items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="inline-flex items-center gap-1.5 font-mono font-bold text-base text-[#0D0E11] dark:text-[#D4AF37]">
                        <Tag className="w-4 h-4 text-[#C59B27]" />
                        <span>{cp.code}</span>
                      </div>
                      <p className="text-xs text-stone-600 dark:text-stone-300">
                        {cp.discountType === 'PERCENT' ? `${cp.discountValue}%` : formatMoney(cp.discountValue)} · {t('الحد الأدنى:', 'Min:')} {formatMoney(cp.minOrderAmount)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCouponInput(cp.code);
                        setBannerSuccess(t(`تم تطبيق الكود ${cp.code}`, `Applied coupon ${cp.code}`));
                      }}
                      className="px-4 py-2 rounded-lg bg-[#C59B27] text-[#0D0E11] text-xs font-bold cursor-pointer"
                    >
                      {t('تطبيق في السلة', 'Use Code')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* STORE DETAIL VIEW (/store/:slug) */}
        {view === 'store' && storeDetail && (
          <div className="space-y-8">
            <button
              type="button"
              onClick={() => navigate('/stores', 'stores')}
              className="inline-flex items-center gap-2 text-sm font-medium text-stone-600 dark:text-stone-300 hover:text-[#0D0E11] dark:hover:text-[#FAF9F7] cursor-pointer"
            >
              {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
              <span>{t('العودة إلى المتاجر', 'Back to Stores')}</span>
            </button>

            <div className="bg-white dark:bg-[#1D202A] rounded-2xl border border-stone-200 dark:border-stone-800 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
              <div className="lg:col-span-5 h-44 sm:h-60 lg:h-auto lg:min-h-[240px] bg-stone-100 dark:bg-[#14171F] flex items-center justify-center">
                <img
                  src={
                    storeDetail.store.imageUrl ||
                    (storeDetail.store.type === 'restaurant'
                      ? '/assets/catalog/yemeni-cuisine.jpg'
                      : storeDetail.store.type === 'grocery'
                        ? '/assets/catalog/grocery-market.jpg'
                        : storeDetail.store.type === 'pharmacy'
                          ? '/assets/catalog/pharmacy-care.jpg'
                          : '/assets/catalog/coffee-retail.jpg')
                  }
                  alt={isAr ? storeDetail.store.nameAr : storeDetail.store.nameEn}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
                  <span>{localizeCityName(storeDetail.store.city, isAr ? 'ar' : 'en')}</span>
                  <span aria-hidden="true">·</span>
                  <span>{storeDetail.store.workingHours}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{storeDetail.store.ratingAvg} ★</span>
                  {storeDetail.store.isTemporarilyClosed && (
                    <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 font-bold">{t('مغلق مؤقتاً', 'Temporarily Closed')}</span>
                  )}
                </div>
                <h1 className="text-3xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{isAr ? storeDetail.store.nameAr : storeDetail.store.nameEn}</h1>
                <p className="text-stone-600 dark:text-stone-300 text-sm leading-relaxed">{isAr ? storeDetail.store.descriptionAr : storeDetail.store.descriptionEn}</p>
                <div className="flex flex-wrap gap-4 pt-2 text-sm text-stone-700 dark:text-stone-300 font-mono tabular-nums">
                  <span>{t('رسوم التوصيل', 'Delivery Fee')}: {formatMoney(storeDetail.store.deliveryFee, storeDetail.store.currencyCode)}</span>
                  <span>{t('الحد الأدنى', 'Min Order')}: {formatMoney(storeDetail.store.minOrderAmount, storeDetail.store.currencyCode)}</span>
                  <span>{t('التوصيل المتوقع', 'Est. Total')}: {storeDetail.store.estimatedTotalMins ?? storeDetail.store.prepTimeMins + 15} {t('دقيقة', 'mins')}</span>
                  {storeDetail.store.busynessStatus && (
                    <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-xs font-sans font-bold">
                      {storeDetail.store.busynessStatus === 'PEAK' || storeDetail.store.busynessStatus === 'VERY_BUSY'
                        ? t('حالة المتجر: ذروة', 'Load: Peak')
                        : storeDetail.store.busynessStatus === 'BUSY'
                          ? t('حالة المتجر: مزدحم', 'Load: Busy')
                          : t('حالة المتجر: سريع', 'Load: Fast')}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setActiveCategoryId('all')}
                className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  activeCategoryId === 'all' ? 'bg-[#0D0E11] text-white' : 'bg-white dark:bg-[#1D202A] border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200'
                }`}
              >
                {t('جميع الأصناف', 'All Items')}
              </button>
              {storeDetail.categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveCategoryId(c.id)}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    activeCategoryId === c.id ? 'bg-[#0D0E11] text-white' : 'bg-white dark:bg-[#1D202A] border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200'
                  }`}
                >
                  {isAr ? c.nameAr : c.nameEn}
                </button>
              ))}
            </div>

            {filteredProducts.length === 0 ? (
              <div className="p-8 bg-white dark:bg-[#1D202A] rounded-2xl border border-stone-200 dark:border-stone-800 text-center space-y-3">
                <div className="w-12 h-12 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-[#D4AF37]/40 mx-auto flex items-center justify-center text-[#C59B27]">
                  <ShoppingBag className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-[#0D0E11] dark:text-[#FAF9F7]">
                  {activeCategoryId === 'all'
                    ? t('لا توجد أصناف منشورة في هذا المتجر حالياً', 'No menu items published in this store yet')
                    : t('لا توجد أصناف ضمن هذا التصنيف حالياً', 'No items match this category right now')}
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto">
                  {activeCategoryId === 'all'
                    ? t('يقوم التاجر بتجهيز الأصناف والأسعار الآن، يمكنك استعراض المتاجر الأخرى أو تحديث القائمة بعد قليل.', 'The merchant is still preparing menu items. Browse other open stores or check back shortly.')
                    : t('اختر تصنيف «جميع الأصناف» لاستعراض بقية قائمة المتجر.', 'Select "All Items" to see the rest of the store menu.')}
                </p>
                <div className="pt-1 flex justify-center gap-2">
                  {activeCategoryId !== 'all' ? (
                    <button
                      type="button"
                      onClick={() => setActiveCategoryId('all')}
                      className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold cursor-pointer"
                    >
                      {t('عرض جميع الأصناف', 'Show All Items')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => navigate('/stores', 'stores')}
                      className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] text-xs font-bold cursor-pointer"
                    >
                      {t('تصفح المتاجر المتاحة', 'Browse Stores')}
                    </button>
                  )}
                </div>
              </div>
            ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
              {filteredProducts.map((product) => {
                const origPrice = Number(product.compareAtPrice || 0);
                const curPrice = Number(product.price || 0);
                const hasDiscount = origPrice > curPrice && curPrice > 0;
                const pct =
                  product.oneTimeDiscountPercent ||
                  (hasDiscount ? Math.max(1, Math.round(((origPrice - curPrice) / origPrice) * 100)) : 0);
                const fallbackTypeImg =
                  storeDetail.store.type === 'restaurant'
                    ? '/assets/catalog/yemeni-cuisine.jpg'
                    : storeDetail.store.type === 'grocery'
                      ? '/assets/catalog/grocery-market.jpg'
                      : storeDetail.store.type === 'pharmacy'
                        ? '/assets/catalog/pharmacy-care.jpg'
                        : '/assets/catalog/coffee-retail.jpg';
                return (
                <div key={product.id} className="bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 overflow-hidden flex flex-row sm:flex-col">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProductId(product.id);
                      navigate(`/product/${product.id}`, 'product');
                    }}
                    className="w-28 min-h-[116px] sm:w-full sm:aspect-[4/3] shrink-0 relative bg-stone-100 dark:bg-[#14171F] flex items-center justify-center overflow-hidden cursor-pointer"
                  >
                    <img
                      src={product.imageUrl || storeDetail.store.imageUrl || fallbackTypeImg}
                      alt={isAr ? product.nameAr : product.nameEn}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    {pct > 0 && (
                      <span className="absolute top-2 start-2 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] sm:text-[11px] font-bold">
                        {t(`خصم ${pct}%`, `${pct}% OFF`)}
                        {product.oneTimeDiscountLocked ? ` · ${t('استثنائي', 'Exclusive')}` : ''}
                      </span>
                    )}
                  </button>
                  <div className="p-3.5 sm:p-5 flex-1 min-w-0 flex flex-col justify-between space-y-2.5 sm:space-y-4">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs text-stone-500 dark:text-stone-400">
                        <span className={product.isAvailable && product.stockQty > 0 ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-red-600 dark:text-red-400 font-semibold'}>
                          {product.isAvailable && product.stockQty > 0 ? t('متوفر', 'In Stock') : t('نفد المخزون', 'Out of Stock')}
                        </span>
                        <span className="font-mono tabular-nums">{t('المتبقي', 'Qty')}: {product.stockQty}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedProductId(product.id);
                          navigate(`/product/${product.id}`, 'product');
                        }}
                        className="text-sm sm:text-base font-bold text-[#0D0E11] dark:text-[#FAF9F7] hover:text-[#C59B27] text-start cursor-pointer block truncate w-full"
                      >
                        {isAr ? product.nameAr : product.nameEn}
                      </button>
                      <p className="text-xs text-stone-600 dark:text-stone-300 line-clamp-2">{isAr ? product.descriptionAr : product.descriptionEn}</p>
                    </div>

                    <div className="pt-2.5 sm:pt-3 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between gap-2">
                      <div className="font-mono tabular-nums font-bold text-sm sm:text-base text-[#0D0E11] dark:text-[#FAF9F7]">
                        {formatMoney(product.price, storeDetail.store.currencyCode)}
                        {hasDiscount && (
                          <span className="text-[11px] sm:text-xs text-stone-400 line-through ms-1.5">
                            {formatMoney(product.compareAtPrice, storeDetail.store.currencyCode)}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!product.isAvailable || product.stockQty <= 0 || storeDetail.store.isTemporarilyClosed}
                        onClick={() =>
                          product.optionsJson && product.optionsJson.length > 0
                            ? (setSelectedProductId(product.id), navigate(`/product/${product.id}`, 'product'))
                            : addToCart(product, storeDetail.store)
                        }
                        className="px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-[#C59B27] text-[#0D0E11] text-xs font-bold hover:bg-[#B0881D] disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {product.optionsJson && product.optionsJson.length > 0 ? t('اختر الإضافات', 'Choose Options') : t('أضف للسلة', 'Add to Cart')}
                      </button>
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
            )}
          </div>
        )}

        {/* PRODUCT DETAIL VIEW (/product/:id) */}
        {view === 'product' && productDetail && (
          <div className="space-y-8">
            <button
              type="button"
              onClick={() => {
                setSelectedSlug(productDetail.store.slug);
                navigate(`/store/${productDetail.store.slug}`, 'store');
              }}
              className="inline-flex items-center gap-2 text-sm font-medium text-stone-600 hover:text-[#0D0E11] cursor-pointer"
            >
              {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
              <span>{t('العودة إلى', 'Back to')} {isAr ? productDetail.store.nameAr : productDetail.store.nameEn}</span>
            </button>

            <div className="bg-white dark:bg-[#1D202A] rounded-2xl border border-stone-200 dark:border-stone-800 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
              <div className="lg:col-span-5 bg-stone-100 min-h-[280px] flex items-center justify-center">
                {productDetail.product.imageUrl || productDetail.store.imageUrl ? (
                  <img
                    src={productDetail.product.imageUrl || productDetail.store.imageUrl}
                    alt={isAr ? productDetail.product.nameAr : productDetail.product.nameEn}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <ShoppingBag className="w-16 h-16 text-stone-400" />
                )}
              </div>
              <div className="lg:col-span-7 p-6 sm:p-8 space-y-5">
                <div className="space-y-2">
                  {productDetail.category && (
                    <span className="text-xs font-bold text-[#C59B27]">{isAr ? productDetail.category.nameAr : productDetail.category.nameEn}</span>
                  )}
                  <h1 className="text-3xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{isAr ? productDetail.product.nameAr : productDetail.product.nameEn}</h1>
                  <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">{isAr ? productDetail.product.descriptionAr : productDetail.product.descriptionEn}</p>
                </div>

                {(productDetail.product.ingredientsAr || productDetail.product.allergens) && (
                  <div className="p-4 rounded-xl bg-stone-50 dark:bg-[#14171F] border border-stone-200 dark:border-stone-800 text-xs space-y-1">
                    {productDetail.product.ingredientsAr && (
                      <div>
                        <strong>{t('المكونات:', 'Ingredients:')}</strong>{' '}
                        {isAr ? productDetail.product.ingredientsAr : productDetail.product.ingredientsEn || productDetail.product.ingredientsAr}
                      </div>
                    )}
                    {productDetail.product.allergens && (
                      <div className="text-amber-800">
                        <strong>{t('تنبيه الحساسية:', 'Allergens:')}</strong> {productDetail.product.allergens}
                      </div>
                    )}
                  </div>
                )}

                {Array.isArray(productDetail.product.optionsJson) && productDetail.product.optionsJson.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-sm font-bold">{t('الإضافات والاختيارات', 'Available Options')}</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {productDetail.product.optionsJson.map((opt) => {
                        const checked = productSelectedOptions.includes(opt.id);
                        return (
                          <label
                            key={opt.id}
                            className={`p-3 rounded-lg border text-xs flex items-center justify-between cursor-pointer ${
                              checked ? 'border-[#C59B27] bg-amber-50' : 'border-stone-200'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setProductSelectedOptions((prev) =>
                                    e.target.checked ? [...prev, opt.id] : prev.filter((id) => id !== opt.id),
                                  )
                                }
                              />
                              <span>{isAr ? opt.nameAr : opt.nameEn}</span>
                            </span>
                            <span className="font-mono">+{formatMoney(opt.priceDelta, productDetail.store.currencyCode)}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-stone-200">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setProductQty((q) => Math.max(1, q - 1))}
                      className="w-9 h-9 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="font-mono font-bold text-base w-6 text-center">{productQty}</span>
                    <button
                      type="button"
                      onClick={() => setProductQty((q) => Math.min(25, q + 1))}
                      className="w-9 h-9 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={!productDetail.product.isAvailable || productDetail.product.stockQty <= 0}
                    onClick={() => addToCart(productDetail.product, productDetail.store, productSelectedOptions, productQty)}
                    className="px-6 py-3 rounded-xl bg-[#0D0E11] text-[#D4AF37] font-bold text-sm hover:bg-[#1E2027] disabled:opacity-40 cursor-pointer"
                  >
                    {t('أضف إلى السلة', 'Add to Cart')} ·{' '}
                    {formatMoney(
                      (Number(productDetail.product.price) +
                        (productDetail.product.optionsJson ?? [])
                          .filter((o) => productSelectedOptions.includes(o.id))
                          .reduce((s, o) => s + Number(o.priceDelta || 0), 0)) *
                        productQty,
                      productDetail.store.currencyCode,
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* DEDICATED CART / CHECKOUT VIEWS (/cart, /checkout) */}
        {(view === 'cart' || view === 'checkout') && (
          <div className="max-w-4xl mx-auto space-y-6">
            <h1 className="text-2xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">
              {view === 'cart' ? t('سلة المشتريات', 'Shopping Cart') : t('إتمام الطلب والدفع', 'Checkout')}
            </h1>
            {cart.length === 0 ? (
              <div className="p-10 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 text-center space-y-4">
                <p className="text-stone-600">{t('السلة فارغة حالياً.', 'Your cart is empty.')}</p>
                <button
                  type="button"
                  onClick={() => navigate('/stores', 'stores')}
                  className="px-5 py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-xs font-bold cursor-pointer"
                >
                  {t('تصفح المتاجر', 'Browse Stores')}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 space-y-4">
                  <div className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-3">
                    <div className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                      {t('المتجر:', 'Store:')} <strong className="text-[#0D0E11] dark:text-[#FAF9F7]">{isAr ? cart[0].store.nameAr : cart[0].store.nameEn}</strong>
                    </div>
                    {cart.map((line, idx) => (
                      <div key={`${line.product.id}-${idx}`} className="p-3 rounded-lg border border-stone-200 dark:border-stone-700 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-bold">{isAr ? line.product.nameAr : line.product.nameEn}</div>
                          <div className="text-xs text-stone-500 dark:text-stone-400 font-mono">{formatMoney(line.product.price, line.store.currencyCode)}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={() => updateCartQty(idx, -1)} className="w-7 h-7 rounded border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] flex items-center justify-center cursor-pointer">
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="font-mono text-sm w-5 text-center">{line.quantity}</span>
                          <button type="button" onClick={() => updateCartQty(idx, 1)} className="w-7 h-7 rounded border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] flex items-center justify-center cursor-pointer">
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-4">
                    <h2 className="text-base font-bold">{t('عنوان التوصيل والإحداثيات', 'Delivery Address & Coordinates')}</h2>
                    {addresses.length > 0 && (
                      <select
                        value={selectedAddressId}
                        onChange={(e) => setSelectedAddressId(e.target.value ? Number(e.target.value) : '')}
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
                      >
                        {addresses.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.label} — {a.city} / {a.district}
                          </option>
                        ))}
                        <option value="">{t('تحديد موقع يدوي على الخريطة...', 'Set custom address on map...')}</option>
                      </select>
                    )}

                    {!selectedAddressId && (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            value={inlineAddress.city}
                            onChange={(e) => setInlineAddress({ ...inlineAddress, city: e.target.value })}
                            placeholder={t('المدينة', 'City')}
                            className="px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs"
                          />
                          <input
                            required
                            value={inlineAddress.district}
                            onChange={(e) => setInlineAddress({ ...inlineAddress, district: e.target.value })}
                            placeholder={t('الحي', 'District')}
                            className="px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs"
                          />
                          <input
                            required
                            value={inlineAddress.street}
                            onChange={(e) => setInlineAddress({ ...inlineAddress, street: e.target.value })}
                            placeholder={t('الشارع / معلم قريب', 'Street / Landmark')}
                            className="px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs"
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (!navigator.geolocation) {
                                setBannerError(t('المتصفح لا يدعم GPS التلقائي.', 'Geolocation not supported.'));
                                return;
                              }
                              navigator.geolocation.getCurrentPosition(
                                (pos) => {
                                  const acc = Math.round(pos.coords.accuracy || 0);
                                  setGpsAccuracyMeters(acc || null);
                                  setInlineAddress((prev) => ({
                                    ...prev,
                                    lat: Number(pos.coords.latitude.toFixed(6)),
                                    lng: Number(pos.coords.longitude.toFixed(6)),
                                  }));
                                  setBannerSuccess(
                                    acc
                                      ? t(`تم التقاط موقعك بدقة ±${acc} متر.`, `GPS captured (±${acc}m accuracy).`)
                                      : t('تم تحديد موقعك بدقة على الخريطة.', 'Location updated on map.'),
                                  );
                                },
                                () => {
                                  setBannerError(t('تعذر الوصول لصلاحية الموقع — يمكنك النقر على الخريطة لتثبيت الدبوس.', 'GPS permission denied — tap the map to place your pin.'));
                                },
                                { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 },
                              );
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#0D0E11] text-xs font-bold cursor-pointer"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            <span>{t('التقاط موقعي GPS بدقة عالية', 'Detect High-Accuracy GPS')}</span>
                          </button>
                          {gpsAccuracyMeters ? (
                            <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                              {t(`دقة GPS: ±${gpsAccuracyMeters}م`, `GPS Accuracy: ±${gpsAccuracyMeters}m`)}
                            </span>
                          ) : null}
                        </div>
                        <LiveMap
                          center={[inlineAddress.lat, inlineAddress.lng]}
                          markers={[
                            ...(cart[0]?.store?.lat
                              ? [{ id: 'store', lat: cart[0].store.lat, lng: cart[0].store.lng, label: isAr ? cart[0].store.nameAr : cart[0].store.nameEn, kind: 'branch' as const }]
                              : []),
                            { id: 'pick', lat: inlineAddress.lat, lng: inlineAddress.lng, label: t('موقع التسليم', 'Dropoff'), kind: 'customer' as const },
                          ]}
                          routePoints={
                            cart[0]?.store?.lat
                              ? [
                                  [cart[0].store.lat, cart[0].store.lng],
                                  [inlineAddress.lat, inlineAddress.lng],
                                ]
                              : undefined
                          }
                          lang={lang}
                          heightClass="h-52"
                          interactivePick
                          onPickLocation={(lat, lng) => setInlineAddress((prev) => ({ ...prev, lat, lng }))}
                        />
                      </div>
                    )}
                  </div>
                </div>

                <form onSubmit={handlePlaceOrder} className="lg:col-span-5 p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-4 h-fit">
                  <h2 className="text-base font-bold">{t('ملخص الطلب والدفع', 'Payment & Summary')}</h2>
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold">{t('طريقة الدفع', 'Payment Method')}</label>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('COD')}
                        className={`p-3 rounded-lg border font-bold cursor-pointer ${
                          paymentMethod === 'COD' ? 'border-[#0D0E11] bg-[#0D0E11] text-[#D4AF37]' : 'border-stone-200'
                        }`}
                      >
                        {t('الدفع عند الاستلام', 'Cash on Delivery')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('WALLET')}
                        className={`p-3 rounded-lg border font-bold cursor-pointer ${
                          paymentMethod === 'WALLET' ? 'border-[#0D0E11] bg-[#0D0E11] text-[#D4AF37]' : 'border-stone-200'
                        }`}
                      >
                        {t('محفظة وِصَال', 'WESAL Wallet')} {wallet ? `(${formatMoney(wallet.balance)})` : ''}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-semibold">{t('كود الخصم', 'Coupon Code')}</label>
                    <input
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value)}
                      placeholder="CODE"
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs font-mono uppercase"
                    />
                  </div>

                  <textarea
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    placeholder={t('ملاحظات للمندوب أو المتجر...', 'Order notes...')}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs"
                  />

                  {quoteData && (
                    <div className="p-4 rounded-xl bg-stone-50 dark:bg-[#14171F] border border-stone-200 dark:border-stone-800 space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span>{t('المجموع الفرعي', 'Subtotal')}</span>
                        <span className="font-mono">{formatMoney(quoteData.pricing.subtotal, quoteData.currencyCode)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>{t('رسوم التوصيل', 'Delivery Fee')} ({quoteData.distanceKm} km)</span>
                        <span className="font-mono">{formatMoney(quoteData.pricing.deliveryFee, quoteData.currencyCode)}</span>
                      </div>
                      {quoteData.pricing.discountAmount > 0 && (
                        <div className="flex justify-between text-emerald-700">
                          <span>{t('الخصم', 'Discount')}</span>
                          <span className="font-mono">-{formatMoney(quoteData.pricing.discountAmount, quoteData.currencyCode)}</span>
                        </div>
                      )}
                      <div className="flex justify-between font-bold text-sm pt-2 border-t border-stone-200">
                        <span>{t('الإجمالي', 'Total')}</span>
                        <span className="font-mono">{formatMoney(quoteData.pricing.totalAmount, quoteData.currencyCode)}</span>
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={checkoutBusy}
                    className="w-full py-3 rounded-xl bg-[#0D0E11] text-[#D4AF37] font-bold text-sm hover:bg-[#1E2027] disabled:opacity-50 cursor-pointer"
                  >
                    {checkoutBusy ? t('جاري إرسال الطلب...', 'Submitting...') : user ? t('تأكيد وإرسال الطلب', 'Place Order') : t('سجل الدخول للمتابعة', 'Sign In to Order')}
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

        {/* ORDERS LIST (/orders) */}
        {view === 'orders' && (
          <div className="space-y-6">
            <h1 className="text-2xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{t('سجل الطلبات والمتابعة', 'Order History & Live Tracking')}</h1>
            {!user ? (
              <div className="p-8 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 text-center space-y-4">
                <p className="text-stone-600">{t('يرجى تسجيل الدخول لمتابعة طلباتك وإعادة الطلب.', 'Please sign in to view and track your orders.')}</p>
                <button
                  type="button"
                  onClick={() => navigate('/login', 'login')}
                  className="px-6 py-2.5 rounded-lg bg-[#0D0E11] text-white text-sm font-semibold cursor-pointer"
                >
                  {t('تسجيل الدخول', 'Sign In')}
                </button>
              </div>
            ) : orders.length === 0 ? (
              <div className="p-8 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 text-center">
                <p className="text-stone-600">{t('لا توجد طلبات حتى الآن.', 'No orders placed yet.')}</p>
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((ord) => (
                  <div key={ord.id} className="p-5 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
                        <span className="font-mono tabular-nums font-semibold text-[#0D0E11]">{ord.orderNumber}</span>
                        <span aria-hidden="true">·</span>
                        <span>{ORDER_STATUS_LABELS[ord.status as OrderStatus]?.[lang] ?? ord.status}</span>
                        <span aria-hidden="true">·</span>
                        <span>{new Date(ord.createdAt).toLocaleString(isAr ? 'ar-YE' : 'en-US')}</span>
                      </div>
                      <h3 className="text-base font-bold text-[#0D0E11] dark:text-[#FAF9F7]">
                        {ord.store ? (isAr ? ord.store.nameAr : ord.store.nameEn) : t('متجر وِصَال', 'WESAL Store')}
                      </h3>
                      <p className="text-xs text-stone-600 dark:text-stone-300">{ord.deliveryAddressText}</p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono tabular-nums font-bold text-sm">{formatMoney(ord.totalAmount, ord.currencyCode)}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedOrderId(ord.id);
                          navigate(`/track/${ord.id}`, 'order-detail');
                        }}
                        className="px-4 py-2 rounded-lg bg-[#0D0E11] text-white text-xs font-semibold cursor-pointer"
                      >
                        {t('تتبع الطلب', 'Track Order')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReorder(ord.id)}
                        className="px-4 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs font-semibold hover:bg-stone-50 cursor-pointer"
                      >
                        {t('إعادة الطلب', 'Reorder')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ORDER DETAIL & TRACKING (/track/:id) */}
        {view === 'order-detail' && orderDetail && (
          <div className="space-y-6">
            <button
              type="button"
              onClick={() => navigate('/orders', 'orders')}
              className="inline-flex items-center gap-2 text-sm font-medium text-stone-600 hover:text-[#0D0E11] cursor-pointer"
            >
              {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
              <span>{t('العودة إلى طلباتي', 'Back to My Orders')}</span>
            </button>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 space-y-6">
                <div className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs text-stone-500 font-mono tabular-nums">{orderDetail.order.orderNumber}</p>
                      <h1 className="text-xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">
                        {ORDER_STATUS_LABELS[orderDetail.order.status as OrderStatus]?.[lang] ?? orderDetail.order.status}
                      </h1>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSupportForm({
                            subject: `${t('استفسار حول الطلب', 'Support for Order')} ${orderDetail.order.orderNumber}`,
                            message: '',
                            orderId: String(orderDetail.order.id),
                          });
                          navigate('/support', 'support');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs font-semibold hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer"
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-[#C59B27]" />
                        <span>{t('فتح تذكرة دعم لهذا الطلب', 'Support Ticket')}</span>
                      </button>
                      {orderDetail.order.status === 'PENDING' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiRequest(`/api/customer/orders/${orderDetail.order.id}/cancel`, { method: 'POST' });
                              setBannerSuccess(t('تم إلغاء الطلب بنجاح', 'Order cancelled successfully'));
                              await loadOrderDetail(orderDetail.order.id);
                            } catch (err) {
                              setBannerError((err as Error).message);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 text-xs font-semibold cursor-pointer"
                        >
                          {t('إلغاء الطلب', 'Cancel Order')}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Delivery OTP Handover Code */}
                  {orderDetail.order.deliveryOtpCode && orderDetail.order.status !== 'DELIVERED' && orderDetail.order.status !== 'CANCELLED' && (
                    <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700/60 flex items-center justify-between">
                      <div>
                        <div className="text-xs font-bold text-amber-950 dark:text-amber-200">{t('رمز تأكيد التسليم للمندوب', 'Delivery Verification OTP')}</div>
                        <div className="text-[11px] text-amber-800 dark:text-amber-300">{t('أعطِ هذا الرمز للمندوب عند استلام الطلب فقط.', 'Share this code with your courier only upon handover.')}</div>
                      </div>
                      <span className="font-mono text-2xl font-bold tracking-widest text-[#0D0E11] dark:text-[#FAF9F7]">
                        {orderDetail.order.deliveryOtpCode}
                      </span>
                    </div>
                  )}

                  {/* Keeta On-Time Guarantee & Compensation Claim */}
                  {orderDetail.order.onTimeGuarantee && (
                    <div className="p-4 rounded-xl bg-stone-50 dark:bg-[#14171F] border border-[#D4AF37]/40 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-bold text-[#0D0E11] dark:text-[#FAF9F7]">
                          ⏱ {t('ضمان الموعد — كيتا', 'Keeta On-Time Guarantee')} ({orderDetail.order.onTimeGuarantee.promisedMinutes} {t('د', 'min')})
                        </div>
                        <div className="text-[11px] text-stone-600 dark:text-stone-400">
                          {orderDetail.order.onTimeGuarantee.claimed
                            ? t('تمت إضافة تعويض التأخير لمحفظتك بنجاح ✓', 'Guarantee compensation credited to your wallet ✓')
                            : orderDetail.order.onTimeGuarantee.isLate
                              ? t(
                                  `متأخر ${orderDetail.order.onTimeGuarantee.lateMinutes} دقيقة عن الوقت الموعود`,
                                  `${orderDetail.order.onTimeGuarantee.lateMinutes} min past promised delivery window`,
                                )
                              : t(
                                  `متبقي ${orderDetail.order.onTimeGuarantee.remainingMinutes} دقيقة على الموعد الموعود`,
                                  `${orderDetail.order.onTimeGuarantee.remainingMinutes} min remaining on guarantee`,
                                )}
                        </div>
                      </div>
                      {orderDetail.order.onTimeGuarantee.claimStatus === 'PENDING' ? (
                        <span className="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold">
                          {t('طلب التعويض بانتظار اعتماد الإدارة', 'Claim pending admin review')}
                        </span>
                      ) : orderDetail.order.onTimeGuarantee.claimStatus === 'APPROVED' || orderDetail.order.onTimeGuarantee.claimed ? (
                        <span className="px-3 py-1.5 rounded-lg bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs font-bold">
                          {t('تم اعتماد وصرف التعويض في المحفظة ✓', 'Compensation approved & credited ✓')}
                        </span>
                      ) : orderDetail.order.onTimeGuarantee.claimStatus === 'REJECTED' ? (
                        <span className="px-3 py-1.5 rounded-lg bg-red-100 text-red-900 border border-red-300 text-xs font-bold">
                          {t('تم رفض طلب التعويض', 'Claim rejected')}
                          {orderDetail.order.onTimeGuarantee.adminNote ? ` — ${orderDetail.order.onTimeGuarantee.adminNote}` : ''}
                        </span>
                      ) : orderDetail.order.onTimeGuarantee.guaranteeEligible ? (
                        <button
                          type="button"
                          disabled={claimingGuarantee}
                          onClick={async () => {
                            setClaimingGuarantee(true);
                            try {
                              await apiRequest(`/api/customer/orders/${orderDetail.order.id}/guarantee-claim`, { method: 'POST' });
                              await loadSession();
                              await loadOrderDetail(orderDetail.order.id);
                              setBannerSuccess(
                                t(
                                  'تم رفع طلب التعويض إلى الإدارة للمراجعة والاعتماد. سيُودَع المبلغ في محفظتك فور موافقة المسؤول.',
                                  'Compensation claim submitted for admin review and approval.',
                                ),
                              );
                            } catch (err) {
                              setBannerError((err as Error).message);
                            } finally {
                              setClaimingGuarantee(false);
                            }
                          }}
                          className="px-3.5 py-2 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          {claimingGuarantee
                            ? t('جاري رفع الطلب...', 'Submitting...')
                            : t(
                                `رفع طلب تعويض للإدارة (+${formatMoney(orderDetail.order.onTimeGuarantee.compensationAmount, orderDetail.order.currencyCode)})`,
                                `Request Claim (+${formatMoney(orderDetail.order.onTimeGuarantee.compensationAmount, orderDetail.order.currencyCode)})`,
                              )}
                        </button>
                      ) : null}
                    </div>
                  )}

                  {/* Real Lifecycle Stepper */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                    {ORDER_LIFECYCLE_STEPS.map((step) => {
                      const currentIdx = ORDER_LIFECYCLE_STEPS.indexOf(orderDetail.order.status as OrderStatus);
                      const stepIdx = ORDER_LIFECYCLE_STEPS.indexOf(step);
                      const done = currentIdx >= stepIdx && currentIdx !== -1;
                      return (
                        <div
                          key={step}
                          className={`p-2.5 rounded-lg border text-xs ${
                            done
                              ? 'bg-[#0D0E11] text-[#D4AF37] border-[#D4AF37]/40'
                              : 'bg-stone-50 dark:bg-[#14171F] text-stone-500 dark:text-stone-400 border-stone-200 dark:border-stone-700'
                          }`}
                        >
                          {ORDER_STATUS_LABELS[step][lang]}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Live Map with Real Driver GPS Only */}
                <div className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-bold">{t('خريطة التوصيل المباشرة', 'Live Delivery Map')}</h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-stone-600 dark:text-stone-300">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await apiRequest<{
                              orderId: number;
                              orderNumber: string;
                              participants: Array<{ userId: number; name: string; roleCode: string; online: boolean }>;
                            }>(`/api/orders/${orderDetail.order.id}/call-participants`);
                            const target = res.participants.find((p) => p.roleCode === 'MERCHANT') || res.participants[0];
                            if (!target) {
                              setBannerError(t('لا يوجد حساب متجر متاح للاتصال الداخلي حالياً', 'No store account available for in-app calling'));
                              return;
                            }
                            setOutgoingCall({
                              orderId: res.orderId,
                              orderNumber: res.orderNumber,
                              targetUserId: target.userId,
                              targetName: target.name,
                              targetRole: target.roleCode,
                              mode: 'audio',
                            });
                          } catch (err) {
                            setBannerError((err as Error).message);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#D4AF37]/60 bg-[#F4E7B2]/45 dark:bg-[#D4AF37]/15 text-[#101216] dark:text-[#E5C358] font-semibold cursor-pointer"
                      >
                        <Phone className="w-3 h-3" />
                        <span>{t('اتصال داخلي بالمتجر', 'Call Store (In-App)')}</span>
                      </button>
                      {orderDetail.driver ? (
                        <>
                          <span>
                            {orderDetail.driver.fullName} · {orderDetail.driver.plateNumber}
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const res = await apiRequest<{
                                  orderId: number;
                                  orderNumber: string;
                                  participants: Array<{ userId: number; name: string; roleCode: string; online: boolean }>;
                                }>(`/api/orders/${orderDetail.order.id}/call-participants`);
                                const target = res.participants.find((p) => p.roleCode === 'DRIVER') || res.participants[0];
                                if (!target) {
                                  setBannerError(t('المندوب غير متاح للاتصال الداخلي حالياً', 'Courier is unavailable for in-app calling'));
                                  return;
                                }
                                setOutgoingCall({
                                  orderId: res.orderId,
                                  orderNumber: res.orderNumber,
                                  targetUserId: target.userId,
                                  targetName: target.name,
                                  targetRole: target.roleCode,
                                  mode: 'audio',
                                });
                              } catch (err) {
                                setBannerError((err as Error).message);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-semibold cursor-pointer"
                          >
                            <Phone className="w-3 h-3" />
                            <span>{t('اتصال صوتي بالمندوب', 'Voice Courier')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const res = await apiRequest<{
                                  orderId: number;
                                  orderNumber: string;
                                  participants: Array<{ userId: number; name: string; roleCode: string; online: boolean }>;
                                }>(`/api/orders/${orderDetail.order.id}/call-participants`);
                                const target = res.participants.find((p) => p.roleCode === 'DRIVER') || res.participants[0];
                                if (!target) {
                                  setBannerError(t('المندوب غير متاح للمكالمة المرئية حالياً', 'Courier is unavailable for video calling'));
                                  return;
                                }
                                setOutgoingCall({
                                  orderId: res.orderId,
                                  orderNumber: res.orderNumber,
                                  targetUserId: target.userId,
                                  targetName: target.name,
                                  targetRole: target.roleCode,
                                  mode: 'video',
                                });
                              } catch (err) {
                                setBannerError((err as Error).message);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#D4AF37] text-[#9A7410] dark:text-[#E5C358] font-semibold cursor-pointer"
                          >
                            <Video className="w-3 h-3" />
                            <span>{t('فيديو', 'Video')}</span>
                          </button>
                        </>
                      ) : (
                        <span className="text-xs text-stone-500 dark:text-stone-400">{t('بانتظار تعيين مندوب', 'Awaiting driver assignment')}</span>
                      )}
                    </div>
                  </div>

                  <LiveMap
                    center={[orderDetail.order.deliveryLat, orderDetail.order.deliveryLng]}
                    markers={mapMarkers}
                    routePoints={
                      orderDetail.driver?.currentLat !== null && orderDetail.driver?.currentLat !== undefined
                        ? [
                            ...(orderDetail.store?.lat ? [[orderDetail.store.lat, orderDetail.store.lng] as [number, number]] : []),
                            [orderDetail.driver.currentLat, orderDetail.driver.currentLng!],
                            [orderDetail.order.deliveryLat, orderDetail.order.deliveryLng],
                          ]
                        : orderDetail.store?.lat
                          ? [
                              [orderDetail.store.lat, orderDetail.store.lng],
                              [orderDetail.order.deliveryLat, orderDetail.order.deliveryLng],
                            ]
                          : undefined
                    }
                    lang={lang}
                    heightClass="h-72"
                  />

                  {orderDetail.driver && orderDetail.driver.currentLat === null && (
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      {t(
                        'لم يرسل تطبيق المندوب (WESAL Driver) إحداثيات GPS الفعلية حتى الآن. ستظهر فور بدء المندوب بالمشاركة.',
                        'No real GPS coordinates received from WESAL Driver yet.',
                      )}
                    </p>
                  )}

                  {orderDetail.order.proofOfDeliveryUrl && (
                    <div className="p-3 rounded-lg bg-stone-50 dark:bg-[#14171F] border border-stone-200 dark:border-stone-800 space-y-2">
                      <div className="text-xs font-bold">{t('إثبات التسليم الموثق', 'Verified Proof of Delivery')}</div>
                      <img src={orderDetail.order.proofOfDeliveryUrl} alt="Proof" className="max-h-48 rounded-lg object-cover" />
                      {orderDetail.order.proofNote && <p className="text-xs text-stone-600 dark:text-stone-300">{orderDetail.order.proofNote}</p>}
                    </div>
                  )}
                </div>

                {/* Real-time Order Chat */}
                <div className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-4">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-[#C59B27]" />
                    <h2 className="text-base font-bold">{t('المحادثة المباشرة للطلب', 'Order Chat')}</h2>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { ar: 'وين وصلت يا كابتن؟', en: 'Where are you now?' },
                      { ar: 'أنا عند الباب', en: 'I am at the door' },
                      { ar: 'الرجاء الاتصال عند الوصول', en: 'Please call upon arrival' },
                    ].map((qr) => (
                      <button
                        key={qr.en}
                        type="button"
                        onClick={async () => {
                          try {
                            await apiRequest(`/api/orders/${orderDetail.order.id}/messages`, {
                              method: 'POST',
                              body: { message: isAr ? qr.ar : qr.en },
                            });
                            await loadOrderDetail(orderDetail.order.id);
                          } catch (err) {
                            setBannerError((err as Error).message);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-[#14171F] border border-stone-200 dark:border-stone-700 text-[11px] font-semibold text-stone-700 dark:text-stone-200 hover:border-[#D4AF37] cursor-pointer"
                      >
                        {isAr ? qr.ar : qr.en}
                      </button>
                    ))}
                  </div>
                  <div className="max-h-56 overflow-y-auto space-y-2 bg-stone-50 dark:bg-[#14171F] p-3 rounded-lg border border-stone-200 dark:border-stone-800">
                    {orderMessages.length === 0 ? (
                      <p className="text-xs text-stone-500 dark:text-stone-400 text-center py-4">{t('لا توجد رسائل بعد.', 'No messages yet.')}</p>
                    ) : (
                      orderMessages.map((m) => (
                        <div key={m.id} className="p-2.5 rounded-lg bg-white dark:bg-[#1D202A] border border-stone-200 dark:border-stone-700 text-xs space-y-0.5">
                          <div className="font-bold text-[#0D0E11] dark:text-[#D4AF37]">{m.senderName} ({m.senderRole})</div>
                          <div className="text-stone-700 dark:text-stone-200">{m.message}</div>
                        </div>
                      ))
                    )}
                  </div>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!chatInput.trim()) return;
                      try {
                        await apiRequest(`/api/orders/${orderDetail.order.id}/messages`, {
                          method: 'POST',
                          body: { message: chatInput.trim() },
                        });
                        setChatInput('');
                        await loadOrderDetail(orderDetail.order.id);
                      } catch (err) {
                        setBannerError((err as Error).message);
                      }
                    }}
                    className="flex gap-2"
                  >
                    <input
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder={t('أرسل رسالة للتاجر أو المندوب...', 'Message merchant or driver...')}
                      className="flex-1 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs"
                    />
                    <button type="submit" className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#0D0E11] text-xs font-bold cursor-pointer">
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </div>

                {/* Review Form on Delivered */}
                {orderDetail.order.status === 'DELIVERED' && !orderDetail.review && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await apiRequest(`/api/customer/orders/${orderDetail.order.id}/review`, {
                          method: 'POST',
                          body: reviewForm,
                        });
                        setBannerSuccess(t('شكراً لك، تم حفظ تقييمك بنجاح.', 'Thank you, review submitted.'));
                        await loadOrderDetail(orderDetail.order.id);
                      } catch (err) {
                        setBannerError((err as Error).message);
                      }
                    }}
                    className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-4"
                  >
                    <h3 className="text-base font-bold">{t('تقييم المتجر والمندوب', 'Rate Store & Driver')}</h3>
                    <div className="grid grid-cols-2 gap-4">
                      <label className="text-xs space-y-1">
                        <span>{t('تقييم المتجر (1-5)', 'Store Rating (1-5)')}</span>
                        <input
                          type="number"
                          min={1}
                          max={5}
                          value={reviewForm.merchantRating}
                          onChange={(e) => setReviewForm({ ...reviewForm, merchantRating: Number(e.target.value) })}
                          className="w-full px-3 py-2 border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] rounded-lg"
                        />
                      </label>
                      <label className="text-xs space-y-1">
                        <span>{t('تقييم المندوب (1-5)', 'Driver Rating (1-5)')}</span>
                        <input
                          type="number"
                          min={1}
                          max={5}
                          value={reviewForm.courierRating}
                          onChange={(e) => setReviewForm({ ...reviewForm, courierRating: Number(e.target.value) })}
                          className="w-full px-3 py-2 border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] rounded-lg"
                        />
                      </label>
                    </div>
                    <textarea
                      value={reviewForm.comment}
                      onChange={(e) => setReviewForm({ ...reviewForm, comment: e.target.value })}
                      placeholder={t('اكتب ملاحظتك...', 'Write your review...')}
                      className="w-full px-3 py-2 border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] rounded-lg text-sm"
                    />
                    <button type="submit" className="px-4 py-2 rounded-lg bg-[#0D0E11] text-white text-xs font-semibold cursor-pointer">
                      {t('إرسال التقييم', 'Submit Review')}
                    </button>
                  </form>
                )}
              </div>

              <div className="lg:col-span-5 space-y-6">
                <div className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-4">
                  <h2 className="text-base font-bold">{t('تفاصيل الفاتورة', 'Order Receipt')}</h2>
                  <div className="space-y-2 divide-y divide-stone-100 dark:divide-stone-800">
                    {orderDetail.items.map((item) => (
                      <div key={item.id} className="pt-2 flex justify-between text-sm">
                        <span>{item.quantity} × {isAr ? item.productNameAr : item.productNameEn}</span>
                        <span className="font-mono tabular-nums">{formatMoney(item.lineTotal, orderDetail.order.currencyCode)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="pt-3 border-t border-stone-200 dark:border-stone-800 space-y-1 text-sm">
                    <div className="flex justify-between text-stone-600 dark:text-stone-300">
                      <span>{t('المجموع الفرعي', 'Subtotal')}</span>
                      <span className="font-mono">{formatMoney(orderDetail.order.subtotal, orderDetail.order.currencyCode)}</span>
                    </div>
                    <div className="flex justify-between text-stone-600 dark:text-stone-300">
                      <span>{t('رسوم التوصيل', 'Delivery Fee')}</span>
                      <span className="font-mono">{formatMoney(orderDetail.order.deliveryFee, orderDetail.order.currencyCode)}</span>
                    </div>
                    {Number(orderDetail.order.discountAmount) > 0 && (
                      <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                        <span>{t('الخصم', 'Discount')}</span>
                        <span className="font-mono">-{formatMoney(orderDetail.order.discountAmount, orderDetail.order.currencyCode)}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-base pt-2 border-t border-stone-200 dark:border-stone-800">
                      <span>{t('الإجمالي', 'Total')} ({orderDetail.order.paymentMethod})</span>
                      <span className="font-mono">{formatMoney(orderDetail.order.totalAmount, orderDetail.order.currencyCode)}</span>
                    </div>
                  </div>
                </div>

                <div className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-3">
                  <h2 className="text-base font-bold">{t('سجل الحالات الفعلي', 'Status Audit Timeline')}</h2>
                  <div className="space-y-3">
                    {orderDetail.history.map((h) => (
                      <div key={h.id} className="text-xs border-b border-stone-100 dark:border-stone-800 pb-2">
                        <div className="font-semibold text-[#0D0E11] dark:text-[#FAF9F7]">
                          {ORDER_STATUS_LABELS[h.toStatus as OrderStatus]?.[lang] ?? h.toStatus} · {h.changedByRole}
                        </div>
                        <div className="text-stone-600 dark:text-stone-300">{h.note}</div>
                        <div className="text-stone-400 font-mono tabular-nums">{new Date(h.createdAt).toLocaleString(isAr ? 'ar-YE' : 'en-US')}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* FAVORITES (/favorites) */}
        {view === 'favorites' && (
          <div className="space-y-6">
            <h1 className="text-2xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{t('المتاجر المفضلة', 'Saved Favorite Stores')}</h1>
            {!user ? (
              <div className="p-8 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 text-center space-y-3">
                <p className="text-sm text-stone-600 dark:text-stone-300">{t('سجل الدخول لعرض وحفظ متاجرك المفضلة.', 'Sign in to view and manage favorites.')}</p>
                <button type="button" onClick={() => navigate('/login', 'login')} className="px-5 py-2.5 rounded-lg bg-[#0D0E11] text-white text-xs font-bold cursor-pointer">
                  {t('تسجيل الدخول', 'Sign In')}
                </button>
              </div>
            ) : favorites.length === 0 ? (
              <div className="p-8 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 text-center text-sm text-stone-500">
                {t('لم تقم بإضافة أي متجر للمفضلة بعد.', 'No favorite stores saved yet.')}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {favorites.map((s) => (
                  <StoreCard key={s.id} store={s} />
                ))}
              </div>
            )}
          </div>
        )}

        {/* DEDICATED CUSTOMER AUTH ROUTES (/login, /register, /forgot-password) */}
        {(view === 'login' || view === 'register') && (
          <div dir={isAr ? 'rtl' : 'ltr'} className="max-w-md w-full mx-auto bg-white dark:bg-[#1C2128] p-6 sm:p-8 rounded-2xl border border-[#E5E7EB] dark:border-[#2A313C] shadow-lg space-y-5">
            <div className="space-y-1">
              <div className="text-[10px] font-bold tracking-widest uppercase text-[#B8860B] dark:text-[#D4AF37]">WESAL</div>
              <h1 className="text-xl sm:text-2xl font-bold text-[#101216] dark:text-[#F8FAFC]">
                {view === 'login' ? t('تسجيل دخول العميل — وِصَال WESAL', 'Customer Sign In — WESAL') : t('إنشاء حساب عميل جديد', 'Create Customer Account')}
              </h1>
            </div>
            {authError && <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 text-xs">{authError}</div>}
            <form
              onSubmit={(e) => {
                setAuthMode(view === 'register' ? 'register' : 'login');
                handleAuthSubmit(e);
              }}
              className="space-y-3"
            >
              {view === 'register' && (
                <>
                  <input
                    required
                    value={authForm.fullName}
                    onChange={(e) => setAuthForm({ ...authForm, fullName: e.target.value })}
                    placeholder={t('الاسم الكامل', 'Full Name')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
                  />
                  <input
                    value={authForm.phone}
                    onChange={(e) => setAuthForm({ ...authForm, phone: e.target.value })}
                    placeholder={t('رقم الهاتف (مثال: 9677...)', 'Phone Number')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
                  />
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">
                    {t(
                      'للتسجيل كتاجر شريك استخدم برنامج WESAL Desktop، وللعمل كمندوب استخدم تطبيق وِصَال للمندوبين على أندرويد وiOS.',
                      'Merchant partners onboard via WESAL Desktop; Delivery Drivers register directly inside the dedicated WESAL Driver mobile app.',
                    )}{' '}
                    <button type="button" onClick={() => navigate('/downloads', 'downloads')} className="underline font-semibold text-[#101216] dark:text-[#D4AF37] cursor-pointer">
                      {t('تنزيل التطبيقات', 'Downloads')}
                    </button>
                  </p>
                </>
              )}
              <input
                type={view === 'register' ? 'email' : 'text'}
                inputMode={view === 'register' ? 'email' : 'text'}
                required
                value={authForm.email}
                onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                placeholder={
                  view === 'register'
                    ? t('البريد الإلكتروني', 'Email Address')
                    : t('البريد الإلكتروني أو رقم الجوال', 'Email or Phone Number')
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
              />
              <input
                type="password"
                required
                minLength={view === 'register' ? 6 : undefined}
                value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                placeholder={t('كلمة المرور', 'Password')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm"
              />
              <button
                type="submit"
                disabled={authSubmitting}
                onClick={() => setAuthMode(view === 'register' ? 'register' : 'login')}
                className="w-full py-3 rounded-xl bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold text-sm hover:opacity-95 disabled:opacity-60 transition-opacity cursor-pointer"
              >
                {authSubmitting
                  ? t('جاري التحقق...', 'Verifying...')
                  : view === 'login'
                    ? t('تسجيل الدخول', 'Sign In')
                    : t('إنشاء الحساب', 'Create Account')}
              </button>
            </form>
            <button
              type="button"
              onClick={handleGoogleLogin}
              className="w-full py-2.5 rounded-xl border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-[#141519] dark:text-[#F8FAFC] text-sm font-semibold hover:bg-stone-50 dark:hover:bg-[#171B21] cursor-pointer"
            >
              {t('المتابعة بحساب Google', 'Continue with Google')}
            </button>
            <div className="flex justify-between text-xs text-stone-600 dark:text-stone-300 pt-2">
              <button type="button" onClick={() => navigate(view === 'login' ? '/register' : '/login', view === 'login' ? 'register' : 'login')} className="underline cursor-pointer">
                {view === 'login' ? t('إنشاء حساب جديد', 'Create Account') : t('لديك حساب؟ دخول', 'Sign In')}
              </button>
              <button type="button" onClick={() => navigate('/forgot-password', 'forgot-password')} className="underline cursor-pointer">
                {t('نسيت كلمة المرور؟', 'Forgot password?')}
              </button>
            </div>
          </div>
        )}

        {view === 'forgot-password' && (
          <div className="max-w-md mx-auto bg-white dark:bg-[#1D202A] p-8 rounded-2xl border border-stone-200 dark:border-stone-800 space-y-5">
            <h1 className="text-xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{t('استعادة كلمة المرور', 'Password Recovery')}</h1>
            {resetRequestedMsg && <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-stone-800">{resetRequestedMsg}</div>}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  setBannerError('');
                  const res = await apiRequest<{ messageAr: string; messageEn: string }>('/api/auth/forgot-password', {
                    method: 'POST',
                    body: { email: resetForm.email },
                  });
                  setResetRequestedMsg(isAr ? res.messageAr : res.messageEn);
                } catch (err) {
                  setBannerError((err as Error).message);
                }
              }}
              className="space-y-3"
            >
              <input
                type="email"
                required
                value={resetForm.email}
                onChange={(e) => setResetForm({ ...resetForm, email: e.target.value })}
                placeholder={t('البريد الإلكتروني المسجل', 'Registered Email')}
                className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
              />
              <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold text-sm cursor-pointer">
                {t('طلب رمز الاستعادة', 'Request Reset Token')}
              </button>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  setBannerError('');
                  await apiRequest('/api/auth/reset-password', { method: 'POST', body: resetForm });
                  setBannerSuccess(t('تم تحديث كلمة المرور، يمكنك تسجيل الدخول الآن.', 'Password updated. You can sign in now.'));
                  navigate('/login', 'login');
                } catch (err) {
                  setBannerError((err as Error).message);
                }
              }}
              className="space-y-3 pt-4 border-t border-stone-200 dark:border-stone-700"
            >
              <input
                required
                value={resetForm.token}
                onChange={(e) => setResetForm({ ...resetForm, token: e.target.value })}
                placeholder={t('رمز إعادة التعيين', 'Reset Token')}
                className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm font-mono"
              />
              <input
                type="password"
                required
                minLength={6}
                value={resetForm.newPassword}
                onChange={(e) => setResetForm({ ...resetForm, newPassword: e.target.value })}
                placeholder={t('كلمة المرور الجديدة', 'New Password')}
                className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
              />
              <button type="submit" className="w-full py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm font-bold cursor-pointer">
                {t('تأكيد تعيين كلمة المرور', 'Reset Password')}
              </button>
            </form>
          </div>
        )}

        {/* ACCOUNT VIEW (/account) */}
        {view === 'account' && user && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-6">
              <div className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {user.avatarUrl ? (
                      <img
                        src={user.avatarUrl}
                        alt={user.fullName}
                        className="w-12 h-12 rounded-full object-cover border border-[#D4AF37] shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-[#0D0E11] text-[#D4AF37] font-bold flex items-center justify-center shrink-0">
                        {user.fullName.trim().charAt(0).toUpperCase() || 'W'}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h1 className="text-xl font-bold truncate">{user.fullName}</h1>
                      <p className="text-xs text-stone-500 truncate">{user.email} · {user.phone}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{t('خروج', 'Sign Out')}</span>
                  </button>
                </div>

                {/* Profile Update */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setBannerError('');
                    try {
                      await apiRequest('/api/auth/profile', { method: 'PATCH', body: profileForm });
                      await loadSession();
                      setBannerSuccess(t('تم تحديث الملف الشخصي', 'Profile updated'));
                    } catch (err) {
                      setBannerError((err as Error).message);
                    }
                  }}
                  className="space-y-2 pt-3 border-t border-stone-100"
                >
                  <input
                    required
                    value={profileForm.fullName}
                    onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
                    placeholder={t('الاسم الكامل', 'Full Name')}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs"
                  />
                  <input
                    value={profileForm.phone}
                    onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                    placeholder={t('رقم الهاتف', 'Phone')}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs"
                  />
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <input
                        value={profileForm.avatarUrl}
                        onChange={(e) => setProfileForm({ ...profileForm, avatarUrl: e.target.value })}
                        placeholder={t('رابط الصورة الشخصية أو ارفع صورة', 'Avatar URL or upload image')}
                        className="flex-1 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs"
                      />
                      <label className="px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-[#14171F] text-xs font-semibold cursor-pointer shrink-0">
                        {t('رفع صورة', 'Upload Photo')}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            try {
                              const dataBase64 = await new Promise<string>((resolve, reject) => {
                                const reader = new FileReader();
                                reader.onload = () => resolve(String(reader.result || ''));
                                reader.onerror = () => reject(new Error('Failed to read image'));
                                reader.readAsDataURL(file);
                              });
                              const up = await apiRequest<{ fileUrl: string }>('/api/uploads', {
                                method: 'POST',
                                body: { filename: file.name, dataBase64, entityType: 'AVATAR' },
                              });
                              setProfileForm((prev) => ({ ...prev, avatarUrl: up.fileUrl }));
                              setBannerSuccess(t('تم رفع الصورة — اضغط حفظ البيانات للاعتماد', 'Photo uploaded — click Save Profile to apply'));
                            } catch (err) {
                              setBannerError((err as Error).message);
                            }
                          }}
                        />
                      </label>
                    </div>
                  </div>
                  <button type="submit" className="w-full py-2 rounded-lg bg-[#0D0E11] text-white text-xs font-semibold cursor-pointer">
                    {t('حفظ البيانات', 'Save Profile')}
                  </button>
                </form>

                {/* Phone OTP Verification */}
                <div className="pt-3 border-t border-stone-100 space-y-2">
                  <div className="text-xs font-bold">{t('توثيق رقم الهاتف (OTP)', 'Phone OTP Verification')}</div>
                  <div className="flex gap-2">
                    <input
                      value={otpPhone}
                      onChange={(e) => setOtpPhone(e.target.value)}
                      placeholder="+9677..."
                      className="flex-1 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiRequest('/api/auth/otp/request', { method: 'POST', body: { phone: otpPhone } });
                          setOtpRequested(true);
                          setBannerSuccess(t('تم إرسال رمز التحقق', 'OTP sent'));
                        } catch (err) {
                          setBannerError((err as Error).message);
                        }
                      }}
                      className="px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs font-semibold cursor-pointer"
                    >
                      {t('إرسال الرمز', 'Send OTP')}
                    </button>
                  </div>
                  {otpRequested && (
                    <div className="flex gap-2">
                      <input
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value)}
                        placeholder={t('رمز التحقق', 'OTP Code')}
                        className="flex-1 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiRequest('/api/auth/otp/verify', { method: 'POST', body: { phone: otpPhone, code: otpCode } });
                            setBannerSuccess(t('تم توثيق الهاتف بنجاح', 'Phone verified'));
                          } catch (err) {
                            setBannerError((err as Error).message);
                          }
                        }}
                        className="px-3 py-2 rounded-lg bg-[#C59B27] text-[#0D0E11] text-xs font-bold cursor-pointer"
                      >
                        {t('تأكيد', 'Verify')}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Saved Addresses with LiveMap picker */}
              <div className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-4">
                <h2 className="text-base font-bold">{t('عناوين التوصيل المحفوظة', 'Saved Delivery Addresses')}</h2>
                <div className="space-y-2">
                  {addresses.map((addr) => (
                    <div key={addr.id} className="p-3 rounded-lg bg-stone-50 dark:bg-[#14171F] border border-stone-200 dark:border-stone-800 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-semibold">{addr.label}</div>
                        <div className="text-stone-500">{addr.city} - {addr.district} - {addr.street}</div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiRequest(`/api/customer/addresses/${addr.id}`, { method: 'DELETE' });
                            await loadSession();
                          } catch (err) {
                            setBannerError((err as Error).message);
                          }
                        }}
                        aria-label="Delete address"
                        className="text-red-600 p-1 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleSaveAddress} className="space-y-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                  <input
                    required
                    value={inlineAddress.label}
                    onChange={(e) => setInlineAddress({ ...inlineAddress, label: e.target.value })}
                    placeholder={t('تسمية العنوان (مثال: المنزل)', 'Address Label')}
                    className="w-full px-3 py-2 border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] rounded-lg text-xs"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      required
                      value={inlineAddress.city}
                      onChange={(e) => setInlineAddress({ ...inlineAddress, city: e.target.value })}
                      placeholder={t('المدينة', 'City')}
                      className="px-3 py-2 border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] rounded-lg text-xs"
                    />
                    <input
                      required
                      value={inlineAddress.district}
                      onChange={(e) => setInlineAddress({ ...inlineAddress, district: e.target.value })}
                      placeholder={t('الحي', 'District')}
                      className="px-3 py-2 border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] rounded-lg text-xs"
                    />
                    <input
                      required
                      value={inlineAddress.street}
                      onChange={(e) => setInlineAddress({ ...inlineAddress, street: e.target.value })}
                      placeholder={t('الشارع', 'Street')}
                      className="px-3 py-2 border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] rounded-lg text-xs"
                    />
                  </div>
                  <LiveMap
                    center={[inlineAddress.lat, inlineAddress.lng]}
                    markers={[{ id: 'addr', lat: inlineAddress.lat, lng: inlineAddress.lng, label: inlineAddress.label, kind: 'customer' }]}
                    lang={lang}
                    heightClass="h-44"
                    interactivePick
                    onPickLocation={(lat, lng) => setInlineAddress((prev) => ({ ...prev, lat, lng }))}
                  />
                  <button type="submit" className="w-full py-2 rounded-lg bg-[#0D0E11] text-white text-xs font-semibold cursor-pointer">
                    {t('حفظ العنوان الجديد', 'Save New Address')}
                  </button>
                </form>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-6">
              {/* Wallet & Loyalty Ledger */}
              <div className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-2">
                    <Wallet className="w-5 h-5 text-[#C59B27]" />
                    <div>
                      <h2 className="text-base font-bold">{t('المحفظة ونقاط الولاء', 'Wallet & Loyalty')}</h2>
                      <p className="text-xs text-stone-500">{t('الرصيد متاح للدفع عند إتمام الطلب', 'Balance usable at checkout')}</p>
                    </div>
                  </div>
                  <div className="flex gap-4 text-end">
                    <div>
                      <div className="text-[11px] text-stone-500 dark:text-stone-400">{t('الرصيد', 'Balance')}</div>
                      <div className="font-mono font-bold text-lg text-[#0D0E11] dark:text-[#FAF9F7]">{formatMoney(wallet?.balance ?? 0, wallet?.currencyCode)}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-stone-500 dark:text-stone-400">{t('النقاط', 'Points')}</div>
                      <div className="font-mono font-bold text-lg text-[#C59B27]">{loyaltyPoints}</div>
                    </div>
                  </div>
                </div>
                {walletTxs.length > 0 && (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pt-2 border-t border-stone-100 dark:border-stone-800">
                    {walletTxs.map((tx) => (
                      <div key={tx.id} className="flex justify-between text-xs py-1">
                        <span className="text-stone-700 dark:text-stone-300">{tx.note}</span>
                        <span className={`font-mono font-semibold ${tx.type === 'DEBIT' ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}`}>
                          {tx.type === 'DEBIT' ? '-' : '+'}{formatMoney(tx.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Notifications */}
              <div className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold">{t('الإشعارات', 'Notifications')}</h2>
                  {notifications.some((n) => !n.isRead) && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiRequest('/api/notifications/read-all', { method: 'POST' });
                          await loadSession();
                        } catch (err) {
                          setBannerError((err as Error).message);
                        }
                      }}
                      className="text-xs font-bold text-[#B8860B] dark:text-[#E6C65A] hover:underline cursor-pointer"
                    >
                      {t('تعليم الكل كمقروء', 'Mark all read')}
                    </button>
                  )}
                </div>
                {notifications.length === 0 ? (
                  <p className="text-xs text-stone-500">{t('لا توجد إشعارات جديدة.', 'No notifications yet.')}</p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {notifications.map((n) => (
                      <div key={n.id} className="p-3 rounded-lg border border-stone-200 dark:border-stone-700 text-xs flex justify-between items-start gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {n.severity && n.severity !== 'INFO' && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                                {n.severity}
                              </span>
                            )}
                            <span className="font-semibold">{isAr ? n.titleAr : n.titleEn}</span>
                          </div>
                          <div className="text-stone-600 dark:text-stone-300">{isAr ? n.bodyAr : n.bodyEn}</div>
                        </div>
                        {!n.isRead && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiRequest(`/api/notifications/${n.id}/read`, { method: 'POST' });
                                await loadSession();
                              } catch (err) {
                                setBannerError((err as Error).message);
                              }
                            }}
                            className="text-[11px] text-[#C59B27] font-bold shrink-0 cursor-pointer"
                          >
                            {t('مقروء', 'Read')}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Active Sessions */}
              <div className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-3">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#C59B27]" />
                  <h2 className="text-base font-bold">{t('الجلسات النشطة والأمان', 'Active Sessions & Security')}</h2>
                </div>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {userSessions.map((s) => (
                    <div key={s.id} className="p-2.5 rounded-lg border border-stone-200 dark:border-stone-700 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-semibold">
                          {s.portal} {s.tokenJti === currentJti ? `(${t('الحالية', 'Current')})` : ''}
                        </div>
                        <div className="text-stone-500 dark:text-stone-400 font-mono">{s.ipAddress} · {new Date(s.createdAt).toLocaleDateString()}</div>
                      </div>
                      {!s.revokedAt ? (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiRequest(`/api/auth/sessions/${s.id}/revoke`, { method: 'POST' });
                              await loadSession();
                            } catch (err) {
                              setBannerError((err as Error).message);
                            }
                          }}
                          className="px-2.5 py-1 rounded border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 text-[11px] font-semibold cursor-pointer"
                        >
                          {t('إنهاء', 'Revoke')}
                        </button>
                      ) : (
                        <span className="text-[11px] text-stone-400">{t('ملغاة', 'Revoked')}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Link to Support */}
              <div className="p-5 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 flex items-center justify-between">
                <div>
                  <div className="font-bold text-sm">{t('هل تحتاج مساعدة في طلبك؟', 'Need help with an order?')}</div>
                  <div className="text-xs text-stone-500 dark:text-stone-400">{t('افتح تذكرة دعم وتابع ردود الإدارة مباشرة.', 'Open a ticket and view admin responses.')}</div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/support', 'support')}
                  className="px-4 py-2 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-xs font-bold cursor-pointer"
                >
                  {t('تذاكر الدعم', 'Support Desk')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SUPPORT TICKETS (/support) */}
        {view === 'support' && (
          <div className="max-w-4xl mx-auto space-y-6">
            <h1 className="text-2xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{t('تذاكر الدعم وخدمة العملاء', 'Customer Support Tickets')}</h1>
            {!user ? (
              <div className="p-8 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 text-center space-y-3">
                <p className="text-sm text-stone-600 dark:text-stone-300">{t('سجل الدخول لإنشاء ومتابعة تذاكر الدعم، أو استخدم صفحة اتصل بنا.', 'Sign in to view ticket replies, or use the Contact page.')}</p>
                <div className="flex justify-center gap-3">
                  <button type="button" onClick={() => navigate('/login', 'login')} className="px-4 py-2 rounded-lg bg-[#0D0E11] text-white text-xs font-bold cursor-pointer">
                    {t('تسجيل الدخول', 'Sign In')}
                  </button>
                  <button type="button" onClick={() => navigate('/contact', 'contact')} className="px-4 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs font-semibold cursor-pointer">
                    {t('نموذج اتصل بنا', 'Contact Form')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      setBannerError('');
                      await apiRequest('/api/support/tickets', {
                        method: 'POST',
                        body: {
                          subject: supportForm.subject,
                          message: supportForm.message,
                          orderId: supportForm.orderId ? Number(supportForm.orderId) : undefined,
                        },
                      });
                      setSupportForm({ subject: '', message: '', orderId: '' });
                      await loadSession();
                      setBannerSuccess(t('تم إرسال التذكرة بنجاح', 'Ticket submitted'));
                    } catch (err) {
                      setBannerError((err as Error).message);
                    }
                  }}
                  className="lg:col-span-5 p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-3 h-fit"
                >
                  <h2 className="text-base font-bold">{t('فتح تذكرة جديدة', 'Open New Ticket')}</h2>
                  <select
                    value={supportForm.orderId}
                    onChange={(e) => setSupportForm({ ...supportForm, orderId: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs"
                  >
                    <option value="">{t('استفسار عام (بدون طلب)', 'General Inquiry')}</option>
                    {orders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.orderNumber}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    value={supportForm.subject}
                    onChange={(e) => setSupportForm({ ...supportForm, subject: e.target.value })}
                    placeholder={t('الموضوع', 'Subject')}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
                  />
                  <textarea
                    required
                    rows={4}
                    value={supportForm.message}
                    onChange={(e) => setSupportForm({ ...supportForm, message: e.target.value })}
                    placeholder={t('اشرح التفاصيل...', 'Describe the issue...')}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
                  />
                  <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-xs font-bold cursor-pointer">
                    {t('إرسال التذكرة', 'Submit Ticket')}
                  </button>
                </form>

                <div className="lg:col-span-7 space-y-3">
                  {tickets.length === 0 ? (
                    <div className="p-8 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 text-center text-sm text-stone-500">
                      {t('لا توجد تذاكر مسجلة.', 'No tickets submitted yet.')}
                    </div>
                  ) : (
                    tickets.map((tk) => (
                      <div key={tk.id} className="p-5 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-sm text-[#0D0E11] dark:text-[#FAF9F7]">{tk.subject}</span>
                          <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-[#14171F] dark:text-stone-300 font-mono">{tk.status}</span>
                        </div>
                        <p className="text-xs text-stone-600 dark:text-stone-300">{tk.message}</p>
                        {tk.adminReply && (
                          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-xs text-stone-800 dark:text-amber-100">
                            <strong>{t('رد الإدارة:', 'Admin Reply:')}</strong> {tk.adminReply}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* FAQ / CONTACT / POLICIES / DOWNLOADS */}
        {view === 'faq' && (
          <div className="max-w-3xl mx-auto space-y-4">
            <h1 className="text-2xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{t('الأسئلة الشائعة للعملاء', 'Customer FAQ')}</h1>
            {[
              { qAr: 'ما العملة وطرق الدفع المعتمدة؟', qEn: 'Which currency and payment methods are supported?', aAr: `العملة المعتمدة هي (${currencyLabel}) ويدعم المتجر الدفع عند الاستلام (COD) والمحفظة الإلكترونية الموثقة.`, aEn: `Default currency is ${currencyLabel} with Cash on Delivery (COD) and verified Wallet balance.` },
              { qAr: 'كيف أتحقق من وصول المندوب الحقيقي؟', qEn: 'How can I track real courier GPS?', aAr: 'تظهر خريطة التوصيل موقع المندوب فقط عند إرسال إحداثيات GPS الفعلية من تطبيق وِصَال للمندوبين (WESAL Driver).', aEn: 'Courier location appears on the tracking map solely when real GPS telemetry arrives from WESAL Driver.' },
              { qAr: 'ماذا أفعل برمز التأكيد OTP؟', qEn: 'How do I use the handover OTP?', aAr: 'يُظهر الخادم رمز تسليم من 4 أرقام في صفحة تتبع الطلب، يطلبه المندوب لإتمام التسليم وتوثيقه.', aEn: 'A 4-digit handover OTP appears on your live order page to verify delivery completion.' },
            ].map((item) => (
              <div key={item.qEn} className="p-5 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-1.5">
                <h2 className="font-bold text-sm text-[#0D0E11] dark:text-[#FAF9F7]">{isAr ? item.qAr : item.qEn}</h2>
                <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">{isAr ? item.aAr : item.aEn}</p>
              </div>
            ))}
          </div>
        )}

        {view === 'contact' && (
          <div className="max-w-xl mx-auto space-y-6">
            <div className="p-6 bg-amber-50 dark:bg-amber-950/35 rounded-2xl border border-amber-200 dark:border-amber-700/60 space-y-3 text-stone-800 dark:text-amber-100 shadow-sm">
              <h2 className="text-lg font-bold text-stone-900 dark:text-amber-200">{t('فريق الدعم والاتصال الرسمي', 'Official Support & Contact Team')}</h2>
              <p className="text-xs text-stone-700 dark:text-amber-200/90 leading-relaxed font-semibold">
                {t(
                  'أُنشئ ونُوّط بواسطة شركة معمري تيك البرمجيات للمهندس محمود المعمري.',
                  'Built & engineered by Maamari Tech Software Solutions for Eng. Mahmoud Al-Maamari.'
                )}
              </p>
              <div className="text-xs text-stone-600 dark:text-stone-300">
                {t('رقم الهاتف للاتصال والتواصل:', 'Direct Contact Phone:')}{' '}
                <strong dir="ltr" className="inline-block font-mono text-stone-900 dark:text-stone-100">+967 771 540 727</strong>
              </div>
              <div className="flex items-center gap-3 pt-2">
                <a
                  href="tel:+967771540727"
                  className="flex-1 py-3 px-4 bg-[#0D0E11] text-[#D4AF37] font-bold text-xs rounded-xl text-center hover:opacity-90 transition-all"
                >
                  {t('اتصال مباشر: ', 'Call Direct: ')}
                  <span dir="ltr" className="inline-block">+967 771 540 727</span>
                </a>
                <a
                  href="https://wa.me/967771540727"
                  target="_blank"
                  rel="noreferrer"
                  className="py-3 px-4 bg-emerald-600 text-white font-bold text-xs rounded-xl text-center hover:opacity-90 transition-all"
                >
                  {t('واتساب', 'WhatsApp')}
                </a>
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  setBannerError('');
                  await apiRequest('/api/public/contact', { method: 'POST', body: { ...contactForm, category: 'CONTACT' } });
                  setContactForm({ contactName: '', contactEmail: '', subject: '', message: '' });
                  setBannerSuccess(t('تم تسجيل رسالتك في نظام التذاكر المركزي بنجاح.', 'Your message has been logged in our ticket desk.'));
                } catch (err) {
                  setBannerError((err as Error).message);
                }
              }}
              className="p-6 bg-white dark:bg-[#1D202A] rounded-2xl border border-stone-200 dark:border-stone-800 space-y-4"
            >
              <h1 className="text-xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{t('اتصل بفريق وِصَال | Wesal', 'Contact Wesal Ecosystem')}</h1>
              <input
                required
                value={contactForm.contactName}
                onChange={(e) => setContactForm({ ...contactForm, contactName: e.target.value })}
                placeholder={t('الاسم الكامل', 'Full Name')}
                className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
              />
              <input
                type="email"
                required
                value={contactForm.contactEmail}
                onChange={(e) => setContactForm({ ...contactForm, contactEmail: e.target.value })}
                placeholder={t('البريد الإلكتروني', 'Email Address')}
                className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
              />
              <input
                required
                value={contactForm.subject}
                onChange={(e) => setContactForm({ ...contactForm, subject: e.target.value })}
                placeholder={t('الموضوع', 'Subject')}
                className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
              />
              <textarea
                required
                rows={4}
                value={contactForm.message}
                onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                placeholder={t('الرسالة...', 'Message...')}
                className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
              />
              <button type="submit" className="w-full py-3 rounded-xl bg-[#0D0E11] text-[#D4AF37] font-bold text-sm cursor-pointer">
                {t('إرسال الرسالة', 'Send Message')}
              </button>
            </form>
          </div>
        )}

        {(view === 'privacy' || view === 'terms' || view === 'refund-policy') && (
          <div className="max-w-3xl mx-auto p-8 bg-white dark:bg-[#1D202A] rounded-2xl border border-stone-200 dark:border-stone-800 space-y-4">
            <div className="flex items-center gap-2 text-[#C59B27]">
              <Shield className="w-5 h-5" />
              <span className="text-xs font-bold">{t('وثيقة تنظيمية', 'Policy Document')}</span>
            </div>
            <h1 className="text-2xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">
              {view === 'privacy' && t('سياسة الخصوصية وحماية البيانات', 'Privacy & Data Protection Policy')}
              {view === 'terms' && t('الشروط والأحكام', 'Terms & Conditions')}
              {view === 'refund-policy' && t('سياسة الإلغاء والاسترداد المالي', 'Cancellation & Refund Policy')}
            </h1>
            <p className="text-sm text-stone-700 leading-relaxed">
              {view === 'privacy' &&
                t('تلتزم منظومة وِصَال | WESAL بحماية بيانات الحسابات والمواقع والمستندات وعدم مشاركة بيانات GPS أو المحادثات مع أي طرف غير مخوّل في دورة الطلب.', 'WESAL safeguards account profiles, addresses, KYC documents, and strictly scopes GPS & order chat rooms to authorized order participants.')}
              {view === 'terms' &&
                t('تخضع جميع الطلبات لتوفر الأصناف لدى التاجر المعتمد وحساب الأسعار والخصومات مركزياً عبر الخادم، ويلتزم المندوب والعميل بإتمام التسليم الموثق.', 'All orders are subject to verified merchant availability and authoritative server pricing; deliveries follow verified OTP handover rules.')}
              {view === 'refund-policy' &&
                t('يمكن للعميل إلغاء الطلب قبل بدء التحضير (في حالة PENDING) وتُعاد أي مبالغ مدفوعة من المحفظة تلقائياً، كما تعالج الإدارة المراجعات والاستردادات الموثقة.', 'Customers may cancel orders while PENDING with automatic Wallet reimbursement; post-acceptance disputes are processed by Operations Admin with strict cap validation.')}
            </p>
          </div>
        )}

        {view === 'downloads' && (() => {
          const rawVersions = (siteConfig?.appVersions ?? {}) as Record<string, any>;
          const latestTag = String(rawVersions.latestTag || '').trim();
          const publishedRaw = String(rawVersions.updatedAt || rawVersions.publishedAt || '').trim();
          const publishedDate = publishedRaw ? new Date(publishedRaw) : null;
          const publishedFormatted =
            publishedDate && !Number.isNaN(publishedDate.getTime())
              ? publishedDate.toLocaleString(isAr ? 'ar-YE' : 'en-US', {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : '';
          const sha256SumsUrl = typeof rawVersions.sha256SumsUrl === 'string' && rawVersions.sha256SumsUrl.startsWith('https://')
            ? rawVersions.sha256SumsUrl
            : '';
          const releasesPageUrl = String(
            rawVersions.releasesPageUrl || 'https://github.com/m415331415331m/M/releases/latest',
          );
          return (
            <div className="max-w-6xl mx-auto space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{t('تطبيقات المنظومة وإصداراتها الرسمية', 'Official Ecosystem Applications & Direct Downloads')}</h1>
                  <p className="text-sm text-stone-600 dark:text-stone-300 mt-1">
                    {t(
                      'تطبيقات منفصلة ومخصصة للعميل والمندوب على Android و Apple iOS بالإضافة لبرنامج ويندوز الإداري — تتحدث الروابط أدناه تلقائياً إلى أحدث إصدار ناجح على GitHub.',
                      'Dedicated standalone Customer and Driver apps for Android & Apple iOS plus Windows Desktop Console — links below sync automatically to the newest successful GitHub release.',
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={downloadsRefreshing}
                    onClick={() => void refreshLatestReleases(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs font-bold text-[#0D0E11] dark:text-[#FAF9F7] hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-[#C59B27] ${downloadsRefreshing ? 'animate-spin' : ''}`} />
                    <span>{downloadsRefreshing ? t('جارٍ التحديث...', 'Refreshing...') : t('تحديث الآن', 'Refresh Latest')}</span>
                  </button>
                  <a
                    href={releasesPageUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs font-bold text-[#0D0E11] dark:text-[#FAF9F7] hover:bg-stone-50 dark:hover:bg-stone-800"
                  >
                    <Download className="w-3.5 h-3.5 text-[#C59B27]" />
                    <span>{t('صفحة الإصدارات على GitHub', 'GitHub Releases')}</span>
                  </a>
                </div>
              </div>

              {(latestTag || publishedFormatted || sha256SumsUrl) && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white dark:bg-[#1D202A] border border-stone-200 dark:border-stone-800 text-xs">
                  <div className="flex flex-wrap items-center gap-4">
                    {latestTag && (
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="text-stone-600 dark:text-stone-300">{t('أحدث إصدار منشور:', 'Latest published release:')}</span>
                        <span dir="ltr" className="font-mono font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{latestTag}</span>
                      </div>
                    )}
                    {publishedFormatted && (
                      <div className="flex items-center gap-1.5 text-stone-600 dark:text-stone-300">
                        <Clock className="w-3.5 h-3.5 text-[#C59B27] shrink-0" />
                        <span>{t('وقت النشر:', 'Published:')}</span>
                        <span className="font-semibold text-[#0D0E11] dark:text-[#FAF9F7]">{publishedFormatted}</span>
                      </div>
                    )}
                  </div>
                  {sha256SumsUrl && (
                    <a
                      href={sha256SumsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#8A6D1B] dark:text-[#D4AF37] hover:underline"
                    >
                      <Shield className="w-3.5 h-3.5" />
                      <span>{t('ملف التحقق SHA256SUMS.txt', 'Verify SHA256SUMS.txt')}</span>
                    </a>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[
                  {
                    key: 'customerAndroid',
                    fallbackKey: 'mobileAndroid',
                    defaultUrl: '/api/downloads/customer/android/latest',
                    ctaAr: 'تنزيل تطبيق العميل للأندرويد (APK)',
                    ctaEn: 'Download Customer Android (APK)',
                    fileName: 'WESAL-Customer.apk',
                    aabFileName: 'WESAL-Customer.aab',
                    badgeAr: 'تطبيق العميل · Android',
                    badgeEn: 'Customer App · Android',
                    isDesktop: false,
                    title: t('تطبيق وِصَال للعملاء (Android APK)', 'WESAL Customer App (Android APK)'),
                    desc: t(
                      'تطبيق مخصص للعملاء لتصفح المطاعم والسوبر ماركت والصيدليات، التتبع المباشر، المحفظة، والمفضلة مع دعم البصمة وحفظ الجلسة.',
                      'Dedicated Customer Android app for browsing stores, live order tracking, wallet, favorites, and biometric sign-in.',
                    ),
                    hint: t('تثبيت مباشر بصيغة APK على هواتف أندرويد.', 'Direct APK install on Android phones.'),
                    pkg: 'com.wesal.customer',
                  },
                  {
                    key: 'customerIos',
                    fallbackKey: 'mobileIos',
                    defaultUrl: '',
                    ctaAr: 'تنزيل تطبيق العميل للآيفون (iOS IPA)',
                    ctaEn: 'Download Customer Apple iOS (IPA)',
                    fileName: 'WESAL-Customer-iOS.ipa',
                    badgeAr: 'تطبيق العميل · Apple iOS',
                    badgeEn: 'Customer App · Apple iOS',
                    isDesktop: false,
                    title: t('تطبيق وِصَال للعملاء (Apple iPhone / iPad)', 'WESAL Customer App (Apple iOS)'),
                    desc: t(
                      'نسخة أبل iOS المستقلة للعملاء مع بصمة الوجه Face ID / Touch ID، حفظ تسجيل الدخول، وطلب سريع بالريال اليمني.',
                      'Standalone Apple iOS Customer app with Face ID / Touch ID lock, persistent login, and instant shopping.',
                    ),
                    hint: t('يُثبّت على آيفون عبر AltStore أو Sideloadly أو ملف تعريف المؤسسة MDM عند رفع ملف IPA.', 'Install on iPhone/iPad via AltStore, Sideloadly, or Apple MDM once the IPA is attached.'),
                    pkg: 'com.wesal.customer (iOS)',
                  },
                  {
                    key: 'driverAndroid',
                    fallbackKey: 'mobileAndroid',
                    defaultUrl: '/api/downloads/driver/android/latest',
                    ctaAr: 'تنزيل تطبيق المندوب للأندرويد (APK)',
                    ctaEn: 'Download Driver Android (APK)',
                    fileName: 'WESAL-Driver.apk',
                    aabFileName: 'WESAL-Driver.aab',
                    badgeAr: 'تطبيق المندوب · Android',
                    badgeEn: 'Driver App · Android',
                    isDesktop: false,
                    title: t('تطبيق وِصَال للمندوبين (Android APK)', 'WESAL Driver App (Android APK)'),
                    desc: t(
                      'تطبيق ميداني مستقل للمندوبين مع رادار الطلبات، تتبع GPS بالخلفية، رفع وثائق التوثيق، تسليم OTP وتحصيل الأرباح.',
                      'Standalone Driver Android app with dispatch radar, background GPS tracking, KYC onboarding, OTP handover & wallet.',
                    ),
                    hint: t('تثبيت مباشر بصيغة APK لهواتف الكباتن ومندوبي التوصيل.', 'Direct APK install for verified fleet drivers.'),
                    pkg: 'com.wesal.driver',
                  },
                  {
                    key: 'driverIos',
                    fallbackKey: 'mobileIos',
                    defaultUrl: '',
                    ctaAr: 'تنزيل تطبيق المندوب للآيفون (iOS IPA)',
                    ctaEn: 'Download Driver Apple iOS (IPA)',
                    fileName: 'WESAL-Driver-iOS.ipa',
                    badgeAr: 'تطبيق المندوب · Apple iOS',
                    badgeEn: 'Driver App · Apple iOS',
                    isDesktop: false,
                    title: t('تطبيق وِصَال للمندوبين (Apple iPhone / iPad)', 'WESAL Driver App (Apple iOS)'),
                    desc: t(
                      'نسخة أبل iOS المخصصة للمندوبين مع Face ID، إشعارات الطلبات الفورية، خريطة المسار وإدارة المحفظة.',
                      'Dedicated Apple iOS Driver app with Face ID lock, live dispatch alerts, GPS route map & instant earnings.',
                    ),
                    hint: t('يُثبّت على آيفون عبر AltStore أو Sideloadly أو ملف تعريف المؤسسة MDM عند رفع ملف IPA.', 'Install on iPhone/iPad via AltStore, Sideloadly, or Apple MDM once the IPA is attached.'),
                    pkg: 'com.wesal.driver (iOS)',
                  },
                  {
                    key: 'desktopWindows',
                    fallbackKey: 'windowsDesktop',
                    defaultUrl: '/api/downloads/windows/latest',
                    ctaAr: 'تنزيل برنامج ويندوز مباشرة (EXE)',
                    ctaEn: 'Download Windows Installer (EXE)',
                    fileName: 'WESAL-Desktop-Setup.exe',
                    badgeAr: 'ويندوز · للتجار والإدارة',
                    badgeEn: 'Windows EXE · Ops Console',
                    isDesktop: true,
                    title: t('برنامج وِصَال لإدارة الشركة (ويندوز — للتجار والإدارة)', 'WESAL Desktop Console (Windows)'),
                    desc: t(
                      'تطبيق سطح المكتب الموحد للتجار وشاشة المطبخ KDS، وإدارة العمليات والأسطول، وإدارة النظام السيادية بصلاحيات معزولة.',
                      'Unified Windows Desktop console serving Merchant Stores/KDS, Operations Admin, and Sovereign System Admin workspaces.',
                    ),
                    hint: t('مثبت رسمي لويندوز 10/11 بواجهة معزولة للتجار والإدارة.', 'Official Windows 10/11 setup for Merchants & Operations.'),
                    pkg: 'com.wesal.desktop',
                  },
                ].map((appItem) => {
                  const verInfo = (rawVersions?.[appItem.key] ?? rawVersions?.[appItem.fallbackKey] ?? {}) as {
                    version?: string;
                    releaseTag?: string;
                    available?: boolean;
                    downloadUrl?: string;
                    apkUrl?: string;
                    ipaUrl?: string;
                    installerUrl?: string;
                    aabUrl?: string;
                    aabSizeBytes?: number;
                    fileSizeBytes?: number;
                    releaseNotes?: string;
                  };
                  const rawUrl = String(verInfo.downloadUrl || verInfo.apkUrl || verInfo.ipaUrl || verInfo.installerUrl || '').trim();
                  const isSafeUrl = rawUrl.startsWith('https://') || rawUrl.startsWith('http://') || rawUrl.startsWith('/');
                  const isInitialChecking = downloadsRefreshing && !latestTag && !rawUrl;
                  const isAvailable = !isInitialChecking && verInfo.available !== false && isSafeUrl;
                  const safeDownloadUrl = isAvailable ? rawUrl : '';
                  const sizeMb =
                    typeof verInfo.fileSizeBytes === 'number' && verInfo.fileSizeBytes > 0
                      ? `${(verInfo.fileSizeBytes / (1024 * 1024)).toFixed(1)} MB`
                      : '';
                  const aabUrl = typeof verInfo.aabUrl === 'string' && verInfo.aabUrl.startsWith('https://') ? verInfo.aabUrl : '';
                  const aabSizeMb =
                    typeof verInfo.aabSizeBytes === 'number' && verInfo.aabSizeBytes > 0
                      ? `${(verInfo.aabSizeBytes / (1024 * 1024)).toFixed(1)} MB`
                      : '';
                  return (
                    <div key={appItem.key} className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-4 flex flex-col justify-between">
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {appItem.isDesktop ? (
                              <Monitor className="w-6 h-6 text-[#C59B27]" />
                            ) : (
                              <Smartphone className="w-6 h-6 text-[#C59B27]" />
                            )}
                            <span className="text-[11px] font-bold text-stone-500 dark:text-stone-400">
                              {isAr ? appItem.badgeAr : appItem.badgeEn}
                            </span>
                          </div>
                          {(verInfo.releaseTag || rawVersions?.latestTag) && (
                            <span dir="ltr" className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-700">
                              {String(verInfo.releaseTag || rawVersions?.latestTag)}
                            </span>
                          )}
                        </div>
                        <h2 className="font-bold text-base text-[#0D0E11] dark:text-[#FAF9F7]">{appItem.title}</h2>
                        <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">{appItem.desc}</p>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-relaxed">{appItem.hint}</p>
                        <div className="text-start">
                          <span dir="ltr" className="inline-block text-xs font-mono text-stone-500 dark:text-stone-400">
                            {appItem.pkg}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-700 dark:text-stone-300">
                          <span>
                            {t('الإصدار:', 'Version:')} <span dir="ltr" className="font-mono font-bold">{verInfo.version || '2.4.0'}</span>
                          </span>
                          {sizeMb && (
                            <span dir="ltr" className="font-mono text-stone-500 dark:text-stone-400">· {sizeMb}</span>
                          )}
                          <span className={isAvailable ? 'text-emerald-700 dark:text-emerald-400 font-bold' : 'text-stone-500 dark:text-stone-400 font-semibold'}>
                            {isInitialChecking
                              ? t('· جارٍ التحقق...', '· Checking...')
                              : isAvailable
                                ? t('· متوفر للتحميل', '· Ready')
                                : t('· غير مرفق في هذا الإصدار', '· Not in this release')}
                          </span>
                        </div>
                      </div>
                      <div className="space-y-2">
                        {isAvailable ? (
                          <a
                            href={safeDownloadUrl}
                            download={appItem.fileName}
                            target="_blank"
                            rel="noreferrer"
                            data-testid={`download-${appItem.key}`}
                            className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-[#0D0E11] dark:bg-[#C59B27] text-[#D4AF37] dark:text-[#0D0E11] text-xs font-bold hover:bg-[#1C1E26] dark:hover:bg-[#D4AF37] transition-colors"
                          >
                            <Download className="w-4 h-4" />
                            <span>{isAr ? appItem.ctaAr : appItem.ctaEn}</span>
                          </a>
                        ) : (
                          <button
                            type="button"
                            disabled
                            data-testid={`download-${appItem.key}`}
                            className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-stone-100 dark:bg-stone-800/80 text-stone-500 dark:text-stone-400 border border-stone-200 dark:border-stone-700 text-xs font-bold cursor-not-allowed"
                          >
                            {isInitialChecking ? (
                              <RefreshCw className="w-4 h-4 animate-spin text-[#C59B27]" />
                            ) : (
                              <Clock className="w-4 h-4" />
                            )}
                            <span>
                              {isInitialChecking
                                ? t('جارٍ التحقق من الإصدار...', 'Checking latest release...')
                                : t('غير مرفق في هذا الإصدار', 'Not attached to this release')}
                            </span>
                          </button>
                        )}
                        {aabUrl && appItem.aabFileName && (
                          <a
                            href={aabUrl}
                            download={appItem.aabFileName}
                            target="_blank"
                            rel="noreferrer"
                            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-bold text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors"
                          >
                            <Download className="w-3.5 h-3.5 text-[#C59B27]" />
                            <span>{t('حزمة Google Play', 'Google Play Bundle')}</span>
                            <span dir="ltr" className="font-mono text-stone-500 dark:text-stone-400">
                              (AAB){aabSizeMb ? ` · ${aabSizeMb}` : ''}
                            </span>
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </main>

      {/* Storefront Footer */}
      <footer className="bg-[#0D0E11] text-stone-400 border-t border-stone-800 py-10 px-4 sm:px-8">
        <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-4 gap-8 text-xs">
          <div className="space-y-2">
            <div className="text-sm font-bold text-[#FAF9F7]">{t('منظومة وِصَال | WESAL', 'WESAL Ecosystem')}</div>
            <p className="text-stone-500">{defaultCountry} · {currencyLabel}</p>
            <div className="pt-2 space-y-1 text-[11px] text-stone-400">
              <p className="text-stone-300 font-semibold">
                {t(
                  'فريق الدعم الفني: أُنشئ بواسطة شركة معمري تيك البرمجيات للمهندس محمود المعمري.',
                  'Technical Support: Engineered by Maamari Tech Software for Eng. Mahmoud Al-Maamari.',
                )}
              </p>
              <a href="tel:+967771540727" dir="ltr" className="inline-block font-mono text-[#D4AF37] hover:underline">
                +967 771 540 727
              </a>
            </div>
          </div>
          <div className="space-y-1.5 flex flex-col">
            <span className="font-semibold text-stone-200 mb-1">{t('التسوق والطلبات', 'Marketplace')}</span>
            <button type="button" onClick={() => navigate('/stores', 'stores')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('جميع المتاجر', 'All Stores')}</button>
            <button type="button" onClick={() => navigate('/categories', 'categories')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('التصنيفات', 'Categories')}</button>
            <button type="button" onClick={() => navigate('/offers', 'offers')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('العروض والكوبونات', 'Offers & Coupons')}</button>
            <button type="button" onClick={() => navigate('/downloads', 'downloads')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('التطبيقات', 'Downloads')}</button>
          </div>
          <div className="space-y-1.5 flex flex-col">
            <span className="font-semibold text-stone-200 mb-1">{t('الدعم والسياسات', 'Support & Legal')}</span>
            <button type="button" onClick={() => navigate('/faq', 'faq')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('الأسئلة الشائعة', 'FAQ')}</button>
            <button type="button" onClick={() => navigate('/contact', 'contact')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('اتصل بنا', 'Contact Us')}</button>
            <button type="button" onClick={() => navigate('/privacy', 'privacy')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('الخصوصية', 'Privacy Policy')}</button>
            <button type="button" onClick={() => navigate('/terms', 'terms')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('الشروط والأحكام', 'Terms')}</button>
            <button type="button" onClick={() => navigate('/refund-policy', 'refund-policy')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('سياسة الاسترداد', 'Refund Policy')}</button>
          </div>
          <div className="space-y-1.5 flex flex-col">
            <span className="font-semibold text-stone-200 mb-1">{t('الشركة والانضمام', 'Corporate & Partners')}</span>
            <a href="/company" className="hover:text-[#D4AF37]">{t('الموقع الرسمي للشركة', 'Corporate Website')}</a>
            <a href="/partner" className="hover:text-[#D4AF37]">{t('شراكة التجار', 'Merchant Partnership')}</a>
            <a href="/drive" className="hover:text-[#D4AF37]">{t('انضم إلى الأسطول', 'Drive With Us')}</a>
            <button type="button" onClick={() => navigate('/downloads', 'downloads')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('تطبيقات الجوال وبرنامج ويندوز', 'Mobile & Windows Apps')}</button>
          </div>
        </div>
      </footer>

      {/* PRE-CHECKOUT REORDER DIFF CONFIRMATION MODAL */}
      {reorderPreview && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setReorderPreview(null)}
        >
          <div
            className="bg-white dark:bg-[#1D202A] rounded-2xl border border-stone-200 dark:border-stone-700 max-w-lg w-full p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#0D0E11] dark:text-[#FAF9F7] dark:text-[#FAF9F7]">
                {t('مراجعة تغييرات إعادة الطلب', 'Review Reorder Changes')}
              </h2>
              <button type="button" onClick={() => setReorderPreview(null)} aria-label="Close reorder modal" className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            {!reorderPreview.storeOpen && (
              <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-xs text-amber-900 dark:text-amber-200">
                {t('ملاحظة: المتجر مغلق حالياً، يمكنك تجهيز السلة والانتظار حتى يفتح.', 'Note: Store is currently closed; you can prepare your bag and order once open.')}
              </div>
            )}
            {reorderPreview.priceChanges.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-stone-700 dark:text-stone-200">
                  {t('تغيّر أسعار بعض الأصناف منذ طلبك السابق:', 'Price updates since your previous order:')}
                </div>
                {reorderPreview.priceChanges.map((pc) => (
                  <div key={pc.productId} className="p-2.5 rounded-lg bg-stone-50 dark:bg-[#14171F] border border-stone-200 dark:border-stone-700 flex justify-between text-xs">
                    <span className="font-semibold">{isAr ? pc.nameAr : pc.nameEn}</span>
                    <span className="font-mono">
                      <span className="line-through text-stone-400 me-2">{formatMoney(pc.previousUnitPrice)}</span>
                      <span className="text-[#C59B27] font-bold">{formatMoney(pc.currentUnitPrice)}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
            {reorderPreview.unavailableItems.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-red-700 dark:text-red-400">
                  {t('تعديلات التوفر والمخزون:', 'Availability & stock adjustments:')}
                </div>
                {reorderPreview.unavailableItems.map((ui) => (
                  <div key={ui.productId} className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex justify-between text-xs">
                    <span>{isAr ? ui.nameAr : ui.nameEn}</span>
                    <span className="font-mono">
                      {ui.reason === 'PARTIAL_STOCK'
                        ? `${t('متوفر', 'Avail')}: ${ui.availableQty}/${ui.requestedQty}`
                        : t('غير متوفر', 'Unavailable')}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setReorderPreview(null)}
                className="px-4 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs font-semibold cursor-pointer"
              >
                {t('إلغاء', 'Cancel')}
              </button>
              <button
                type="button"
                onClick={() => applyReorderToCart(reorderPreview.store, reorderPreview.cartItems)}
                className="px-4 py-2 rounded-lg bg-[#0D0E11] dark:bg-[#C59B27] text-[#D4AF37] dark:text-[#0D0E11] text-xs font-bold cursor-pointer"
              >
                {t('متابعة وإضافة للسلة', 'Confirm & Add to Cart')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CART & QUICK CHECKOUT DRAWER (Opens RIGHT in Arabic, LEFT in English; click outside closes) */}
      {cartOpen && (
        <div
          dir={isAr ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-50 bg-[#0B0D12]/52 dark:bg-[#05070A]/68 backdrop-blur-[2px] flex justify-start"
          onClick={() => setCartOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#171B21] text-[#141519] dark:text-[#FAF9F7] border-e-2 border-[#D4AF37]/70 h-full flex flex-col justify-between p-6 overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-stone-200 pb-4">
                <h2 className="text-lg font-bold">{t('سلة المشتريات', 'Shopping Bag')}</h2>
                <button type="button" onClick={() => setCartOpen(false)} aria-label="Close cart" className="cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {cart.length === 0 ? (
                <p className="text-sm text-stone-500 py-10 text-center">{t('السلة فارغة حالياً.', 'Your bag is empty.')}</p>
              ) : (
                <form id="checkout-form" onSubmit={handlePlaceOrder} className="space-y-5">
                  <div className="text-xs text-stone-500">
                    {t('المتجر', 'Store')}: <strong className="text-[#0D0E11]">{isAr ? cart[0].store.nameAr : cart[0].store.nameEn}</strong>
                  </div>

                  <div className="space-y-3">
                    {cart.map((line, idx) => (
                      <div key={`${line.product.id}-${idx}`} className="p-3 rounded-lg border border-stone-200 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold">{isAr ? line.product.nameAr : line.product.nameEn}</div>
                          <div className="text-xs text-stone-500 font-mono tabular-nums">
                            {formatMoney(line.product.price, line.store.currencyCode)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => updateCartQty(idx, -1)}
                            className="w-7 h-7 rounded border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="font-mono tabular-nums text-sm w-5 text-center">{line.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(idx, 1)}
                            className="w-7 h-7 rounded border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-stone-700">{t('كود الخصم', 'Promo Code')}</label>
                    <input
                      type="text"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value)}
                      placeholder="CODE"
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm font-mono uppercase"
                    />
                    {quoteData?.pricing.couponMessageAr && (
                      <p className="text-xs text-stone-600 dark:text-stone-300">{isAr ? quoteData.pricing.couponMessageAr : quoteData.pricing.couponMessageEn}</p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-stone-700">{t('طريقة الدفع', 'Payment')}</label>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('COD')}
                        className={`py-2 rounded-lg border font-bold cursor-pointer ${
                          paymentMethod === 'COD' ? 'bg-[#0D0E11] text-[#D4AF37] border-[#0D0E11]' : 'border-stone-200'
                        }`}
                      >
                        {t('عند الاستلام', 'COD')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('WALLET')}
                        className={`py-2 rounded-lg border font-bold cursor-pointer ${
                          paymentMethod === 'WALLET' ? 'bg-[#0D0E11] text-[#D4AF37] border-[#0D0E11]' : 'border-stone-200'
                        }`}
                      >
                        {t('المحفظة', 'Wallet')}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-stone-700">
                      <MapPin className="w-3.5 h-3.5 inline me-1" />
                      {t('عنوان التوصيل', 'Delivery Address')}
                    </label>
                    {addresses.length > 0 && (
                      <select
                        value={selectedAddressId}
                        onChange={(e) => setSelectedAddressId(e.target.value ? Number(e.target.value) : '')}
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
                      >
                        {addresses.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.label} — {a.district}
                          </option>
                        ))}
                        <option value="">{t('استخدام عنوان آخر...', 'Enter another address...')}</option>
                      </select>
                    )}

                    {!selectedAddressId && (
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          required
                          value={inlineAddress.district}
                          onChange={(e) => setInlineAddress({ ...inlineAddress, district: e.target.value })}
                          placeholder={t('الحي', 'District')}
                          className="px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs"
                        />
                        <input
                          required
                          value={inlineAddress.street}
                          onChange={(e) => setInlineAddress({ ...inlineAddress, street: e.target.value })}
                          placeholder={t('الشارع', 'Street')}
                          className="px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs"
                        />
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">{t('توقيت التوصيل', 'Delivery Timing')}</label>
                    <div className="grid grid-cols-4 gap-1.5 text-[11px]">
                      {[
                        { key: 'ASAP', ar: 'فوري', en: 'ASAP' },
                        { key: '30-45m', ar: '30-45د', en: '30-45m' },
                        { key: '18:00-20:00', ar: '6-8 م', en: '6-8 PM' },
                        { key: '20:00-22:00', ar: '8-10 م', en: '8-10 PM' },
                      ].map((slot) => (
                        <button
                          key={slot.key}
                          type="button"
                          onClick={() => setScheduledSlot(slot.key)}
                          className={`py-1.5 rounded-lg border font-semibold cursor-pointer ${
                            scheduledSlot === slot.key
                              ? 'bg-[#0D0E11] text-[#D4AF37] border-[#0D0E11]'
                              : 'border-stone-200 dark:border-stone-700'
                          }`}
                        >
                          {isAr ? slot.ar : slot.en}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">
                      {t('إكرامية المندوب (100% للمندوب)', 'Courier Tip (100% to courier)')}
                    </label>
                    <div className="grid grid-cols-4 gap-1.5 text-[11px]">
                      {[0, 200, 500, 1000].map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setTipAmount(amt)}
                          className={`py-1.5 rounded-lg border font-semibold cursor-pointer ${
                            tipAmount === amt
                              ? 'bg-[#0D0E11] text-[#D4AF37] border-[#0D0E11]'
                              : 'border-stone-200 dark:border-stone-700'
                          }`}
                        >
                          {amt === 0 ? t('بدون', 'None') : formatMoney(amt, quoteData?.currencyCode)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <textarea
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    placeholder={t('ملاحظات للمندوب أو المتجر (اختياري)', 'Delivery notes (optional)')}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs"
                  />

                  {quoteData && (
                    <div className="p-4 rounded-xl bg-stone-50 dark:bg-[#14171F] border border-stone-200 dark:border-stone-800 space-y-1.5 text-xs">
                      {quoteData.promisedMinutes && (
                        <div className="flex justify-between text-[#9A7818] dark:text-[#E5C358] font-semibold pb-1">
                          <span>⏱ {t('ضمان الموعد — كيتا', 'On-Time Guarantee')}</span>
                          <span>{t(`خلال ${quoteData.promisedMinutes} د`, `${quoteData.promisedMinutes} min`)}</span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span>{t('المجموع الفرعي', 'Subtotal')}</span>
                        <span className="font-mono">{formatMoney(quoteData.pricing.subtotal, quoteData.currencyCode)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>{t('التوصيل', 'Delivery')}</span>
                        <span className="font-mono">{formatMoney(quoteData.pricing.deliveryFee, quoteData.currencyCode)}</span>
                      </div>
                      {(quoteData.pricing.tipAmount ?? tipAmount) > 0 && (
                        <div className="flex justify-between text-[#9A7818] dark:text-[#E5C358]">
                          <span>{t('إكرامية المندوب', 'Courier Tip')}</span>
                          <span className="font-mono">+{formatMoney(quoteData.pricing.tipAmount ?? tipAmount, quoteData.currencyCode)}</span>
                        </div>
                      )}
                      {quoteData.pricing.discountAmount > 0 && (
                        <div className="flex justify-between text-emerald-700">
                          <span>{t('الخصم', 'Discount')}</span>
                          <span className="font-mono">-{formatMoney(quoteData.pricing.discountAmount, quoteData.currencyCode)}</span>
                        </div>
                      )}
                      <div className="flex justify-between font-bold text-sm pt-2 border-t border-stone-200">
                        <span>{t('الإجمالي', 'Total')} ({paymentMethod})</span>
                        <span className="font-mono">{formatMoney(quoteData.pricing.totalAmount, quoteData.currencyCode)}</span>
                      </div>
                    </div>
                  )}
                </form>
              )}
            </div>

            {cart.length > 0 && (
              <div className="pt-4 border-t border-stone-200 space-y-2">
                <button
                  type="submit"
                  form="checkout-form"
                  disabled={checkoutBusy}
                  className="w-full py-3 rounded-xl bg-[#0D0E11] text-[#D4AF37] font-bold text-sm hover:bg-[#1E2027] disabled:opacity-50 cursor-pointer"
                >
                  {checkoutBusy ? t('جاري تأكيد الطلب...', 'Submitting order...') : user ? t('تأكيد الطلب الآن', 'Place Order') : t('سجل الدخول لإتمام الطلب', 'Sign In to Checkout')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCartOpen(false);
                    navigate('/checkout', 'checkout');
                  }}
                  className="w-full py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs font-semibold cursor-pointer"
                >
                  {t('فتح صفحة الخريطة وإتمام الطلب الكاملة', 'Open Full Checkout & Map')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CUSTOMER AUTH MODAL */}
      {authModalOpen && (
        <div dir={isAr ? 'rtl' : 'ltr'} className="fixed inset-0 z-50 bg-[#0B0D12]/55 dark:bg-[#05070A]/72 backdrop-blur-[2px] flex items-center justify-center p-4" onClick={() => setAuthModalOpen(false)}>
          <div
            className="bg-white dark:bg-[#1C2128] text-[#141519] dark:text-[#FAF9F7] rounded-2xl border border-[#E5E7EB] dark:border-[#D4AF37]/40 max-w-md w-full p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#0D0E11] dark:text-[#FAF9F7]">
                {authMode === 'login' ? t('تسجيل دخول العميل', 'Customer Sign In') : t('إنشاء حساب عميل جديد', 'Create Customer Account')}
              </h2>
              <button type="button" onClick={() => setAuthModalOpen(false)} aria-label="Close auth" className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {authError && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">{authError}</div>}

            <form onSubmit={handleAuthSubmit} className="space-y-3">
              {authMode === 'register' && (
                <>
                  <input
                    required
                    value={authForm.fullName}
                    onChange={(e) => setAuthForm({ ...authForm, fullName: e.target.value })}
                    placeholder={t('الاسم الكامل', 'Full Name')}
                    className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
                  />
                  <input
                    value={authForm.phone}
                    onChange={(e) => setAuthForm({ ...authForm, phone: e.target.value })}
                    placeholder={t('رقم الهاتف', 'Phone Number')}
                    className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
                  />
                </>
              )}
              <input
                type={authMode === 'register' ? 'email' : 'text'}
                inputMode={authMode === 'register' ? 'email' : 'text'}
                required
                value={authForm.email}
                onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                placeholder={
                  authMode === 'register'
                    ? t('البريد الإلكتروني', 'Email Address')
                    : t('البريد الإلكتروني أو رقم الجوال', 'Email or Phone Number')
                }
                className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
              />
              <input
                type="password"
                required
                minLength={authMode === 'register' ? 6 : undefined}
                value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                placeholder={t('كلمة المرور', 'Password')}
                className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
              />
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold text-sm disabled:opacity-60 cursor-pointer"
              >
                {authSubmitting
                  ? t('جاري التحقق...', 'Verifying...')
                  : authMode === 'login'
                    ? t('دخول', 'Sign In')
                    : t('إنشاء الحساب', 'Register')}
              </button>
            </form>

            <button
              type="button"
              onClick={handleGoogleLogin}
              className="w-full py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm font-semibold hover:bg-stone-50 cursor-pointer"
            >
              {t('المتابعة بحساب Google', 'Continue with Google')}
            </button>

            <div className="flex justify-between text-xs text-stone-600 dark:text-stone-300">
              <button type="button" onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')} className="underline cursor-pointer">
                {authMode === 'login' ? t('ليس لديك حساب؟ سجل الآن', 'New here? Create an account') : t('لديك حساب مسبق؟ دخول', 'Already have an account? Sign in')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthModalOpen(false);
                  navigate('/forgot-password', 'forgot-password');
                }}
                className="underline cursor-pointer"
              >
                {t('نسيت كلمة المرور؟', 'Forgot password?')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
