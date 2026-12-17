import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { apiRequest } from '../api/client';
import {
  checkBiometricAvailability,
  disableDeviceBiometrics,
  enrollDeviceBiometrics,
  type BiometricAvailability,
} from '../services/biometrics';
import { COLORS, UI_IMAGES, formatYER, resolveCatalogImage } from '../theme';
import type {
  AuthUser,
  CategoryItem,
  CouponOffer,
  CustomerAddress,
  DeliveryZone,
  NotificationItem,
  OrderMessage,
  OrderRecord,
  ProductItem,
  PromoBanner,
  StoreItem,
  SupportTicket,
  WalletRecord,
  WalletTransaction,
} from '../types';
import { AuthGate } from './AuthGate';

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
  CANCELLED: 'ملغي',
  REJECTED: 'مرفوض',
};

export function CustomerWorkspace({
  user,
  lang,
  onToggleLang,
  onAuthenticated,
  onLogout,
}: CustomerWorkspaceProps) {
  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  const [tab, setTab] = useState<TabKey>('home');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [bannerError, setBannerError] = useState('');
  const [bannerSuccess, setBannerSuccess] = useState('');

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
  const [orderNotes, setOrderNotes] = useState('');
  const [quoteData, setQuoteData] = useState<{
    distanceKm: number;
    pricing: {
      subtotal: number;
      deliveryFee: number;
      discountAmount: number;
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
  const [bioAvail, setBioAvail] = useState<BiometricAvailability | null>(null);

  const [activeOrderModal, setActiveOrderModal] = useState<OrderRecord | null>(null);
  const [orderMessages, setOrderMessages] = useState<OrderMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [addrFormVisible, setAddrFormVisible] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileForm, setProfileForm] = useState({ fullName: user?.fullName || '', phone: user?.phone || '' });
  const [ticketForm, setTicketForm] = useState({ subject: '', message: '' });

  const loadPublicCatalog = useCallback(async () => {
    const params = new URLSearchParams();
    if (searchQ.trim()) params.set('q', searchQ.trim());
    if (activeType !== 'all') params.set('type', activeType);
    if (selectedZoneId) params.set('zoneId', String(selectedZoneId));

    const [zRes, sRes, oRes] = await Promise.all([
      apiRequest<{ zones: DeliveryZone[] }>('/api/public/zones'),
      apiRequest<{ stores: StoreItem[] }>(`/api/public/stores?${params.toString()}`),
      apiRequest<{ coupons: CouponOffer[]; promotions: PromoBanner[] }>('/api/public/offers'),
    ]);
    setZones(zRes.zones ?? []);
    setStores(sRes.stores ?? []);
    setCoupons(oRes.coupons ?? []);
    setPromos(oRes.promotions ?? []);
  }, [searchQ, activeType, selectedZoneId]);

  const loadCustomerData = useCallback(async () => {
    if (!user) {
      setAddresses([]);
      setFavorites([]);
      setOrders([]);
      setWallet(null);
      setWalletTxs([]);
      setTickets([]);
      setNotifications([]);
      return;
    }
    const [addrRes, favRes, ordRes, walRes, tktRes, notifRes, bio] = await Promise.all([
      apiRequest<{ addresses: CustomerAddress[] }>('/api/customer/addresses').catch(() => ({ addresses: [] })),
      apiRequest<{ favorites: StoreItem[] }>('/api/customer/favorites').catch(() => ({ favorites: [] })),
      apiRequest<{ orders: OrderRecord[] }>('/api/customer/orders').catch(() => ({ orders: [] })),
      apiRequest<{ wallet: WalletRecord; transactions: WalletTransaction[] }>('/api/customer/wallet').catch(() => ({
        wallet: null,
        transactions: [],
      })),
      apiRequest<{ tickets: SupportTicket[] }>('/api/support/tickets').catch(() => ({ tickets: [] })),
      apiRequest<{ notifications: NotificationItem[] }>('/api/notifications').catch(() => ({ notifications: [] })),
      checkBiometricAvailability().catch(() => null),
    ]);
    setAddresses(addrRes.addresses ?? []);
    if (addrRes.addresses?.length && !selectedAddressId) {
      const def = addrRes.addresses.find((a) => a.isDefault) ?? addrRes.addresses[0];
      setSelectedAddressId(def.id);
    }
    setFavorites(favRes.favorites ?? []);
    setOrders(ordRes.orders ?? []);
    setWallet(walRes.wallet);
    setWalletTxs(walRes.transactions ?? []);
    setTickets(tktRes.tickets ?? []);
    setNotifications(notifRes.notifications ?? []);
    setBioAvail(bio);
  }, [user, selectedAddressId]);

  const refreshAll = useCallback(async () => {
    try {
      await Promise.all([loadPublicCatalog(), loadCustomerData()]);
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [loadPublicCatalog, loadCustomerData]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  // Poll active orders status while user has an active order or modal open
  useEffect(() => {
    if (!user) return;
    const hasActive = orders.some((o) => !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status));
    if (!hasActive && !activeOrderModal) return;
    const timer = setInterval(() => {
      loadCustomerData().catch(() => {});
      if (activeOrderModal) {
        apiRequest<{ messages: OrderMessage[] }>(`/api/orders/${activeOrderModal.id}/messages`)
          .then((r) => setOrderMessages(r.messages ?? []))
          .catch(() => {});
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [user, orders, activeOrderModal, loadCustomerData]);

  const openStore = async (slug: string) => {
    setSelectedStoreSlug(slug);
    setDetailLoading(true);
    setActiveStoreCatId('all');
    setMenuSearch('');
    try {
      const res = await apiRequest<{ store: StoreItem; categories: CategoryItem[]; products: ProductItem[] }>(
        `/api/public/stores/${encodeURIComponent(slug)}`,
      );
      setStoreDetail(res);
    } catch (err) {
      setBannerError((err as Error).message);
      setSelectedStoreSlug(null);
    } finally {
      setDetailLoading(false);
    }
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
      await loadCustomerData();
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
        total: quoteData.pricing.totalAmount,
        distanceKm: quoteData.distanceKm,
      };
    }
    const subtotal = cart.reduce((sum, line) => {
      const opts = (line.product.optionsJson ?? [])
        .filter((o) => line.selectedOptionIds.includes(o.id))
        .reduce((s, o) => s + Number(o.priceDelta || 0), 0);
      return sum + (Number(line.product.price) + opts) * line.quantity;
    }, 0);
    const deliveryFee = cart[0] ? Number(cart[0].store.deliveryFee || 0) : 0;
    return { subtotal, deliveryFee, discount: 0, total: subtotal + deliveryFee, distanceKm: null as number | null };
  }, [cart, quoteData]);

  // Real-time server quote sync whenever cart, address, or applied coupon changes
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
      pricing: {
        subtotal: number;
        deliveryFee: number;
        discountAmount: number;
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
        items: cart.map((l) => ({
          productId: l.product.id,
          quantity: l.quantity,
          selectedOptionIds: l.selectedOptionIds,
        })),
      },
    })
      .then((res) => setQuoteData(res))
      .catch(() => {});
  }, [cart, selectedAddressId, addresses, inlineAddr.lat, inlineAddr.lng, appliedCoupon]);

  const displayedStores = useMemo(() => {
    let list = [...stores];
    if (sortMode === 'openNow') {
      list = list.filter((s) => s.isOpen && !s.isTemporarilyClosed);
    } else if (sortMode === 'topRated') {
      list.sort((a, b) => Number(b.ratingAvg || 0) - Number(a.ratingAvg || 0));
    } else if (sortMode === 'lowestFee') {
      list.sort((a, b) => Number(a.deliveryFee || 0) - Number(b.deliveryFee || 0));
    } else if (sortMode === 'fastest') {
      list.sort((a, b) => Number(a.prepTimeMins || 0) - Number(b.prepTimeMins || 0));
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
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setInlineAddr((prev) => ({
        ...prev,
        lat: Number(pos.coords.latitude.toFixed(6)),
        lng: Number(pos.coords.longitude.toFixed(6)),
      }));
      setBannerSuccess(t('تم التقاط موقعك الحالي بنجاح.', 'GPS location captured.'));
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

  const saveProfileEdits = async () => {
    if (!profileForm.fullName.trim()) return;
    try {
      const res = await apiRequest<{ user: AuthUser }>('/api/auth/profile', {
        method: 'PATCH',
        body: { fullName: profileForm.fullName.trim(), phone: profileForm.phone.trim() },
      });
      onAuthenticated(res.user);
      setEditingProfile(false);
      setBannerSuccess(t('تم تحديث بيانات حسابك.', 'Profile updated cleanly.'));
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

  const handleReorder = async (orderId: number) => {
    try {
      const res = await apiRequest<{
        store: StoreItem;
        cartItems: Array<{ product: ProductItem; quantity: number; selectedOptionIds: string[] }>;
      }>(`/api/customer/orders/${orderId}/reorder`, { method: 'POST' });
      if (!res.store || !res.cartItems?.length) {
        setBannerError(t('منتجات هذا الطلب غير متوفرة حالياً.', 'Items from this order are currently unavailable.'));
        return;
      }
      setCart(res.cartItems.map((it) => ({ store: res.store, product: it.product, quantity: it.quantity, selectedOptionIds: it.selectedOptionIds || [] })));
      setActiveOrderModal(null);
      setSelectedStoreSlug(null);
      setTab('cart');
      setBannerSuccess(t('تمت إعادة تعبئة السلة من طلبك السابق!', 'Cart filled from previous order!'));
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
    try {
      const prefTags = [
        deliveryPref === 'LEAVE_AT_DOOR' ? t('اتركه عند الباب', 'Leave at door') : t('تسليم باليد', 'Hand to me'),
        noCutlery ? t('بدون أدوات بلاستيكية', 'No cutlery') : '',
        orderNotes.trim(),
      ]
        .filter(Boolean)
        .join(' | ');
      const idempotencyKey = `cust_${user.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const payload: Record<string, unknown> = {
        storeId: store.id,
        paymentMethod,
        couponCode: (appliedCoupon || couponInput).trim() || undefined,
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

      const res = await apiRequest<{ order: OrderRecord }>('/api/customer/orders', {
        method: 'POST',
        body: payload,
      });
      setCart([]);
      setCouponInput('');
      setAppliedCoupon('');
      setOrderNotes('');
      setQuoteData(null);
      setBannerSuccess(
        t(`تم تأكيد الطلب #${res.order.orderNumber} بنجاح!`, `Order #${res.order.orderNumber} confirmed!`),
      );
      await loadCustomerData();
      setTab('orders');
    } catch (err) {
      setBannerError((err as Error).message);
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

  const sendOrderChat = async () => {
    if (!activeOrderModal || !chatText.trim()) return;
    try {
      await apiRequest(`/api/orders/${activeOrderModal.id}/messages`, {
        method: 'POST',
        body: { message: chatText.trim() },
      });
      setChatText('');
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
      await loadCustomerData();
    } catch (err) {
      setBannerError((err as Error).message);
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

  const submitSupportTicket = async () => {
    if (!ticketForm.subject.trim() || !ticketForm.message.trim()) {
      setBannerError(t('أدخل عنوان التذكرة والتفاصيل.', 'Enter ticket subject and message.'));
      return;
    }
    try {
      await apiRequest('/api/support/tickets', {
        method: 'POST',
        body: { subject: ticketForm.subject.trim(), message: ticketForm.message.trim(), priority: 'NORMAL' },
      });
      setTicketForm({ subject: '', message: '' });
      setBannerSuccess(t('تم إرسال تذكرة الدعم الفني وسيرد الفريق المختص قريباً.', 'Support ticket submitted.'));
      await loadCustomerData();
    } catch (err) {
      setBannerError((err as Error).message);
    }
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

  const totalCartCount = cart.reduce((s, c) => s + c.quantity, 0);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.obsidian} />

      {/* Top Navigation Bar */}
      <View style={styles.header}>
        <View style={styles.headerActions}>
          <Pressable onPress={onToggleLang} style={styles.headerPillBtn}>
            <Text style={styles.headerPillText}>{isAr ? 'EN' : 'عربي'}</Text>
          </Pressable>
          <Pressable onPress={() => { setSelectedStoreSlug(null); setTab('cart'); }} style={styles.cartHeaderBtn}>
            <Text style={styles.cartHeaderText}>
              {t('السلة', 'Cart')} ({totalCartCount})
            </Text>
          </Pressable>
        </View>
        <View style={{ alignItems: isAr ? 'flex-end' : 'flex-start' }}>
          <Text style={styles.headerBrand}>{t('مواصل للعملاء', 'MAWASIL Customer')}</Text>
          <Text style={styles.headerSub}>
            {user ? user.fullName : t('وضع التصفح الحر (زائر)', 'Guest Browsing Mode')}
          </Text>
        </View>
      </View>

      {/* Alerts */}
      {bannerError ? (
        <Pressable onPress={() => setBannerError('')} style={styles.errBanner}>
          <Text style={styles.errBannerText}>{bannerError}</Text>
        </Pressable>
      ) : null}
      {bannerSuccess ? (
        <Pressable onPress={() => setBannerSuccess('')} style={styles.okBanner}>
          <Text style={styles.okBannerText}>{bannerSuccess}</Text>
        </Pressable>
      ) : null}

      {/* Main Content */}
      <View style={styles.body}>
        {loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={COLORS.gold} />
            <Text style={styles.mutedText}>{t('جاري تحميل المطاعم والمتاجر...', 'Loading stores and menus...')}</Text>
          </View>
        ) : selectedStoreSlug && storeDetail ? (
          /* STORE MENU DETAIL OVERLAY */
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad}>
            <Pressable onPress={() => { setSelectedStoreSlug(null); setStoreDetail(null); }} style={styles.backBtn}>
              <Text style={styles.backBtnText}>← {t('العودة للمتاجر', 'Back to Stores')}</Text>
            </Pressable>

            <View style={styles.storeHero}>
              <Image
                source={resolveCatalogImage(storeDetail.store.imageUrl, storeDetail.store.type)}
                style={styles.storeHeroImg}
              />
              <View style={styles.storeHeroMeta}>
                <Text style={styles.storeTitle}>{isAr ? storeDetail.store.nameAr : storeDetail.store.nameEn}</Text>
                <Text style={styles.mutedText}>
                  {storeDetail.store.city} · {storeDetail.store.ratingAvg} ★ · {t('التوصيل', 'Delivery')}:{' '}
                  {formatYER(storeDetail.store.deliveryFee, lang)} · {storeDetail.store.prepTimeMins} {t('د', 'm')}
                </Text>
                <Text style={styles.descText}>
                  {isAr ? storeDetail.store.descriptionAr : storeDetail.store.descriptionEn}
                </Text>
              </View>
            </View>

            <TextInput
              value={menuSearch}
              onChangeText={setMenuSearch}
              placeholder={t('ابحث داخل قائمة هذا المتجر...', 'Search items in this menu...')}
              placeholderTextColor="#9CA3AF"
              style={styles.searchInput}
            />

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catChipsRow}>
              <Pressable
                onPress={() => setActiveStoreCatId('all')}
                style={[styles.chip, activeStoreCatId === 'all' && styles.chipActive]}
              >
                <Text style={[styles.chipText, activeStoreCatId === 'all' && styles.chipTextActive]}>
                  {t('الكل', 'All')}
                </Text>
              </Pressable>
              {storeDetail.categories.map((cat) => (
                <Pressable
                  key={cat.id}
                  onPress={() => setActiveStoreCatId(cat.id)}
                  style={[styles.chip, activeStoreCatId === cat.id && styles.chipActive]}
                >
                  <Text style={[styles.chipText, activeStoreCatId === cat.id && styles.chipTextActive]}>
                    {isAr ? cat.nameAr : cat.nameEn}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            {detailLoading ? (
              <ActivityIndicator color={COLORS.gold} />
            ) : (
              <View style={styles.listGap}>
                {storeDetail.products
                  .filter((p) => activeStoreCatId === 'all' || p.categoryId === activeStoreCatId)
                  .filter((p) => {
                    const q = menuSearch.trim().toLowerCase();
                    if (!q) return true;
                    return `${p.nameAr} ${p.nameEn} ${p.descriptionAr} ${p.descriptionEn}`.toLowerCase().includes(q);
                  })
                  .map((product) => (
                    <View key={product.id} style={styles.productCard}>
                      <Image
                        source={resolveCatalogImage(product.imageUrl || storeDetail.store.imageUrl, storeDetail.store.type)}
                        style={styles.productImg}
                      />
                      <View style={styles.productInfo}>
                        <Text style={styles.productName}>{isAr ? product.nameAr : product.nameEn}</Text>
                        <Text style={styles.productDesc} numberOfLines={2}>
                          {isAr ? product.descriptionAr : product.descriptionEn}
                        </Text>
                        {product.ingredientsAr ? (
                          <Text style={styles.ingredientsText} numberOfLines={1}>
                            {isAr ? product.ingredientsAr : product.ingredientsEn || product.ingredientsAr}
                          </Text>
                        ) : null}
                        <View style={styles.productBottom}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <Text style={styles.priceText}>{formatYER(product.price, lang)}</Text>
                            {product.compareAtPrice && Number(product.compareAtPrice) > Number(product.price) ? (
                              <Text style={styles.comparePrice}>{formatYER(product.compareAtPrice, lang)}</Text>
                            ) : null}
                          </View>
                          <Pressable
                            disabled={!product.isAvailable || product.stockQty <= 0}
                            onPress={() => {
                              setOptionProduct(product);
                              setOptionSelections([]);
                              setOptionQty(1);
                              setOptionNote('');
                            }}
                            style={styles.addBtn}
                          >
                            <Text style={styles.addBtnText}>
                              {product.optionsJson?.length ? t('إضافات +', 'Customize +') : t('أضف للسلة', 'Add +')}
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    </View>
                  ))}
              </View>
            )}

            {totalCartCount > 0 ? (
              <Pressable onPress={() => { setSelectedStoreSlug(null); setTab('cart'); }} style={styles.stickyCartBar}>
                <Text style={styles.stickyCartCount}>{totalCartCount}</Text>
                <Text style={styles.stickyCartLabel}>{t('عرض السلة وإتمام الطلب', 'View Cart & Checkout')}</Text>
                <Text style={styles.stickyCartTotal}>{formatYER(cartSummary.total, lang)}</Text>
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
            {/* Keeta Top Delivery Address Bar */}
            <Pressable onPress={() => setTab(user ? 'account' : 'cart')} style={styles.addrQuickBar}>
              <Text style={styles.addrQuickText} numberOfLines={1}>
                📍 {t('التوصيل إلى:', 'Deliver to:')} {activeAddressLabel}
              </Text>
              <Text style={styles.linkGold}>{t('تغيير', 'Change')}</Text>
            </Pressable>

            {/* Hero */}
            <View style={styles.homeHero}>
              <Image source={UI_IMAGES.hero} style={styles.homeHeroImg} />
              <View style={styles.homeHeroOverlay}>
                <Text style={styles.heroBadge}>{t('مواصل الذهبية · ضمان الموعد وسرعة التوصيل', 'MAWASIL GOLD · ON-TIME GUARANTEE')}</Text>
                <Text style={styles.homeHeroTitle}>
                  {t('مطاعم، تموينات، وصيدليات معتمدة لباب بيتك', 'Restaurants, Groceries & Pharmacies to Your Door')}
                </Text>
              </View>
            </View>

            {/* Search & Filters */}
            <View style={styles.searchCard}>
              <TextInput
                value={searchQ}
                onChangeText={setSearchQ}
                placeholder={t('ابحث عن مطعم، وجبة، صيدلية أو تموينات...', 'Search restaurants, dishes, pharmacy...')}
                placeholderTextColor="#9CA3AF"
                style={styles.searchInput}
              />

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catChipsRow}>
                {[
                  { id: 'all', ar: 'الكل', en: 'All' },
                  { id: 'restaurant', ar: 'المطاعم', en: 'Restaurants' },
                  { id: 'grocery', ar: 'التموينات', en: 'Groceries' },
                  { id: 'pharmacy', ar: 'الصيدليات', en: 'Pharmacies' },
                  { id: 'retail', ar: 'التجزئة والبن', en: 'Coffee & Retail' },
                ].map((c) => (
                  <Pressable
                    key={c.id}
                    onPress={() => setActiveType(c.id)}
                    style={[styles.chip, activeType === c.id && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, activeType === c.id && styles.chipTextActive]}>
                      {isAr ? c.ar : c.en}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>

              {/* Keeta Smart Quick Filters */}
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
                    style={[styles.zoneChip, sortMode === s.id && styles.zoneChipActive]}
                  >
                    <Text style={[styles.zoneChipText, sortMode === s.id && styles.zoneChipTextActive]}>
                      {isAr ? s.ar : s.en}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>

              {zones.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catChipsRow}>
                  <Pressable
                    onPress={() => setSelectedZoneId(null)}
                    style={[styles.zoneChip, selectedZoneId === null && styles.zoneChipActive]}
                  >
                    <Text style={[styles.zoneChipText, selectedZoneId === null && styles.zoneChipTextActive]}>
                      {t('كل المدن', 'All Cities')}
                    </Text>
                  </Pressable>
                  {zones.map((z) => (
                    <Pressable
                      key={z.id}
                      onPress={() => setSelectedZoneId(z.id)}
                      style={[styles.zoneChip, selectedZoneId === z.id && styles.zoneChipActive]}
                    >
                      <Text style={[styles.zoneChipText, selectedZoneId === z.id && styles.zoneChipTextActive]}>
                        {z.city}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
            </View>

            {/* Active Promos / Coupons */}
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
                    style={styles.couponCard}
                  >
                    <Text style={styles.couponCode}>{cp.code}</Text>
                    <Text style={styles.couponDesc}>
                      {cp.discountType === 'PERCENT' ? `${cp.discountValue}%` : formatYER(cp.discountValue, lang)} {t('خصم · اضغط للتطبيق', 'OFF · Tap to apply')}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}

            {/* Store Grid */}
            <Text style={styles.sectionHeading}>
              {t('المتاجر والمطاعم المعتمدة', 'Verified Stores & Restaurants')} ({displayedStores.length})
            </Text>

            {displayedStores.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.mutedText}>{t('لا توجد متاجر مطابقة للبحث الحالي.', 'No stores match the current filter.')}</Text>
              </View>
            ) : (
              <View style={styles.listGap}>
                {displayedStores.map((store) => {
                  const isFav = favorites.some((f) => f.id === store.id);
                  const etaMin = Math.max(15, Number(store.prepTimeMins || 20));
                  return (
                    <Pressable key={store.id} onPress={() => openStore(store.slug)} style={styles.storeCard}>
                      <View style={styles.storeImgWrap}>
                        <Image source={resolveCatalogImage(store.imageUrl, store.type)} style={styles.storeCardImg} />
                        <Pressable onPress={() => toggleFavorite(store.id)} style={styles.favFloat}>
                          <Text style={[styles.favFloatText, isFav && { color: COLORS.danger }]}>{isFav ? '♥' : '♡'}</Text>
                        </Pressable>
                        <View style={styles.etaBadge}>
                          <Text style={styles.etaBadgeText}>
                            ⚡ {etaMin}-{etaMin + 12} {t('د · ضمان الموعد', 'm · On-Time')}
                          </Text>
                        </View>
                      </View>
                      <View style={styles.storeCardBody}>
                        <View style={styles.storeMetaRow}>
                          <Text style={styles.cityTag}>{store.city}</Text>
                          <Text style={styles.ratingTag}>★ {store.ratingAvg}</Text>
                          <Text style={[styles.openTag, (!store.isOpen || store.isTemporarilyClosed) && { color: COLORS.danger }]}>
                            {store.isOpen && !store.isTemporarilyClosed ? t('مفتوح الآن', 'Open') : t('مغلق', 'Closed')}
                          </Text>
                        </View>
                        <Text style={styles.storeCardTitle}>{isAr ? store.nameAr : store.nameEn}</Text>
                        <Text style={styles.descText} numberOfLines={2}>
                          {isAr ? store.descriptionAr : store.descriptionEn}
                        </Text>
                        <View style={styles.storeFooter}>
                          <Text style={styles.feeLabel}>
                            {t('التوصيل', 'Fee')}: {formatYER(store.deliveryFee, lang)} · {t('أدنى طلب', 'Min')}: {formatYER(store.minOrderAmount, lang)}
                          </Text>
                          <View style={styles.browsePill}>
                            <Text style={styles.browsePillText}>{t('تصفح القائمة', 'Menu')}</Text>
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
            <Text style={styles.sectionHeading}>{t('سلة المشتريات وإتمام الطلب', 'Cart & Checkout')}</Text>
            {cart.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.mutedText}>{t('سلة المشتريات فارغة حالياً.', 'Your shopping cart is empty.')}</Text>
                <Pressable onPress={() => setTab('home')} style={styles.primaryBtn}>
                  <Text style={styles.primaryBtnText}>{t('استعراض المطاعم والمتاجر', 'Browse Stores')}</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.listGap}>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>
                    {t('الطلب من:', 'Ordering from:')} {isAr ? cart[0].store.nameAr : cart[0].store.nameEn}
                  </Text>
                  {cart.map((line, idx) => (
                    <View key={`${line.product.id}-${idx}`} style={styles.cartRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.productName}>{isAr ? line.product.nameAr : line.product.nameEn}</Text>
                        <Text style={styles.mutedText}>{formatYER(line.product.price, lang)}</Text>
                      </View>
                      <View style={styles.qtyRow}>
                        <Pressable onPress={() => updateCartQty(idx, -1)} style={styles.qtyBtn}>
                          <Text style={styles.qtyBtnText}>−</Text>
                        </Pressable>
                        <Text style={styles.qtyVal}>{line.quantity}</Text>
                        <Pressable onPress={() => updateCartQty(idx, 1)} style={styles.qtyBtn}>
                          <Text style={styles.qtyBtnText}>+</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>

                <View style={styles.card}>
                  <Text style={styles.cardTitle}>{t('عنوان التوصيل', 'Delivery Address')}</Text>
                  {addresses.map((addr) => (
                    <Pressable
                      key={addr.id}
                      onPress={() => setSelectedAddressId(addr.id)}
                      style={[styles.addrOption, selectedAddressId === addr.id && styles.addrOptionActive]}
                    >
                      <Text style={styles.addrTitle}>
                        {addr.label} — {addr.city} / {addr.district}
                      </Text>
                      <Text style={styles.mutedText}>{addr.street}</Text>
                    </Pressable>
                  ))}
                  <Pressable onPress={() => setSelectedAddressId(null)} style={styles.linkBtn}>
                    <Text style={styles.linkGold}>+ {t('إدخال عنوان جديد أو تحديد موقعي GPS', 'Use custom address or current GPS')}</Text>
                  </Pressable>
                  {!selectedAddressId ? (
                    <View style={styles.listGap}>
                      <TextInput
                        value={inlineAddr.city}
                        onChangeText={(v) => setInlineAddr({ ...inlineAddr, city: v })}
                        placeholder={t('المدينة', 'City')}
                        style={styles.input}
                      />
                      <TextInput
                        value={inlineAddr.district}
                        onChangeText={(v) => setInlineAddr({ ...inlineAddr, district: v })}
                        placeholder={t('الحي', 'District')}
                        style={styles.input}
                      />
                      <TextInput
                        value={inlineAddr.street}
                        onChangeText={(v) => setInlineAddr({ ...inlineAddr, street: v })}
                        placeholder={t('الشارع / أقرب معلم', 'Street / Landmark')}
                        style={styles.input}
                      />
                      <Pressable onPress={useCurrentGpsForAddress} style={styles.secondaryBtn}>
                        <Text style={styles.secondaryBtnText}>
                          {t(`التقاط إحداثياتي الحالية (${inlineAddr.lat.toFixed(4)}, ${inlineAddr.lng.toFixed(4)})`, `Capture GPS (${inlineAddr.lat.toFixed(4)}, ${inlineAddr.lng.toFixed(4)})`)}
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>

                <View style={styles.card}>
                  <Text style={styles.cardTitle}>{t('الدفع وكود الخصم', 'Payment & Promo Code')}</Text>
                  <View style={styles.payRow}>
                    <Pressable
                      onPress={() => setPaymentMethod('COD')}
                      style={[styles.payChip, paymentMethod === 'COD' && styles.payChipActive]}
                    >
                      <Text style={[styles.payChipText, paymentMethod === 'COD' && styles.payChipTextActive]}>
                        {t('الدفع عند الاستلام', 'Cash on Delivery')}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setPaymentMethod('WALLET')}
                      style={[styles.payChip, paymentMethod === 'WALLET' && styles.payChipActive]}
                    >
                      <Text style={[styles.payChipText, paymentMethod === 'WALLET' && styles.payChipTextActive]}>
                        {t('المحفظة', 'Wallet')} ({formatYER(wallet?.balance ?? 0, lang)})
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.payRow}>
                    <Pressable
                      onPress={() => setDeliveryPref('HAND_TO_ME')}
                      style={[styles.zoneChip, deliveryPref === 'HAND_TO_ME' && styles.zoneChipActive, { flex: 1, alignItems: 'center' }]}
                    >
                      <Text style={[styles.zoneChipText, deliveryPref === 'HAND_TO_ME' && styles.zoneChipTextActive]}>
                        {t('تسليم باليد', 'Hand to Me')}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setDeliveryPref('LEAVE_AT_DOOR')}
                      style={[styles.zoneChip, deliveryPref === 'LEAVE_AT_DOOR' && styles.zoneChipActive, { flex: 1, alignItems: 'center' }]}
                    >
                      <Text style={[styles.zoneChipText, deliveryPref === 'LEAVE_AT_DOOR' && styles.zoneChipTextActive]}>
                        {t('اتركه عند الباب', 'Leave at Door')}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setNoCutlery((v) => !v)}
                      style={[styles.zoneChip, noCutlery && styles.zoneChipActive]}
                    >
                      <Text style={[styles.zoneChipText, noCutlery && styles.zoneChipTextActive]}>
                        {t('بدون أدوات', 'No Cutlery')}
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.payRow}>
                    <TextInput
                      value={couponInput}
                      onChangeText={setCouponInput}
                      autoCapitalize="characters"
                      placeholder={t('كود الخصم (مثل MAWASIL15)', 'Coupon code (e.g. MAWASIL15)')}
                      style={[styles.input, { flex: 1 }]}
                    />
                    <Pressable
                      onPress={() => {
                        setAppliedCoupon(couponInput.trim().toUpperCase());
                      }}
                      style={styles.secondaryBtn}
                    >
                      <Text style={styles.secondaryBtnText}>{t('تطبيق الكود', 'Apply')}</Text>
                    </Pressable>
                  </View>
                  {quoteData?.pricing?.couponError ? (
                    <Text style={{ color: COLORS.danger, fontSize: 12, fontWeight: '700' }}>{quoteData.pricing.couponError}</Text>
                  ) : quoteData?.pricing?.couponApplied ? (
                    <Text style={{ color: COLORS.success, fontSize: 12, fontWeight: '700' }}>
                      ✓ {t(`تم تطبيق الكود وخصم ${formatYER(cartSummary.discount, lang)}`, `Coupon applied (-${formatYER(cartSummary.discount, lang)})`)}
                    </Text>
                  ) : null}

                  <TextInput
                    value={orderNotes}
                    onChangeText={setOrderNotes}
                    placeholder={t('ملاحظات للمطعم أو المندوب', 'Delivery notes (optional)')}
                    style={styles.input}
                  />

                  <View style={styles.summaryBlock}>
                    <View style={styles.summaryRow}>
                      <Text style={styles.mutedText}>{t('المجموع الفرعي', 'Subtotal')}</Text>
                      <Text style={styles.priceText}>{formatYER(cartSummary.subtotal, lang)}</Text>
                    </View>
                    <View style={styles.summaryRow}>
                      <Text style={styles.mutedText}>
                        {t('رسوم التوصيل', 'Delivery Fee')}
                        {cartSummary.distanceKm ? ` (${cartSummary.distanceKm.toFixed(1)} كم)` : ''}
                      </Text>
                      <Text style={styles.priceText}>{formatYER(cartSummary.deliveryFee, lang)}</Text>
                    </View>
                    {cartSummary.discount > 0 ? (
                      <View style={styles.summaryRow}>
                        <Text style={{ color: COLORS.success, fontSize: 12, fontWeight: '700' }}>{t('الخصم الفوري', 'Promo Discount')}</Text>
                        <Text style={{ color: COLORS.success, fontSize: 13, fontWeight: '800' }}>−{formatYER(cartSummary.discount, lang)}</Text>
                      </View>
                    ) : null}
                    <View style={styles.summaryRow}>
                      <Text style={styles.cardTitle}>{t('الإجمالي النهائي', 'Final Total')}</Text>
                      <Text style={styles.totalGold}>{formatYER(cartSummary.total, lang)}</Text>
                    </View>
                  </View>

                  <Pressable onPress={placeOrder} disabled={placingOrder} style={styles.primaryBtn}>
                    {placingOrder ? (
                      <ActivityIndicator color={COLORS.obsidian} />
                    ) : (
                      <Text style={styles.primaryBtnText}>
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
            <Text style={styles.sectionHeading}>{t('طلباتي وتتبع التوصيل', 'My Orders & Live Tracking')}</Text>
            {!user ? (
              <View style={styles.emptyCard}>
                <Text style={styles.mutedText}>{t('سجل الدخول لمتابعة طلباتك المباشرة ورمز التسليم.', 'Sign in to view active orders and OTP codes.')}</Text>
                <Pressable onPress={() => setShowAuthModal(true)} style={styles.primaryBtn}>
                  <Text style={styles.primaryBtnText}>{t('تسجيل الدخول / حساب جديد', 'Sign In / Register')}</Text>
                </Pressable>
              </View>
            ) : orders.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.mutedText}>{t('لا توجد طلبات حتى الآن.', 'No orders placed yet.')}</Text>
              </View>
            ) : (
              <View style={styles.listGap}>
                {orders.map((ord) => {
                  const stepIdx = ['PENDING', 'ACCEPTED', 'PREPARING'].includes(ord.status)
                    ? 1
                    : ['READY_FOR_PICKUP', 'COURIER_ASSIGNED'].includes(ord.status)
                      ? 2
                      : ['PICKED_UP', 'ON_THE_WAY'].includes(ord.status)
                        ? 3
                        : ord.status === 'DELIVERED'
                          ? 4
                          : 0;
                  return (
                    <Pressable key={ord.id} onPress={() => openOrderDetails(ord)} style={styles.card}>
                      <View style={styles.orderHeader}>
                        <Text style={styles.orderNum}>#{ord.orderNumber}</Text>
                        <Text style={styles.statusBadge}>{isAr ? STATUS_AR[ord.status] || ord.status : ord.status}</Text>
                      </View>
                      <Text style={styles.cardTitle}>
                        {ord.store ? (isAr ? ord.store.nameAr : ord.store.nameEn) : t('متجر مواصل', 'MAWASIL Store')}
                      </Text>
                      {stepIdx > 0 ? (
                        <View style={styles.stepperRow}>
                          {[
                            t('تأكيد', 'Confirmed'),
                            t('تحضير', 'Prep'),
                            t('مندوب', 'Driver'),
                            t('وصل', 'Delivered'),
                          ].map((lbl, idx) => {
                            const filled = idx + 1 <= stepIdx;
                            return (
                              <View key={lbl} style={styles.stepItem}>
                                <View style={[styles.stepDot, filled && styles.stepDotFilled]} />
                                <Text style={[styles.stepText, filled && styles.stepTextFilled]}>{lbl}</Text>
                              </View>
                            );
                          })}
                        </View>
                      ) : null}
                      <Text style={styles.mutedText}>
                        {formatYER(ord.totalAmount, lang)} · {ord.paymentMethod}
                      </Text>
                      {ord.deliveryOtpCode && ord.status !== 'DELIVERED' && ord.status !== 'CANCELLED' ? (
                        <View style={styles.otpBox}>
                          <Text style={styles.otpLabel}>{t('رمز تأكيد التسليم للمندوب:', 'Delivery Verification OTP:')}</Text>
                          <Text style={styles.otpValue}>{ord.deliveryOtpCode}</Text>
                        </View>
                      ) : null}
                      <View style={styles.storeFooter}>
                        <Text style={styles.linkGold}>{t('التفاصيل والتتبع ←', 'Details & Track →')}</Text>
                        <Pressable onPress={() => handleReorder(ord.id)} style={styles.browsePill}>
                          <Text style={styles.browsePillText}>{t('إعادة الطلب ↻', 'Reorder ↻')}</Text>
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
            <Text style={styles.sectionHeading}>{t('المتاجر المفضلة', 'Favorite Stores')}</Text>
            {!user ? (
              <View style={styles.emptyCard}>
                <Text style={styles.mutedText}>{t('سجل الدخول لحفظ متاجرك ومطاعمك المفضلة.', 'Sign in to save favorite stores.')}</Text>
                <Pressable onPress={() => setShowAuthModal(true)} style={styles.primaryBtn}>
                  <Text style={styles.primaryBtnText}>{t('تسجيل الدخول', 'Sign In')}</Text>
                </Pressable>
              </View>
            ) : favorites.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.mutedText}>{t('لم تضف أي متجر إلى المفضلة بعد.', 'No favorite stores added yet.')}</Text>
              </View>
            ) : (
              <View style={styles.listGap}>
                {favorites.map((st) => (
                  <Pressable key={st.id} onPress={() => openStore(st.slug)} style={styles.productCard}>
                    <Image source={resolveCatalogImage(st.imageUrl, st.type)} style={styles.productImg} />
                    <View style={styles.productInfo}>
                      <Text style={styles.productName}>{isAr ? st.nameAr : st.nameEn}</Text>
                      <Text style={styles.mutedText}>
                        {st.city} · ★ {st.ratingAvg}
                      </Text>
                      <Pressable onPress={() => toggleFavorite(st.id)} style={{ marginTop: 6 }}>
                        <Text style={{ color: COLORS.danger, fontSize: 12, fontWeight: '700' }}>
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
            <Text style={styles.sectionHeading}>{t('حسابي والمحفظة والأمان', 'Account, Wallet & Security')}</Text>
            {!user ? (
              <View style={styles.emptyCard}>
                <Text style={styles.mutedText}>{t('سجل الدخول للوصول للمحفظة والعناوين والبصمة وتذاكر الدعم.', 'Sign in to manage wallet, addresses, biometrics & support.')}</Text>
                <Pressable onPress={() => setShowAuthModal(true)} style={styles.primaryBtn}>
                  <Text style={styles.primaryBtnText}>{t('دخول / إنشاء حساب عميل', 'Sign In / Register Customer')}</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.listGap}>
                <View style={styles.card}>
                  <View style={styles.orderHeader}>
                    <View>
                      <Text style={styles.cardTitle}>{user.fullName}</Text>
                      <Text style={styles.mutedText}>{user.email}</Text>
                      {user.phone ? <Text style={styles.mutedText}>{user.phone}</Text> : null}
                    </View>
                    <Pressable
                      onPress={() => {
                        setProfileForm({ fullName: user.fullName, phone: user.phone || '' });
                        setEditingProfile((v) => !v);
                      }}
                    >
                      <Text style={styles.linkGold}>{editingProfile ? t('إلغاء', 'Cancel') : t('تعديل', 'Edit')}</Text>
                    </Pressable>
                  </View>
                  {editingProfile ? (
                    <View style={styles.listGap}>
                      <TextInput
                        value={profileForm.fullName}
                        onChangeText={(v) => setProfileForm({ ...profileForm, fullName: v })}
                        placeholder={t('الاسم الكامل', 'Full Name')}
                        style={styles.input}
                      />
                      <TextInput
                        value={profileForm.phone}
                        onChangeText={(v) => setProfileForm({ ...profileForm, phone: v })}
                        placeholder={t('رقم الجوال', 'Phone')}
                        style={styles.input}
                      />
                      <Pressable onPress={saveProfileEdits} style={styles.primaryBtn}>
                        <Text style={styles.primaryBtnText}>{t('حفظ التعديلات', 'Save Profile')}</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>

                {/* Wallet */}
                <View style={styles.walletCard}>
                  <Text style={styles.walletLabel}>{t('رصيد محفظة مواصل', 'MAWASIL Wallet Balance')}</Text>
                  <Text style={styles.walletBalance}>{formatYER(wallet?.balance ?? 0, lang)}</Text>
                  {walletTxs.slice(0, 3).map((tx) => (
                    <Text key={tx.id} style={styles.walletTx}>
                      {tx.type}: {formatYER(tx.amount, lang)} — {tx.note}
                    </Text>
                  ))}
                </View>

                {/* Biometric Lock */}
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>{t('أمان البصمة وحفظ الدخول', 'Biometric Security Lock')}</Text>
                  <Text style={styles.mutedText}>
                    {bioAvail?.enrolledCred
                      ? t('البصمة مفعّلة لهذا الجهاز لتسجيل الدخول الفوري واستعادة كلمة المرور.', 'Fingerprint / Face ID is active on this device.')
                      : t('فعّل البصمة للدخول السريع دون إعادة كتابة كلمة المرور.', 'Enable Fingerprint / Face ID for instant sign-in.')}
                  </Text>
                  <Pressable onPress={handleToggleBiometric} style={styles.secondaryBtn}>
                    <Text style={styles.secondaryBtnText}>
                      {bioAvail?.enrolledCred ? t('إلغاء ربط البصمة', 'Disable Biometrics') : t('تفعيل الدخول بالبصمة الآن', 'Enable Biometrics Now')}
                    </Text>
                  </Pressable>
                </View>

                {/* Saved Addresses */}
                <View style={styles.card}>
                  <View style={styles.orderHeader}>
                    <Text style={styles.cardTitle}>{t('عناوين التوصيل المحفوظة', 'Saved Addresses')} ({addresses.length})</Text>
                    <Pressable onPress={() => setAddrFormVisible((v) => !v)}>
                      <Text style={styles.linkGold}>+ {t('جديد', 'Add')}</Text>
                    </Pressable>
                  </View>
                  {addrFormVisible ? (
                    <View style={styles.listGap}>
                      <TextInput
                        value={inlineAddr.label}
                        onChangeText={(v) => setInlineAddr({ ...inlineAddr, label: v })}
                        placeholder={t('الاسم (المنزل / العمل)', 'Label (Home / Office)')}
                        style={styles.input}
                      />
                      <TextInput
                        value={inlineAddr.city}
                        onChangeText={(v) => setInlineAddr({ ...inlineAddr, city: v })}
                        placeholder={t('المدينة', 'City')}
                        style={styles.input}
                      />
                      <TextInput
                        value={inlineAddr.district}
                        onChangeText={(v) => setInlineAddr({ ...inlineAddr, district: v })}
                        placeholder={t('الحي', 'District')}
                        style={styles.input}
                      />
                      <TextInput
                        value={inlineAddr.street}
                        onChangeText={(v) => setInlineAddr({ ...inlineAddr, street: v })}
                        placeholder={t('الشارع', 'Street')}
                        style={styles.input}
                      />
                      <Pressable onPress={useCurrentGpsForAddress} style={styles.secondaryBtn}>
                        <Text style={styles.secondaryBtnText}>{t('تحديث إحداثيات GPS الحالية', 'Update GPS Coordinates')}</Text>
                      </Pressable>
                      <Pressable onPress={saveNewAddress} style={styles.primaryBtn}>
                        <Text style={styles.primaryBtnText}>{t('حفظ العنوان', 'Save Address')}</Text>
                      </Pressable>
                    </View>
                  ) : null}
                  {addresses.map((a) => (
                    <View key={a.id} style={[styles.addrOption, selectedAddressId === a.id && styles.addrOptionActive]}>
                      <View style={styles.orderHeader}>
                        <Pressable onPress={() => setSelectedAddressId(a.id)} style={{ flex: 1 }}>
                          <Text style={styles.addrTitle}>{a.label} — {a.city}</Text>
                          <Text style={styles.mutedText}>{a.district} / {a.street}</Text>
                        </Pressable>
                        <Pressable onPress={() => deleteAddress(a.id)}>
                          <Text style={{ color: COLORS.danger, fontSize: 12, fontWeight: '700' }}>{t('حذف', 'Remove')}</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>

                {/* Support Tickets */}
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>{t('الدعم الفني والتذاكر', 'Customer Support Tickets')}</Text>
                  <TextInput
                    value={ticketForm.subject}
                    onChangeText={(v) => setTicketForm({ ...ticketForm, subject: v })}
                    placeholder={t('موضوع التذكرة', 'Subject')}
                    style={styles.input}
                  />
                  <TextInput
                    value={ticketForm.message}
                    onChangeText={(v) => setTicketForm({ ...ticketForm, message: v })}
                    placeholder={t('اكتب تفاصيل استفسارك هنا...', 'Describe your issue or inquiry...')}
                    multiline
                    style={[styles.input, { minHeight: 70 }]}
                  />
                  <Pressable onPress={submitSupportTicket} style={styles.secondaryBtn}>
                    <Text style={styles.secondaryBtnText}>{t('إرسال تذكرة دعم', 'Submit Support Ticket')}</Text>
                  </Pressable>
                  {tickets.slice(0, 3).map((tk) => (
                    <View key={tk.id} style={styles.ticketRow}>
                      <Text style={styles.addrTitle}>#{tk.id} {tk.subject} ({tk.status})</Text>
                      {tk.adminReply ? <Text style={styles.okBannerText}>{t('رد الدعم:', 'Reply:')} {tk.adminReply}</Text> : null}
                    </View>
                  ))}
                </View>

                {/* Notifications */}
                {notifications.length > 0 ? (
                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>{t('أحدث الإشعارات', 'Recent Notifications')}</Text>
                    {notifications.slice(0, 5).map((n) => (
                      <Pressable key={n.id} onPress={() => markNotifRead(n.id)} style={styles.ticketRow}>
                        <Text style={[styles.addrTitle, !n.isRead && { color: COLORS.gold }]}>
                          {!n.isRead ? '● ' : ''}{isAr ? n.titleAr : n.titleEn}
                        </Text>
                        <Text style={styles.mutedText}>{isAr ? n.bodyAr : n.bodyEn}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}

                <Pressable onPress={onLogout} style={styles.logoutBtn}>
                  <Text style={styles.logoutBtnText}>{t('تسجيل الخروج من الحساب', 'Sign Out')}</Text>
                </Pressable>
              </View>
            )}
          </ScrollView>
        )}
      </View>

      {/* Bottom Tab Navigation */}
      <View style={styles.tabBar}>
        {(
          [
            { key: 'home', ar: 'الرئيسية', en: 'Stores' },
            { key: 'cart', ar: `السلة (${totalCartCount})`, en: `Cart (${totalCartCount})` },
            { key: 'orders', ar: 'طلباتي', en: 'Orders' },
            { key: 'favorites', ar: 'المفضلة', en: 'Saved' },
            { key: 'account', ar: 'حسابي', en: 'Account' },
          ] as Array<{ key: TabKey; ar: string; en: string }>
        ).map((item) => {
          const active = !selectedStoreSlug && tab === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => {
                setSelectedStoreSlug(null);
                setTab(item.key);
              }}
              style={[styles.tabBtn, active && styles.tabBtnActive]}
            >
              <Text style={[styles.tabBtnText, active && styles.tabBtnTextActive]}>
                {isAr ? item.ar : item.en}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Product Options & Quantity Modal */}
      <Modal visible={Boolean(optionProduct)} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <Text style={styles.cardTitle}>{isAr ? optionProduct?.nameAr : optionProduct?.nameEn}</Text>
            <Text style={styles.mutedText}>
              {optionProduct ? (isAr ? optionProduct.descriptionAr : optionProduct.descriptionEn) : ''}
            </Text>
            {(optionProduct?.optionsJson?.length ?? 0) > 0 ? (
              <>
                <Text style={styles.label}>{t('اختر الإضافات الاختيارية:', 'Select optional add-ons:')}</Text>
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
                      style={[styles.addrOption, checked && styles.addrOptionActive]}
                    >
                      <Text style={styles.addrTitle}>{isAr ? opt.nameAr : opt.nameEn}</Text>
                      <Text style={styles.priceText}>+{formatYER(opt.priceDelta, lang)}</Text>
                    </Pressable>
                  );
                })}
              </>
            ) : null}
            <View style={styles.summaryRow}>
              <Text style={styles.label}>{t('الكمية المطلوبة:', 'Quantity:')}</Text>
              <View style={styles.qtyRow}>
                <Pressable onPress={() => setOptionQty((q) => Math.max(1, q - 1))} style={styles.qtyBtn}>
                  <Text style={styles.qtyBtnText}>−</Text>
                </Pressable>
                <Text style={styles.qtyVal}>{optionQty}</Text>
                <Pressable onPress={() => setOptionQty((q) => q + 1)} style={styles.qtyBtn}>
                  <Text style={styles.qtyBtnText}>+</Text>
                </Pressable>
              </View>
            </View>
            <TextInput
              value={optionNote}
              onChangeText={setOptionNote}
              placeholder={t('ملاحظات خاصة لهذا الصنف (مثال: بدون بصل)', 'Item instructions (optional)')}
              style={styles.input}
            />
            <View style={styles.payRow}>
              <Pressable onPress={() => setOptionProduct(null)} style={styles.secondaryBtn}>
                <Text style={styles.secondaryBtnText}>{t('إلغاء', 'Cancel')}</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  if (optionProduct && storeDetail) {
                    addToCart(optionProduct, storeDetail.store, optionSelections, optionQty, optionNote);
                  }
                  setOptionProduct(null);
                }}
                style={[styles.primaryBtn, { flex: 1 }]}
              >
                <Text style={styles.primaryBtnText}>{t(`إضافة (${optionQty}) للسلة`, `Add (${optionQty}) to Cart`)}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Order Detail, Live Tracking & Chat Modal */}
      <Modal visible={Boolean(activeOrderModal)} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <ScrollView style={styles.modalSheetScroll} contentContainerStyle={{ gap: 10 }}>
            <Text style={styles.cardTitle}>
              {t('تفاصيل الطلب', 'Order')} #{activeOrderModal?.orderNumber}
            </Text>
            <Text style={styles.statusBadge}>
              {isAr ? STATUS_AR[activeOrderModal?.status || ''] || activeOrderModal?.status : activeOrderModal?.status}
            </Text>
            {activeOrderModal?.driver ? (
              <View style={styles.addrOption}>
                <Text style={styles.addrTitle}>
                  {t('المندوب:', 'Courier:')} {activeOrderModal.driver.fullName} · {activeOrderModal.driver.phone}
                </Text>
                <Text style={styles.mutedText}>
                  {activeOrderModal.driver.vehicleType} ({activeOrderModal.driver.plateNumber})
                  {activeOrderModal.driver.currentLat !== null
                    ? ` · GPS (${activeOrderModal.driver.currentLat?.toFixed(4)}, ${activeOrderModal.driver.currentLng?.toFixed(4)})`
                    : ''}
                </Text>
              </View>
            ) : null}

            <Text style={styles.label}>{t('محادثة الطلب المباشرة', 'Order Chat')}</Text>
            <View style={styles.chatBox}>
              {orderMessages.length === 0 ? (
                <Text style={styles.mutedText}>{t('لا توجد رسائل بعد.', 'No messages yet.')}</Text>
              ) : (
                orderMessages.map((m) => (
                  <View key={m.id} style={styles.chatBubble}>
                    <Text style={styles.chatSender}>{m.senderName}</Text>
                    <Text style={styles.chatMsg}>{m.message}</Text>
                  </View>
                ))
              )}
            </View>
            <View style={styles.payRow}>
              <TextInput
                value={chatText}
                onChangeText={setChatText}
                placeholder={t('أرسل رسالة للمندوب أو المتجر...', 'Message courier or store...')}
                style={[styles.input, { flex: 1 }]}
              />
              <Pressable onPress={sendOrderChat} style={styles.addBtn}>
                <Text style={styles.addBtnText}>{t('إرسال', 'Send')}</Text>
              </Pressable>
            </View>

            {activeOrderModal?.status === 'PENDING' ? (
              <Pressable onPress={() => activeOrderModal && cancelOrder(activeOrderModal.id)} style={styles.logoutBtn}>
                <Text style={styles.logoutBtnText}>{t('إلغاء الطلب', 'Cancel Order')}</Text>
              </Pressable>
            ) : null}

            {activeOrderModal?.status === 'DELIVERED' ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{t('تقييم التجربة (من 1 إلى 5)', 'Rate Your Order')}</Text>
                <View style={styles.payRow}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Pressable
                      key={n}
                      onPress={() => setReviewRating(n)}
                      style={[styles.chip, reviewRating === n && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, reviewRating === n && styles.chipTextActive]}>{n} ★</Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput
                  value={reviewComment}
                  onChangeText={setReviewComment}
                  placeholder={t('تعليقك على الجودة وسرعة التوصيل', 'Optional feedback...')}
                  style={styles.input}
                />
                <Pressable onPress={() => submitReview(activeOrderModal.id)} style={styles.primaryBtn}>
                  <Text style={styles.primaryBtnText}>{t('إرسال التقييم', 'Submit Rating')}</Text>
                </Pressable>
              </View>
            ) : null}

            <Pressable onPress={() => setActiveOrderModal(null)} style={styles.secondaryBtn}>
              <Text style={styles.secondaryBtnText}>{t('إغلاق', 'Close')}</Text>
            </Pressable>
          </ScrollView>
        </View>
      </Modal>

      {/* Sign-In Modal for Guests */}
      <Modal visible={showAuthModal} animationType="slide">
        <View style={{ flex: 1 }}>
          <AuthGate
            lang={lang}
            onToggleLang={onToggleLang}
            onAuthenticated={(u) => {
              setShowAuthModal(false);
              onAuthenticated(u);
            }}
            onGuestBrowse={() => setShowAuthModal(false)}
          />
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.obsidian },
  header: {
    backgroundColor: COLORS.obsidian,
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? 8 : 4,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#23262F',
  },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerPillBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#191B20',
    borderWidth: 1,
    borderColor: '#374151',
  },
  headerPillText: { color: COLORS.white, fontSize: 12, fontWeight: '700' },
  cartHeaderBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: COLORS.gold,
  },
  cartHeaderText: { color: COLORS.obsidian, fontSize: 12, fontWeight: '800' },
  headerBrand: { color: COLORS.goldBright, fontSize: 15, fontWeight: '800' },
  headerSub: { color: '#A8A29E', fontSize: 11 },
  errBanner: { backgroundColor: COLORS.dangerBg, padding: 10, borderBottomWidth: 1, borderBottomColor: '#FCA5A5' },
  errBannerText: { color: COLORS.danger, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  okBanner: { backgroundColor: COLORS.successBg, padding: 10, borderBottomWidth: 1, borderBottomColor: '#86EFAC' },
  okBannerText: { color: COLORS.success, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  body: { flex: 1, backgroundColor: COLORS.surfaceLight },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  scroll: { flex: 1 },
  scrollPad: { padding: 14, paddingBottom: 28, gap: 14 },
  homeHero: { borderRadius: 18, overflow: 'hidden', height: 150, backgroundColor: COLORS.obsidian },
  homeHeroImg: { width: '100%', height: '100%', opacity: 0.55 },
  homeHeroOverlay: {
    position: 'absolute',
    inset: 0,
    padding: 16,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(13,14,17,0.42)',
  },
  heroBadge: { color: COLORS.goldBright, fontSize: 11, fontWeight: '800' },
  homeHeroTitle: { color: COLORS.white, fontSize: 18, fontWeight: '800', marginTop: 4 },
  searchCard: { backgroundColor: COLORS.white, borderRadius: 16, padding: 12, gap: 10, borderWidth: 1, borderColor: COLORS.borderLight },
  searchInput: {
    backgroundColor: '#F5F5F4',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.ink,
  },
  catChipsRow: { gap: 8, paddingVertical: 2 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, backgroundColor: '#F5F5F4', borderWidth: 1, borderColor: COLORS.borderLight },
  chipActive: { backgroundColor: COLORS.obsidian, borderColor: COLORS.obsidian },
  chipText: { color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  chipTextActive: { color: COLORS.goldBright },
  zoneChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.borderMuted },
  zoneChipActive: { borderColor: COLORS.gold, backgroundColor: COLORS.goldSoft },
  zoneChipText: { color: COLORS.muted, fontSize: 12, fontWeight: '600' },
  zoneChipTextActive: { color: COLORS.obsidian, fontWeight: '800' },
  couponCard: {
    backgroundColor: COLORS.obsidian,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: COLORS.gold,
  },
  couponCode: { color: COLORS.goldBright, fontSize: 15, fontWeight: '800' },
  couponDesc: { color: '#E7E5E4', fontSize: 11, marginTop: 2 },
  sectionHeading: { color: COLORS.ink, fontSize: 16, fontWeight: '800' },
  listGap: { gap: 12 },
  storeCard: { backgroundColor: COLORS.white, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: COLORS.borderLight },
  storeImgWrap: { height: 160, backgroundColor: '#E7E5E4' },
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
  favFloatText: { fontSize: 18, color: COLORS.ink },
  storeCardBody: { padding: 14, gap: 6 },
  storeMetaRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  cityTag: { color: COLORS.muted, fontSize: 11, fontWeight: '700' },
  ratingTag: { color: COLORS.gold, fontSize: 12, fontWeight: '800' },
  openTag: { color: COLORS.success, fontSize: 11, fontWeight: '700' },
  storeCardTitle: { color: COLORS.ink, fontSize: 16, fontWeight: '800' },
  descText: { color: COLORS.muted, fontSize: 12, lineHeight: 18 },
  storeFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#F5F5F4' },
  feeLabel: { color: COLORS.muted, fontSize: 12, fontWeight: '600' },
  browsePill: { backgroundColor: COLORS.obsidian, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 10 },
  browsePillText: { color: COLORS.goldBright, fontSize: 12, fontWeight: '700' },
  backBtn: { alignSelf: 'flex-start', paddingVertical: 6, paddingHorizontal: 12, backgroundColor: COLORS.white, borderRadius: 10, borderWidth: 1, borderColor: COLORS.borderLight },
  backBtnText: { color: COLORS.ink, fontWeight: '700', fontSize: 12 },
  storeHero: { backgroundColor: COLORS.white, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: COLORS.borderLight },
  storeHeroImg: { width: '100%', height: 180 },
  storeHeroMeta: { padding: 14, gap: 6 },
  storeTitle: { color: COLORS.ink, fontSize: 18, fontWeight: '800' },
  productCard: {
    flexDirection: 'row',
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 10,
    gap: 12,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  productImg: { width: 88, height: 88, borderRadius: 12, backgroundColor: '#F5F5F4' },
  productInfo: { flex: 1, justifyContent: 'space-between', gap: 4 },
  productName: { color: COLORS.ink, fontSize: 14, fontWeight: '800' },
  productDesc: { color: COLORS.muted, fontSize: 12 },
  ingredientsText: { color: '#78716C', fontSize: 11 },
  productBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  priceText: { color: COLORS.ink, fontSize: 13, fontWeight: '800' },
  addBtn: { backgroundColor: COLORS.gold, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 9 },
  addBtnText: { color: COLORS.obsidian, fontSize: 12, fontWeight: '800' },
  card: { backgroundColor: COLORS.white, borderRadius: 16, padding: 14, gap: 10, borderWidth: 1, borderColor: COLORS.borderLight },
  cardTitle: { color: COLORS.ink, fontSize: 15, fontWeight: '800' },
  emptyCard: { backgroundColor: COLORS.white, borderRadius: 16, padding: 24, alignItems: 'center', gap: 12, borderWidth: 1, borderColor: COLORS.borderLight },
  mutedText: { color: COLORS.muted, fontSize: 12 },
  cartRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#F5F5F4' },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  qtyBtn: { width: 28, height: 28, borderRadius: 8, backgroundColor: '#F5F5F4', alignItems: 'center', justifyContent: 'center' },
  qtyBtnText: { color: COLORS.ink, fontSize: 16, fontWeight: '800' },
  qtyVal: { color: COLORS.ink, fontSize: 14, fontWeight: '800', minWidth: 18, textAlign: 'center' },
  addrOption: { padding: 10, borderRadius: 12, borderWidth: 1, borderColor: COLORS.borderLight, backgroundColor: '#FAFAF9', gap: 2 },
  addrOptionActive: { borderColor: COLORS.gold, backgroundColor: '#FFFBEB' },
  addrTitle: { color: COLORS.ink, fontSize: 13, fontWeight: '700' },
  linkBtn: { paddingVertical: 4 },
  linkGold: { color: COLORS.gold, fontSize: 12, fontWeight: '800' },
  input: { backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.borderMuted, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, color: COLORS.ink },
  payRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  payChip: { flex: 1, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: COLORS.borderMuted, alignItems: 'center' },
  payChipActive: { backgroundColor: COLORS.obsidian, borderColor: COLORS.obsidian },
  payChipText: { color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  payChipTextActive: { color: COLORS.goldBright },
  summaryBlock: { gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: COLORS.borderLight },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totalGold: { color: COLORS.gold, fontSize: 16, fontWeight: '800' },
  primaryBtn: { backgroundColor: COLORS.gold, borderRadius: 12, paddingVertical: 13, paddingHorizontal: 16, alignItems: 'center' },
  primaryBtnText: { color: COLORS.obsidian, fontSize: 14, fontWeight: '800' },
  secondaryBtn: { backgroundColor: COLORS.obsidian, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 14, alignItems: 'center' },
  secondaryBtnText: { color: COLORS.goldBright, fontSize: 12, fontWeight: '700' },
  orderHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  orderNum: { color: COLORS.ink, fontSize: 14, fontWeight: '800' },
  statusBadge: { color: COLORS.gold, fontSize: 12, fontWeight: '800', backgroundColor: '#FFFBEB', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, alignSelf: 'flex-start' },
  otpBox: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FCD34D', borderRadius: 10, padding: 10 },
  otpLabel: { color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  otpValue: { color: COLORS.obsidian, fontSize: 18, fontWeight: '900', letterSpacing: 3 },
  walletCard: { backgroundColor: COLORS.obsidian, borderRadius: 16, padding: 16, gap: 6 },
  walletLabel: { color: '#A8A29E', fontSize: 12 },
  walletBalance: { color: COLORS.goldBright, fontSize: 24, fontWeight: '900' },
  walletTx: { color: '#E7E5E4', fontSize: 11 },
  ticketRow: { paddingVertical: 6, borderTopWidth: 1, borderTopColor: '#F5F5F4', gap: 2 },
  logoutBtn: { backgroundColor: COLORS.dangerBg, borderRadius: 12, paddingVertical: 13, alignItems: 'center', borderWidth: 1, borderColor: '#FCA5A5' },
  logoutBtnText: { color: COLORS.danger, fontSize: 13, fontWeight: '800' },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    paddingVertical: 6,
    paddingHorizontal: 6,
    gap: 4,
  },
  tabBtn: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center' },
  tabBtnActive: { backgroundColor: COLORS.obsidian },
  tabBtnText: { color: COLORS.muted, fontSize: 11, fontWeight: '700' },
  tabBtnTextActive: { color: COLORS.goldBright },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: COLORS.white, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, gap: 12 },
  modalSheetScroll: { backgroundColor: COLORS.white, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, maxHeight: '85%' },
  label: { color: COLORS.ink, fontSize: 13, fontWeight: '800', marginTop: 4 },
  chatBox: { backgroundColor: '#F5F5F4', borderRadius: 12, padding: 10, gap: 8, minHeight: 80 },
  chatBubble: { backgroundColor: COLORS.white, borderRadius: 10, padding: 8, borderWidth: 1, borderColor: COLORS.borderLight },
  chatSender: { color: COLORS.gold, fontSize: 11, fontWeight: '800' },
  chatMsg: { color: COLORS.ink, fontSize: 13 },
  addrQuickBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.white,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    gap: 8,
  },
  addrQuickText: { flex: 1, color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  etaBadge: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    backgroundColor: 'rgba(13,14,17,0.88)',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: COLORS.gold,
  },
  etaBadgeText: { color: COLORS.goldBright, fontSize: 11, fontWeight: '800' },
  comparePrice: { color: COLORS.muted, fontSize: 11, textDecorationLine: 'line-through', marginTop: 1 },
  stickyCartBar: {
    marginTop: 8,
    backgroundColor: COLORS.obsidian,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: COLORS.gold,
  },
  stickyCartCount: {
    backgroundColor: COLORS.gold,
    color: COLORS.obsidian,
    fontWeight: '900',
    fontSize: 13,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 8,
  },
  stickyCartLabel: { color: COLORS.white, fontWeight: '800', fontSize: 14 },
  stickyCartTotal: { color: COLORS.goldBright, fontWeight: '900', fontSize: 14 },
  stepperRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    backgroundColor: '#FAFAF9',
    borderRadius: 10,
  },
  stepItem: { alignItems: 'center', gap: 4, flex: 1 },
  stepDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#D6D3D1' },
  stepDotFilled: { backgroundColor: COLORS.gold },
  stepText: { fontSize: 10, color: COLORS.muted, fontWeight: '600' },
  stepTextFilled: { color: COLORS.obsidian, fontWeight: '800' },
});
