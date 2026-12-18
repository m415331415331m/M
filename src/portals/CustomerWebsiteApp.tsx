import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  Building2,
  Check,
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState<boolean>(false);
  const [networkProfile, setNetworkProfile] = useState<NetworkProfile>(() => readNetworkProfile());
  const [offlineDismissed, setOfflineDismissed] = useState<boolean>(false);
  const [soundMuted, setSoundMutedState] = useState<boolean>(() => isSoundMuted());
  const seenNotifIdsRef = useRef<Set<number>>(new Set());
  const hasSeededNotifsRef = useRef<boolean>(false);
  const [drawerGroups, setDrawerGroups] = useState<Record<string, boolean>>({
    explore: true,
    orders: true,
    support: false,
    apps: false,
  });
  const [view, setView] = useState<CustomerView>(initialRoute.view);
  const [selectedSlug, setSelectedSlug] = useState<string>(initialRoute.slug);
  const [selectedProductId, setSelectedProductId] = useState<number | null>(initialRoute.productId);
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(initialRoute.orderId);

  const [siteConfig, setSiteConfig] = useState<SiteConfigDto | null>(null);
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [zones, setZones] = useState<DeliveryZoneDto[]>([]);
  const [selectedZoneId, setSelectedZoneId] = useState<number | ''>('');
  const [stores, setStores] = useState<StoreDto[]>([]);
  const [activeType, setActiveType] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<string>('rating');
  const [openOnly, setOpenOnly] = useState<boolean>(false);
  const [loadingStores, setLoadingStores] = useState<boolean>(true);
  const [searchResults, setSearchResults] = useState<{
    stores: StoreDto[];
    products: Array<ProductDto & { storeNameAr: string; storeNameEn: string; storeSlug: string }>;
  }>({ stores: [], products: [] });

  const [offers, setOffers] = useState<{ promotions: PromotionDto[]; coupons: OfferCouponDto[] }>({
    promotions: [],
    coupons: [],
  });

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
  const [quoteData, setQuoteData] = useState<{
    distanceKm: number;
    currencyCode: string;
    pricing: {
      subtotal: number;
      deliveryFee: number;
      discountAmount: number;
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

  const [profileForm, setProfileForm] = useState({ fullName: '', phone: '' });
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
        setMobileMenuOpen(false);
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
      setMobileMenuOpen(false);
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
    setMobileMenuOpen(false);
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

  const loadSession = useCallback(async () => {
    try {
      const session = await apiRequest<{
        authenticated: boolean;
        user: AuthUserDto | null;
        addresses: AddressDto[];
      }>('/api/auth/session');
      if (!session.authenticated || !session.user) {
        setUser(null);
        setAddresses([]);
        return;
      }
      setUser(session.user);
      setProfileForm({ fullName: session.user.fullName, phone: session.user.phone || '' });
      setOtpPhone(session.user.phone || '');
      setAddresses(session.addresses ?? []);
      if (session.addresses?.length && !selectedAddressId) {
        setSelectedAddressId(session.addresses[0].id);
      }

      const [ordRes, favRes, notifRes, walletRes, sessRes, ticketRes] = await Promise.all([
        apiRequest<{ orders: OrderDto[] }>('/api/customer/orders'),
        apiRequest<{ favorites: StoreDto[] }>('/api/customer/favorites'),
        apiRequest<{ notifications: NotificationDto[] }>('/api/notifications'),
        apiRequest<{ wallet: WalletDto; transactions: WalletTransactionDto[]; loyaltyPoints: number }>('/api/customer/wallet'),
        apiRequest<{ sessions: SessionRecordDto[]; currentJti: string | null }>('/api/auth/sessions'),
        apiRequest<{ tickets: SupportTicketDto[] }>('/api/support/tickets'),
      ]);
      setOrders(ordRes.orders ?? []);
      setFavorites(favRes.favorites ?? []);
      const initialNotifs = notifRes.notifications ?? [];
      seenNotifIdsRef.current = new Set(initialNotifs.map((n) => n.id));
      hasSeededNotifsRef.current = true;
      setNotifications(initialNotifs);
      setWallet(walletRes.wallet ?? null);
      setWalletTxs(walletRes.transactions ?? []);
      setLoyaltyPoints(walletRes.loyaltyPoints ?? 0);
      setUserSessions(sessRes.sessions ?? []);
      setCurrentJti(sessRes.currentJti ?? null);
      setTickets(ticketRes.tickets ?? []);
    } catch {
      setUser(null);
      setAddresses([]);
    }
  }, [selectedAddressId]);

  const loadMarketplace = useCallback(async () => {
    setLoadingStores(true);
    try {
      const params = new URLSearchParams();
      if (activeType !== 'all') params.set('type', activeType);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      if (selectedZoneId) params.set('zoneId', String(selectedZoneId));

      const storeCacheKey = `stores:${params.toString() || 'all'}`;
      const [zonesRes, storesRes, offersRes] = await Promise.all([
        apiRequest<{ zones: DeliveryZoneDto[] }>('/api/public/zones', { swrCacheKey: 'zones' }),
        apiRequest<{ stores: StoreDto[] }>(`/api/public/stores?${params.toString()}`, { swrCacheKey: storeCacheKey }),
        apiRequest<{ promotions: PromotionDto[]; coupons: OfferCouponDto[] }>('/api/public/offers', {
          swrCacheKey: 'offers',
        }).catch(() => ({
          promotions: [],
          coupons: [],
        })),
      ]);
      setZones(zonesRes.zones ?? []);
      let list = storesRes.stores ?? [];
      if (openOnly) list = list.filter((s) => s.isOpen && !s.isTemporarilyClosed);
      if (sortBy === 'deliveryFee') list = [...list].sort((a, b) => Number(a.deliveryFee) - Number(b.deliveryFee));
      else if (sortBy === 'prepTime') list = [...list].sort((a, b) => a.prepTimeMins - b.prepTimeMins);
      else if (sortBy === 'minOrder') list = [...list].sort((a, b) => Number(a.minOrderAmount) - Number(b.minOrderAmount));
      else list = [...list].sort((a, b) => Number(b.ratingAvg) - Number(a.ratingAvg));

      setStores(list);
      setOffers(offersRes);
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setLoadingStores(false);
    }
  }, [activeType, searchQuery, selectedZoneId, openOnly, sortBy]);

  const loadStoreDetail = useCallback(async (slug: string) => {
    if (!slug) return;
    try {
      const data = await apiRequest<{
        store: StoreDto;
        categories: CategoryDto[];
        products: ProductDto[];
        reviews: Array<{ id: number; merchantRating: number; comment: string; createdAt: string }>;
      }>(`/api/public/stores/${encodeURIComponent(slug)}`, { swrCacheKey: `store:${slug}` });
      setStoreDetail(data);
      setActiveCategoryId('all');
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

  useEffect(() => {
    if (view === 'downloads') {
      apiRequest<SiteConfigDto>('/api/public/site-config?refresh=1')
        .then((cfg) => setSiteConfig(cfg))
        .catch(() => {});
    }
  }, [view]);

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
    loadMarketplace();
  }, [loadMarketplace]);

  useEffect(() => {
    if (view === 'store' && selectedSlug) loadStoreDetail(selectedSlug);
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
      if (
        eventName === 'order:status_changed' ||
        eventName === 'driver:location_updated' ||
        eventName === 'order:reassigned' ||
        eventName === 'order:message_created'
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
                  playNotificationChime('order');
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
      } else if (eventName === 'catalog:updated') {
        loadMarketplace();
        if (view === 'store' && selectedSlug) loadStoreDetail(selectedSlug);
      }
    });
    return unsub;
  }, [user, isAr, view, selectedOrderId, selectedSlug, loadOrderDetail, loadMarketplace, loadStoreDetail]);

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
          deliveryLat: lat,
          deliveryLng: lng,
        },
      })
        .then((q) => setQuoteData(q))
        .catch(() => {});
    }, 180);

    return () => clearTimeout(timer);
  }, [cart, couponInput, addresses, selectedAddressId, inlineAddress.lat, inlineAddress.lng]);

  const addToCart = (product: ProductDto, store: StoreDto, selectedOptionIds: string[] = [], qty = 1) => {
    const keySig = (arr: string[]) => [...arr].sort().join(',');
    if (cart.length > 0 && cart[0].store.id !== store.id) {
      setCart([{ product, store, quantity: qty, selectedOptionIds }]);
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
    setAuthError('');
    try {
      if (authMode === 'login') {
        const res = await apiRequest<{ token: string; user: AuthUserDto }>('/api/auth/login', {
          method: 'POST',
          body: { email: authForm.email, password: authForm.password, expectedPortal: 'WEB' },
        });
        setInMemoryToken(res.token);
      } else {
        const res = await apiRequest<{ token: string; user: AuthUserDto }>('/api/auth/register', {
          method: 'POST',
          body: {
            email: authForm.email,
            password: authForm.password,
            fullName: authForm.fullName,
            phone: authForm.phone,
            role: 'CUSTOMER',
            preferredLang: lang,
          },
        });
        setInMemoryToken(res.token);
      }
      setAuthModalOpen(false);
      await loadSession();
      if (view === 'login' || view === 'register' || view === 'forgot-password') navigate('/', 'home');
    } catch (err) {
      setAuthError((err as Error).message);
    }
  };

  const handleGoogleLogin = async () => {
    setAuthError('');
    try {
      const provider = new GoogleAuthProvider();
      const cred = await signInWithPopup(firebaseAuth, provider);
      const idToken = await cred.user.getIdToken();
      const res = await apiRequest<{ token: string }>('/api/auth/firebase', {
        method: 'POST',
        body: { idToken },
      });
      setInMemoryToken(res.token);
      setAuthModalOpen(false);
      await loadSession();
      if (view === 'login' || view === 'register' || view === 'forgot-password') navigate('/', 'home');
    } catch (err) {
      setAuthError((err as Error).message);
    }
  };

  const handleLogout = async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setInMemoryToken(null);
    setUser(null);
    setOrders([]);
    setFavorites([]);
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
  const defaultCity = siteConfig?.deliveryDefaults?.defaultCity || 'صنعاء';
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
                busyStatus === 'VERY_BUSY'
                  ? 'bg-red-600 text-white'
                  : busyStatus === 'BUSY'
                    ? 'bg-amber-500 text-[#0D0E11]'
                    : 'bg-emerald-600 text-white'
              }`}
            >
              {busyStatus === 'VERY_BUSY'
                ? t('ذروة الطلبات', 'Very Busy')
                : busyStatus === 'BUSY'
                  ? t('مزدحم نسبياً', 'Busy')
                  : t('تجهيز سريع', 'Fast Prep')}
            </span>
          )}
        </div>

        <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
              <span>{store.city}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{store.ratingAvg} ★</span>
              <span aria-hidden="true">·</span>
              <span className={closed ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-emerald-700 dark:text-emerald-400 font-semibold'}>
                {closed ? t('مغلق مؤقتاً', 'Closed') : t('مفتوح الآن', 'Open Now')}
              </span>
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
    <div className="min-h-screen overflow-x-hidden bg-[#FAF9F7] dark:bg-[#14171F] text-[#141519] dark:text-[#FAF9F7] flex flex-col transition-colors">
      {/* Maintenance Notice */}
      {maintenance?.enabled && (
        <div className="bg-amber-100 dark:bg-amber-950/70 border-b border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100 px-4 py-2.5 text-center text-xs font-semibold flex items-center justify-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{isAr ? maintenance.messageAr || 'المنصة في وضع الصيانة المؤقتة؛ استقبال الطلبات الجديدة متوقف حالياً.' : maintenance.messageEn || 'Maintenance mode active; new orders are temporarily paused.'}</span>
        </div>
      )}

      {/* Smart network adaptation runs silently in the background without alarming slow-internet banners. */}

      {/* 3-Zone Top Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0D0E11]/95 backdrop-blur border-b border-stone-200 dark:border-stone-800">
        <div className="max-w-7xl mx-auto px-3 sm:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 shrink-0 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={t('فتح القائمة', 'Open navigation menu')}
              className="lg:hidden p-2 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                navigate('/', 'home');
              }}
              className="text-base sm:text-xl font-bold tracking-tight text-[#0D0E11] dark:text-[#D4AF37] whitespace-nowrap shrink-0"
            >
              {t('وِصَال | WESAL', 'WESAL | وِصَال')}
            </a>
          </div>

          <nav className="hidden lg:flex items-center gap-5 text-sm font-medium text-stone-600 dark:text-stone-300">
            {[
              { path: '/stores', view: 'stores' as CustomerView, ar: 'المتاجر', en: 'Stores' },
              { path: '/categories', view: 'categories' as CustomerView, ar: 'التصنيفات', en: 'Categories' },
              { path: '/offers', view: 'offers' as CustomerView, ar: 'العروض', en: 'Offers' },
              { path: '/orders', view: 'orders' as CustomerView, ar: 'طلباتي', en: 'My Orders' },
              { path: '/favorites', view: 'favorites' as CustomerView, ar: 'المفضلة', en: 'Favorites' },
              { path: '/downloads', view: 'downloads' as CustomerView, ar: 'التطبيقات', en: 'Apps' },
              { path: '/company', view: 'home' as CustomerView, ar: 'عن الشركة', en: 'Corporate', external: true },
            ].map((item) =>
              item.external ? (
                <a key={item.path} href={item.path} className="hover:text-[#0D0E11] dark:hover:text-[#D4AF37] transition-colors whitespace-nowrap shrink-0">
                  {isAr ? item.ar : item.en}
                </a>
              ) : (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => navigate(item.path, item.view)}
                  className={`hover:text-[#0D0E11] dark:hover:text-[#D4AF37] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    view === item.view ? 'text-[#0D0E11] dark:text-[#FAF9F7] font-bold underline underline-offset-8 decoration-[#C59B27]' : ''
                  }`}
                >
                  {isAr ? item.ar : item.en}
                </button>
              ),
            )}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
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
              className="p-1.5 sm:p-2 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-[#D4AF37] hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer"
            >
              {themeMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setLang(isAr ? 'en' : 'ar')}
              className="px-2 sm:px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-semibold hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer"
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
      </header>

      {/* Modern Gradient Side Drawer with Collapsible Dropdown Groups */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={t('القائمة الجانبية', 'Navigation drawer')}
            className="w-80 max-w-[86vw] h-full bg-gradient-to-b from-[#0D0E11] via-[#151822] to-[#1E1A14] text-[#FAF9F7] flex flex-col justify-between border-e border-[#D4AF37]/25 shadow-2xl overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 space-y-5">
              {/* Brand Header */}
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div>
                  <div className="font-bold text-lg text-[#D4AF37] tracking-tight">{t('وِصَال | WESAL', 'WESAL')}</div>
                  <div className="text-[11px] text-stone-400 mt-0.5">
                    {user ? user.fullName : t('مرحباً بك في وِصَال للتوصيل', 'Welcome to WESAL Delivery')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label={t('إغلاق القائمة', 'Close menu')}
                  className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-stone-200 cursor-pointer transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Collapsible Dropdown Groups */}
              <div className="space-y-2.5 text-sm">
                {[
                  {
                    id: 'explore',
                    titleAr: 'التسوق والاستكشاف',
                    titleEn: 'Explore & Shop',
                    icon: <Compass className="w-4 h-4 text-[#D4AF37]" />,
                    items: [
                      { path: '/', view: 'home' as CustomerView, ar: 'الرئيسية', en: 'Home' },
                      { path: '/stores', view: 'stores' as CustomerView, ar: 'المتاجر المعتمدة', en: 'Verified Stores' },
                      { path: '/categories', view: 'categories' as CustomerView, ar: 'التصنيفات', en: 'Categories' },
                      { path: '/offers', view: 'offers' as CustomerView, ar: 'العروض والكوبونات', en: 'Offers & Coupons' },
                    ],
                  },
                  {
                    id: 'orders',
                    titleAr: 'الطلبات والتنبيهات',
                    titleEn: 'Orders & Alerts',
                    icon: <PackageCheck className="w-4 h-4 text-[#D4AF37]" />,
                    items: [
                      { path: '/orders', view: 'orders' as CustomerView, ar: 'طلباتي والتتبع المباشر', en: 'My Orders & Live Track' },
                      { path: '/favorites', view: 'favorites' as CustomerView, ar: 'المتاجر المفضلة', en: 'Favorites' },
                      { path: user ? '/account' : '/login', view: (user ? 'account' : 'login') as CustomerView, ar: user ? 'حسابي والمحفظة' : 'تسجيل الدخول / حساب جديد', en: user ? 'Account & Wallet' : 'Sign In / Register' },
                    ],
                  },
                  {
                    id: 'support',
                    titleAr: 'التواصل والدعم الفني',
                    titleEn: 'Contact & Support',
                    icon: <Headphones className="w-4 h-4 text-[#D4AF37]" />,
                    items: [
                      { path: '/support', view: 'support' as CustomerView, ar: 'مركز المساعدة والتذاكر', en: 'Support Tickets' },
                      { path: '/contact', view: 'contact' as CustomerView, ar: 'اتصل بنا وفريق الدعم', en: 'Contact Support' },
                      { path: '/faq', view: 'faq' as CustomerView, ar: 'الأسئلة الشائعة', en: 'FAQ' },
                    ],
                  },
                  {
                    id: 'apps',
                    titleAr: 'التطبيقات والشركة',
                    titleEn: 'Apps & Company',
                    icon: <Building2 className="w-4 h-4 text-[#D4AF37]" />,
                    items: [
                      { path: '/downloads', view: 'downloads' as CustomerView, ar: 'تطبيقات الأندرويد وويندوز', en: 'Android & Desktop Apps' },
                    ],
                  },
                ].map((group) => {
                  const open = Boolean(drawerGroups[group.id]);
                  return (
                    <div key={group.id} className="rounded-xl bg-white/[0.04] border border-white/10 overflow-hidden">
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setDrawerGroups((prev) => ({ ...prev, [group.id]: !prev[group.id] }))}
                        className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-bold text-stone-200 hover:bg-white/5 cursor-pointer transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          {group.icon}
                          <span>{isAr ? group.titleAr : group.titleEn}</span>
                        </span>
                        <ChevronDown className={`w-4 h-4 text-stone-400 transition-transform ${open ? 'rotate-180' : ''}`} />
                      </button>
                      {open && (
                        <div className="px-2 pb-2 space-y-1">
                          {group.items.map((item) => {
                            const active = view === item.view;
                            return (
                              <button
                                key={item.path}
                                type="button"
                                onClick={() => navigate(item.path, item.view)}
                                className={`w-full text-start px-3 py-2 rounded-lg text-[13px] font-medium flex items-center justify-between cursor-pointer transition-colors ${
                                  active
                                    ? 'bg-gradient-to-r from-[#D4AF37] to-[#B8901F] text-[#0D0E11] font-bold shadow-sm'
                                    : 'text-stone-200 hover:bg-white/10'
                                }`}
                              >
                                <span>{isAr ? item.ar : item.en}</span>
                                {active && <Check className="w-4 h-4 shrink-0" />}
                              </button>
                            );
                          })}
                          {group.id === 'apps' && (
                            <a
                              href="/company"
                              className="block w-full text-start px-3 py-2 rounded-lg text-[13px] font-medium text-stone-200 hover:bg-white/10 transition-colors"
                            >
                              {t('البوابة المؤسسية للشركة', 'Corporate Portal')}
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Quick Preferences */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setThemeMode((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                  className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-stone-200 cursor-pointer"
                >
                  {themeMode === 'dark' ? <Sun className="w-3.5 h-3.5 text-[#D4AF37]" /> : <Moon className="w-3.5 h-3.5 text-[#D4AF37]" />}
                  <span>{themeMode === 'dark' ? t('نهاري', 'Light') : t('ليلي', 'Dark')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLang(isAr ? 'en' : 'ar')}
                  className="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-stone-200 cursor-pointer"
                >
                  {isAr ? 'English' : 'العربية'}
                </button>
              </div>
            </div>

            {/* Support Footer Card */}
            <div className="p-4 m-4 mt-0 rounded-xl bg-gradient-to-br from-[#D4AF37]/15 to-transparent border border-[#D4AF37]/30 space-y-2 text-[11px]">
              <div className="font-semibold text-stone-100">
                {t('الدعم الفني المباشر — شركة معمري تيك', 'Direct Support · Maamari Tech')}
              </div>
              <a
                href="tel:+967771540727"
                dir="ltr"
                className="inline-flex items-center gap-1.5 font-mono text-[#D4AF37] font-bold hover:underline"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>+967 771 540 727</span>
              </a>
            </div>
          </aside>
        </div>
      )}

      {/* Live Notifications & Alerts Slide-Over */}
      {notifDrawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex justify-end"
          onClick={() => setNotifDrawerOpen(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={t('مركز الإشعارات والتنبيهات', 'Notifications & Alerts Center')}
            className="w-80 max-w-[90vw] h-full bg-white dark:bg-[#14171F] text-[#141519] dark:text-[#FAF9F7] border-s border-stone-200 dark:border-stone-800 shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 bg-gradient-to-r from-[#0D0E11] to-[#232018] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#D4AF37]" />
                <span className="font-bold text-sm">{t('مركز الإشعارات والتنبيهات', 'Notifications & Alerts')}</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const next = !soundMuted;
                    setSoundMutedState(next);
                    setSoundMuted(next);
                    if (!next) playNotificationChime('success');
                  }}
                  aria-label={soundMuted ? t('تشغيل صوت الإشعارات', 'Unmute notification sound') : t('كتم صوت الإشعارات', 'Mute notification sound')}
                  title={soundMuted ? t('تشغيل الصوت', 'Unmute') : t('كتم الصوت', 'Mute')}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-[#D4AF37] cursor-pointer"
                >
                  {soundMuted ? <VolumeX className="w-4 h-4 text-stone-400" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => setNotifDrawerOpen(false)}
                  aria-label={t('إغلاق الإشعارات', 'Close notifications')}
                  className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {!user ? (
                <div className="p-6 text-center space-y-3 rounded-xl bg-stone-50 dark:bg-[#1D202A] border border-stone-200 dark:border-stone-800">
                  <Bell className="w-8 h-8 text-[#C59B27] mx-auto" />
                  <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
                    {t('سجّل الدخول لتتبع إشعارات طلباتك وتحديثات المندوب المباشرة.', 'Sign in to view live order alerts and courier updates.')}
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
              ) : notifications.length === 0 ? (
                <div className="p-6 text-center text-xs text-stone-500 dark:text-stone-400">
                  {t('لا توجد إشعارات حالياً.', 'No notifications yet.')}
                </div>
              ) : (
                notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={async () => {
                      if (!n.isRead) {
                        await apiRequest(`/api/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});
                        setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
                      }
                    }}
                    className={`w-full text-start p-3 rounded-xl border transition-colors cursor-pointer space-y-1 ${
                      n.isRead
                        ? 'bg-stone-50 dark:bg-[#1D202A]/60 border-stone-200 dark:border-stone-800'
                        : 'bg-amber-50/80 dark:bg-amber-950/30 border-[#C59B27]/50'
                    }`}
                  >
                    <div className="text-xs font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{isAr ? n.titleAr : n.titleEn}</div>
                    <div className="text-[11px] text-stone-600 dark:text-stone-300 leading-relaxed">{isAr ? n.bodyAr : n.bodyEn}</div>
                    <div className="text-[10px] text-stone-400 font-mono" dir="ltr">
                      {new Date(n.createdAt).toLocaleString(isAr ? 'ar-YE' : 'en-US')}
                    </div>
                  </button>
                ))
              )}
            </div>
            <div className="p-3.5 border-t border-stone-200 dark:border-stone-800 text-[11px] text-stone-500 dark:text-stone-400">
              {t('التنبيهات المباشرة تعمل عبر اتصال الخادم الحي. إشعارات الخلفية عند إغلاق التطبيق تتطلب تفعيل مفاتيح FCM/APNs.', 'Live alerts run via active server connection. Closed-app push requires FCM/APNs credentials.')}
            </div>
          </aside>
        </div>
      )}

      {/* Mobile Bottom Nav */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white dark:bg-[#0D0E11] border-t border-stone-200 dark:border-stone-800 flex justify-around py-2 px-1">
        <button type="button" onClick={() => navigate('/', 'home')} className={`text-[11px] font-semibold px-2 py-1.5 cursor-pointer ${view === 'home' ? 'text-[#C59B27]' : ''}`}>
          {t('الرئيسية', 'Home')}
        </button>
        <button type="button" onClick={() => navigate('/categories', 'categories')} className={`text-[11px] font-semibold px-2 py-1.5 cursor-pointer ${view === 'categories' ? 'text-[#C59B27]' : ''}`}>
          {t('التصنيفات', 'Categories')}
        </button>
        <button type="button" onClick={() => navigate('/orders', 'orders')} className={`text-[11px] font-semibold px-2 py-1.5 cursor-pointer ${view === 'orders' ? 'text-[#C59B27]' : ''}`}>
          {t('طلباتي', 'Orders')}
        </button>
        <button type="button" onClick={() => navigate('/favorites', 'favorites')} className={`text-[11px] font-semibold px-2 py-1.5 cursor-pointer ${view === 'favorites' ? 'text-[#C59B27]' : ''}`}>
          {t('المفضلة', 'Saved')}
        </button>
        <button
          type="button"
          onClick={() => (user ? navigate('/account', 'account') : navigate('/login', 'login'))}
          className={`text-[11px] font-semibold px-2 py-1.5 cursor-pointer ${view === 'account' || view === 'login' ? 'text-[#C59B27]' : ''}`}
        >
          {t('حسابي', 'Account')}
        </button>
      </div>

      {/* Subtle Floating Auto-Dismiss Toasts (Zero layout shift) */}
      {(bannerError || bannerSuccess) && (
        <div
          aria-live="polite"
          className="fixed top-[72px] inset-x-3 sm:inset-x-auto sm:end-5 sm:max-w-sm z-40 space-y-2 pointer-events-none"
        >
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
          className="fixed bottom-16 lg:bottom-5 start-4 z-40 max-w-xs flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-stone-900/95 backdrop-blur text-amber-200 border border-amber-700/60 shadow-xl text-xs font-medium"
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

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-8 pb-24 lg:pb-12">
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
                <div className="flex flex-wrap items-center gap-1 p-1 bg-stone-100 dark:bg-[#1D202A] rounded-lg self-start border border-stone-200/70 dark:border-stone-800">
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

              {loadingStores ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-72 rounded-xl bg-stone-200/70 dark:bg-stone-800/60 animate-pulse" />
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
                <p className="text-sm text-stone-500">{t('اكتب كلمة بحث لعرض المنتجات المطابقة.', 'Enter a keyword to search products.')}</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {searchResults.products.map((p) => (
                    <div key={p.id} className="p-5 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 flex flex-col justify-between space-y-3">
                      <div>
                        <div className="text-xs text-stone-500">{isAr ? p.storeNameAr : p.storeNameEn}</div>
                        <h3 className="font-bold text-base text-[#0D0E11] mt-1">{isAr ? p.nameAr : p.nameEn}</h3>
                        <p className="text-xs text-stone-600 dark:text-stone-300 line-clamp-2 mt-1">{isAr ? p.descriptionAr : p.descriptionEn}</p>
                      </div>
                      <div className="flex items-center justify-between pt-3 border-t border-stone-100">
                        <span className="font-mono font-bold text-sm">{formatMoney(p.price)}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedProductId(p.id);
                            navigate(`/product/${p.id}`, 'product');
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-[#0D0E11] text-white text-xs font-semibold cursor-pointer"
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
                      <div className="inline-flex items-center gap-1.5 font-mono font-bold text-base text-[#0D0E11]">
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
              className="inline-flex items-center gap-2 text-sm font-medium text-stone-600 hover:text-[#0D0E11] cursor-pointer"
            >
              {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
              <span>{t('العودة إلى المتاجر', 'Back to Stores')}</span>
            </button>

            <div className="bg-white dark:bg-[#1D202A] rounded-2xl border border-stone-200 dark:border-stone-800 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
              <div className="lg:col-span-5 aspect-[4/3] lg:aspect-auto bg-stone-100 flex items-center justify-center">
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
                <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
                  <span>{storeDetail.store.city}</span>
                  <span aria-hidden="true">·</span>
                  <span>{storeDetail.store.workingHours}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{storeDetail.store.ratingAvg} ★</span>
                  {storeDetail.store.isTemporarilyClosed && (
                    <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 font-bold">{t('مغلق مؤقتاً', 'Temporarily Closed')}</span>
                  )}
                </div>
                <h1 className="text-3xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{isAr ? storeDetail.store.nameAr : storeDetail.store.nameEn}</h1>
                <p className="text-stone-600 text-sm leading-relaxed">{isAr ? storeDetail.store.descriptionAr : storeDetail.store.descriptionEn}</p>
                <div className="flex flex-wrap gap-4 pt-2 text-sm text-stone-700 dark:text-stone-300 font-mono tabular-nums">
                  <span>{t('رسوم التوصيل', 'Delivery Fee')}: {formatMoney(storeDetail.store.deliveryFee, storeDetail.store.currencyCode)}</span>
                  <span>{t('الحد الأدنى', 'Min Order')}: {formatMoney(storeDetail.store.minOrderAmount, storeDetail.store.currencyCode)}</span>
                  <span>{t('التوصيل المتوقع', 'Est. Total')}: {storeDetail.store.estimatedTotalMins ?? storeDetail.store.prepTimeMins + 15} {t('دقيقة', 'mins')}</span>
                  {storeDetail.store.busynessStatus && (
                    <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-xs font-sans font-bold">
                      {storeDetail.store.busynessStatus === 'VERY_BUSY'
                        ? t('حالة المتجر: ذروة', 'Load: Very Busy')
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

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredProducts.map((product) => {
                const origPrice = Number(product.compareAtPrice || 0);
                const curPrice = Number(product.price || 0);
                const hasDiscount = origPrice > curPrice && curPrice > 0;
                const pct =
                  product.oneTimeDiscountPercent ||
                  (hasDiscount ? Math.max(1, Math.round(((origPrice - curPrice) / origPrice) * 100)) : 0);
                return (
                <div key={product.id} className="bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 overflow-hidden flex flex-col">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProductId(product.id);
                      navigate(`/product/${product.id}`, 'product');
                    }}
                    className="aspect-[4/3] relative bg-stone-100 dark:bg-[#14171F] flex items-center justify-center overflow-hidden cursor-pointer"
                  >
                    {product.imageUrl || storeDetail.store.imageUrl ? (
                      <img
                        src={product.imageUrl || storeDetail.store.imageUrl}
                        alt={isAr ? product.nameAr : product.nameEn}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ShoppingBag className="w-10 h-10 text-stone-400" />
                    )}
                    {pct > 0 && (
                      <span className="absolute top-2.5 start-2.5 px-2.5 py-0.5 rounded-md bg-emerald-600 text-white text-[11px] font-bold">
                        {t(`خصم ${pct}%`, `${pct}% OFF`)}
                        {product.oneTimeDiscountLocked ? ` · ${t('استثنائي', 'Exclusive')}` : ''}
                      </span>
                    )}
                  </button>
                  <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
                        <span>{product.isAvailable && product.stockQty > 0 ? t('متوفر', 'In Stock') : t('نفد المخزون', 'Out of Stock')}</span>
                        <span className="font-mono tabular-nums">{t('المتبقي', 'Qty')}: {product.stockQty}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedProductId(product.id);
                          navigate(`/product/${product.id}`, 'product');
                        }}
                        className="text-base font-bold text-[#0D0E11] dark:text-[#FAF9F7] dark:text-[#FAF9F7] hover:text-[#C59B27] text-start cursor-pointer"
                      >
                        {isAr ? product.nameAr : product.nameEn}
                      </button>
                      <p className="text-xs text-stone-600 dark:text-stone-300 dark:text-stone-300 line-clamp-2">{isAr ? product.descriptionAr : product.descriptionEn}</p>
                    </div>

                    <div className="pt-3 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between">
                      <div className="font-mono tabular-nums font-bold text-[#0D0E11] dark:text-[#FAF9F7]">
                        {formatMoney(product.price, storeDetail.store.currencyCode)}
                        {hasDiscount && (
                          <span className="text-xs text-stone-400 line-through ms-2">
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
                        className="px-4 py-2 rounded-lg bg-[#C59B27] text-[#0D0E11] text-xs font-bold hover:bg-[#B0881D] disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {product.optionsJson && product.optionsJson.length > 0 ? t('اختر الإضافات', 'Choose Options') : t('أضف للسلة', 'Add to Cart')}
                      </button>
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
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
                    <div className="text-xs font-semibold text-stone-500">
                      {t('المتجر:', 'Store:')} <strong className="text-[#0D0E11]">{isAr ? cart[0].store.nameAr : cart[0].store.nameEn}</strong>
                    </div>
                    {cart.map((line, idx) => (
                      <div key={`${line.product.id}-${idx}`} className="p-3 rounded-lg border border-stone-200 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-bold">{isAr ? line.product.nameAr : line.product.nameEn}</div>
                          <div className="text-xs text-stone-500 font-mono">{formatMoney(line.product.price, line.store.currencyCode)}</div>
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
                        <LiveMap
                          center={[inlineAddress.lat, inlineAddress.lng]}
                          markers={[{ id: 'pick', lat: inlineAddress.lat, lng: inlineAddress.lng, label: t('موقع التسليم', 'Dropoff'), kind: 'customer' }]}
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
                            await apiRequest(`/api/customer/orders/${orderDetail.order.id}/cancel`, { method: 'POST' });
                            await loadOrderDetail(orderDetail.order.id);
                          }}
                          className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 text-xs font-semibold cursor-pointer"
                        >
                          {t('إلغاء الطلب', 'Cancel Order')}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Delivery OTP Handover Code */}
                  {orderDetail.order.deliveryOtpCode && orderDetail.order.status !== 'DELIVERED' && orderDetail.order.status !== 'CANCELLED' && (
                    <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 flex items-center justify-between">
                      <div>
                        <div className="text-xs font-bold text-amber-950">{t('رمز تأكيد التسليم للمندوب', 'Delivery Verification OTP')}</div>
                        <div className="text-[11px] text-amber-800">{t('أعطِ هذا الرمز للمندوب عند استلام الطلب فقط.', 'Share this code with your courier only upon handover.')}</div>
                      </div>
                      <span className="font-mono text-2xl font-bold tracking-widest text-[#0D0E11]">
                        {orderDetail.order.deliveryOtpCode}
                      </span>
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
                            done ? 'bg-[#0D0E11] text-[#D4AF37] border-[#0D0E11]' : 'bg-stone-50 text-stone-500 border-stone-200'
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
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold">{t('خريطة التوصيل المباشرة', 'Live Delivery Map')}</h2>
                    {orderDetail.driver ? (
                      <span className="text-xs text-stone-600 dark:text-stone-300">
                        {orderDetail.driver.fullName} · {orderDetail.driver.plateNumber}
                      </span>
                    ) : (
                      <span className="text-xs text-stone-500">{t('بانتظار تعيين مندوب', 'Awaiting driver assignment')}</span>
                    )}
                  </div>

                  <LiveMap
                    center={[orderDetail.order.deliveryLat, orderDetail.order.deliveryLng]}
                    markers={mapMarkers}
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
                  <div className="max-h-56 overflow-y-auto space-y-2 bg-stone-50 p-3 rounded-lg border border-stone-200">
                    {orderMessages.length === 0 ? (
                      <p className="text-xs text-stone-500 text-center py-4">{t('لا توجد رسائل بعد.', 'No messages yet.')}</p>
                    ) : (
                      orderMessages.map((m) => (
                        <div key={m.id} className="p-2.5 rounded-lg bg-white border border-stone-200 text-xs space-y-0.5">
                          <div className="font-bold text-[#0D0E11]">{m.senderName} ({m.senderRole})</div>
                          <div className="text-stone-700">{m.message}</div>
                        </div>
                      ))
                    )}
                  </div>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!chatInput.trim()) return;
                      await apiRequest(`/api/orders/${orderDetail.order.id}/messages`, {
                        method: 'POST',
                        body: { message: chatInput.trim() },
                      });
                      setChatInput('');
                      await loadOrderDetail(orderDetail.order.id);
                    }}
                    className="flex gap-2"
                  >
                    <input
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder={t('أرسل رسالة للتاجر أو المندوب...', 'Message merchant or driver...')}
                      className="flex-1 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs"
                    />
                    <button type="submit" className="px-4 py-2 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-xs font-bold cursor-pointer">
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </div>

                {/* Review Form on Delivered */}
                {orderDetail.order.status === 'DELIVERED' && !orderDetail.review && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await apiRequest(`/api/customer/orders/${orderDetail.order.id}/review`, {
                        method: 'POST',
                        body: reviewForm,
                      });
                      await loadOrderDetail(orderDetail.order.id);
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
                  <div className="space-y-2 divide-y divide-stone-100">
                    {orderDetail.items.map((item) => (
                      <div key={item.id} className="pt-2 flex justify-between text-sm">
                        <span>{item.quantity} × {isAr ? item.productNameAr : item.productNameEn}</span>
                        <span className="font-mono tabular-nums">{formatMoney(item.lineTotal, orderDetail.order.currencyCode)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="pt-3 border-t border-stone-200 space-y-1 text-sm">
                    <div className="flex justify-between text-stone-600">
                      <span>{t('المجموع الفرعي', 'Subtotal')}</span>
                      <span className="font-mono">{formatMoney(orderDetail.order.subtotal, orderDetail.order.currencyCode)}</span>
                    </div>
                    <div className="flex justify-between text-stone-600">
                      <span>{t('رسوم التوصيل', 'Delivery Fee')}</span>
                      <span className="font-mono">{formatMoney(orderDetail.order.deliveryFee, orderDetail.order.currencyCode)}</span>
                    </div>
                    {Number(orderDetail.order.discountAmount) > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>{t('الخصم', 'Discount')}</span>
                        <span className="font-mono">-{formatMoney(orderDetail.order.discountAmount, orderDetail.order.currencyCode)}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-base pt-2 border-t border-stone-200">
                      <span>{t('الإجمالي', 'Total')} ({orderDetail.order.paymentMethod})</span>
                      <span className="font-mono">{formatMoney(orderDetail.order.totalAmount, orderDetail.order.currencyCode)}</span>
                    </div>
                  </div>
                </div>

                <div className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-3">
                  <h2 className="text-base font-bold">{t('سجل الحالات الفعلي', 'Status Audit Timeline')}</h2>
                  <div className="space-y-3">
                    {orderDetail.history.map((h) => (
                      <div key={h.id} className="text-xs border-b border-stone-100 pb-2">
                        <div className="font-semibold text-[#0D0E11]">
                          {ORDER_STATUS_LABELS[h.toStatus as OrderStatus]?.[lang] ?? h.toStatus} · {h.changedByRole}
                        </div>
                        <div className="text-stone-600">{h.note}</div>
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
          <div className="max-w-md mx-auto bg-white dark:bg-[#1D202A] p-8 rounded-2xl border border-stone-200 dark:border-stone-800 space-y-5">
            <h1 className="text-2xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">
              {view === 'login' ? t('تسجيل دخول العميل — وِصَال WESAL', 'Customer Sign In — WESAL') : t('إنشاء حساب عميل جديد', 'Create Customer Account')}
            </h1>
            {authError && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">{authError}</div>}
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
                    className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
                  />
                  <input
                    value={authForm.phone}
                    onChange={(e) => setAuthForm({ ...authForm, phone: e.target.value })}
                    placeholder={t('رقم الهاتف (مثال: 9677...)', 'Phone Number')}
                    className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
                  />
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">
                    {t(
                      'للتسجيل كتاجر شريك استخدم برنامج WESAL Desktop، وللعمل كمندوب استخدم تطبيق وِصَال للمندوبين على أندرويد وiOS.',
                      'Merchant partners onboard via WESAL Desktop; Delivery Drivers register directly inside the dedicated WESAL Driver mobile app.',
                    )}{' '}
                    <button type="button" onClick={() => navigate('/downloads', 'downloads')} className="underline font-semibold text-[#0D0E11] dark:text-[#D4AF37] cursor-pointer">
                      {t('تنزيل التطبيقات', 'Downloads')}
                    </button>
                  </p>
                </>
              )}
              <input
                type="email"
                required
                value={authForm.email}
                onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                placeholder={t('البريد الإلكتروني', 'Email Address')}
                className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
              />
              <input
                type="password"
                required
                minLength={6}
                value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                placeholder={t('كلمة المرور', 'Password')}
                className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
              />
              <button
                type="submit"
                onClick={() => setAuthMode(view === 'register' ? 'register' : 'login')}
                className="w-full py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold text-sm cursor-pointer"
              >
                {view === 'login' ? t('تسجيل الدخول', 'Sign In') : t('إنشاء الحساب', 'Create Account')}
              </button>
            </form>
            <button
              type="button"
              onClick={handleGoogleLogin}
              className="w-full py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm font-semibold hover:bg-stone-50 cursor-pointer"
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
                const res = await apiRequest<{ messageAr: string; messageEn: string }>('/api/auth/forgot-password', {
                  method: 'POST',
                  body: { email: resetForm.email },
                });
                setResetRequestedMsg(isAr ? res.messageAr : res.messageEn);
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
                await apiRequest('/api/auth/reset-password', { method: 'POST', body: resetForm });
                setBannerSuccess(t('تم تحديث كلمة المرور، يمكنك تسجيل الدخول الآن.', 'Password updated. You can sign in now.'));
                navigate('/login', 'login');
              }}
              className="space-y-3 pt-4 border-t border-stone-200"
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
                <div className="flex items-center justify-between">
                  <div>
                    <h1 className="text-xl font-bold">{user.fullName}</h1>
                    <p className="text-xs text-stone-500">{user.email} · {user.phone}</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs font-semibold cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{t('خروج', 'Sign Out')}</span>
                  </button>
                </div>

                {/* Profile Update */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await apiRequest('/api/auth/profile', { method: 'PATCH', body: profileForm });
                    await loadSession();
                    setBannerSuccess(t('تم تحديث الملف الشخصي', 'Profile updated'));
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
                          await apiRequest(`/api/customer/addresses/${addr.id}`, { method: 'DELETE' });
                          await loadSession();
                        }}
                        aria-label="Delete address"
                        className="text-red-600 p-1 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleSaveAddress} className="space-y-2 pt-2 border-t border-stone-100">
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
                      <div className="text-[11px] text-stone-500">{t('الرصيد', 'Balance')}</div>
                      <div className="font-mono font-bold text-lg text-[#0D0E11]">{formatMoney(wallet?.balance ?? 0, wallet?.currencyCode)}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-stone-500">{t('النقاط', 'Points')}</div>
                      <div className="font-mono font-bold text-lg text-[#C59B27]">{loyaltyPoints}</div>
                    </div>
                  </div>
                </div>
                {walletTxs.length > 0 && (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pt-2 border-t border-stone-100">
                    {walletTxs.map((tx) => (
                      <div key={tx.id} className="flex justify-between text-xs py-1">
                        <span className="text-stone-700">{tx.note}</span>
                        <span className={`font-mono font-semibold ${tx.type === 'DEBIT' ? 'text-red-600' : 'text-emerald-700'}`}>
                          {tx.type === 'DEBIT' ? '-' : '+'}{formatMoney(tx.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Notifications */}
              <div className="p-6 bg-white dark:bg-[#1D202A] rounded-xl border border-stone-200 dark:border-stone-800 space-y-3">
                <h2 className="text-base font-bold">{t('الإشعارات', 'Notifications')}</h2>
                {notifications.length === 0 ? (
                  <p className="text-xs text-stone-500">{t('لا توجد إشعارات جديدة.', 'No notifications yet.')}</p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {notifications.map((n) => (
                      <div key={n.id} className="p-3 rounded-lg border border-stone-200 text-xs flex justify-between items-start gap-2">
                        <div>
                          <div className="font-semibold">{isAr ? n.titleAr : n.titleEn}</div>
                          <div className="text-stone-600">{isAr ? n.bodyAr : n.bodyEn}</div>
                        </div>
                        {!n.isRead && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/api/notifications/${n.id}/read`, { method: 'POST' });
                              await loadSession();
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
                    <div key={s.id} className="p-2.5 rounded-lg border border-stone-200 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-semibold">
                          {s.portal} {s.tokenJti === currentJti ? `(${t('الحالية', 'Current')})` : ''}
                        </div>
                        <div className="text-stone-500 font-mono">{s.ipAddress} · {new Date(s.createdAt).toLocaleDateString()}</div>
                      </div>
                      {!s.revokedAt ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/auth/sessions/${s.id}/revoke`, { method: 'POST' });
                            await loadSession();
                          }}
                          className="px-2.5 py-1 rounded border border-red-200 text-red-700 text-[11px] font-semibold cursor-pointer"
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
                  <div className="text-xs text-stone-500">{t('افتح تذكرة دعم وتابع ردود الإدارة مباشرة.', 'Open a ticket and view admin responses.')}</div>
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
                          <span className="font-bold text-sm text-[#0D0E11]">{tk.subject}</span>
                          <span className="px-2 py-0.5 rounded bg-stone-100 font-mono">{tk.status}</span>
                        </div>
                        <p className="text-xs text-stone-600 dark:text-stone-300">{tk.message}</p>
                        {tk.adminReply && (
                          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs">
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
                <h2 className="font-bold text-sm text-[#0D0E11]">{isAr ? item.qAr : item.qEn}</h2>
                <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">{isAr ? item.aAr : item.aEn}</p>
              </div>
            ))}
          </div>
        )}

        {view === 'contact' && (
          <div className="max-w-xl mx-auto space-y-6">
            <div className="p-6 bg-amber-50 rounded-2xl border border-amber-200 space-y-3 text-stone-800 shadow-sm">
              <h2 className="text-lg font-bold text-stone-900">{t('فريق الدعم والاتصال الرسمي', 'Official Support & Contact Team')}</h2>
              <p className="text-xs text-stone-700 leading-relaxed font-semibold">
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
                await apiRequest('/api/public/contact', { method: 'POST', body: { ...contactForm, category: 'CONTACT' } });
                setContactForm({ contactName: '', contactEmail: '', subject: '', message: '' });
                setBannerSuccess(t('تم تسجيل رسالتك في نظام التذاكر المركزي بنجاح.', 'Your message has been logged in our ticket desk.'));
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

        {view === 'downloads' && (
          <div className="max-w-6xl mx-auto space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold text-[#0D0E11] dark:text-[#FAF9F7]">{t('تطبيقات المنظومة وإصداراتها الرسمية', 'Official Ecosystem Applications & Direct Downloads')}</h1>
                <p className="text-sm text-stone-600 dark:text-stone-300 mt-1">
                  {t(
                    'تطبيقات منفصلة ومخصصة للعميل والمندوب على Android و Apple iOS بالإضافة لبرنامج ويندوز الإداري — تتحدث الروابط أدناه تلقائياً إلى أحدث إصدار على GitHub.',
                    'Dedicated standalone Customer and Driver apps for Android & Apple iOS plus Windows Desktop Console — links below sync automatically to the newest GitHub release.',
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const fresh = await apiRequest<SiteConfigDto>('/api/public/site-config?refresh=1');
                      setSiteConfig(fresh);
                      setBannerSuccess(
                        t(
                          `تم التحقق من أحدث إصدار (${fresh.appVersions?.latestTag || 'الأحدث'})`,
                          `Checked latest release (${fresh.appVersions?.latestTag || 'latest'})`,
                        ),
                      );
                    } catch {
                      // silent fallback
                    }
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs font-bold text-[#0D0E11] dark:text-[#FAF9F7] hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#C59B27]" />
                  <span>{t('تحديث الآن', 'Refresh Latest')}</span>
                </button>
                <a
                  href={String(siteConfig?.appVersions?.releasesPageUrl || 'https://github.com/m415331415331m/M/releases/latest')}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs font-bold text-[#0D0E11] dark:text-[#FAF9F7] hover:bg-stone-50 dark:hover:bg-stone-800"
                >
                  <Download className="w-3.5 h-3.5 text-[#C59B27]" />
                  <span>{t('صفحة الإصدارات على GitHub', 'GitHub Releases')}</span>
                </a>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[
                {
                  key: 'customerAndroid',
                  fallbackKey: 'mobileAndroid',
                  defaultUrl: 'https://github.com/m415331415331m/M/releases/latest/download/WESAL-Customer.apk',
                  ctaAr: 'تنزيل تطبيق العميل للأندرويد (APK)',
                  ctaEn: 'Download Customer Android (APK)',
                  fileName: 'WESAL-Customer.apk',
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
                  defaultUrl: 'https://github.com/m415331415331m/M/releases/latest/download/WESAL-Customer-iOS.ipa',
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
                  hint: t('يُثبّت على آيفون عبر AltStore أو Sideloadly أو ملف تعريف المؤسسة MDM.', 'Install on iPhone/iPad via AltStore, Sideloadly, or Apple MDM.'),
                  pkg: 'com.wesal.customer (iOS)',
                },
                {
                  key: 'driverAndroid',
                  fallbackKey: 'mobileAndroid',
                  defaultUrl: 'https://github.com/m415331415331m/M/releases/latest/download/WESAL-Driver.apk',
                  ctaAr: 'تنزيل تطبيق المندوب للأندرويد (APK)',
                  ctaEn: 'Download Driver Android (APK)',
                  fileName: 'WESAL-Driver.apk',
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
                  defaultUrl: 'https://github.com/m415331415331m/M/releases/latest/download/WESAL-Driver-iOS.ipa',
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
                  hint: t('يُثبّت على آيفون عبر AltStore أو Sideloadly أو ملف تعريف المؤسسة MDM.', 'Install on iPhone/iPad via AltStore, Sideloadly, or Apple MDM.'),
                  pkg: 'com.wesal.driver (iOS)',
                },
                {
                  key: 'desktopWindows',
                  fallbackKey: 'windowsDesktop',
                  defaultUrl: 'https://github.com/m415331415331m/M/releases/latest/download/WESAL-Desktop-Setup.exe',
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
                const rawVersions = siteConfig?.appVersions as Record<string, any> | undefined;
                const verInfo = (rawVersions?.[appItem.key] ?? rawVersions?.[appItem.fallbackKey] ?? {}) as {
                  version?: string;
                  releaseTag?: string;
                  downloadUrl?: string;
                  apkUrl?: string;
                  ipaUrl?: string;
                  installerUrl?: string;
                  fileSizeBytes?: number;
                  releaseNotes?: string;
                };
                const rawUrl = (verInfo.downloadUrl || verInfo.apkUrl || verInfo.ipaUrl || verInfo.installerUrl || appItem.defaultUrl).trim();
                const safeDownloadUrl =
                  rawUrl.startsWith('https://') || rawUrl.startsWith('http://') || rawUrl.startsWith('/')
                    ? rawUrl
                    : appItem.defaultUrl;
                const sizeMb =
                  typeof verInfo.fileSizeBytes === 'number' && verInfo.fileSizeBytes > 0
                    ? `${(verInfo.fileSizeBytes / (1024 * 1024)).toFixed(1)} MB`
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
                          <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-700">
                            {String(verInfo.releaseTag || rawVersions?.latestTag)}
                          </span>
                        )}
                      </div>
                      <h2 className="font-bold text-base text-[#0D0E11] dark:text-[#FAF9F7]">{appItem.title}</h2>
                      <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">{appItem.desc}</p>
                      <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-relaxed">{appItem.hint}</p>
                      <div className="text-xs font-mono text-stone-500 dark:text-stone-400">{appItem.pkg}</div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-stone-700 dark:text-stone-300">
                        <span>
                          {t('الإصدار:', 'Version:')} <span className="font-mono font-bold">{verInfo.version || '2.4.0'}</span>
                        </span>
                        {sizeMb && (
                          <span dir="ltr" className="font-mono text-stone-500 dark:text-stone-400">· {sizeMb}</span>
                        )}
                      </div>
                    </div>
                    <a
                      href={safeDownloadUrl}
                      download={appItem.fileName}
                      target="_blank"
                      rel="noreferrer"
                      data-testid={`download-${appItem.key}`}
                      className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-[#0D0E11] dark:bg-[#C59B27] text-[#D4AF37] dark:text-[#0D0E11] text-xs font-bold hover:bg-[#1C1E26] dark:hover:bg-[#D4AF37] transition-colors"
                    >
                      <Download className="w-4 h-4" />
                      <span>{isAr ? appItem.ctaAr : appItem.ctaEn}</span>
                    </a>
                  </div>
                );
              })}
            </div>
          </div>
        )}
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

      {/* CART & QUICK CHECKOUT DRAWER */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-end" onClick={() => setCartOpen(false)}>
          <div
            className="w-full max-w-md bg-white dark:bg-[#1D202A] text-[#141519] dark:text-[#FAF9F7] h-full flex flex-col justify-between p-6 overflow-y-auto"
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

                  <textarea
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    placeholder={t('ملاحظات للمندوب أو المتجر (اختياري)', 'Delivery notes (optional)')}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-xs"
                  />

                  {quoteData && (
                    <div className="p-4 rounded-xl bg-stone-50 dark:bg-[#14171F] border border-stone-200 dark:border-stone-800 space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span>{t('المجموع الفرعي', 'Subtotal')}</span>
                        <span className="font-mono">{formatMoney(quoteData.pricing.subtotal, quoteData.currencyCode)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>{t('التوصيل', 'Delivery')}</span>
                        <span className="font-mono">{formatMoney(quoteData.pricing.deliveryFee, quoteData.currencyCode)}</span>
                      </div>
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
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => setAuthModalOpen(false)}>
          <div
            className="bg-white dark:bg-[#1D202A] text-[#141519] dark:text-[#FAF9F7] rounded-2xl border border-stone-200 dark:border-stone-700 max-w-md w-full p-6 space-y-5"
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
                type="email"
                required
                value={authForm.email}
                onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                placeholder={t('البريد الإلكتروني', 'Email Address')}
                className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
              />
              <input
                type="password"
                required
                minLength={6}
                value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                placeholder={t('كلمة المرور', 'Password')}
                className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#14171F] text-sm"
              />
              <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold text-sm cursor-pointer">
                {authMode === 'login' ? t('دخول', 'Sign In') : t('إنشاء الحساب', 'Register')}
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
