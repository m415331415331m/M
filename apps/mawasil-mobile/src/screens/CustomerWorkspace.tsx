import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Image,
  ImageBackground,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  FileText,
  Fingerprint,
  Grid,
  Heart,
  Home,
  KeyRound,
  LogOut,
  MapPin,
  MessageCircle,
  Minus,
  Navigation,
  Package,
  Pill,
  Plus,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  ShoppingBasket,
  Star,
  Store as StoreIcon,
  Tag,
  Trash2,
  User,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react-native';
import { mobileApi } from '../api/client';
import type { BiometricCapabilities, StoredBiometricConfig } from '../services/biometrics';
import {
  getImageSource,
  getOrderStatusLabel,
  getStoreFallbackImage,
  ORDER_STATUS_LABELS,
  PALETTE,
  UI_IMAGES,
} from '../theme';
import {
  Address,
  AuthUser,
  CustomerOrder,
  CustomerTabKey,
  DeliveryZone,
  formatMoneyApp,
  Lang,
  OrderMessage,
  Product,
  ProductOption,
  QuotePreview,
  SessionRecord,
  SiteConfig,
  Store,
  StoreCategory,
  StoreReview,
  WalletTx,
} from '../types';
import { AuthGate } from './AuthGate';

interface CustomerWorkspaceProps {
  lang: Lang;
  siteConfig: SiteConfig | null;
  zones: DeliveryZone[];
  selectedCity: string;
  setSelectedCity: (c: string) => void;
  searchText: string;
  setSearchText: (s: string) => void;
  categoryFilter: string;
  setCategoryFilter: (c: string) => void;
  sortBy: 'rating' | 'deliveryFee' | 'prepTime';
  setSortBy: (s: 'rating' | 'deliveryFee' | 'prepTime') => void;
  openOnly: boolean;
  setOpenOnly: (fn: (v: boolean) => boolean) => void;
  user: AuthUser | null;
  stores: Store[];
  favorites: Store[];
  orders: CustomerOrder[];
  addresses: Address[];
  notifications: Array<{ id: number; titleAr: string; titleEn: string; bodyAr: string; bodyEn: string; isRead: boolean }>;
  walletBalance: number;
  loyaltyPoints: number;
  walletTxs: WalletTx[];
  sessionsList: SessionRecord[];
  tickets: Array<{ id: number; subject: string; status: string; adminReply?: string }>;
  cart: Array<{ product: Product; store: Store; quantity: number; selectedOptionIds: string[] }>;
  setCart: React.Dispatch<React.SetStateAction<Array<{ product: Product; store: Store; quantity: number; selectedOptionIds: string[] }>>>;
  cartModalVisible: boolean;
  setCartModalVisible: (v: boolean) => void;
  activeTab: CustomerTabKey;
  setActiveTab: (t: CustomerTabKey) => void;
  bioCaps: BiometricCapabilities | null;
  storedBio: StoredBiometricConfig | null;
  rememberMePref: boolean;
  onToggleRememberMe: (enabled: boolean) => Promise<void>;
  onEnrollBiometrics: () => Promise<void>;
  onDisableBiometrics: () => Promise<void>;
  onToggleAppLock: (enabled: boolean) => Promise<void>;
  onReload: (justSignedIn?: boolean) => Promise<void>;
  onSignOut: () => Promise<void>;
  onMessage: (msg: string) => void;
}

