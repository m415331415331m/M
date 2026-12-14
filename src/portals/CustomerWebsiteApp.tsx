import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Heart,
  MapPin,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { signInWithPopup, GoogleAuthProvider } from 'firebase/auth';
import { auth as firebaseAuth } from '../lib/firebase';
import { apiRequest, setInMemoryToken, subscribeRealtimeEvents } from '../lib/apiClient';
import type {
  AddressDto,
  AuthUserDto,
  CategoryDto,
  DeliveryZoneDto,
  NotificationDto,
  OrderDto,
  ProductDto,
  StatusHistoryDto,
  StoreDto,
} from '../types/ecosystem';
import { LiveMap, type MapMarkerPoint } from '../components/LiveMap';
import { ORDER_LIFECYCLE_STEPS, ORDER_STATUS_LABELS, type OrderStatus } from '../core/orderEngine';

type Lang = 'ar' | 'en';
type CustomerView = 'home' | 'store' | 'orders' | 'order-detail' | 'account';

interface CartLine {
  product: ProductDto;
  store: StoreDto;
  quantity: number;
  selectedOptionIds: string[];
}

export function CustomerWebsiteApp() {
  const [lang, setLang] = useState<Lang>('ar');
  const [view, setView] = useState<CustomerView>(() => {
    const path = window.location.pathname;
    if (path.startsWith('/store/')) return 'store';
    if (path.startsWith('/orders/')) return 'order-detail';
    if (path === '/orders') return 'orders';
    if (path === '/account') return 'account';
    return 'home';
  });

  const [selectedSlug, setSelectedSlug] = useState<string>(() => {
    const m = window.location.pathname.match(/^\/store\/([^/]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  });

  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(() => {
    const m = window.location.pathname.match(/^\/orders\/(\d+)/);
    return m ? Number(m[1]) : null;
  });

  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [zones, setZones] = useState<DeliveryZoneDto[]>([]);
  const [selectedZoneId, setSelectedZoneId] = useState<number | ''>('');
  const [stores, setStores] = useState<StoreDto[]>([]);
  const [activeType, setActiveType] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [loadingStores, setLoadingStores] = useState<boolean>(true);

  const [storeDetail, setStoreDetail] = useState<{
    store: StoreDto;
    categories: CategoryDto[];
    products: ProductDto[];
    reviews: Array<{ id: number; merchantRating: number; comment: string; createdAt: string }>;
  } | null>(null);
  const [activeCategoryId, setActiveCategoryId] = useState<number | 'all'>('all');

  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartOpen, setCartOpen] = useState<boolean>(false);
  const [couponInput, setCouponInput] = useState<string>('');
  const [quoteData, setQuoteData] = useState<{
    distanceKm: number;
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
    city: 'الرياض',
    district: 'العليا',
    street: 'طريق التحلية',
    building: '',
    lat: 24.7115,
    lng: 46.6745,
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

  const [favorites, setFavorites] = useState<StoreDto[]>([]);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authForm, setAuthForm] = useState({ email: '', password: '', fullName: '', phone: '' });
  const [authError, setAuthError] = useState('');
  const [bannerError, setBannerError] = useState('');
  const [bannerSuccess, setBannerSuccess] = useState('');

  const [reviewForm, setReviewForm] = useState({ merchantRating: 5, courierRating: 5, comment: '' });
  const [supportForm, setSupportForm] = useState({ subject: '', message: '' });

  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = isAr ? 'rtl' : 'ltr';
  }, [lang, isAr]);

  const navigate = useCallback((nextPath: string, nextView: CustomerView) => {
    window.history.pushState({}, '', nextPath);
    setView(nextView);
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
      setAddresses(session.addresses ?? []);
      if (session.addresses?.length && !selectedAddressId) {
        setSelectedAddressId(session.addresses[0].id);
      }
      const [ordRes, favRes, notifRes] = await Promise.all([
        apiRequest<{ orders: OrderDto[] }>('/api/customer/orders'),
        apiRequest<{ favorites: StoreDto[] }>('/api/customer/favorites'),
        apiRequest<{ notifications: NotificationDto[] }>('/api/notifications'),
      ]);
      setOrders(ordRes.orders ?? []);
      setFavorites(favRes.favorites ?? []);
      setNotifications(notifRes.notifications ?? []);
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

      const [zonesRes, storesRes] = await Promise.all([
        apiRequest<{ zones: DeliveryZoneDto[] }>('/api/public/zones'),
        apiRequest<{ stores: StoreDto[] }>(`/api/public/stores?${params.toString()}`),
      ]);
      setZones(zonesRes.zones ?? []);
      setStores(storesRes.stores ?? []);
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setLoadingStores(false);
    }
  }, [activeType, searchQuery, selectedZoneId]);

  const loadStoreDetail = useCallback(async (slug: string) => {
    if (!slug) return;
    try {
      const data = await apiRequest<{
        store: StoreDto;
        categories: CategoryDto[];
        products: ProductDto[];
        reviews: Array<{ id: number; merchantRating: number; comment: string; createdAt: string }>;
      }>(`/api/public/stores/${encodeURIComponent(slug)}`);
      setStoreDetail(data);
      setActiveCategoryId('all');
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }, []);

  const loadOrderDetail = useCallback(async (orderId: number) => {
    try {
      const data = await apiRequest<NonNullable<typeof orderDetail>>(`/api/customer/orders/${orderId}`);
      setOrderDetail(data);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  useEffect(() => {
    loadMarketplace();
  }, [loadMarketplace]);

  useEffect(() => {
    if (view === 'store' && selectedSlug) {
      loadStoreDetail(selectedSlug);
    }
  }, [view, selectedSlug, loadStoreDetail]);

  useEffect(() => {
    if (view === 'order-detail' && selectedOrderId) {
      loadOrderDetail(selectedOrderId);
    }
  }, [view, selectedOrderId, loadOrderDetail]);

  useEffect(() => {
    const unsub = subscribeRealtimeEvents((eventName, payload) => {
      if (
        eventName === 'order:status_changed' ||
        eventName === 'driver:location_updated' ||
        eventName === 'order:reassigned'
      ) {
        if (user) {
          apiRequest<{ orders: OrderDto[] }>('/api/customer/orders')
            .then((r) => setOrders(r.orders ?? []))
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
  }, [user, view, selectedOrderId, selectedSlug, loadOrderDetail, loadMarketplace, loadStoreDetail]);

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

  const addToCart = (product: ProductDto, store: StoreDto) => {
    if (cart.length > 0 && cart[0].store.id !== store.id) {
      setCart([{ product, store, quantity: 1, selectedOptionIds: [] }]);
      setBannerSuccess(
        t('تم تحديث السلة لمتجر واحد: ', 'Cart switched to single store: ') + (isAr ? store.nameAr : store.nameEn),
      );
      setCartOpen(true);
      return;
    }

    setCart((prev) => {
      const idx = prev.findIndex((p) => p.product.id === product.id);
      if (idx >= 0) {
        return prev.map((item, i) => (i === idx ? { ...item, quantity: item.quantity + 1 } : item));
      }
      return [...prev, { product, store, quantity: 1, selectedOptionIds: [] }];
    });
    setCartOpen(true);
  };

  const updateCartQty = (productId: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.product.id === productId ? { ...c, quantity: c.quantity + delta } : c))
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
          body: { email: authForm.email, password: authForm.password },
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

    setCheckoutBusy(true);
    setBannerError('');
    try {
      const useSaved = Boolean(selectedAddressId);
      const res = await apiRequest<{ order: OrderDto }>('/api/customer/orders', {
        method: 'POST',
        body: {
          storeId: cart[0].store.id,
          addressId: useSaved ? Number(selectedAddressId) : undefined,
          deliveryAddressText: useSaved
            ? undefined
            : `${inlineAddress.city} - ${inlineAddress.district} - ${inlineAddress.street} ${inlineAddress.building}`,
          deliveryLat: useSaved ? undefined : inlineAddress.lat,
          deliveryLng: useSaved ? undefined : inlineAddress.lng,
          paymentMethod: 'COD',
          couponCode: couponInput.trim() || undefined,
          notes: orderNotes.trim() || undefined,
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
      navigate(`/orders/${res.order.id}`, 'order-detail');
      setBannerSuccess(t(`تم إنشاء الطلب ${res.order.orderNumber} بنجاح`, `Order ${res.order.orderNumber} created`));
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleReorder = async (orderId: number) => {
    try {
      const data = await apiRequest<{
        store: StoreDto;
        cartItems: Array<{ product: ProductDto; quantity: number; selectedOptionIds: string[] }>;
      }>(`/api/customer/orders/${orderId}/reorder`, { method: 'POST' });
      if (!data.store || data.cartItems.length === 0) {
        setBannerError(t('المنتجات غير متوفرة حالياً لإعادة الطلب', 'Items are currently unavailable for reorder'));
        return;
      }
      setCart(
        data.cartItems.map((ci) => ({
          product: ci.product,
          store: data.store,
          quantity: ci.quantity,
          selectedOptionIds: ci.selectedOptionIds,
        })),
      );
      setCartOpen(true);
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
    if (
      orderDetail.driver &&
      orderDetail.driver.currentLat !== null &&
      orderDetail.driver.currentLng !== null
    ) {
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
    { id: 'all', ar: 'الكل', en: 'All' },
    { id: 'restaurant', ar: 'المطاعم', en: 'Restaurants' },
    { id: 'grocery', ar: 'التموينات', en: 'Groceries' },
    { id: 'pharmacy', ar: 'الصيدليات', en: 'Pharmacies' },
  ];

  return (
    <div className="min-h-screen bg-[#FAF9F7] text-[#141519] flex flex-col">
      {/* Strictly 3-Zone Top Navigation Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-stone-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigate('/', 'home');
            }}
            className="text-xl font-bold tracking-tight text-[#0D0E11] whitespace-nowrap shrink-0"
          >
            {t('مواصل الذهبية', 'MAWASIL GOLD')}
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-stone-600">
            <button
              type="button"
              onClick={() => navigate('/', 'home')}
              className={`hover:text-[#0D0E11] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'home' || view === 'store' ? 'text-[#0D0E11] underline underline-offset-8 decoration-[#C59B27]' : ''
              }`}
            >
              {t('المتاجر', 'Stores')}
            </button>
            <button
              type="button"
              onClick={() => navigate('/orders', 'orders')}
              className={`hover:text-[#0D0E11] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'orders' || view === 'order-detail' ? 'text-[#0D0E11] underline underline-offset-8 decoration-[#C59B27]' : ''
              }`}
            >
              {t('طلباتي', 'My Orders')}
            </button>
            <button
              type="button"
              onClick={() => (user ? navigate('/account', 'account') : setAuthModalOpen(true))}
              className={`hover:text-[#0D0E11] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'account' ? 'text-[#0D0E11] underline underline-offset-8 decoration-[#C59B27]' : ''
              }`}
            >
              {user ? user.fullName : t('حسابي', 'Account')}
            </button>
            <button
              type="button"
              onClick={() => setLang(isAr ? 'en' : 'ar')}
              className="hover:text-[#0D0E11] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAr ? 'English' : 'العربية'}
            </button>
          </nav>

          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0D0E11] text-[#FAF9F7] text-sm font-semibold hover:bg-[#1E2027] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4 text-[#D4AF37]" />
            <span>{t('السلة', 'Cart')}</span>
            <span className="font-mono tabular-nums text-[#D4AF37]">({totalCartItems})</span>
          </button>
        </div>
      </header>

      {/* Mobile Compact Bottom Nav */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-stone-200 flex justify-around py-2 px-2">
        <button type="button" onClick={() => navigate('/', 'home')} className="text-xs font-semibold px-3 py-1.5 cursor-pointer">
          {t('المتاجر', 'Stores')}
        </button>
        <button type="button" onClick={() => navigate('/orders', 'orders')} className="text-xs font-semibold px-3 py-1.5 cursor-pointer">
          {t('طلباتي', 'Orders')}
        </button>
        <button
          type="button"
          onClick={() => (user ? navigate('/account', 'account') : setAuthModalOpen(true))}
          className="text-xs font-semibold px-3 py-1.5 cursor-pointer"
        >
          {t('حسابي', 'Account')}
        </button>
        <button type="button" onClick={() => setLang(isAr ? 'en' : 'ar')} className="text-xs font-semibold px-3 py-1.5 cursor-pointer">
          {isAr ? 'EN' : 'AR'}
        </button>
      </div>

      {/* Feedback Alerts */}
      {(bannerError || bannerSuccess) && (
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-8 pt-4">
          {bannerError && (
            <div className="flex items-center justify-between p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
              <span>{bannerError}</span>
              <button type="button" onClick={() => setBannerError('')} aria-label="Dismiss error" className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {bannerSuccess && (
            <div className="flex items-center justify-between p-3 rounded-lg bg-amber-50 border border-amber-300 text-stone-900 text-sm">
              <span>{bannerSuccess}</span>
              <button type="button" onClick={() => setBannerSuccess('')} aria-label="Dismiss notice" className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-8 pb-24 md:pb-12">
        {/* HOME VIEW */}
        {view === 'home' && (
          <div className="space-y-12">
            {/* Editorial Split Hero */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-[#0D0E11] text-[#FAF9F7] rounded-2xl overflow-hidden border border-stone-800">
              <div className="lg:col-span-7 p-8 sm:p-12 flex flex-col justify-center space-y-6">
                <p className="text-xs font-medium tracking-wide text-[#D4AF37]">
                  {t('الرياض · توصيل سريع من المتاجر المعتمدة', 'Riyadh · Express Delivery from Verified Partners')}
                </p>
                <h1 className="text-3xl sm:text-5xl font-bold leading-tight text-balance">
                  {t('كل ما تحتاجه من أرقى المطاعم والتموينات والصيدليات إلى بابك', 'Signature dining, fresh markets, and pharmacy care delivered to your door')}
                </h1>
                <p className="text-stone-300 text-base max-w-xl leading-relaxed">
                  {t(
                    'اطلب الآن بالدفع عند الاستلام أو البطاقة وتابع حالة طلبك خطوة بخطوة فور توفر تحديثات المندوب الفعلية.',
                    'Order now with Cash on Delivery and track every verified milestone from kitchen prep to doorstep.',
                  )}
                </p>

                <div className="flex flex-col sm:flex-row gap-3 pt-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-stone-400 absolute top-1/2 -translate-y-1/2 start-3.5" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t('ابحث عن مطعم أو صيدلية أو تموينات...', 'Search stores, grills, coffee, pharmacy...')}
                      className="w-full ps-10 pe-4 py-3 rounded-lg bg-white text-[#141519] text-sm focus:outline-none focus:ring-2 focus:ring-[#D4AF37]"
                    />
                  </div>
                  <select
                    aria-label={t('نطاق التوصيل', 'Delivery Zone')}
                    value={selectedZoneId}
                    onChange={(e) => setSelectedZoneId(e.target.value ? Number(e.target.value) : '')}
                    className="px-4 py-3 rounded-lg bg-[#191B20] border border-stone-700 text-sm text-[#FAF9F7]"
                  >
                    <option value="">{t('جميع مناطق الرياض', 'All Riyadh Zones')}</option>
                    {zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {isAr ? z.nameAr : z.nameEn}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="lg:col-span-5 min-h-[260px] lg:min-h-full relative">
                <img
                  src="/src/assets/images/hero_mawasil_delivery_1797203239677.jpg"
                  alt={t('توصيل مواصل الذهبية', 'MAWASIL GOLD Delivery')}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </section>

            {/* Category Filters & Stores Grid */}
            <section className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-200 pb-4">
                <div>
                  <h2 className="text-2xl font-bold text-[#0D0E11]">{t('المتاجر المعتمدة', 'Verified Partner Stores')}</h2>
                  <p className="text-sm text-stone-500 mt-1">
                    {t('تصفح المتاجر المتاحة حالياً واطلع على الأسعار ورسوم التوصيل الشفافة', 'Browse open partners with transparent delivery fees')}
                  </p>
                </div>

                <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-lg self-start">
                  {typeTabs.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveType(tab.id)}
                      className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        activeType === tab.id ? 'bg-white text-[#0D0E11] shadow-sm' : 'text-stone-600 hover:text-[#0D0E11]'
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
                    <div key={n} className="h-80 rounded-xl bg-stone-200/70 animate-pulse" />
                  ))}
                </div>
              ) : stores.length === 0 ? (
                <div className="p-12 text-center bg-white rounded-xl border border-stone-200">
                  <p className="text-stone-600">{t('لا توجد متاجر مطابقة لبحثك حالياً.', 'No stores match your current filter.')}</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {stores.map((store) => {
                    const isFav = favorites.some((f) => f.id === store.id);
                    return (
                      <article
                        key={store.id}
                        className="bg-white rounded-xl border border-stone-200 overflow-hidden flex flex-col hover:border-[#C59B27] transition-colors"
                      >
                        <div className="aspect-[4/3] relative bg-stone-100 overflow-hidden">
                          <img
                            src={store.imageUrl || '/src/assets/images/store_riyadh_grill_1797203239927.jpg'}
                            alt={isAr ? store.nameAr : store.nameEn}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => toggleFavorite(store.id)}
                            aria-label={t('إضافة إلى المفضلة', 'Toggle favorite')}
                            className="absolute top-3 end-3 w-9 h-9 rounded-full bg-white/95 flex items-center justify-center border border-stone-200 text-stone-700 hover:text-red-600 cursor-pointer"
                          >
                            <Heart className={`w-4 h-4 ${isFav ? 'fill-red-600 text-red-600' : ''}`} />
                          </button>
                        </div>

                        <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2 text-xs text-stone-500">
                              <span>
                                {store.type === 'restaurant'
                                  ? t('مطعم', 'Restaurant')
                                  : store.type === 'grocery'
                                    ? t('تموينات', 'Grocery')
                                    : store.type === 'pharmacy'
                                      ? t('صيدلية', 'Pharmacy')
                                      : t('متجر', 'Retail')}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{store.ratingAvg} ★</span>
                              <span aria-hidden="true">·</span>
                              <span>{store.isOpen ? t('مفتوح الآن', 'Open Now') : t('مغلق', 'Closed')}</span>
                            </div>
                            <h3 className="text-lg font-bold text-[#0D0E11]">{isAr ? store.nameAr : store.nameEn}</h3>
                            <p className="text-sm text-stone-600 line-clamp-2">
                              {isAr ? store.descriptionAr : store.descriptionEn}
                            </p>
                          </div>

                          <div className="pt-3 border-t border-stone-100 flex items-center justify-between gap-4">
                            <div className="text-xs text-stone-500 font-mono tabular-nums">
                              {t('توصيل', 'Fee')}: {store.deliveryFee} {t('ر.س', 'SAR')} · {store.prepTimeMins} {t('د', 'min')}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedSlug(store.slug);
                                navigate(`/store/${store.slug}`, 'store');
                              }}
                              className="px-4 py-2 rounded-lg bg-[#0D0E11] text-[#FAF9F7] text-xs font-semibold hover:bg-[#C59B27] hover:text-[#0D0E11] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {t('تصفح القائمة', 'Browse Menu')}
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* STORE DETAIL VIEW */}
        {view === 'store' && storeDetail && (
          <div className="space-y-8">
            <button
              type="button"
              onClick={() => navigate('/', 'home')}
              className="inline-flex items-center gap-2 text-sm font-medium text-stone-600 hover:text-[#0D0E11] cursor-pointer"
            >
              {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
              <span>{t('العودة إلى المتاجر', 'Back to Stores')}</span>
            </button>

            <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
              <div className="lg:col-span-5 aspect-[4/3] lg:aspect-auto bg-stone-100">
                <img
                  src={storeDetail.store.imageUrl}
                  alt={isAr ? storeDetail.store.nameAr : storeDetail.store.nameEn}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center space-y-4">
                <div className="flex items-center gap-2 text-xs text-stone-500">
                  <span>{storeDetail.store.city}</span>
                  <span aria-hidden="true">·</span>
                  <span>{storeDetail.store.workingHours}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{storeDetail.store.ratingAvg} ★</span>
                </div>
                <h1 className="text-3xl font-bold text-[#0D0E11]">
                  {isAr ? storeDetail.store.nameAr : storeDetail.store.nameEn}
                </h1>
                <p className="text-stone-600 text-sm leading-relaxed">
                  {isAr ? storeDetail.store.descriptionAr : storeDetail.store.descriptionEn}
                </p>
                <div className="flex flex-wrap gap-6 pt-2 text-sm text-stone-700 font-mono tabular-nums">
                  <span>{t('رسوم التوصيل', 'Delivery Fee')}: {storeDetail.store.deliveryFee} {t('ر.س', 'SAR')}</span>
                  <span>{t('الحد الأدنى', 'Min Order')}: {storeDetail.store.minOrderAmount} {t('ر.س', 'SAR')}</span>
                  <span>{t('وقت التحضير', 'Prep')}: {storeDetail.store.prepTimeMins} {t('دقيقة', 'mins')}</span>
                </div>
              </div>
            </div>

            {/* Category Tabs */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setActiveCategoryId('all')}
                className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  activeCategoryId === 'all' ? 'bg-[#0D0E11] text-white' : 'bg-white border border-stone-200 text-stone-700'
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
                    activeCategoryId === c.id ? 'bg-[#0D0E11] text-white' : 'bg-white border border-stone-200 text-stone-700'
                  }`}
                >
                  {isAr ? c.nameAr : c.nameEn}
                </button>
              ))}
            </div>

            {/* Products Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredProducts.map((product) => (
                <div key={product.id} className="bg-white rounded-xl border border-stone-200 overflow-hidden flex flex-col">
                  <div className="aspect-[4/3] bg-stone-100">
                    <img
                      src={product.imageUrl || storeDetail.store.imageUrl}
                      alt={isAr ? product.nameAr : product.nameEn}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs text-stone-500">
                        <span>{product.isAvailable && product.stockQty > 0 ? t('متوفر', 'In Stock') : t('نفد المخزون', 'Out of Stock')}</span>
                        <span className="font-mono tabular-nums">{t('المتبقي', 'Qty')}: {product.stockQty}</span>
                      </div>
                      <h3 className="text-base font-bold text-[#0D0E11]">{isAr ? product.nameAr : product.nameEn}</h3>
                      <p className="text-xs text-stone-600 line-clamp-2">{isAr ? product.descriptionAr : product.descriptionEn}</p>
                    </div>

                    <div className="pt-3 border-t border-stone-100 flex items-center justify-between">
                      <div className="font-mono tabular-nums font-bold text-[#0D0E11]">
                        {product.price} {t('ر.س', 'SAR')}
                      </div>
                      <button
                        type="button"
                        disabled={!product.isAvailable || product.stockQty <= 0}
                        onClick={() => addToCart(product, storeDetail.store)}
                        className="px-4 py-2 rounded-lg bg-[#C59B27] text-[#0D0E11] text-xs font-bold hover:bg-[#B0881D] disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {t('أضف للسلة', 'Add to Cart')}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ORDERS LIST VIEW */}
        {view === 'orders' && (
          <div className="space-y-6">
            <h1 className="text-2xl font-bold text-[#0D0E11]">{t('سجل الطلبات والمتابعة', 'Order History & Live Tracking')}</h1>
            {!user ? (
              <div className="p-8 bg-white rounded-xl border border-stone-200 text-center space-y-4">
                <p className="text-stone-600">{t('يرجى تسجيل الدخول لمتابعة طلباتك وإعادة الطلب.', 'Please sign in to view and track your orders.')}</p>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="px-6 py-2.5 rounded-lg bg-[#0D0E11] text-white text-sm font-semibold cursor-pointer"
                >
                  {t('تسجيل الدخول', 'Sign In')}
                </button>
              </div>
            ) : orders.length === 0 ? (
              <div className="p-8 bg-white rounded-xl border border-stone-200 text-center">
                <p className="text-stone-600">{t('لا توجد طلبات حتى الآن.', 'No orders placed yet.')}</p>
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((ord) => (
                  <div key={ord.id} className="p-5 bg-white rounded-xl border border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs text-stone-500">
                        <span className="font-mono tabular-nums font-semibold text-[#0D0E11]">{ord.orderNumber}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {ORDER_STATUS_LABELS[ord.status as OrderStatus]?.[lang] ?? ord.status}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{new Date(ord.createdAt).toLocaleString(isAr ? 'ar-SA' : 'en-US')}</span>
                      </div>
                      <h3 className="text-base font-bold text-[#0D0E11]">
                        {ord.store ? (isAr ? ord.store.nameAr : ord.store.nameEn) : t('متجر مواصل', 'MAWASIL Store')}
                      </h3>
                      <p className="text-xs text-stone-600">{ord.deliveryAddressText}</p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono tabular-nums font-bold text-sm">
                        {ord.totalAmount} {t('ر.س', 'SAR')}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedOrderId(ord.id);
                          navigate(`/orders/${ord.id}`, 'order-detail');
                        }}
                        className="px-4 py-2 rounded-lg bg-[#0D0E11] text-white text-xs font-semibold cursor-pointer"
                      >
                        {t('تتبع الطلب', 'Track Order')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReorder(ord.id)}
                        className="px-4 py-2 rounded-lg border border-stone-300 text-xs font-semibold hover:bg-stone-50 cursor-pointer"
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

        {/* ORDER TRACKING DETAIL VIEW */}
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
                <div className="p-6 bg-white rounded-xl border border-stone-200 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs text-stone-500 font-mono tabular-nums">{orderDetail.order.orderNumber}</p>
                      <h1 className="text-xl font-bold text-[#0D0E11]">
                        {ORDER_STATUS_LABELS[orderDetail.order.status as OrderStatus]?.[lang] ?? orderDetail.order.status}
                      </h1>
                    </div>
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
                <div className="p-6 bg-white rounded-xl border border-stone-200 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold">{t('خريطة التوصيل المباشرة', 'Live Delivery Map')}</h2>
                    {orderDetail.driver ? (
                      <span className="text-xs text-stone-600">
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
                    <p className="text-xs text-stone-500">
                      {t(
                        'لم يرسل تطبيق المندوب إحداثيات GPS الفعلية حتى الآن. ستظهر فور بدء المندوب بالمشاركة.',
                        'No real GPS coordinates received from MAWASIL DRIVER yet. Position will appear once the driver shares live GPS.',
                      )}
                    </p>
                  )}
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
                    className="p-6 bg-white rounded-xl border border-stone-200 space-y-4"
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
                          className="w-full px-3 py-2 border border-stone-300 rounded-lg"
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
                          className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                        />
                      </label>
                    </div>
                    <textarea
                      value={reviewForm.comment}
                      onChange={(e) => setReviewForm({ ...reviewForm, comment: e.target.value })}
                      placeholder={t('اكتب ملاحظتك...', 'Write your review...')}
                      className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
                    />
                    <button type="submit" className="px-4 py-2 rounded-lg bg-[#0D0E11] text-white text-xs font-semibold cursor-pointer">
                      {t('إرسال التقييم', 'Submit Review')}
                    </button>
                  </form>
                )}
              </div>

              {/* Order Summary & Timeline */}
              <div className="lg:col-span-5 space-y-6">
                <div className="p-6 bg-white rounded-xl border border-stone-200 space-y-4">
                  <h2 className="text-base font-bold">{t('تفاصيل الفاتورة', 'Order Receipt')}</h2>
                  <div className="space-y-2 divide-y divide-stone-100">
                    {orderDetail.items.map((item) => (
                      <div key={item.id} className="pt-2 flex justify-between text-sm">
                        <span>
                          {item.quantity} × {isAr ? item.productNameAr : item.productNameEn}
                        </span>
                        <span className="font-mono tabular-nums">{item.lineTotal} {t('ر.س', 'SAR')}</span>
                      </div>
                    ))}
                  </div>
                  <div className="pt-3 border-t border-stone-200 space-y-1 text-sm">
                    <div className="flex justify-between text-stone-600">
                      <span>{t('المجموع الفرعي', 'Subtotal')}</span>
                      <span className="font-mono tabular-nums">{orderDetail.order.subtotal}</span>
                    </div>
                    <div className="flex justify-between text-stone-600">
                      <span>{t('رسوم التوصيل', 'Delivery Fee')}</span>
                      <span className="font-mono tabular-nums">{orderDetail.order.deliveryFee}</span>
                    </div>
                    {Number(orderDetail.order.discountAmount) > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>{t('الخصم', 'Discount')}</span>
                        <span className="font-mono tabular-nums">-{orderDetail.order.discountAmount}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-base pt-2 border-t border-stone-200">
                      <span>{t('الإجمالي', 'Total')} ({orderDetail.order.paymentMethod})</span>
                      <span className="font-mono tabular-nums">{orderDetail.order.totalAmount} {t('ر.س', 'SAR')}</span>
                    </div>
                  </div>
                </div>

                <div className="p-6 bg-white rounded-xl border border-stone-200 space-y-3">
                  <h2 className="text-base font-bold">{t('سجل الحالات الفعلي', 'Status Audit Timeline')}</h2>
                  <div className="space-y-3">
                    {orderDetail.history.map((h) => (
                      <div key={h.id} className="text-xs border-b border-stone-100 pb-2">
                        <div className="font-semibold text-[#0D0E11]">
                          {ORDER_STATUS_LABELS[h.toStatus as OrderStatus]?.[lang] ?? h.toStatus} · {h.changedByRole}
                        </div>
                        <div className="text-stone-600">{h.note}</div>
                        <div className="text-stone-400 font-mono tabular-nums">
                          {new Date(h.createdAt).toLocaleString(isAr ? 'ar-SA' : 'en-US')}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ACCOUNT VIEW */}
        {view === 'account' && user && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-6">
              <div className="p-6 bg-white rounded-xl border border-stone-200 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h1 className="text-xl font-bold">{user.fullName}</h1>
                    <p className="text-xs text-stone-500">{user.email} · {user.phone}</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="px-3 py-1.5 rounded-lg border border-stone-300 text-xs font-semibold cursor-pointer"
                  >
                    {t('تسجيل الخروج', 'Sign Out')}
                  </button>
                </div>
              </div>

              {/* Saved Addresses */}
              <div className="p-6 bg-white rounded-xl border border-stone-200 space-y-4">
                <h2 className="text-base font-bold">{t('عناوين التوصيل المحفوظة', 'Saved Delivery Addresses')}</h2>
                <div className="space-y-2">
                  {addresses.map((addr) => (
                    <div key={addr.id} className="p-3 rounded-lg bg-stone-50 border border-stone-200 flex items-center justify-between text-xs">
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
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      value={inlineAddress.district}
                      onChange={(e) => setInlineAddress({ ...inlineAddress, district: e.target.value })}
                      placeholder={t('الحي', 'District')}
                      className="px-3 py-2 border border-stone-300 rounded-lg text-xs"
                    />
                    <input
                      required
                      value={inlineAddress.street}
                      onChange={(e) => setInlineAddress({ ...inlineAddress, street: e.target.value })}
                      placeholder={t('الشارع', 'Street')}
                      className="px-3 py-2 border border-stone-300 rounded-lg text-xs"
                    />
                  </div>
                  <button type="submit" className="w-full py-2 rounded-lg bg-[#0D0E11] text-white text-xs font-semibold cursor-pointer">
                    {t('حفظ العنوان الجديد', 'Save New Address')}
                  </button>
                </form>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-6">
              <div className="p-6 bg-white rounded-xl border border-stone-200 space-y-3">
                <h2 className="text-base font-bold">{t('الإشعارات', 'Notifications')}</h2>
                {notifications.length === 0 ? (
                  <p className="text-xs text-stone-500">{t('لا توجد إشعارات جديدة.', 'No notifications yet.')}</p>
                ) : (
                  <div className="space-y-2">
                    {notifications.map((n) => (
                      <div key={n.id} className="p-3 rounded-lg border border-stone-200 text-xs">
                        <div className="font-semibold">{isAr ? n.titleAr : n.titleEn}</div>
                        <div className="text-stone-600">{isAr ? n.bodyAr : n.bodyEn}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiRequest('/api/support/tickets', { method: 'POST', body: supportForm });
                  setSupportForm({ subject: '', message: '' });
                  setBannerSuccess(t('تم إرسال تذكرة الدعم بنجاح', 'Support ticket submitted'));
                }}
                className="p-6 bg-white rounded-xl border border-stone-200 space-y-3"
              >
                <h2 className="text-base font-bold">{t('خدمة العملاء والدعم', 'Customer Support')}</h2>
                <input
                  required
                  value={supportForm.subject}
                  onChange={(e) => setSupportForm({ ...supportForm, subject: e.target.value })}
                  placeholder={t('موضوع التذكرة', 'Ticket Subject')}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
                />
                <textarea
                  required
                  value={supportForm.message}
                  onChange={(e) => setSupportForm({ ...supportForm, message: e.target.value })}
                  placeholder={t('اشرح طلب المساعدة...', 'Describe your issue...')}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
                />
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#0D0E11] text-white text-xs font-semibold cursor-pointer">
                  {t('إرسال تذكرة', 'Submit Ticket')}
                </button>
              </form>
            </div>
          </div>
        )}
      </main>

      {/* Quiet Footer with Clean Portal Links */}
      <footer className="bg-[#0D0E11] text-stone-400 border-t border-stone-800 py-8 px-4 sm:px-8">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <span>© {new Date().getFullYear()} {t('منظومة مواصل الذهبية', 'MAWASIL GOLD Ecosystem')}</span>
          <div className="flex items-center gap-6">
            <a href="/merchant" className="hover:text-[#D4AF37] transition-colors">
              {t('بوابة التاجر المستقلة', 'Merchant Portal')}
            </a>
            <a href="/admin" className="hover:text-[#D4AF37] transition-colors">
              {t('بوابة الإدارة العليا', 'Admin Console')}
            </a>
          </div>
        </div>
      </footer>

      {/* CART & CHECKOUT DRAWER */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
          <div className="w-full max-w-md bg-white h-full flex flex-col justify-between p-6 overflow-y-auto">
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
                    {cart.map((line) => (
                      <div key={line.product.id} className="p-3 rounded-lg border border-stone-200 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold">{isAr ? line.product.nameAr : line.product.nameEn}</div>
                          <div className="text-xs text-stone-500 font-mono tabular-nums">
                            {line.product.price} {t('ر.س', 'SAR')}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => updateCartQty(line.product.id, -1)}
                            className="w-7 h-7 rounded border border-stone-300 flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="font-mono tabular-nums text-sm w-5 text-center">{line.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(line.product.id, 1)}
                            className="w-7 h-7 rounded border border-stone-300 flex items-center justify-center cursor-pointer"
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
                      placeholder="MAWASIL20"
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm font-mono uppercase"
                    />
                    {quoteData?.pricing.couponMessageAr && (
                      <p className="text-xs text-stone-600">
                        {isAr ? quoteData.pricing.couponMessageAr : quoteData.pricing.couponMessageEn}
                      </p>
                    )}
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
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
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
                          className="px-3 py-2 rounded-lg border border-stone-300 text-xs"
                        />
                        <input
                          required
                          value={inlineAddress.street}
                          onChange={(e) => setInlineAddress({ ...inlineAddress, street: e.target.value })}
                          placeholder={t('الشارع', 'Street')}
                          className="px-3 py-2 rounded-lg border border-stone-300 text-xs"
                        />
                      </div>
                    )}
                  </div>

                  <textarea
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    placeholder={t('ملاحظات للمندوب أو المتجر (اختياري)', 'Delivery notes (optional)')}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 text-xs"
                  />

                  {quoteData && (
                    <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span>{t('المجموع الفرعي', 'Subtotal')}</span>
                        <span className="font-mono tabular-nums">{quoteData.pricing.subtotal.toFixed(2)} {t('ر.س', 'SAR')}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>{t('التوصيل', 'Delivery')}</span>
                        <span className="font-mono tabular-nums">{quoteData.pricing.deliveryFee.toFixed(2)} {t('ر.س', 'SAR')}</span>
                      </div>
                      {quoteData.pricing.discountAmount > 0 && (
                        <div className="flex justify-between text-emerald-700">
                          <span>{t('الخصم', 'Discount')}</span>
                          <span className="font-mono tabular-nums">-{quoteData.pricing.discountAmount.toFixed(2)} {t('ر.س', 'SAR')}</span>
                        </div>
                      )}
                      <div className="flex justify-between font-bold text-sm pt-2 border-t border-stone-200">
                        <span>{t('الدفع عند الاستلام (الإجمالي)', 'Cash on Delivery Total')}</span>
                        <span className="font-mono tabular-nums">{quoteData.pricing.totalAmount.toFixed(2)} {t('ر.س', 'SAR')}</span>
                      </div>
                    </div>
                  )}
                </form>
              )}
            </div>

            {cart.length > 0 && (
              <div className="pt-4 border-t border-stone-200">
                <button
                  type="submit"
                  form="checkout-form"
                  disabled={checkoutBusy}
                  className="w-full py-3 rounded-xl bg-[#0D0E11] text-[#D4AF37] font-bold text-sm hover:bg-[#1E2027] disabled:opacity-50 cursor-pointer"
                >
                  {checkoutBusy
                    ? t('جاري تأكيد الطلب...', 'Submitting order...')
                    : user
                    ? t('تأكيد الطلب (الدفع عند الاستلام)', 'Place COD Order')
                    : t('سجل الدخول لإتمام الطلب', 'Sign In to Checkout')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CUSTOMER AUTH MODAL */}
      {authModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 max-w-md w-full p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#0D0E11]">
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
                    className="w-full px-3 py-2.5 rounded-lg border border-stone-300 text-sm"
                  />
                  <input
                    value={authForm.phone}
                    onChange={(e) => setAuthForm({ ...authForm, phone: e.target.value })}
                    placeholder={t('رقم الجوال', 'Phone Number')}
                    className="w-full px-3 py-2.5 rounded-lg border border-stone-300 text-sm"
                  />
                </>
              )}
              <input
                type="email"
                required
                value={authForm.email}
                onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                placeholder={t('البريد الإلكتروني', 'Email Address')}
                className="w-full px-3 py-2.5 rounded-lg border border-stone-300 text-sm"
              />
              <input
                type="password"
                required
                minLength={6}
                value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                placeholder={t('كلمة المرور', 'Password')}
                className="w-full px-3 py-2.5 rounded-lg border border-stone-300 text-sm"
              />
              <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold text-sm cursor-pointer">
                {authMode === 'login' ? t('دخول', 'Sign In') : t('إنشاء الحساب', 'Register')}
              </button>
            </form>

            <button
              type="button"
              onClick={handleGoogleLogin}
              className="w-full py-2.5 rounded-lg border border-stone-300 text-sm font-semibold hover:bg-stone-50 cursor-pointer"
            >
              {t('المتابعة بحساب Google', 'Continue with Google')}
            </button>

            <div className="text-center text-xs text-stone-600">
              {authMode === 'login' ? (
                <button type="button" onClick={() => setAuthMode('register')} className="underline cursor-pointer">
                  {t('ليس لديك حساب؟ سجل الآن', 'New here? Create an account')}
                </button>
              ) : (
                <button type="button" onClick={() => setAuthMode('login')} className="underline cursor-pointer">
                  {t('لديك حساب مسبق؟ تسجيل الدخول', 'Already have an account? Sign in')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