function createIdempotencyKey(): string {
  return `mob-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function CustomerWorkspace(props: CustomerWorkspaceProps) {
  const {
    lang,
    siteConfig,
    zones,
    selectedCity,
    setSelectedCity,
    searchText,
    setSearchText,
    categoryFilter,
    setCategoryFilter,
    sortBy,
    setSortBy,
    openOnly,
    setOpenOnly,
    user,
    stores,
    favorites,
    orders,
    addresses,
    notifications,
    walletBalance,
    loyaltyPoints,
    walletTxs,
    sessionsList,
    tickets,
    cart,
    setCart,
    cartModalVisible,
    setCartModalVisible,
    activeTab,
    setActiveTab,
    bioCaps,
    storedBio,
    rememberMePref,
    onToggleRememberMe,
    onEnrollBiometrics,
    onDisableBiometrics,
    onToggleAppLock,
    onReload,
    onSignOut,
    onMessage,
  } = props;

  const isAr = lang === 'ar';
  const currency = siteConfig?.deliveryDefaults.currencyCode || 'YER';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);
  const textAlign = isAr ? 'right' : 'left';
  const rowDir = isAr ? 'row-reverse' : 'row';

  const [selectedStore, setSelectedStore] = useState<{
    store: Store;
    categories: StoreCategory[];
    products: Product[];
    reviews: StoreReview[];
  } | null>(null);
  const [storeCategoryFilter, setStoreCategoryFilter] = useState<number | 'all'>('all');
  const [storeSearchText, setStoreSearchText] = useState('');

  const [ordersFilter, setOrdersFilter] = useState<'ALL' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED'>('ALL');
  const [detailOrder, setDetailOrder] = useState<{
    order: CustomerOrder;
    items: Array<{ id: number; nameArSnapshot: string; nameEnSnapshot: string; quantity: number; totalPrice: string }>;
    history: Array<{ id: number; toStatus: string; note: string; createdAt: string }>;
  } | null>(null);

  const [productModal, setProductModal] = useState<Product | null>(null);
  const [selectedOpts, setSelectedOpts] = useState<string[]>([]);
  const [productQty, setProductQty] = useState(1);

  const [selectedOrderReview, setSelectedOrderReview] = useState<CustomerOrder | null>(null);
  const [chatOrder, setChatOrder] = useState<CustomerOrder | null>(null);
  const [chatMessages, setChatMessages] = useState<OrderMessage[]>([]);
  const [chatInput, setChatInput] = useState('');

  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState('');
  const [quotePreview, setQuotePreview] = useState<QuotePreview | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'COD' | 'WALLET'>('COD');
  const [orderNotes, setOrderNotes] = useState('');
  const [selectedAddressId, setSelectedAddressId] = useState<number | null>(addresses[0]?.id ?? null);
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lng: number }>({
    lat: siteConfig?.deliveryDefaults.defaultLat ?? 15.3694,
    lng: siteConfig?.deliveryDefaults.defaultLng ?? 44.191,
  });
  const [checkoutAddressText, setCheckoutAddressText] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);

  const [otpPhone, setOtpPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [editingAddressId, setEditingAddressId] = useState<number | null>(null);
  const [newAddress, setNewAddress] = useState({
    label: isAr ? 'المنزل' : 'Home',
    city: siteConfig?.deliveryDefaults.defaultCity || 'صنعاء',
    district: '',
    street: '',
  });
  const [reviewForm, setReviewForm] = useState({ merchantRating: 5, courierRating: 5, comment: '' });
  const [supportCategory, setSupportCategory] = useState('');
  const [supportForm, setSupportForm] = useState({ subject: '', message: '' });

  const favoriteStoreIds = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites]);

  const activeOngoingOrder = useMemo(
    () => orders.find((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED') ?? null,
    [orders],
  );

  const localCartSubtotal = useMemo(
    () =>
      cart.reduce((sum, item) => {
        const optsDelta = (item.product.optionsJson ?? [])
          .filter((o) => item.selectedOptionIds.includes(o.id))
          .reduce((s, o) => s + Number(o.priceDelta || 0), 0);
        return sum + (Number(item.product.price) + optsDelta) * item.quantity;
      }, 0),
    [cart],
  );

  const totalCartItems = useMemo(() => cart.reduce((s, c) => s + c.quantity, 0), [cart]);

  const refreshQuote = useCallback(
    async (codeToApply?: string) => {
      if (cart.length === 0) {
        setQuotePreview(null);
        return;
      }
      const chosenAddr = addresses.find((a) => a.id === (selectedAddressId ?? addresses[0]?.id));
      try {
        const res = await mobileApi<{ pricing?: QuotePreview } & QuotePreview>('/api/public/quote', {
          method: 'POST',
          body: {
            storeId: cart[0].store.id,
            couponCode: (codeToApply ?? appliedCoupon).trim() || undefined,
            deliveryLat: chosenAddr?.lat ?? currentCoords.lat,
            deliveryLng: chosenAddr?.lng ?? currentCoords.lng,
            items: cart.map((c) => ({
              productId: c.product.id,
              quantity: c.quantity,
              selectedOptionIds: c.selectedOptionIds,
            })),
          },
        });
        setQuotePreview(res.pricing ?? res);
      } catch {
        setQuotePreview({
          subtotal: localCartSubtotal,
          deliveryFee: Number(cart[0]?.store.deliveryFee ?? 0),
          discountAmount: 0,
          totalAmount: localCartSubtotal + Number(cart[0]?.store.deliveryFee ?? 0),
          currencyCode: cart[0]?.store.currencyCode || currency,
        });
      }
    },
    [addresses, appliedCoupon, cart, currency, currentCoords.lat, currentCoords.lng, localCartSubtotal, selectedAddressId],
  );

  useEffect(() => {
    if (cartModalVisible && cart.length > 0) {
      refreshQuote();
    }
  }, [cartModalVisible, cart, refreshQuote]);

  const detectDeviceLocation = async () => {
    if (Platform.OS !== 'web') {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        onMessage(t('يرجى السماح بصلاحية الموقع لتحديد موقع التوصيل', 'Location permission is required'));
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setCurrentCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      onMessage(t('تم التقاط إحداثيات GPS الفعلية بنجاح', 'Real GPS coordinates captured'));
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setCurrentCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
          onMessage(t('تم التقاط إحداثيات الموقع بنجاح', 'GPS coordinates captured'));
        },
        () => onMessage(t('تعذر التقاط موقع المتصفح تلقائياً', 'Browser location unavailable')),
      );
    }
  };

  const openStore = async (slug: string) => {
    try {
      const res = await mobileApi<{
        store: Store;
        categories?: StoreCategory[];
        products: Product[];
        reviews?: StoreReview[];
      }>(`/api/public/stores/${encodeURIComponent(slug)}`);
      setSelectedStore({
        store: res.store,
        categories: res.categories ?? [],
        products: res.products ?? [],
        reviews: res.reviews ?? [],
      });
      setStoreCategoryFilter('all');
      setStoreSearchText('');
    } catch (err) {
      onMessage((err as Error).message);
    }
  };

  const openOrderDetails = async (ord: CustomerOrder) => {
    try {
      const res = await mobileApi<{
        order: CustomerOrder;
        items: Array<{ id: number; nameArSnapshot: string; nameEnSnapshot: string; quantity: number; totalPrice: string }>;
        history: Array<{ id: number; toStatus: string; note: string; createdAt: string }>;
      }>(`/api/customer/orders/${ord.id}`);
      setDetailOrder({
        order: res.order ?? ord,
        items: res.items ?? ord.items ?? [],
        history: res.history ?? [],
      });
    } catch (err) {
      onMessage((err as Error).message);
    }
  };

  const toggleFavoriteStore = async (storeId: number) => {
    if (!user) {
      setActiveTab('account');
      onMessage(t('سجل الدخول لإضافة المتاجر إلى المفضلة', 'Sign in to save favorites'));
      return;
    }
    try {
      await mobileApi(`/api/customer/favorites/${storeId}`, { method: 'POST' });
      await onReload();
    } catch (err) {
      onMessage((err as Error).message);
    }
  };

  const openOrderChat = async (order: CustomerOrder) => {
    setChatOrder(order);
    try {
      const res = await mobileApi<{ messages: OrderMessage[] }>(`/api/orders/${order.id}/messages`);
      setChatMessages(res.messages ?? []);
    } catch (err) {
      onMessage((err as Error).message);
    }
  };

  const sendOrderChat = async () => {
    if (!chatOrder || !chatInput.trim()) return;
    try {
      const res = await mobileApi<{ message: OrderMessage }>(`/api/orders/${chatOrder.id}/messages`, {
        method: 'POST',
        body: { message: chatInput.trim() },
      });
      setChatMessages((prev) => [...prev, res.message]);
      setChatInput('');
    } catch (err) {
      onMessage((err as Error).message);
    }
  };

  const addConfiguredProductToCart = (prod: Product, store: Store, qty: number, optionIds: string[]) => {
    const switchingStores = cart.length > 0 && cart[0].store.id !== store.id;
    setCart((prev) => {
      const clean = prev.length > 0 && prev[0].store.id !== store.id ? [] : prev;
      const sig = optionIds.slice().sort().join(',');
      const idx = clean.findIndex(
        (i) => i.product.id === prod.id && i.selectedOptionIds.slice().sort().join(',') === sig,
      );
      if (idx >= 0) {
        return clean.map((i, k) => (k === idx ? { ...i, quantity: i.quantity + qty } : i));
      }
      return [...clean, { product: prod, store, quantity: qty, selectedOptionIds: optionIds }];
    });
    setProductModal(null);
    setSelectedOpts([]);
    setProductQty(1);
    onMessage(
      switchingStores
        ? t('تم بدء سلة جديدة للمتجر وإضافة المنتج', 'Started fresh cart for this store & added item')
        : t('تمت الإضافة إلى سلة المشتريات', 'Added to bag'),
    );
  };

  const updateCartItemQty = (index: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((item, idx) => (idx === index ? { ...item, quantity: item.quantity + delta } : item))
        .filter((item) => item.quantity > 0),
    );
  };

  const handlePlaceOrder = async () => {
    if (!user) {
      setCartModalVisible(false);
      setActiveTab('account');
      onMessage(t('سجل الدخول أولاً لإتمام الطلب', 'Sign in first to place order'));
      return;
    }
    if (cart.length === 0 || submittingOrder) return;

    const effectiveAddressId = selectedAddressId ?? addresses[0]?.id ?? null;
    if (!effectiveAddressId && !checkoutAddressText.trim()) {
      onMessage(t('يرجى إدخال عنوان التوصيل أو اختيار عنوان محفوظ', 'Please enter or select a delivery address'));
      return;
    }

    setSubmittingOrder(true);
    try {
      const res = await mobileApi<{ order: CustomerOrder }>('/api/customer/orders', {
        method: 'POST',
        body: {
          storeId: cart[0].store.id,
          addressId: effectiveAddressId ?? undefined,
          deliveryAddressText: effectiveAddressId ? undefined : checkoutAddressText.trim(),
          deliveryLat: effectiveAddressId ? undefined : currentCoords.lat,
          deliveryLng: effectiveAddressId ? undefined : currentCoords.lng,
          paymentMethod,
          couponCode: (appliedCoupon || couponCode).trim() || undefined,
          notes: orderNotes.trim() || undefined,
          idempotencyKey: createIdempotencyKey(),
          items: cart.map((c) => ({
            productId: c.product.id,
            quantity: c.quantity,
            selectedOptionIds: c.selectedOptionIds,
          })),
        },
      });
      setCart([]);
      setCartModalVisible(false);
      setOrderNotes('');
      setCouponCode('');
      setAppliedCoupon('');
      setSelectedStore(null);
      setActiveTab('orders');
      await onReload();
      onMessage(t(`تم إنشاء الطلب ${res.order.orderNumber} بنجاح`, `Order ${res.order.orderNumber} placed`));
    } catch (err) {
      onMessage((err as Error).message);
    } finally {
      setSubmittingOrder(false);
    }
  };

  const categoryItems = [
    { id: 'all', ar: 'الكل', en: 'All', Icon: StoreIcon },
    { id: 'restaurant', ar: 'مطاعم', en: 'Dining', Icon: UtensilsCrossed },
    { id: 'grocery', ar: 'تموينات', en: 'Grocery', Icon: ShoppingBasket },
    { id: 'pharmacy', ar: 'صيدليات', en: 'Pharmacy', Icon: Pill },
    { id: 'retail', ar: 'متاجر', en: 'Retail', Icon: Package },
  ];

  const tabs: Array<{ key: CustomerTabKey; ar: string; en: string; Icon: typeof Home }> = [
    { key: 'home', ar: 'الرئيسية', en: 'Home', Icon: Home },
    { key: 'categories', ar: 'التصنيفات', en: 'Browse', Icon: Grid },
    { key: 'orders', ar: 'طلباتي', en: 'Orders', Icon: Package },
    { key: 'favorites', ar: 'المفضلة', en: 'Saved', Icon: Heart },
    { key: 'account', ar: 'حسابي', en: 'Account', Icon: User },
  ];

  const filteredStoreProducts = useMemo(() => {
    if (!selectedStore) return [];
    const q = storeSearchText.trim().toLowerCase();
    return selectedStore.products
      .filter((p) => storeCategoryFilter === 'all' || p.categoryId === storeCategoryFilter)
      .filter((p) => {
        if (!q) return true;
        return (
          p.nameAr.toLowerCase().includes(q) ||
          p.nameEn.toLowerCase().includes(q) ||
          p.descriptionAr.toLowerCase().includes(q) ||
          p.descriptionEn.toLowerCase().includes(q)
        );
      });
  }, [selectedStore, storeCategoryFilter, storeSearchText]);

  const filteredOrders = useMemo(() => {
    if (ordersFilter === 'ALL') return orders;
    if (ordersFilter === 'ACTIVE') {
      return orders.filter((o) => !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status));
    }
    if (ordersFilter === 'COMPLETED') {
      return orders.filter((o) => o.status === 'DELIVERED');
    }
    return orders.filter((o) => ['CANCELLED', 'REJECTED'].includes(o.status));
  }, [orders, ordersFilter]);

  const renderStoreCard = (st: Store) => {
    const isFav = favoriteStoreIds.has(st.id);
    const storeCurrency = st.currencyCode || currency;
    const storeCover = getImageSource(st.imageUrl, getStoreFallbackImage(st.type));
    const storeInitial = (isAr ? st.nameAr : st.nameEn).slice(0, 1);

    return (
      <Pressable key={st.id} onPress={() => openStore(st.slug)} style={styles.storeCard}>
        <ImageBackground
          source={storeCover}
          resizeMode="cover"
          style={styles.storeCover}
          imageStyle={{ borderTopLeftRadius: 18, borderTopRightRadius: 18 }}
        >
          <View style={styles.storeCoverScrim}>
            <View style={[styles.storeCoverTopRow, { flexDirection: rowDir }]}>
              <View style={[styles.statusTag, st.isOpen ? styles.statusTagOpen : styles.statusTagClosed, { flexDirection: rowDir }]}>
                <View style={[styles.statusDot, { backgroundColor: st.isOpen ? '#34D399' : '#9CA3AF' }]} />
                <Text style={styles.statusTagText}>
                  {st.isOpen ? t('مفتوح الآن', 'Open Now') : t('مغلق', 'Closed')}
                </Text>
              </View>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  toggleFavoriteStore(st.id);
                }}
                style={styles.favCircleBtn}
              >
                <Heart
                  color={isFav ? '#EF4444' : '#FFFFFF'}
                  fill={isFav ? '#EF4444' : 'transparent'}
                  size={18}
                />
              </Pressable>
            </View>

            <View style={[styles.storeCoverBottomRow, { flexDirection: rowDir }]}>
              <View style={[styles.storeMetricChip, { flexDirection: rowDir }]}>
                <Star color={PALETTE.gold} fill={PALETTE.gold} size={13} />
                <Text style={styles.storeMetricText}>{Number(st.ratingAvg || 4.8).toFixed(1)}</Text>
              </View>
              <View style={[styles.storeMetricChip, { flexDirection: rowDir }]}>
                <Clock color={PALETTE.gold} size={13} />
                <Text style={styles.storeMetricText}>
                  {st.prepTimeMins} {t('دقيقة', 'min')}
                </Text>
              </View>
            </View>
          </View>
        </ImageBackground>

        <View style={styles.storeCardBody}>
          <View style={[styles.storeTitleRow, { flexDirection: rowDir }]}>
            {st.logoUrl ? (
              <Image source={getImageSource(st.logoUrl, getStoreFallbackImage(st.type))} style={styles.storeLogoImg} />
            ) : (
              <View style={styles.storeLogoMonogram}>
                <Text style={styles.storeLogoMonogramText}>{storeInitial}</Text>
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={[styles.storeName, { textAlign }]} numberOfLines={1}>
                {isAr ? st.nameAr : st.nameEn}
              </Text>
              <Text style={[styles.storeDesc, { textAlign }]} numberOfLines={1}>
                {(isAr ? st.descriptionAr : st.descriptionEn) || `${st.city}${st.district ? ` · ${st.district}` : ''}`}
              </Text>
            </View>
          </View>

          <View style={[styles.storeMetaLine, { flexDirection: rowDir }]}>
            <Text style={styles.storeMetaText}>
              {st.city} · {t('التوصيل', 'Delivery')}: {formatMoneyApp(st.deliveryFee, lang, storeCurrency)} ·{' '}
              {t('الحد الأدنى', 'Min')}: {formatMoneyApp(st.minOrderAmount, lang, storeCurrency)}
            </Text>
          </View>
        </View>
      </Pressable>
    );
  };

  const productModalTotal = useMemo(() => {
    if (!productModal) return 0;
    const optsDelta = (productModal.optionsJson ?? [])
      .filter((o) => selectedOpts.includes(o.id))
      .reduce((s, o) => s + Number(o.priceDelta || 0), 0);
    return (Number(productModal.price) + optsDelta) * productQty;
  }, [productModal, productQty, selectedOpts]);

  const orderSteps = [
    { ar: 'تم الطلب', en: 'Placed' },
    { ar: 'قيد التجهيز', en: 'Preparing' },
    { ar: 'مع المندوب', en: 'Assigned' },
    { ar: 'في الطريق', en: 'On Way' },
    { ar: 'تم التسليم', en: 'Delivered' },
  ];

  return (
    <View style={styles.root}>
      {selectedStore ? (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.scrollContent, cart.length > 0 && { paddingBottom: 94 }]}
        >
          {/* Store Cover Hero Header */}
          <ImageBackground
            source={getImageSource(selectedStore.store.imageUrl, getStoreFallbackImage(selectedStore.store.type))}
            resizeMode="cover"
            style={styles.detailHero}
          >
            <View style={styles.detailHeroScrim}>
              <View style={[styles.detailTopControls, { flexDirection: rowDir }]}>
                <Pressable onPress={() => setSelectedStore(null)} style={styles.circleNavBtn}>
                  {isAr ? <ArrowRight color="#FFFFFF" size={20} /> : <ArrowLeft color="#FFFFFF" size={20} />}
                </Pressable>
                <Pressable onPress={() => toggleFavoriteStore(selectedStore.store.id)} style={styles.circleNavBtn}>
                  <Heart
                    color={favoriteStoreIds.has(selectedStore.store.id) ? '#EF4444' : '#FFFFFF'}
                    fill={favoriteStoreIds.has(selectedStore.store.id) ? '#EF4444' : 'transparent'}
                    size={20}
                  />
                </Pressable>
              </View>
            </View>
          </ImageBackground>

          {/* Store Overview Sheet Card */}
          <View style={styles.detailInfoCard}>
            <View style={[styles.detailHeaderRow, { flexDirection: rowDir }]}>
              {selectedStore.store.logoUrl ? (
                <Image
                  source={getImageSource(selectedStore.store.logoUrl, getStoreFallbackImage(selectedStore.store.type))}
                  style={styles.detailLogo}
                />
              ) : (
                <View style={styles.detailLogoFallback}>
                  <Text style={styles.storeLogoMonogramText}>
                    {(isAr ? selectedStore.store.nameAr : selectedStore.store.nameEn).slice(0, 1)}
                  </Text>
                </View>
              )}
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[styles.detailTitle, { textAlign }]}>
                  {isAr ? selectedStore.store.nameAr : selectedStore.store.nameEn}
                </Text>
                <Text style={[styles.muted, { textAlign }]}>
                  {isAr ? selectedStore.store.descriptionAr : selectedStore.store.descriptionEn}
                </Text>
              </View>
            </View>

            <View style={[styles.detailFactsStrip, { flexDirection: rowDir }]}>
              <View style={styles.factCell}>
                <Text style={styles.factValue}>★ {Number(selectedStore.store.ratingAvg || 4.8).toFixed(1)}</Text>
                <Text style={styles.factLabel}>{t('التقييم', 'Rating')}</Text>
              </View>
              <View style={styles.factDivider} />
              <View style={styles.factCell}>
                <Text style={styles.factValue}>{selectedStore.store.prepTimeMins} {t('د', 'm')}</Text>
                <Text style={styles.factLabel}>{t('التحضير', 'Prep')}</Text>
              </View>
              <View style={styles.factDivider} />
              <View style={styles.factCell}>
                <Text style={styles.factValue}>
                  {formatMoneyApp(selectedStore.store.deliveryFee, lang, selectedStore.store.currencyCode || currency)}
                </Text>
                <Text style={styles.factLabel}>{t('التوصيل', 'Delivery')}</Text>
              </View>
            </View>

            {!!selectedStore.store.addressText && (
              <View style={[styles.addressHintRow, { flexDirection: rowDir }]}>
                <MapPin color={PALETTE.goldDeep} size={14} />
                <Text style={[styles.muted, { flex: 1, textAlign }]}>
                  {selectedStore.store.city} — {selectedStore.store.addressText}
                  {selectedStore.store.workingHours ? ` · ${selectedStore.store.workingHours}` : ''}
                </Text>
              </View>
            )}
          </View>

          {/* In-Store Product Search */}
          <View style={{ paddingHorizontal: 14, marginBottom: 8 }}>
            <View style={[styles.searchBox, { flexDirection: rowDir }]}>
              <Search color={PALETTE.inkMuted} size={17} />
              <TextInput
                value={storeSearchText}
                onChangeText={setStoreSearchText}
                placeholder={t('ابحث داخل قائمة هذا المتجر...', 'Search inside this store...')}
                placeholderTextColor="#9CA3AF"
                style={[styles.searchInput, { textAlign }]}
              />
              {storeSearchText.length > 0 && (
                <Pressable onPress={() => setStoreSearchText('')} style={styles.clearSearchBtn}>
                  <X color={PALETTE.inkMuted} size={16} />
                </Pressable>
              )}
            </View>
          </View>

          {/* In-Store Category Tabs */}
          {selectedStore.categories.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ paddingHorizontal: 14 }}>
              <View style={[styles.chipRow, { flexDirection: rowDir }]}>
                <Pressable
                  onPress={() => setStoreCategoryFilter('all')}
                  style={[styles.chip, storeCategoryFilter === 'all' && styles.chipActive]}
                >
                  <Text style={[styles.chipText, storeCategoryFilter === 'all' && styles.chipTextActive]}>
                    {t('كل الأصناف', 'All Items')}
                  </Text>
                </Pressable>
                {selectedStore.categories.map((cat) => (
                  <Pressable
                    key={cat.id}
                    onPress={() => setStoreCategoryFilter(cat.id)}
                    style={[styles.chip, storeCategoryFilter === cat.id && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, storeCategoryFilter === cat.id && styles.chipTextActive]}>
                      {isAr ? cat.nameAr : cat.nameEn}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          )}

          {/* Product Catalog */}
          <View style={styles.paddedSection}>
            <Text style={[styles.sectionHeading, { textAlign }]}>
              {t('قائمة الأصناف والمنتجات', 'Menu & Products')} ({filteredStoreProducts.length})
            </Text>

            {filteredStoreProducts.length === 0 ? (
              <View style={styles.card}>
                <Text style={[styles.muted, { textAlign }]}>{t('لا توجد منتجات متاحة في هذا التصنيف حالياً.', 'No items available in this category yet.')}</Text>
              </View>
            ) : (
              filteredStoreProducts.map((prod) => {
                const inCartCount = cart
                  .filter((c) => c.product.id === prod.id)
                  .reduce((sum, c) => sum + c.quantity, 0);
                const soldOut = !prod.isAvailable || prod.stockQty <= 0;

                return (
                  <Pressable
                    key={prod.id}
                    onPress={() => {
                      setProductModal(prod);
                      setProductQty(1);
                      setSelectedOpts([]);
                    }}
                    style={[styles.productRowCard, { flexDirection: rowDir }]}
                  >
                    <Image
                      source={getImageSource(prod.imageUrl, getStoreFallbackImage(selectedStore.store.type))}
                      style={styles.productThumb}
                    />
                    <View style={styles.productInfo}>
                      <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                        <Text style={[styles.productTitle, { textAlign, flex: 1 }]} numberOfLines={1}>
                          {isAr ? prod.nameAr : prod.nameEn}
                        </Text>
                        {inCartCount > 0 && (
                          <View style={styles.inCartBadge}>
                            <Text style={styles.inCartBadgeText}>×{inCartCount}</Text>
                          </View>
                        )}
                      </View>

                      <Text style={[styles.productDesc, { textAlign }]} numberOfLines={2}>
                        {isAr ? prod.descriptionAr : prod.descriptionEn}
                      </Text>

                      <View style={[styles.rowBetween, { flexDirection: rowDir, marginTop: 4 }]}>
                        <View style={{ flexDirection: rowDir, alignItems: 'center', gap: 6 }}>
                          <Text style={styles.price}>
                            {formatMoneyApp(prod.price, lang, selectedStore.store.currencyCode || currency)}
                          </Text>
                          {prod.compareAtPrice && Number(prod.compareAtPrice) > Number(prod.price) && (
                            <Text style={styles.strikePrice}>
                              {formatMoneyApp(prod.compareAtPrice, lang, selectedStore.store.currencyCode || currency)}
                            </Text>
                          )}
                        </View>

                        <Pressable
                          disabled={soldOut}
                          onPress={(e) => {
                            e.stopPropagation();
                            if (prod.optionsJson && prod.optionsJson.length > 0) {
                              setProductModal(prod);
                              setProductQty(1);
                              setSelectedOpts([]);
                            } else {
                              addConfiguredProductToCart(prod, selectedStore.store, 1, []);
                            }
                          }}
                          style={[styles.addProdBtn, soldOut && { opacity: 0.45 }]}
                        >
                          {!soldOut && <Plus color={PALETTE.obsidian} size={14} />}
                          <Text style={styles.addProdBtnText}>
                            {soldOut
                              ? t('نفذت الكمية', 'Sold Out')
                              : prod.optionsJson && prod.optionsJson.length > 0
                                ? t('اختر', 'Options')
                                : t('أضف', 'Add')}
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  </Pressable>
                );
              })
            )}

            {selectedStore.reviews.length > 0 && (
              <View style={[styles.card, { marginTop: 6 }]}>
                <Text style={[styles.cardTitle, { textAlign }]}>{t('تقييمات العملاء للمتجر', 'Verified Customer Reviews')}</Text>
                {selectedStore.reviews.slice(0, 5).map((rv) => (
                  <View key={rv.id} style={styles.reviewRow}>
                    <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                      <Text style={styles.reviewStars}>★ {rv.merchantRating}/5</Text>
                    </View>
                    {!!rv.comment && <Text style={[styles.muted, { textAlign }]}>{rv.comment}</Text>}
                  </View>
                ))}
              </View>
            )}
          </View>
        </ScrollView>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.scrollContentPadded, cart.length > 0 && { paddingBottom: 94 }]}
        >
          {activeTab === 'home' && (
            <View style={styles.section}>
              {/* Editorial Delivery Hero Banner */}
              <ImageBackground
                source={UI_IMAGES.customerHero}
                resizeMode="cover"
                style={styles.homeHero}
                imageStyle={{ borderRadius: 20 }}
              >
                <View style={styles.homeHeroScrim}>
                  <View style={[styles.heroTopRow, { flexDirection: rowDir }]}>
                    <View style={[styles.cityTag, { flexDirection: rowDir }]}>
                      <MapPin color={PALETTE.gold} size={13} />
                      <Text style={styles.cityTagText}>
                        {selectedCity || siteConfig?.deliveryDefaults.defaultCity || t('صنعاء', 'Sanaa')}
                      </Text>
                    </View>

                    {user ? (
                      <Pressable onPress={() => setActiveTab('account')} style={[styles.walletPill, { flexDirection: rowDir }]}>
                        <Wallet color={PALETTE.gold} size={13} />
                        <Text style={styles.walletPillText}>{formatMoneyApp(walletBalance, lang, currency)}</Text>
                      </Pressable>
                    ) : (
                      <Pressable onPress={() => setActiveTab('account')} style={styles.signInHeroBtn}>
                        <Text style={styles.signInHeroText}>{t('دخول / تسجيل', 'Sign In')}</Text>
                      </Pressable>
                    )}
                  </View>

                  <View>
                    <Text style={[styles.homeHeroTitle, { textAlign }]}>
                      {t('طلبك الفاخر، يصلك أينما كنت', 'Curated Dining & Essentials, Delivered')}
                    </Text>
                    <Text style={[styles.homeHeroSub, { textAlign }]}>
                      {t('تتبع مباشر · دفع نقدي أو بالمحفظة · متاجر معتمدة', 'Live GPS tracking · Cash or Wallet · Verified Partners')}
                    </Text>
                  </View>
                </View>
              </ImageBackground>

              {/* Active Ongoing Order Live Strip */}
              {activeOngoingOrder && (
                <Pressable
                  onPress={() => setActiveTab('orders')}
                  style={[styles.liveOrderStrip, { flexDirection: rowDir }]}
                >
                  <View style={styles.livePulseBox}>
                    <Navigation color={PALETTE.gold} size={18} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.liveOrderTitle, { textAlign }]}>
                      {t('طلبك قيد التنفيذ', 'Active Order')} #{activeOngoingOrder.orderNumber}
                    </Text>
                    <Text style={[styles.liveOrderSub, { textAlign }]}>
                      {getOrderStatusLabel(activeOngoingOrder.status, lang)}
                      {activeOngoingOrder.deliveryOtpCode ? ` · OTP: ${activeOngoingOrder.deliveryOtpCode}` : ''}
                    </Text>
                  </View>
                  <Text style={styles.liveOrderLink}>{t('التتبع', 'Track')}</Text>
                </Pressable>
              )}

              {/* Search Field */}
              <View style={[styles.searchBox, { flexDirection: rowDir }]}>
                <Search color={PALETTE.inkMuted} size={18} />
                <TextInput
                  value={searchText}
                  onChangeText={setSearchText}
                  placeholder={t('ابحث عن مطعم، بقالة، صيدلية أو وجبة...', 'Search restaurants, groceries, pharmacies...')}
                  placeholderTextColor="#9CA3AF"
                  style={[styles.searchInput, { textAlign }]}
                />
                {searchText.length > 0 && (
                  <Pressable onPress={() => setSearchText('')} style={styles.clearSearchBtn}>
                    <X color={PALETTE.inkMuted} size={16} />
                  </Pressable>
                )}
              </View>

              {/* Visual Category Quick Tiles */}
              <View style={[styles.catTileRow, { flexDirection: rowDir }]}>
                {categoryItems.map((cat) => {
                  const active = categoryFilter === cat.id;
                  const IconComp = cat.Icon;
                  return (
                    <Pressable
                      key={cat.id}
                      onPress={() => setCategoryFilter(cat.id)}
                      style={[styles.catTile, active && styles.catTileActive]}
                    >
                      <View style={[styles.catIconWrap, active && styles.catIconWrapActive]}>
                        <IconComp color={active ? PALETTE.obsidian : PALETTE.goldDeep} size={17} />
                      </View>
                      <Text style={[styles.catTileText, active && styles.catTileTextActive]} numberOfLines={1}>
                        {isAr ? cat.ar : cat.en}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* City Selector Strip */}
              {zones.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={styles.chipRowSingleLine}>
                    <Pressable
                      onPress={() => setSelectedCity('')}
                      style={[styles.chip, selectedCity === '' && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, selectedCity === '' && styles.chipTextActive]}>
                        {t('كل المدن', 'All Cities')}
                      </Text>
                    </Pressable>
                    {zones.map((z) => (
                      <Pressable
                        key={z.id}
                        onPress={() => setSelectedCity(z.city)}
                        style={[styles.chip, selectedCity === z.city && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, selectedCity === z.city && styles.chipTextActive]}>
                          {isAr ? z.nameAr : z.nameEn}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>
              )}

              <View style={[styles.rowBetween, { flexDirection: rowDir, marginTop: 2 }]}>
                <Text style={styles.sectionHeading}>
                  {t('المتاجر والمطاعم المعتمدة', 'Verified Stores & Restaurants')}
                </Text>
                <Text style={styles.countLabel}>{stores.length}</Text>
              </View>

              {stores.length === 0 ? (
                <View style={styles.emptyCard}>
                  <StoreIcon color={PALETTE.goldBtn} size={28} />
                  <Text style={styles.cardTitle}>{t('لا توجد متاجر معتمدة في هذا النطاق حالياً', 'No approved stores in this filter yet')}</Text>
                  <Text style={[styles.muted, { textAlign: 'center' }]}>
                    {t(
                      'بمجرد اعتماد المتاجر من إدارة مواصل ستظهر متاجرها ومنتجاتها هنا فوراً.',
                      'Approved merchants and their live catalogs appear here immediately.',
                    )}
                  </Text>
                </View>
              ) : (
                stores.map(renderStoreCard)
              )}
            </View>
          )}

          {activeTab === 'categories' && (
            <View style={styles.section}>
              <Text style={[styles.pageTitle, { textAlign }]}>{t('تصفح حسب التصنيف والترتيب', 'Browse Categories & Filters')}</Text>
              <View style={[styles.chipRow, { flexDirection: rowDir }]}>
                {categoryItems.map((c) => (
                  <Pressable
                    key={c.id}
                    onPress={() => setCategoryFilter(c.id)}
                    style={[styles.chip, categoryFilter === c.id && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, categoryFilter === c.id && styles.chipTextActive]}>
                      {isAr ? c.ar : c.en}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={[styles.fieldLabel, { textAlign }]}>{t('الترتيب والتوافر', 'Sort & Availability')}</Text>
              <View style={[styles.chipRow, { flexDirection: rowDir }]}>
                {[
                  { id: 'rating' as const, ar: 'الأعلى تقييماً', en: 'Top Rated' },
                  { id: 'deliveryFee' as const, ar: 'أقل توصيل', en: 'Lowest Fee' },
                  { id: 'prepTime' as const, ar: 'الأسرع تجهيزاً', en: 'Fastest Prep' },
                ].map((s) => (
                  <Pressable key={s.id} onPress={() => setSortBy(s.id)} style={[styles.chip, sortBy === s.id && styles.chipActive]}>
                    <Text style={[styles.chipText, sortBy === s.id && styles.chipTextActive]}>{isAr ? s.ar : s.en}</Text>
                  </Pressable>
                ))}
                <Pressable onPress={() => setOpenOnly((v) => !v)} style={[styles.chip, openOnly && styles.chipActive]}>
                  <Text style={[styles.chipText, openOnly && styles.chipTextActive]}>{t('مفتوح الآن فقط', 'Open Now Only')}</Text>
                </Pressable>
              </View>

              {stores.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.muted}>{t('لا توجد نتائج مطابقة للبحث.', 'No matching stores found.')}</Text>
                </View>
              ) : (
                stores.map(renderStoreCard)
              )}
            </View>
          )}

          {activeTab === 'orders' && (
            <View style={styles.section}>
              <Text style={[styles.pageTitle, { textAlign }]}>{t('طلباتي والتتبع المباشر', 'My Orders & Live Tracking')}</Text>
              {user && orders.length > 0 && (
                <View style={[styles.chipRow, { flexDirection: rowDir }]}>
                  {[
                    { id: 'ALL' as const, ar: 'الكل', en: 'All' },
                    { id: 'ACTIVE' as const, ar: 'النشطة', en: 'Active' },
                    { id: 'COMPLETED' as const, ar: 'السابقة', en: 'Completed' },
                    { id: 'CANCELLED' as const, ar: 'الملغاة', en: 'Cancelled' },
                  ].map((ft) => (
                    <Pressable
                      key={ft.id}
                      onPress={() => setOrdersFilter(ft.id)}
                      style={[styles.chip, ordersFilter === ft.id && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, ordersFilter === ft.id && styles.chipTextActive]}>
                        {isAr ? ft.ar : ft.en}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}
              {!user ? (
                <View style={styles.emptyCard}>
                  <Package color={PALETTE.goldBtn} size={30} />
                  <Text style={styles.cardTitle}>{t('سجل الدخول لمتابعة طلباتك', 'Sign in to view your orders')}</Text>
                  <Text style={[styles.muted, { textAlign: 'center' }]}>
                    {t('تابع مراحل التجهيز وموقع المندوب ورمز الاستلام مباشرة.', 'Track kitchen prep, courier GPS, and handover OTP.')}
                  </Text>
                  <Pressable onPress={() => setActiveTab('account')} style={styles.darkBtn}>
                    <Text style={styles.darkBtnText}>{t('الانتقال لتسجيل الدخول', 'Go to Sign In')}</Text>
                  </Pressable>
                </View>
              ) : filteredOrders.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Package color={PALETTE.inkMuted} size={28} />
                  <Text style={styles.cardTitle}>
                    {orders.length === 0 ? t('لا توجد طلبات مسجلة حتى الآن', 'No orders placed yet') : t('لا توجد طلبات في هذا التبويب', 'No orders in this filter')}
                  </Text>
                  <Pressable onPress={() => (orders.length === 0 ? setActiveTab('home') : setOrdersFilter('ALL'))} style={styles.goldBtn}>
                    <Text style={styles.goldBtnText}>{orders.length === 0 ? t('استكشاف المتاجر الآن', 'Explore Stores') : t('عرض كل الطلبات', 'Show All Orders')}</Text>
                  </Pressable>
                </View>
              ) : (
                filteredOrders.map((ord) => {
                  const statusMeta = ORDER_STATUS_LABELS[ord.status] ?? { stepIndex: 0 };
                  const isCancelled = ord.status === 'CANCELLED';
                  const isDelivered = ord.status === 'DELIVERED';
                  const ordCurrency = ord.currencyCode || currency;

                  return (
                    <View key={ord.id} style={styles.orderCard}>
                      <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                        <View>
                          <Text style={[styles.cardTitle, { textAlign }]}>#{ord.orderNumber}</Text>
                          {ord.store && (
                            <Text style={[styles.muted, { textAlign }]}>
                              {isAr ? ord.store.nameAr : ord.store.nameEn}
                            </Text>
                          )}
                        </View>
                        <View style={[styles.orderStatusBox, isCancelled && styles.orderStatusCancel, isDelivered && styles.orderStatusDone]}>
                          <Text style={[styles.orderStatusText, isCancelled && { color: PALETTE.crimson }, isDelivered && { color: PALETTE.emerald }]}>
                            {getOrderStatusLabel(ord.status, lang)}
                          </Text>
                        </View>
                      </View>

                      {/* 5-Stage Lifecycle Stepper */}
                      {!isCancelled && (
                        <View style={styles.stepperWrap}>
                          <View style={[styles.stepperLineRow, { flexDirection: rowDir }]}>
                            {orderSteps.map((stLabel, idx) => {
                              const reached = idx <= statusMeta.stepIndex;
                              return (
                                <View key={stLabel.en} style={styles.stepItem}>
                                  <View style={[styles.stepDot, reached && styles.stepDotActive]}>
                                    {reached && <CheckCircle2 color={PALETTE.obsidian} size={12} />}
                                  </View>
                                  <Text style={[styles.stepCaption, reached && styles.stepCaptionActive]} numberOfLines={1}>
                                    {isAr ? stLabel.ar : stLabel.en}
                                  </Text>
                                </View>
                              );
                            })}
                          </View>
                        </View>
                      )}

                      {/* Prominent Delivery OTP Vault Card */}
                      {!!ord.deliveryOtpCode && !isDelivered && !isCancelled && (
                        <View style={[styles.otpVaultBox, { flexDirection: rowDir }]}>
                          <View style={[styles.otpVaultLeft, { flexDirection: rowDir }]}>
                            <KeyRound color={PALETTE.gold} size={18} />
                            <View>
                              <Text style={styles.otpVaultTitle}>{t('رمز تسليم الطلب للمندوب', 'Delivery Handover OTP')}</Text>
                              <Text style={styles.otpVaultHint}>{t('سلم الرمز للمندوب عند استلام طلبك', 'Share code with courier at door')}</Text>
                            </View>
                          </View>
                          <Text style={styles.otpVaultCode}>{ord.deliveryOtpCode}</Text>
                        </View>
                      )}

                      {/* Courier Live Telemetry */}
                      {ord.driver && (
                        <View style={styles.driverTelemetryCard}>
                          <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                            <Text style={styles.driverNameText}>
                              {t('المندوب', 'Courier')}: {ord.driver.fullName} ({ord.driver.plateNumber})
                            </Text>
                            <Text style={styles.driverPhoneText}>{ord.driver.phone}</Text>
                          </View>
                          <Text style={[styles.muted, { textAlign }]}>
                            {ord.driver.currentLat !== null && ord.driver.currentLng !== null
                              ? `${t('إحداثيات التتبع الحية', 'Live GPS')}: ${ord.driver.currentLat.toFixed(5)}, ${ord.driver.currentLng.toFixed(5)}`
                              : t('بانتظار إرسال إحداثيات GPS من المندوب', 'Awaiting live courier GPS ping')}
                          </Text>
                        </View>
                      )}

                      <View style={[styles.orderSummaryRow, { flexDirection: rowDir }]}>
                        <Text style={[styles.muted, { flex: 1, textAlign }]} numberOfLines={1}>
                          {ord.deliveryAddressText}
                        </Text>
                        <Text style={styles.price}>
                          {formatMoneyApp(ord.totalAmount, lang, ordCurrency)} · {ord.paymentMethod}
                        </Text>
                      </View>

                      <View style={[styles.orderActionsRow, { flexDirection: rowDir }]}>
                        <Pressable onPress={() => openOrderDetails(ord)} style={[styles.outlineBtn, { flexDirection: 'row', gap: 5 }]}>
                          <FileText color={PALETTE.ink} size={14} />
                          <Text style={styles.outlineBtnText}>{t('التفاصيل', 'Details')}</Text>
                        </Pressable>
                        <Pressable onPress={() => openOrderChat(ord)} style={[styles.outlineBtn, { flexDirection: 'row', gap: 5 }]}>
                          <MessageCircle color={PALETTE.ink} size={14} />
                          <Text style={styles.outlineBtnText}>{t('المحادثة', 'Chat')}</Text>
                        </Pressable>
                        <Pressable
                          onPress={async () => {
                            try {
                              const res = await mobileApi<{
                                store: Store;
                                cartItems: Array<{ product: Product; quantity: number; selectedOptionIds?: string[] }>;
                              }>(`/api/customer/orders/${ord.id}/reorder`, { method: 'POST' });
                              if (res.store && res.cartItems.length > 0) {
                                setCart(
                                  res.cartItems.map((ci) => ({
                                    product: ci.product,
                                    store: res.store,
                                    quantity: ci.quantity,
                                    selectedOptionIds: ci.selectedOptionIds ?? [],
                                  })),
                                );
                                setCartModalVisible(true);
                              }
                            } catch (err) {
                              onMessage((err as Error).message);
                            }
                          }}
                          style={styles.darkBtn}
                        >
                          <Text style={styles.darkBtnText}>{t('إعادة الطلب', 'Reorder')}</Text>
                        </Pressable>
                        {(ord.status === 'PENDING' || ord.status === 'ACCEPTED') && (
                          <Pressable
                            onPress={async () => {
                              try {
                                await mobileApi(`/api/customer/orders/${ord.id}/cancel`, { method: 'POST' });
                                await onReload();
                              } catch (err) {
                                onMessage((err as Error).message);
                              }
                            }}
                            style={styles.cancelOutlineBtn}
                          >
                            <Text style={styles.cancelOutlineText}>{t('إلغاء', 'Cancel')}</Text>
                          </Pressable>
                        )}
                        {isDelivered && (
                          <Pressable onPress={() => setSelectedOrderReview(ord)} style={styles.goldBtn}>
                            <Text style={styles.goldBtnText}>{t('تقييم الطلب', 'Rate')}</Text>
                          </Pressable>
                        )}
                      </View>
                    </View>
                  );
                })
              )}

              {selectedOrderReview && selectedOrderReview.status === 'DELIVERED' && (
                <View style={styles.card}>
                  <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                    <Text style={styles.cardTitle}>
                      {t('تقييم الطلب', 'Rate Order')} #{selectedOrderReview.orderNumber}
                    </Text>
                    <Pressable onPress={() => setSelectedOrderReview(null)} style={styles.closeTouch}>
                      <X color={PALETTE.inkMuted} size={18} />
                    </Pressable>
                  </View>

                  <Text style={[styles.fieldLabel, { textAlign }]}>{t('تقييم المتجر وجودة الطلب', 'Store Quality Rating')}</Text>
                  <View style={[styles.starsRow, { flexDirection: rowDir }]}>
                    {[1, 2, 3, 4, 5].map((starVal) => (
                      <Pressable
                        key={`mr-${starVal}`}
                        onPress={() => setReviewForm({ ...reviewForm, merchantRating: starVal })}
                        style={styles.starBtn}
                      >
                        <Star
                          color={starVal <= reviewForm.merchantRating ? PALETTE.goldBtn : '#D1D5DB'}
                          fill={starVal <= reviewForm.merchantRating ? PALETTE.goldBtn : 'transparent'}
                          size={24}
                        />
                      </Pressable>
                    ))}
                  </View>

                  <Text style={[styles.fieldLabel, { textAlign }]}>{t('تقييم سرعة وتوصيل المندوب', 'Courier Delivery Rating')}</Text>
                  <View style={[styles.starsRow, { flexDirection: rowDir }]}>
                    {[1, 2, 3, 4, 5].map((starVal) => (
                      <Pressable
                        key={`cr-${starVal}`}
                        onPress={() => setReviewForm({ ...reviewForm, courierRating: starVal })}
                        style={styles.starBtn}
                      >
                        <Star
                          color={starVal <= reviewForm.courierRating ? PALETTE.goldBtn : '#D1D5DB'}
                          fill={starVal <= reviewForm.courierRating ? PALETTE.goldBtn : 'transparent'}
                          size={24}
                        />
                      </Pressable>
                    ))}
                  </View>

                  <TextInput
                    value={reviewForm.comment}
                    onChangeText={(v) => setReviewForm({ ...reviewForm, comment: v })}
                    placeholder={t('أضف رأيك وملاحظاتك...', 'Share your feedback...')}
                    placeholderTextColor="#9CA3AF"
                    style={[styles.input, { textAlign }]}
                  />
                  <Pressable
                    onPress={async () => {
                      try {
                        await mobileApi(`/api/customer/orders/${selectedOrderReview.id}/review`, {
                          method: 'POST',
                          body: {
                            merchantRating: reviewForm.merchantRating,
                            courierRating: reviewForm.courierRating,
                            comment: reviewForm.comment,
                          },
                        });
                        setSelectedOrderReview(null);
                        onMessage(t('شكراً لتقييمك! تم الحفظ بنجاح', 'Review submitted'));
                      } catch (err) {
                        onMessage((err as Error).message);
                      }
                    }}
                    style={styles.goldBtn}
                  >
                    <Text style={styles.goldBtnText}>{t('إرسال التقييم', 'Submit Review')}</Text>
                  </Pressable>
                </View>
              )}
            </View>
          )}

          {activeTab === 'favorites' && (
            <View style={styles.section}>
              <Text style={[styles.pageTitle, { textAlign }]}>{t('المتاجر المفضلة', 'Favorite Stores')}</Text>
              {favorites.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Heart color={PALETTE.goldBtn} size={28} />
                  <Text style={styles.cardTitle}>{t('قائمة المفضلة فارغة', 'No Favorites Yet')}</Text>
                  <Text style={[styles.muted, { textAlign: 'center' }]}>
                    {t('اضغط على أيقونة القلب على أي متجر لحفظه والوصول إليه سريعاً.', 'Tap the heart on any store to bookmark it here.')}
                  </Text>
                </View>
              ) : (
                favorites.map(renderStoreCard)
              )}
            </View>
          )}

          {activeTab === 'account' && (
            <View style={styles.section}>
              {!user ? (
                <AuthGate
                  lang={lang}
                  siteConfig={siteConfig}
                  zones={zones}
                  onAuthenticated={onReload}
                  onMessage={onMessage}
                />
              ) : (
                <>
                  {/* Obsidian & Gold Wallet / Loyalty Card */}
                  <View style={styles.walletHeroCard}>
                    <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[styles.walletUserName, { textAlign }]} numberOfLines={1}>{user.fullName}</Text>
                        <Text style={[styles.walletUserMeta, { textAlign }]} numberOfLines={1}>{user.email} · {user.phone}</Text>
                      </View>
                      <Pressable testID="customer-signout-btn" onPress={onSignOut} style={styles.signOutDarkBtn}>
                        <LogOut color="#FCA5A5" size={16} />
                      </Pressable>
                    </View>

                    <View style={[styles.walletBalanceBox, { flexDirection: rowDir }]}>
                      <View>
                        <Text style={styles.walletLabel}>{t('رصيد المحفظة المتاح', 'Wallet Balance')}</Text>
                        <Text style={styles.walletAmount}>{formatMoneyApp(walletBalance, lang, currency)}</Text>
                      </View>
                      <View style={styles.loyaltyBox}>
                        <Text style={styles.loyaltyLabel}>{t('نقاط الولاء', 'Loyalty Points')}</Text>
                        <Text style={styles.loyaltyVal}>{loyaltyPoints}</Text>
                      </View>
                    </View>

                    {walletTxs.slice(0, 3).map((tx) => (
                      <View key={tx.id} style={[styles.txRow, { flexDirection: rowDir }]}>
                        <Text style={[styles.txNote, { textAlign }]} numberOfLines={1}>{tx.note || tx.type}</Text>
                        <Text style={styles.txAmt}>{formatMoneyApp(tx.amount, lang, currency)}</Text>
                      </View>
                    ))}
                  </View>

                  <View style={styles.card}>
                    <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                      <Text style={styles.cardTitle}>{t('توثيق رقم الجوال (OTP)', 'Phone Verification (OTP)')}</Text>
                      <ShieldCheck color={PALETTE.emerald} size={18} />
                    </View>
                    <TextInput
                      value={otpPhone || user.phone}
                      onChangeText={setOtpPhone}
                      placeholder={t('رقم الجوال', 'Phone number')}
                      placeholderTextColor="#9CA3AF"
                      style={[styles.input, { textAlign }]}
                    />
                    <TextInput
                      value={otpCode}
                      onChangeText={setOtpCode}
                      placeholder={t('أدخل رمز التحقق (OTP)', 'Enter 6-digit OTP code')}
                      placeholderTextColor="#9CA3AF"
                      style={[styles.input, { textAlign: 'center' }]}
                    />
                    <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                      <Pressable
                        onPress={async () => {
                          try {
                            await mobileApi('/api/auth/otp/request', {
                              method: 'POST',
                              body: { phone: otpPhone || user.phone },
                            });
                            onMessage(t('تم إرسال رمز التحقق بنجاح', 'OTP sent'));
                          } catch (err) {
                            onMessage((err as Error).message);
                          }
                        }}
                        style={[styles.darkBtn, { flex: 1 }]}
                      >
                        <Text style={styles.darkBtnText}>{t('طلب رمز OTP', 'Send OTP')}</Text>
                      </Pressable>
                      <Pressable
                        onPress={async () => {
                          try {
                            await mobileApi('/api/auth/otp/verify', {
                              method: 'POST',
                              body: { phone: otpPhone || user.phone, code: otpCode },
                            });
                            onMessage(t('تم توثيق رقم الجوال بنجاح', 'Phone verified'));
                          } catch (err) {
                            onMessage((err as Error).message);
                          }
                        }}
                        style={[styles.goldBtn, { flex: 1 }]}
                      >
                        <Text style={styles.goldBtnText}>{t('تحقق الآن', 'Verify')}</Text>
                      </Pressable>
                    </View>
                  </View>

                  <View style={styles.card}>
                    <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                      <Text style={styles.cardTitle}>{t('عناوين التوصيل المحفوظة', 'Saved Delivery Addresses')}</Text>
                      <MapPin color={PALETTE.goldBtn} size={18} />
                    </View>
                    {addresses.map((a) => (
                      <View key={a.id} style={[styles.savedAddrItem, { flexDirection: rowDir }]}>
                        <MapPin color={PALETTE.inkMuted} size={14} />
                        <Text style={[styles.muted, { flex: 1, minWidth: 0, textAlign }]}>
                          {a.label} ({a.city}) — {a.district}, {a.street}
                        </Text>
                        <Pressable
                          onPress={() => {
                            setEditingAddressId(a.id);
                            setNewAddress({
                              label: a.label,
                              city: a.city,
                              district: a.district,
                              street: a.street,
                            });
                            setCurrentCoords({ lat: a.lat, lng: a.lng });
                          }}
                          style={styles.addrIconBtn}
                        >
                          <Edit3 color={PALETTE.goldDeep} size={15} />
                        </Pressable>
                        <Pressable
                          onPress={async () => {
                            try {
                              await mobileApi(`/api/customer/addresses/${a.id}`, { method: 'DELETE' });
                              if (editingAddressId === a.id) setEditingAddressId(null);
                              await onReload();
                              onMessage(t('تم حذف العنوان', 'Address deleted'));
                            } catch (err) {
                              onMessage((err as Error).message);
                            }
                          }}
                          style={styles.addrIconBtn}
                        >
                          <Trash2 color={PALETTE.crimson} size={15} />
                        </Pressable>
                      </View>
                    ))}
                    <Pressable onPress={detectDeviceLocation} style={[styles.goldBtn, { flexDirection: rowDir, gap: 6 }]}>
                      <Navigation color={PALETTE.obsidian} size={16} />
                      <Text style={styles.goldBtnText}>{t('التقاط موقعي الحالي (GPS)', 'Capture Live GPS Coordinates')}</Text>
                    </Pressable>
                    <TextInput
                      value={newAddress.label}
                      onChangeText={(v) => setNewAddress({ ...newAddress, label: v })}
                      placeholder={t('تسمية العنوان (المنزل، العمل...)', 'Label (Home, Work...)')}
                      placeholderTextColor="#9CA3AF"
                      style={[styles.input, { textAlign }]}
                    />
                    <TextInput
                      value={newAddress.city}
                      onChangeText={(v) => setNewAddress({ ...newAddress, city: v })}
                      placeholder={t('المدينة (مثل: صنعاء)', 'City')}
                      placeholderTextColor="#9CA3AF"
                      style={[styles.input, { textAlign }]}
                    />
                    <TextInput
                      value={newAddress.district}
                      onChangeText={(v) => setNewAddress({ ...newAddress, district: v })}
                      placeholder={t('الحي', 'District')}
                      placeholderTextColor="#9CA3AF"
                      style={[styles.input, { textAlign }]}
                    />
                    <TextInput
                      value={newAddress.street}
                      onChangeText={(v) => setNewAddress({ ...newAddress, street: v })}
                      placeholder={t('الشارع / معلم بارز', 'Street / Landmark')}
                      placeholderTextColor="#9CA3AF"
                      style={[styles.input, { textAlign }]}
                    />
                    <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                      <Pressable
                        onPress={async () => {
                          try {
                            if (editingAddressId) {
                              await mobileApi(`/api/customer/addresses/${editingAddressId}`, {
                                method: 'PATCH',
                                body: { ...newAddress, lat: currentCoords.lat, lng: currentCoords.lng },
                              });
                              setEditingAddressId(null);
                              onMessage(t('تم تحديث العنوان بنجاح', 'Address updated'));
                            } else {
                              await mobileApi('/api/customer/addresses', {
                                method: 'POST',
                                body: { ...newAddress, lat: currentCoords.lat, lng: currentCoords.lng, isDefault: true },
                              });
                              onMessage(t('تم حفظ العنوان بنجاح', 'Address saved'));
                            }
                            setNewAddress({
                              label: isAr ? 'المنزل' : 'Home',
                              city: siteConfig?.deliveryDefaults.defaultCity || 'صنعاء',
                              district: '',
                              street: '',
                            });
                            await onReload();
                          } catch (err) {
                            onMessage((err as Error).message);
                          }
                        }}
                        style={[styles.darkBtn, { flex: 1 }]}
                      >
                        <Text style={styles.darkBtnText}>
                          {editingAddressId ? t('حفظ التعديلات', 'Update Address') : t('حفظ العنوان الجديد', 'Save New Address')}
                        </Text>
                      </Pressable>
                      {editingAddressId !== null && (
                        <Pressable
                          onPress={() => {
                            setEditingAddressId(null);
                            setNewAddress({
                              label: isAr ? 'المنزل' : 'Home',
                              city: siteConfig?.deliveryDefaults.defaultCity || 'صنعاء',
                              district: '',
                              street: '',
                            });
                          }}
                          style={styles.outlineBtn}
                        >
                          <Text style={styles.outlineBtnText}>{t('إلغاء', 'Cancel')}</Text>
                        </Pressable>
                      )}
                    </View>
                  </View>

                  <View style={styles.card}>
                    <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                      <Text style={styles.cardTitle}>{t('الإشعارات', 'Notifications')}</Text>
                      <Bell color={PALETTE.goldBtn} size={17} />
                    </View>
                    {notifications.length === 0 ? (
                      <Text style={[styles.muted, { textAlign }]}>{t('لا توجد إشعارات جديدة.', 'No notifications yet.')}</Text>
                    ) : (
                      notifications.map((n) => (
                        <Pressable
                          key={n.id}
                          onPress={async () => {
                            if (!n.isRead) {
                              await mobileApi(`/api/notifications/${n.id}/read`, { method: 'POST' });
                              await onReload();
                            }
                          }}
                          style={styles.notifRow}
                        >
                          <Text style={[styles.muted, !n.isRead && { color: PALETTE.ink, fontWeight: '700' }, { textAlign }]}>
                            • {isAr ? n.titleAr : n.titleEn}: {isAr ? n.bodyAr : n.bodyEn}
                          </Text>
                        </Pressable>
                      ))
                    )}
                  </View>

                  <View style={styles.card}>
                    <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                      <Text style={[styles.cardTitle, { textAlign }]}>
                        {t('البصمة وحفظ تسجيل الدخول والأمان', 'Biometrics, Auto-Login & Security')}
                      </Text>
                      <Fingerprint color={PALETTE.goldBtn} size={18} />
                    </View>

                    <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[{ color: PALETTE.ink, fontSize: 13, fontWeight: '700', textAlign }]}>
                          {t('حفظ تسجيل الدخول تلقائياً', 'Keep Me Signed In (Remember Me)')}
                        </Text>
                        <Text style={[styles.muted, { textAlign }]}>
                          {t('عدم طلب تسجيل الدخول عند كل فتح للتطبيق', 'Stay logged in across app restarts')}
                        </Text>
                      </View>
                      <Switch
                        value={rememberMePref}
                        onValueChange={(v) => {
                          onToggleRememberMe(v).catch(() => {});
                        }}
                        trackColor={{ false: '#D1D5DB', true: PALETTE.goldBtn }}
                      />
                    </View>

                    {(() => {
                      const linkedToMe = Boolean(
                        storedBio && user && storedBio.email.toLowerCase() === user.email.toLowerCase(),
                      );
                      return (
                        <View style={{ gap: 8, paddingTop: 6, borderTopWidth: 1, borderTopColor: PALETTE.hairline }}>
                          <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                            <Text style={[{ color: PALETTE.ink, fontSize: 13, fontWeight: '700', textAlign }]}>
                              {isAr ? bioCaps?.labelAr || 'بصمة الإصبع' : bioCaps?.labelEn || 'Fingerprint'}
                            </Text>
                            <Text style={{ color: linkedToMe ? PALETTE.emerald : PALETTE.inkMuted, fontSize: 12, fontWeight: '800' }}>
                              {linkedToMe ? t('مفعّلة لهذا الحساب', 'Active') : t('غير مفعّلة', 'Not Enabled')}
                            </Text>
                          </View>

                          {bioCaps && !bioCaps.hardwareAvailable && (
                            <Text style={[styles.muted, { textAlign }]}>
                              {t(
                                'ميزة البصمة الحقيقية تعمل تلقائياً على هواتف الأندرويد والآيفون المزودة بمستشعر البصمة أو Face ID.',
                                'Hardware biometrics activate automatically on Android & iPhone devices with Fingerprint or Face ID.',
                              )}
                            </Text>
                          )}

                          {bioCaps?.hardwareAvailable && !bioCaps.isEnrolled && (
                            <Text style={[styles.muted, { color: '#B45309', textAlign }]}>
                              {t(
                                'أضف بصمة أو Face ID في إعدادات الهاتف أولاً ثم اضغط تفعيل بالأسفل.',
                                'Add a Fingerprint or Face ID in device Settings first, then tap Enable below.',
                              )}
                            </Text>
                          )}

                          {linkedToMe && (
                            <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                              <Text style={[styles.muted, { flex: 1, textAlign }]}>
                                {t('قفل التطبيق بالبصمة عند الفتح', 'Require Biometrics on Launch')}
                              </Text>
                              <Switch
                                value={Boolean(storedBio?.appLockEnabled)}
                                onValueChange={(v) => {
                                  onToggleAppLock(v).catch(() => {});
                                }}
                                trackColor={{ false: '#D1D5DB', true: PALETTE.goldBtn }}
                              />
                            </View>
                          )}

                          {linkedToMe ? (
                            <Pressable
                              onPress={() => {
                                onDisableBiometrics().catch(() => {});
                              }}
                              style={styles.outlineBtn}
                            >
                              <Text style={styles.outlineBtnText}>
                                {t('إلغاء ربط البصمة بهذا الجهاز', 'Unlink Biometrics from Device')}
                              </Text>
                            </Pressable>
                          ) : (
                            <Pressable
                              onPress={() => {
                                onEnrollBiometrics().catch(() => {});
                              }}
                              style={[styles.goldBtn, { flexDirection: rowDir, gap: 6 }]}
                            >
                              <Fingerprint color={PALETTE.obsidian} size={17} />
                              <Text style={styles.goldBtnText}>
                                {t('تفعيل الدخول السريع بالبصمة', 'Enable Biometric Sign-In')}
                              </Text>
                            </Pressable>
                          )}
                        </View>
                      );
                    })()}
                  </View>

                  <View style={styles.card}>
                    <Text style={[styles.cardTitle, { textAlign }]}>{t('الجلسات النشطة والأمان', 'Active Sessions & Security')}</Text>
                    {sessionsList.slice(0, 4).map((s) => (
                      <View key={s.id} style={[styles.rowBetween, { flexDirection: rowDir }]}>
                        <Text style={styles.muted}>
                          {s.portal} · {s.revokedAt ? t('ملغاة', 'Revoked') : t('نشطة', 'Active')}
                        </Text>
                        {!s.revokedAt && (
                          <Pressable
                            onPress={async () => {
                              await mobileApi(`/api/auth/sessions/${s.id}/revoke`, { method: 'POST' });
                              await onReload();
                            }}
                            style={styles.outlineBtn}
                          >
                            <Text style={styles.outlineBtnText}>{t('إلغاء', 'Revoke')}</Text>
                          </Pressable>
                        )}
                      </View>
                    ))}
                  </View>

                  <View style={styles.card}>
                    <Text style={[styles.cardTitle, { textAlign }]}>{t('مركز الدعم والشكاوى', 'Customer Support Desk')}</Text>
                    {tickets.slice(0, 3).map((tk) => (
                      <Text key={tk.id} style={[styles.muted, { textAlign }]}>
                        • #{tk.id} {tk.subject} [{tk.status}] {tk.adminReply ? `— ${tk.adminReply}` : ''}
                      </Text>
                    ))}
                    <View style={[styles.chipRow, { flexDirection: rowDir }]}>
                      {[
                        { id: 'DELAY', ar: 'تأخر الطلب', en: 'Order Delay' },
                        { id: 'STORE', ar: 'مشكلة في المتجر', en: 'Store Issue' },
                        { id: 'ITEM', ar: 'مشكلة في المنتج', en: 'Item Issue' },
                        { id: 'PAYMENT', ar: 'مشكلة في الدفع', en: 'Payment' },
                        { id: 'COURIER', ar: 'مشكلة في المندوب', en: 'Courier' },
                        { id: 'CANCEL', ar: 'إلغاء الطلب', en: 'Cancel Order' },
                        { id: 'ACCOUNT', ar: 'مشكلة في الحساب', en: 'Account' },
                      ].map((cat) => {
                        const label = isAr ? cat.ar : cat.en;
                        const active = supportCategory === label;
                        return (
                          <Pressable
                            key={cat.id}
                            onPress={() => setSupportCategory(active ? '' : label)}
                            style={[styles.chip, active && styles.chipActive]}
                          >
                            <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <TextInput
                      value={supportForm.subject}
                      onChangeText={(v) => setSupportForm({ ...supportForm, subject: v })}
                      placeholder={t('الموضوع', 'Subject')}
                      placeholderTextColor="#9CA3AF"
                      style={[styles.input, { textAlign }]}
                    />
                    <TextInput
                      value={supportForm.message}
                      onChangeText={(v) => setSupportForm({ ...supportForm, message: v })}
                      placeholder={t('تفاصيل الرسالة', 'Message details')}
                      placeholderTextColor="#9CA3AF"
                      style={[styles.input, { textAlign }]}
                    />
                    <Pressable
                      onPress={async () => {
                        try {
                          const combinedSubject = supportCategory
                            ? `[${supportCategory}] ${supportForm.subject.trim() || supportCategory}`
                            : supportForm.subject.trim();
                          await mobileApi('/api/support/tickets', {
                            method: 'POST',
                            body: { subject: combinedSubject, message: supportForm.message },
                          });
                          setSupportCategory('');
                          setSupportForm({ subject: '', message: '' });
                          await onReload();
                          onMessage(t('تم إرسال تذكرة الدعم', 'Ticket sent'));
                        } catch (err) {
                          onMessage((err as Error).message);
                        }
                      }}
                      style={styles.darkBtn}
                    >
                      <Text style={styles.darkBtnText}>{t('إرسال التذكرة', 'Submit Ticket')}</Text>
                    </Pressable>
                  </View>
                </>
              )}
            </View>
          )}
        </ScrollView>
      )}

      {/* Persistent Floating Bag Summary Dock */}
      {cart.length > 0 && (
        <View style={styles.floatingCartWrap}>
          <Pressable
            onPress={() => setCartModalVisible(true)}
            style={[styles.floatingCartBar, { flexDirection: rowDir }]}
          >
            <View style={[styles.floatingCartLeft, { flexDirection: rowDir }]}>
              <View style={styles.cartQtyCircle}>
                <Text style={styles.cartQtyCircleText}>{totalCartItems}</Text>
              </View>
              <View>
                <Text style={styles.floatingCartTitle}>{t('عرض السلة وإتمام الطلب', 'View Bag & Checkout')}</Text>
                <Text style={styles.floatingCartStore} numberOfLines={1}>
                  {isAr ? cart[0].store.nameAr : cart[0].store.nameEn}
                </Text>
              </View>
            </View>
            <Text style={styles.floatingCartSubtotal}>
              {formatMoneyApp(localCartSubtotal, lang, cart[0].store.currencyCode || currency)}
            </Text>
          </Pressable>
        </View>
      )}

      {/* 5 Bottom Tabs */}
      <View style={[styles.tabBar, { flexDirection: rowDir }]}>
        {tabs.map((tb) => {
          const active = activeTab === tb.key && !selectedStore;
          const IconComponent = tb.Icon;
          return (
            <Pressable
              key={tb.key}
              onPress={() => {
                setSelectedStore(null);
                setActiveTab(tb.key);
              }}
              style={styles.tabItem}
            >
              <IconComponent color={active ? PALETTE.obsidian : PALETTE.inkMuted} size={20} />
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{isAr ? tb.ar : tb.en}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Product Details & Add-On Options Bottom Sheet */}
      <Modal visible={Boolean(productModal)} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.dragHandle} />
            {productModal && selectedStore && (
              <>
                <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 380 }}>
                  <Image
                    source={getImageSource(productModal.imageUrl, getStoreFallbackImage(selectedStore.store.type))}
                    style={styles.modalProductImg}
                  />
                  <View style={[styles.rowBetween, { flexDirection: rowDir, marginTop: 10 }]}>
                    <Text style={[styles.modalTitle, { textAlign, flex: 1 }]}>
                      {isAr ? productModal.nameAr : productModal.nameEn}
                    </Text>
                    <Pressable onPress={() => setProductModal(null)} style={styles.closeTouch}>
                      <X color={PALETTE.inkMuted} size={20} />
                    </Pressable>
                  </View>
                  <Text style={[styles.muted, { textAlign, marginTop: 4 }]}>
                    {isAr ? productModal.descriptionAr : productModal.descriptionEn}
                  </Text>
                  {!!productModal.ingredientsAr && (
                    <Text style={[styles.muted, { textAlign, marginTop: 6 }]}>
                      {t('المكونات', 'Ingredients')}: {isAr ? productModal.ingredientsAr : productModal.ingredientsEn}
                    </Text>
                  )}
                  {!!productModal.allergens && (
                    <Text style={[styles.allergenWarn, { textAlign }]}>
                      {t('تنبيه الحساسية', 'Allergens')}: {productModal.allergens}
                    </Text>
                  )}

                  {(productModal.optionsJson ?? []).length > 0 && (
                    <View style={{ gap: 8, marginTop: 12, paddingBottom: 8 }}>
                      <Text style={[styles.fieldLabel, { textAlign }]}>{t('إضافات وخيارات الطلب', 'Customize Options')}</Text>
                      {(productModal.optionsJson ?? []).map((opt: ProductOption) => {
                        const chosen = selectedOpts.includes(opt.id);
                        return (
                          <Pressable
                            key={opt.id}
                            onPress={() =>
                              setSelectedOpts((prev) =>
                                prev.includes(opt.id) ? prev.filter((id) => id !== opt.id) : [...prev, opt.id],
                              )
                            }
                            style={[styles.optionSelectRow, chosen && styles.optionSelectRowActive, { flexDirection: rowDir }]}
                          >
                            <Text style={[styles.chipText, chosen && styles.chipTextActive]}>
                              {isAr ? opt.nameAr : opt.nameEn}
                            </Text>
                            <Text style={[styles.chipText, chosen && styles.chipTextActive]}>
                              +{formatMoneyApp(opt.priceDelta, lang, currency)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}
                </ScrollView>

                <View style={[styles.qtyStepperRow, { flexDirection: rowDir }]}>
                  <Pressable onPress={() => setProductQty((q) => Math.max(1, q - 1))} style={styles.stepperBtn}>
                    <Minus color={PALETTE.ink} size={18} />
                  </Pressable>
                  <Text style={styles.stepperQty}>{productQty}</Text>
                  <Pressable onPress={() => setProductQty((q) => Math.min(20, q + 1))} style={styles.stepperBtn}>
                    <Plus color={PALETTE.ink} size={18} />
                  </Pressable>
                </View>

                <Pressable
                  onPress={() => addConfiguredProductToCart(productModal, selectedStore.store, productQty, selectedOpts)}
                  style={[styles.goldBtn, { flexDirection: rowDir, justifyContent: 'space-between', paddingHorizontal: 18 }]}
                >
                  <Text style={styles.goldBtnText}>{t('إضافة للسلة', 'Add to Bag')}</Text>
                  <Text style={styles.goldBtnText}>
                    {formatMoneyApp(productModalTotal, lang, selectedStore.store.currencyCode || currency)}
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Order Chat Modal */}
      <Modal visible={Boolean(chatOrder)} animationType="slide" transparent>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.dragHandle} />
              <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                <Text style={styles.cardTitle}>
                  {t('محادثة الطلب', 'Order Chat')} #{chatOrder?.orderNumber}
                </Text>
                <Pressable onPress={() => setChatOrder(null)} style={styles.closeTouch}>
                  <X color={PALETTE.inkMuted} size={20} />
                </Pressable>
              </View>
              <ScrollView style={{ maxHeight: 240 }}>
                {chatMessages.length === 0 ? (
                  <Text style={[styles.muted, { textAlign: 'center', paddingVertical: 18 }]}>
                    {t('ابدأ المحادثة مع المتجر أو المندوب هنا.', 'Send a message to the store or courier.')}
                  </Text>
                ) : (
                  chatMessages.map((m) => (
                    <View key={m.id} style={styles.chatBubble}>
                      <Text style={[styles.chatSender, { textAlign }]}>
                        {m.senderName} · {m.senderRole}
                      </Text>
                      <Text style={[styles.chatText, { textAlign }]}>{m.message}</Text>
                    </View>
                  ))
                )}
              </ScrollView>
              <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                <TextInput
                  value={chatInput}
                  onChangeText={setChatInput}
                  placeholder={t('اكتب رسالة...', 'Write a message...')}
                  placeholderTextColor="#9CA3AF"
                  style={[styles.input, { flex: 1, minWidth: 0, marginBottom: 0, textAlign }]}
                />
                <Pressable onPress={sendOrderChat} style={styles.goldBtn}>
                  <Send color={PALETTE.obsidian} size={17} />
                </Pressable>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Full Bag & Checkout Bottom Sheet */}
      <Modal visible={cartModalVisible} animationType="slide" transparent>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.dragHandle} />
            <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
              <Text style={styles.modalTitle}>{t('سلة المشتريات وإتمام الطلب', 'Bag & Checkout')}</Text>
              <Pressable onPress={() => setCartModalVisible(false)} style={styles.closeTouch}>
                <X color={PALETTE.inkMuted} size={20} />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 430 }}>
              <View style={{ gap: 12, paddingBottom: 10 }}>
                {cart.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <ShoppingBag color={PALETTE.inkMuted} size={28} />
                    <Text style={styles.muted}>{t('سلة المشتريات فارغة حالياً.', 'Your shopping bag is currently empty.')}</Text>
                  </View>
                ) : (
                  <>
                    <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                      <Text style={styles.cardTitle}>{isAr ? cart[0].store.nameAr : cart[0].store.nameEn}</Text>
                      <Pressable onPress={() => setCart([])}>
                        <Text style={{ color: PALETTE.crimson, fontSize: 12, fontWeight: '700' }}>
                          {t('إفراغ السلة', 'Clear Bag')}
                        </Text>
                      </Pressable>
                    </View>

                    {cart.map((c, idx) => (
                      <View key={`${c.product.id}-${idx}`} style={[styles.cartItemRow, { flexDirection: rowDir }]}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.cardTitle, { textAlign }]}>{isAr ? c.product.nameAr : c.product.nameEn}</Text>
                          <Text style={[styles.muted, { textAlign }]}>
                            {formatMoneyApp(c.product.price, lang, c.store.currencyCode || currency)}
                          </Text>
                        </View>
                        <View style={[styles.cartMiniStepper, { flexDirection: rowDir }]}>
                          <Pressable onPress={() => updateCartItemQty(idx, -1)} style={styles.miniStepBtn}>
                            {c.quantity === 1 ? <Trash2 color={PALETTE.crimson} size={14} /> : <Minus color={PALETTE.ink} size={14} />}
                          </Pressable>
                          <Text style={styles.miniStepQty}>{c.quantity}</Text>
                          <Pressable onPress={() => updateCartItemQty(idx, 1)} style={styles.miniStepBtn}>
                            <Plus color={PALETTE.ink} size={14} />
                          </Pressable>
                        </View>
                      </View>
                    ))}

                    <Text style={[styles.fieldLabel, { textAlign }]}>{t('طريقة الدفع', 'Payment Method')}</Text>
                    <View style={[styles.chipRow, { flexDirection: rowDir }]}>
                      <Pressable
                        onPress={() => setPaymentMethod('COD')}
                        style={[styles.payCardBtn, paymentMethod === 'COD' && styles.payCardBtnActive, { flexDirection: rowDir }]}
                      >
                        <CreditCard color={paymentMethod === 'COD' ? PALETTE.gold : PALETTE.inkMuted} size={16} />
                        <Text style={[styles.chipText, paymentMethod === 'COD' && styles.chipTextActive]}>
                          {t('نقداً عند الاستلام', 'Cash on Delivery')}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => setPaymentMethod('WALLET')}
                        style={[styles.payCardBtn, paymentMethod === 'WALLET' && styles.payCardBtnActive, { flexDirection: rowDir }]}
                      >
                        <Wallet color={paymentMethod === 'WALLET' ? PALETTE.gold : PALETTE.inkMuted} size={16} />
                        <Text style={[styles.chipText, paymentMethod === 'WALLET' && styles.chipTextActive]}>
                          {t('المحفظة', 'Wallet')} ({formatMoneyApp(walletBalance, lang, currency)})
                        </Text>
                      </Pressable>
                    </View>

                    <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                      <TextInput
                        value={couponCode}
                        onChangeText={setCouponCode}
                        placeholder={t('كود الخصم (اختياري)', 'Promo Code')}
                        placeholderTextColor="#9CA3AF"
                        autoCapitalize="characters"
                        style={[styles.input, { flex: 1, minWidth: 0, marginBottom: 0, textAlign }]}
                      />
                      <Pressable
                        onPress={() => {
                          setAppliedCoupon(couponCode.trim());
                          refreshQuote(couponCode.trim());
                        }}
                        style={[styles.darkBtn, { flexDirection: rowDir, gap: 5 }]}
                      >
                        <Tag color={PALETTE.gold} size={14} />
                        <Text style={styles.darkBtnText}>{t('تطبيق', 'Apply')}</Text>
                      </Pressable>
                    </View>

                    <Text style={[styles.fieldLabel, { textAlign }]}>{t('عنوان التوصيل', 'Delivery Address')}</Text>
                    {addresses.length > 0 ? (
                      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                        <View style={[styles.chipRow, { flexDirection: rowDir }]}>
                          {addresses.map((addr) => {
                            const chosen = (selectedAddressId ?? addresses[0].id) === addr.id;
                            return (
                              <Pressable
                                key={addr.id}
                                onPress={() => setSelectedAddressId(addr.id)}
                                style={[styles.chip, chosen && styles.chipActive]}
                              >
                                <Text style={[styles.chipText, chosen && styles.chipTextActive]}>
                                  {addr.label} · {addr.city}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </ScrollView>
                    ) : (
                      <View style={{ gap: 8 }}>
                        <TextInput
                          value={checkoutAddressText}
                          onChangeText={setCheckoutAddressText}
                          placeholder={t('المدينة - الحي - الشارع - أقرب معلم', 'City - District - Street - Landmark')}
                          placeholderTextColor="#9CA3AF"
                          style={[styles.input, { textAlign }]}
                        />
                        <Pressable onPress={detectDeviceLocation} style={[styles.outlineBtn, { flexDirection: rowDir, gap: 6 }]}>
                          <Navigation color={PALETTE.ink} size={15} />
                          <Text style={styles.outlineBtnText}>{t('التقاط موقع التوصيل عبر GPS', 'Capture GPS Dropoff Pin')}</Text>
                        </Pressable>
                      </View>
                    )}

                    <TextInput
                      value={orderNotes}
                      onChangeText={setOrderNotes}
                      placeholder={t('ملاحظات للمتجر أو المندوب (اختياري)', 'Notes for kitchen or driver')}
                      placeholderTextColor="#9CA3AF"
                      style={[styles.input, { textAlign }]}
                    />

                    {/* Quote Breakdown */}
                    <View style={styles.receiptBox}>
                      <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                        <Text style={styles.muted}>{t('المجموع الفرعي', 'Subtotal')}</Text>
                        <Text style={styles.receiptNum}>
                          {formatMoneyApp(quotePreview?.subtotal ?? localCartSubtotal, lang, currency)}
                        </Text>
                      </View>
                      <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                        <Text style={styles.muted}>{t('رسوم التوصيل', 'Delivery Fee')}</Text>
                        <Text style={styles.receiptNum}>
                          {formatMoneyApp(quotePreview?.deliveryFee ?? cart[0].store.deliveryFee, lang, currency)}
                        </Text>
                      </View>
                      {Number(quotePreview?.discountAmount ?? 0) > 0 && (
                        <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                          <Text style={{ color: PALETTE.emerald, fontSize: 12, fontWeight: '700' }}>{t('الخصم', 'Discount')}</Text>
                          <Text style={{ color: PALETTE.emerald, fontSize: 13, fontWeight: '700' }}>
                            -{formatMoneyApp(quotePreview?.discountAmount ?? 0, lang, currency)}
                          </Text>
                        </View>
                      )}
                      <View style={styles.receiptDivider} />
                      <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                        <Text style={styles.cardTitle}>{t('الإجمالي المستحق', 'Total Due')}</Text>
                        <Text style={styles.receiptTotal}>
                          {formatMoneyApp(
                            quotePreview?.totalAmount ?? localCartSubtotal + Number(cart[0].store.deliveryFee),
                            lang,
                            currency,
                          )}
                        </Text>
                      </View>
                    </View>
                  </>
                )}
              </View>
            </ScrollView>

            {cart.length > 0 && (
              <Pressable
                disabled={submittingOrder}
                onPress={handlePlaceOrder}
                style={[styles.goldBtn, submittingOrder && { opacity: 0.55 }, { marginTop: 6 }]}
              >
                <Text style={styles.goldBtnText}>
                  {submittingOrder
                    ? t('جاري إرسال الطلب للخادم...', 'Placing Order...')
                    : `${t('تأكيد وإرسال الطلب الآن', 'Confirm & Place Order')} · ${formatMoneyApp(
                        quotePreview?.totalAmount ?? localCartSubtotal + Number(cart[0].store.deliveryFee),
                        lang,
                        currency,
                      )}`}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      </Modal>
      {/* Order Details & Status Timeline Modal */}
      <Modal visible={Boolean(detailOrder)} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.dragHandle} />
            <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
              <Text style={styles.modalTitle}>
                {t('تفاصيل الطلب', 'Order Details')} #{detailOrder?.order.orderNumber}
              </Text>
              <Pressable onPress={() => setDetailOrder(null)} style={styles.closeTouch}>
                <X color={PALETTE.inkMuted} size={20} />
              </Pressable>
            </View>
            {detailOrder && (
              <ScrollView style={{ maxHeight: 400 }}>
                <View style={{ gap: 10 }}>
                  <View style={styles.receiptBox}>
                    <Text style={[styles.cardTitle, { textAlign }]}>
                      {t('الأصناف المطلوبة', 'Ordered Items')} ({detailOrder.items.length})
                    </Text>
                    {detailOrder.items.map((it) => (
                      <View key={it.id} style={[styles.rowBetween, { flexDirection: rowDir }]}>
                        <Text style={[styles.muted, { flex: 1, textAlign }]}>
                          {it.quantity}× {isAr ? it.nameArSnapshot : it.nameEnSnapshot}
                        </Text>
                        <Text style={styles.receiptNum}>
                          {formatMoneyApp(it.totalPrice, lang, detailOrder.order.currencyCode || currency)}
                        </Text>
                      </View>
                    ))}
                    <View style={styles.receiptDivider} />
                    <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                      <Text style={styles.muted}>{t('رسوم التوصيل', 'Delivery Fee')}</Text>
                      <Text style={styles.receiptNum}>
                        {formatMoneyApp(detailOrder.order.deliveryFee, lang, detailOrder.order.currencyCode || currency)}
                      </Text>
                    </View>
                    <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                      <Text style={styles.cardTitle}>{t('الإجمالي', 'Total')}</Text>
                      <Text style={styles.receiptTotal}>
                        {formatMoneyApp(detailOrder.order.totalAmount, lang, detailOrder.order.currencyCode || currency)}
                      </Text>
                    </View>
                  </View>

                  {!!detailOrder.order.notes && (
                    <Text style={[styles.muted, { textAlign }]}>
                      {t('ملاحظات:', 'Notes:')} {detailOrder.order.notes}
                    </Text>
                  )}

                  {detailOrder.history.length > 0 && (
                    <View style={styles.card}>
                      <Text style={[styles.cardTitle, { textAlign }]}>{t('سجل حالة الطلب', 'Status Timeline')}</Text>
                      {detailOrder.history.map((h) => (
                        <View key={h.id} style={styles.notifRow}>
                          <Text style={[styles.fieldLabel, { textAlign }]}>{h.toStatus}</Text>
                          <Text style={[styles.muted, { textAlign }]}>{h.note}</Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: PALETTE.cream },
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 24 },
  scrollContentPadded: { padding: 14, gap: 14, paddingBottom: 24 },
  paddedSection: { paddingHorizontal: 14, gap: 12, marginTop: 10 },
  section: { gap: 14 },
  pageTitle: { fontSize: 20, fontWeight: '800', color: PALETTE.ink },
  sectionHeading: { fontSize: 16, fontWeight: '800', color: PALETTE.ink },
  countLabel: { fontSize: 13, fontWeight: '700', color: PALETTE.goldDeep, fontVariant: ['tabular-nums'] },

  // Hero Banner
  homeHero: { height: 158, justifyContent: 'flex-end', borderRadius: 20, overflow: 'hidden' },
  homeHeroScrim: {
    flex: 1,
    borderRadius: 20,
    backgroundColor: 'rgba(13, 14, 17, 0.68)',
    padding: 16,
    justifyContent: 'space-between',
  },
  heroTopRow: { justifyContent: 'space-between', alignItems: 'center' },
  cityTag: {
    backgroundColor: 'rgba(13,14,17,0.82)',
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'center',
    gap: 5,
  },
  cityTagText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  walletPill: {
    backgroundColor: 'rgba(13,14,17,0.85)',
    borderWidth: 1,
    borderColor: '#374151',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'center',
    gap: 5,
  },
  walletPillText: { color: PALETTE.gold, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  signInHeroBtn: {
    backgroundColor: PALETTE.goldBtn,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  signInHeroText: { color: PALETTE.obsidian, fontSize: 12, fontWeight: '800' },
  homeHeroTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  homeHeroSub: { color: '#D1D5DB', fontSize: 11, marginTop: 3 },

  // Active Order Strip
  liveOrderStrip: {
    backgroundColor: PALETTE.obsidian,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    padding: 12,
    alignItems: 'center',
    gap: 10,
  },
  livePulseBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#1E1B12',
    justifyContent: 'center',
    alignItems: 'center',
  },
  liveOrderTitle: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  liveOrderSub: { color: '#D1D5DB', fontSize: 11, marginTop: 2 },
  liveOrderLink: { color: PALETTE.gold, fontSize: 12, fontWeight: '800' },

  // Search Bar
  searchBox: {
    minHeight: 48,
    backgroundColor: PALETTE.white,
    borderWidth: 1,
    borderColor: PALETTE.hairline,
    borderRadius: 14,
    paddingHorizontal: 12,
    alignItems: 'center',
    gap: 8,
  },
  searchInput: { flex: 1, minHeight: 46, fontSize: 13, color: PALETTE.ink },
  clearSearchBtn: { minWidth: 36, minHeight: 36, justifyContent: 'center', alignItems: 'center' },

  // Category Quick Tiles
  catTileRow: { gap: 6 },
  catTile: {
    flex: 1,
    backgroundColor: PALETTE.white,
    borderWidth: 1,
    borderColor: PALETTE.hairline,
    borderRadius: 14,
    paddingVertical: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    gap: 5,
  },
  catTileActive: { backgroundColor: PALETTE.obsidian, borderColor: PALETTE.goldBtn },
  catIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: PALETTE.goldSoft,
    justifyContent: 'center',
    alignItems: 'center',
  },
  catIconWrapActive: { backgroundColor: PALETTE.goldBtn },
  catTileText: { fontSize: 10, fontWeight: '700', color: PALETTE.inkSecondary, textAlign: 'center' },
  catTileTextActive: { color: PALETTE.gold },

  // Store Cards
  storeCard: {
    backgroundColor: PALETTE.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: PALETTE.hairline,
    overflow: 'hidden',
  },
  storeCover: { height: 148, justifyContent: 'space-between' },
  storeCoverScrim: {
    flex: 1,
    backgroundColor: 'rgba(13, 14, 17, 0.38)',
    padding: 12,
    justifyContent: 'space-between',
  },
  storeCoverTopRow: { justifyContent: 'space-between', alignItems: 'center' },
  statusTag: {
    backgroundColor: 'rgba(13, 14, 17, 0.78)',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
    alignItems: 'center',
    gap: 5,
  },
  statusTagOpen: {},
  statusTagClosed: { opacity: 0.85 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusTagText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  favCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(13, 14, 17, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  storeCoverBottomRow: { gap: 8, alignItems: 'center' },
  storeMetricChip: {
    backgroundColor: 'rgba(13, 14, 17, 0.84)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    alignItems: 'center',
    gap: 4,
  },
  storeMetricText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  storeCardBody: { padding: 14, gap: 8 },
  storeTitleRow: { alignItems: 'center', gap: 10 },
  storeLogoImg: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: PALETTE.hairline },
  storeLogoMonogram: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: PALETTE.obsidian,
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    justifyContent: 'center',
    alignItems: 'center',
  },
  storeLogoMonogramText: { color: PALETTE.gold, fontSize: 18, fontWeight: '800' },
  storeName: { fontSize: 16, fontWeight: '800', color: PALETTE.ink },
  storeDesc: { fontSize: 12, color: PALETTE.inkMuted, marginTop: 2 },
  storeMetaLine: { paddingTop: 8, borderTopWidth: 1, borderTopColor: '#F3F4F6' },
  storeMetaText: { fontSize: 12, color: PALETTE.inkSecondary, fontWeight: '600', fontVariant: ['tabular-nums'] },

  // Store Detail
  detailHero: { height: 164 },
  detailHeroScrim: { flex: 1, backgroundColor: 'rgba(13,14,17,0.34)', padding: 14 },
  detailTopControls: { justifyContent: 'space-between', alignItems: 'center' },
  circleNavBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(13,14,17,0.72)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  detailInfoCard: {
    marginHorizontal: 14,
    marginTop: -24,
    marginBottom: 12,
    backgroundColor: PALETTE.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: PALETTE.hairline,
    padding: 14,
    gap: 12,
  },
  detailHeaderRow: { alignItems: 'center', gap: 12 },
  detailLogo: { width: 52, height: 52, borderRadius: 14, borderWidth: 1, borderColor: PALETTE.hairline },
  detailLogoFallback: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: PALETTE.obsidian,
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    justifyContent: 'center',
    alignItems: 'center',
  },
  detailTitle: { fontSize: 18, fontWeight: '800', color: PALETTE.ink },
  detailFactsStrip: {
    backgroundColor: '#FAF9F7',
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  factCell: { alignItems: 'center', flex: 1 },
  factValue: { fontSize: 13, fontWeight: '800', color: PALETTE.ink, fontVariant: ['tabular-nums'] },
  factLabel: { fontSize: 11, color: PALETTE.inkMuted, marginTop: 2 },
  factDivider: { width: 1, height: 24, backgroundColor: PALETTE.hairline },
  addressHintRow: { alignItems: 'center', gap: 6 },

  // Product Cards
  productRowCard: {
    backgroundColor: PALETTE.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: PALETTE.hairline,
    padding: 12,
    gap: 12,
    alignItems: 'center',
  },
  productThumb: { width: 88, height: 88, borderRadius: 12, backgroundColor: '#F3F4F6' },
  productInfo: { flex: 1, gap: 4 },
  productTitle: { fontSize: 15, fontWeight: '700', color: PALETTE.ink },
  productDesc: { fontSize: 12, color: PALETTE.inkMuted, lineHeight: 17 },
  inCartBadge: {
    backgroundColor: PALETTE.obsidian,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  inCartBadgeText: { color: PALETTE.gold, fontSize: 11, fontWeight: '800', fontVariant: ['tabular-nums'] },
  addProdBtn: {
    minHeight: 38,
    minWidth: 78,
    backgroundColor: PALETTE.goldBtn,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 10,
  },
  addProdBtnText: { color: PALETTE.obsidian, fontSize: 12, fontWeight: '800' },
  reviewRow: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#F3F4F6', gap: 3 },
  reviewStars: { fontSize: 12, fontWeight: '800', color: PALETTE.goldDeep },

  // Floating Cart Bar
  floatingCartWrap: { position: 'absolute', left: 14, right: 14, bottom: 72 },
  floatingCartBar: {
    backgroundColor: PALETTE.obsidian,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    paddingHorizontal: 14,
    paddingVertical: 11,
    justifyContent: 'space-between',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
  },
  floatingCartLeft: { alignItems: 'center', gap: 10, flex: 1 },
  cartQtyCircle: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: PALETTE.goldBtn,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cartQtyCircleText: { color: PALETTE.obsidian, fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  floatingCartTitle: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  floatingCartStore: { color: '#9CA3AF', fontSize: 11 },
  floatingCartSubtotal: { color: PALETTE.gold, fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },

  // Orders & Stepper
  orderCard: {
    backgroundColor: PALETTE.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: PALETTE.hairline,
    padding: 14,
    gap: 10,
  },
  orderStatusBox: {
    backgroundColor: PALETTE.goldSoft,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  orderStatusDone: { backgroundColor: PALETTE.emeraldSoft },
  orderStatusCancel: { backgroundColor: PALETTE.crimsonSoft },
  orderStatusText: { fontSize: 11, fontWeight: '800', color: PALETTE.goldDeep },
  stepperWrap: {
    backgroundColor: '#FAF9F7',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 6,
  },
  stepperLineRow: { justifyContent: 'space-between', alignItems: 'center' },
  stepItem: { flex: 1, alignItems: 'center', gap: 4 },
  stepDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#E5E7EB',
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepDotActive: { backgroundColor: PALETTE.goldBtn },
  stepCaption: { fontSize: 9, color: PALETTE.inkMuted, fontWeight: '600', textAlign: 'center' },
  stepCaptionActive: { color: PALETTE.ink, fontWeight: '800' },

  otpVaultBox: {
    backgroundColor: PALETTE.obsidian,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    padding: 12,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  otpVaultLeft: { alignItems: 'center', gap: 8, flex: 1 },
  otpVaultTitle: { color: PALETTE.gold, fontSize: 12, fontWeight: '700' },
  otpVaultHint: { color: '#9CA3AF', fontSize: 10 },
  otpVaultCode: { color: '#FFFFFF', fontSize: 20, fontWeight: '800', letterSpacing: 3, fontVariant: ['tabular-nums'] },
  driverTelemetryCard: {
    backgroundColor: '#FAF8F2',
    borderWidth: 1,
    borderColor: '#EADCA8',
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  driverNameText: { fontSize: 12, fontWeight: '700', color: PALETTE.ink },
  driverPhoneText: { fontSize: 12, fontWeight: '700', color: PALETTE.goldDeep, fontVariant: ['tabular-nums'] },
  orderSummaryRow: { justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  orderActionsRow: { flexWrap: 'wrap', gap: 8, paddingTop: 4 },
  starsRow: { gap: 10, paddingVertical: 4 },
  starBtn: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },

  // Wallet Hero Card (Account)
  walletHeroCard: {
    backgroundColor: PALETTE.obsidian,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    padding: 16,
    gap: 12,
  },
  walletUserName: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
  walletUserMeta: { color: '#9CA3AF', fontSize: 12, marginTop: 2 },
  signOutDarkBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#4B2326',
    backgroundColor: '#251518',
    justifyContent: 'center',
    alignItems: 'center',
  },
  walletBalanceBox: {
    backgroundColor: PALETTE.obsidianSurface,
    borderRadius: 14,
    padding: 14,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  walletLabel: { color: '#9CA3AF', fontSize: 11, fontWeight: '600' },
  walletAmount: { color: PALETTE.gold, fontSize: 20, fontWeight: '800', marginTop: 3, fontVariant: ['tabular-nums'] },
  loyaltyBox: { alignItems: 'center', backgroundColor: '#1E1B12', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  loyaltyLabel: { color: '#D1D5DB', fontSize: 10 },
  loyaltyVal: { color: PALETTE.gold, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  txRow: { justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#222630' },
  txNote: { color: '#D1D5DB', fontSize: 12, flex: 1, minWidth: 0 },
  txAmt: { color: PALETTE.gold, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },

  // Common Surfaces & Controls
  card: { backgroundColor: PALETTE.white, borderRadius: 16, borderWidth: 1, borderColor: PALETTE.hairline, padding: 14, gap: 10 },
  emptyCard: {
    backgroundColor: PALETTE.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: PALETTE.hairline,
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  cardTitle: { fontSize: 15, fontWeight: '800', color: PALETTE.ink },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: PALETTE.inkSecondary },
  muted: { fontSize: 12, color: PALETTE.inkMuted, lineHeight: 18 },
  price: { fontSize: 14, fontWeight: '800', color: PALETTE.ink, fontVariant: ['tabular-nums'] },
  strikePrice: { fontSize: 12, color: '#9CA3AF', textDecorationLine: 'line-through', fontVariant: ['tabular-nums'] },
  input: {
    minHeight: 46,
    backgroundColor: '#FAFAFA',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: PALETTE.ink,
  },
  rowBetween: { justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  darkBtn: { minHeight: 44, backgroundColor: PALETTE.obsidian, paddingHorizontal: 14, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  darkBtnText: { color: PALETTE.gold, fontSize: 13, fontWeight: '700' },
  goldBtn: { minHeight: 46, backgroundColor: PALETTE.goldBtn, paddingHorizontal: 14, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  goldBtnText: { color: PALETTE.obsidian, fontSize: 13, fontWeight: '800' },
  outlineBtn: { minHeight: 42, borderWidth: 1, borderColor: '#D1D5DB', paddingHorizontal: 12, borderRadius: 11, justifyContent: 'center', alignItems: 'center' },
  outlineBtnText: { color: PALETTE.ink, fontSize: 12, fontWeight: '700' },
  cancelOutlineBtn: { minHeight: 42, borderWidth: 1, borderColor: '#FCA5A5', backgroundColor: PALETTE.crimsonSoft, paddingHorizontal: 12, borderRadius: 11, justifyContent: 'center', alignItems: 'center' },
  cancelOutlineText: { color: PALETTE.crimson, fontSize: 12, fontWeight: '700' },
  chipRow: { flexWrap: 'wrap', gap: 8 },
  chipRowSingleLine: { flexDirection: 'row', gap: 8 },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 13, paddingVertical: 8, borderRadius: 11, backgroundColor: PALETTE.white, borderWidth: 1, borderColor: PALETTE.hairline },
  chipActive: { backgroundColor: PALETTE.obsidian, borderColor: PALETTE.goldBtn },
  chipText: { fontSize: 12, color: PALETTE.inkSecondary, fontWeight: '600' },
  chipTextActive: { color: PALETTE.gold, fontWeight: '700' },
  savedAddrItem: { alignItems: 'center', gap: 6, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  addrIconBtn: { minWidth: 34, minHeight: 34, justifyContent: 'center', alignItems: 'center' },
  notifRow: { paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },

  // Tab Bar
  tabBar: {
    backgroundColor: PALETTE.white,
    borderTopWidth: 1,
    borderTopColor: PALETTE.hairline,
    justifyContent: 'space-around',
    paddingVertical: 6,
  },
  tabItem: { minHeight: 48, minWidth: 58, alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 6 },
  tabLabel: { fontSize: 11, color: PALETTE.inkMuted, fontWeight: '600' },
  tabLabelActive: { color: PALETTE.obsidian, fontWeight: '800' },

  // Modals
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(13,14,17,0.58)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: PALETTE.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 22, gap: 10 },
  dragHandle: { width: 42, height: 4, borderRadius: 2, backgroundColor: '#D1D5DB', alignSelf: 'center', marginBottom: 4 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: PALETTE.ink },
  modalProductImg: { width: '100%', height: 148, borderRadius: 14 },
  allergenWarn: { fontSize: 12, color: PALETTE.amber, fontWeight: '700', marginTop: 4 },
  optionSelectRow: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: PALETTE.hairline,
    backgroundColor: '#FAFAFA',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  optionSelectRowActive: { backgroundColor: PALETTE.obsidian, borderColor: PALETTE.goldBtn },
  qtyStepperRow: { justifyContent: 'center', alignItems: 'center', gap: 18, marginVertical: 6 },
  stepperBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepperQty: { fontSize: 18, fontWeight: '800', color: PALETTE.ink, fontVariant: ['tabular-nums'] },
  closeTouch: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  chatBubble: { backgroundColor: '#F3F4F6', borderRadius: 12, padding: 10, marginBottom: 8, gap: 2 },
  chatSender: { fontSize: 11, fontWeight: '800', color: PALETTE.goldDeep },
  chatText: { fontSize: 13, color: PALETTE.ink },
  cartItemRow: {
    backgroundColor: '#FAF9F7',
    borderRadius: 12,
    padding: 10,
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  cartMiniStepper: { alignItems: 'center', gap: 8 },
  miniStepBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: PALETTE.white,
    justifyContent: 'center',
    alignItems: 'center',
  },
  miniStepQty: { fontSize: 14, fontWeight: '800', color: PALETTE.ink, fontVariant: ['tabular-nums'] },
  payCardBtn: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: PALETTE.hairline,
    backgroundColor: '#FAFAFA',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  payCardBtnActive: { backgroundColor: PALETTE.obsidian, borderColor: PALETTE.goldBtn },
  receiptBox: { backgroundColor: '#FAF9F7', borderRadius: 14, padding: 12, gap: 6, borderWidth: 1, borderColor: PALETTE.hairline },
  receiptNum: { fontSize: 13, fontWeight: '700', color: PALETTE.ink, fontVariant: ['tabular-nums'] },
  receiptDivider: { height: 1, backgroundColor: PALETTE.hairline, marginVertical: 4 },
  receiptTotal: { fontSize: 16, fontWeight: '800', color: PALETTE.goldDeep, fontVariant: ['tabular-nums'] },
});
