import React, { useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import { Home, Grid, Package, Heart, User } from 'lucide-react-native';
import { mobileApi } from '../api/client';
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
  SessionRecord,
  SiteConfig,
  Store,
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
  onReload: () => Promise<void>;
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
    onReload,
    onSignOut,
    onMessage,
  } = props;

  const isAr = lang === 'ar';
  const currency = siteConfig?.deliveryDefaults.currencyCode || 'YER';
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [selectedStore, setSelectedStore] = useState<{ store: Store; products: Product[] } | null>(null);
  const [productModal, setProductModal] = useState<Product | null>(null);
  const [selectedOpts, setSelectedOpts] = useState<string[]>([]);
  const [productQty, setProductQty] = useState(1);

  const [selectedOrderReview, setSelectedOrderReview] = useState<CustomerOrder | null>(null);
  const [chatOrder, setChatOrder] = useState<CustomerOrder | null>(null);
  const [chatMessages, setChatMessages] = useState<OrderMessage[]>([]);
  const [chatInput, setChatInput] = useState('');

  const [couponCode, setCouponCode] = useState('');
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
  const [pushTokenInput, setPushTokenInput] = useState('');
  const [newAddress, setNewAddress] = useState({
    label: 'المنزل',
    city: siteConfig?.deliveryDefaults.defaultCity || 'صنعاء',
    district: '',
    street: '',
  });
  const [reviewForm, setReviewForm] = useState({ merchantRating: '5', courierRating: '5', comment: '' });
  const [supportForm, setSupportForm] = useState({ subject: '', message: '' });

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
      const res = await mobileApi<{ store: Store; products: Product[] }>(`/api/public/stores/${encodeURIComponent(slug)}`);
      setSelectedStore(res);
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
    onMessage(t('تمت الإضافة للسلة', 'Added to bag'));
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
          couponCode: couponCode.trim() || undefined,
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
      setActiveTab('orders');
      await onReload();
      onMessage(t(`تم إنشاء الطلب ${res.order.orderNumber} بنجاح`, `Order ${res.order.orderNumber} placed`));
    } catch (err) {
      onMessage((err as Error).message);
    } finally {
      setSubmittingOrder(false);
    }
  };

  const tabs: Array<{ key: CustomerTabKey; ar: string; en: string; Icon: typeof Home }> = [
    { key: 'home', ar: 'الرئيسية', en: 'Home', Icon: Home },
    { key: 'categories', ar: 'التصنيفات', en: 'Categories', Icon: Grid },
    { key: 'orders', ar: 'طلباتي', en: 'Orders', Icon: Package },
    { key: 'favorites', ar: 'المفضلة', en: 'Favorites', Icon: Heart },
    { key: 'account', ar: 'حسابي', en: 'Account', Icon: User },
  ];

  return (
    <View style={styles.root}>
      {selectedStore ? (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
          <Pressable onPress={() => setSelectedStore(null)} style={styles.backBtn}>
            <Text style={styles.backBtnText}>{t('← العودة إلى المتاجر', '← Back to Stores')}</Text>
          </Pressable>
          <Text style={styles.pageTitle}>{isAr ? selectedStore.store.nameAr : selectedStore.store.nameEn}</Text>
          <Text style={styles.muted}>
            {selectedStore.store.city} · {t('التوصيل', 'Delivery')}:{' '}
            {formatMoneyApp(selectedStore.store.deliveryFee, lang, selectedStore.store.currencyCode || currency)} ·{' '}
            {selectedStore.store.prepTimeMins} {t('دقيقة', 'min')}
          </Text>

          {selectedStore.products.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.muted}>{t('لا توجد منتجات مضافة في هذا المتجر حالياً.', 'No products added yet.')}</Text>
            </View>
          ) : (
            selectedStore.products.map((prod) => (
              <Pressable
                key={prod.id}
                onPress={() => {
                  setProductModal(prod);
                  setProductQty(1);
                  setSelectedOpts([]);
                }}
                style={styles.card}
              >
                <Text style={styles.cardTitle}>{isAr ? prod.nameAr : prod.nameEn}</Text>
                <Text style={styles.muted}>{isAr ? prod.descriptionAr : prod.descriptionEn}</Text>
                <View style={styles.rowBetween}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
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
                    disabled={!prod.isAvailable || prod.stockQty <= 0}
                    onPress={() => {
                      if (prod.optionsJson && prod.optionsJson.length > 0) {
                        setProductModal(prod);
                        setProductQty(1);
                        setSelectedOpts([]);
                      } else {
                        addConfiguredProductToCart(prod, selectedStore.store, 1, []);
                      }
                    }}
                    style={[styles.goldBtn, (!prod.isAvailable || prod.stockQty <= 0) && { opacity: 0.5 }]}
                  >
                    <Text style={styles.goldBtnText}>
                      {!prod.isAvailable || prod.stockQty <= 0 ? t('غير متوفر', 'Sold Out') : t('أضف للسلة', 'Add')}
                    </Text>
                  </Pressable>
                </View>
              </Pressable>
            ))
          )}
        </ScrollView>
      ) : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
          {activeTab === 'home' && (
            <View style={styles.section}>
              <Text style={styles.pageTitle}>{t('المتاجر والمطاعم والصيدليات', 'Stores, Restaurants & Pharmacies')}</Text>
              <TextInput
                value={searchText}
                onChangeText={setSearchText}
                placeholder={t('ابحث عن متجر أو منتج...', 'Search stores or products...')}
                placeholderTextColor="#9CA3AF"
                style={styles.input}
              />

              {zones.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 4 }}>
                  <Pressable
                    onPress={() => setSelectedCity('')}
                    style={[styles.chip, selectedCity === '' && styles.chipActive, { marginRight: 8 }]}
                  >
                    <Text style={[styles.chipText, selectedCity === '' && styles.chipTextActive]}>
                      {t('كل المدن', 'All Cities')}
                    </Text>
                  </Pressable>
                  {zones.map((z) => (
                    <Pressable
                      key={z.id}
                      onPress={() => setSelectedCity(z.city)}
                      style={[styles.chip, selectedCity === z.city && styles.chipActive, { marginRight: 8 }]}
                    >
                      <Text style={[styles.chipText, selectedCity === z.city && styles.chipTextActive]}>
                        {isAr ? z.nameAr : z.nameEn}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              )}

              {stores.length === 0 ? (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>{t('لا توجد متاجر معتمدة في هذا النطاق بعد', 'No approved stores in this filter yet')}</Text>
                  <Text style={styles.muted}>
                    {t(
                      'بمجرد اعتماد التجار من لوحة الإدارة ستظهر متاجرهم ومنتجاتهم هنا مباشرة.',
                      'Approved merchants and their stores will appear here once onboarded.',
                    )}
                  </Text>
                </View>
              ) : (
                stores.map((st) => (
                  <View key={st.id} style={styles.card}>
                    <Text style={styles.cardTitle}>{isAr ? st.nameAr : st.nameEn}</Text>
                    <Text style={styles.muted}>
                      {st.city} · ★ {st.ratingAvg} · {formatMoneyApp(st.deliveryFee, lang, st.currencyCode || currency)}
                    </Text>
                    <View style={styles.rowBetween}>
                      <Pressable onPress={() => openStore(st.slug)} style={styles.darkBtn}>
                        <Text style={styles.darkBtnText}>{t('فتح المتجر', 'Open Store')}</Text>
                      </Pressable>
                      {user && (
                        <Pressable
                          onPress={async () => {
                            try {
                              await mobileApi(`/api/customer/favorites/${st.id}`, { method: 'POST' });
                              await onReload();
                            } catch (err) {
                              onMessage((err as Error).message);
                            }
                          }}
                          style={styles.outlineBtn}
                        >
                          <Text style={styles.outlineBtnText}>{t('مفضلة', 'Favorite')}</Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                ))
              )}
            </View>
          )}

          {activeTab === 'categories' && (
            <View style={styles.section}>
              <Text style={styles.pageTitle}>{t('التصنيفات والترتيب', 'Categories & Sorting')}</Text>
              <View style={styles.chipRow}>
                {[
                  { id: 'all', ar: 'الكل', en: 'All' },
                  { id: 'restaurant', ar: 'مطاعم', en: 'Restaurants' },
                  { id: 'grocery', ar: 'تموينات', en: 'Groceries' },
                  { id: 'pharmacy', ar: 'صيدليات', en: 'Pharmacies' },
                  { id: 'retail', ar: 'متاجر', en: 'Retail' },
                ].map((c) => (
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

              <View style={styles.chipRow}>
                {[
                  { id: 'rating' as const, ar: 'الأعلى تقييماً', en: 'Top Rated' },
                  { id: 'deliveryFee' as const, ar: 'أقل توصيل', en: 'Lowest Fee' },
                  { id: 'prepTime' as const, ar: 'الأسرع', en: 'Fastest' },
                ].map((s) => (
                  <Pressable key={s.id} onPress={() => setSortBy(s.id)} style={[styles.chip, sortBy === s.id && styles.chipActive]}>
                    <Text style={[styles.chipText, sortBy === s.id && styles.chipTextActive]}>{isAr ? s.ar : s.en}</Text>
                  </Pressable>
                ))}
                <Pressable onPress={() => setOpenOnly((v) => !v)} style={[styles.chip, openOnly && styles.chipActive]}>
                  <Text style={[styles.chipText, openOnly && styles.chipTextActive]}>{t('مفتوح الآن', 'Open Now')}</Text>
                </Pressable>
              </View>

              {stores.map((st) => (
                <Pressable key={st.id} onPress={() => openStore(st.slug)} style={styles.card}>
                  <Text style={styles.cardTitle}>{isAr ? st.nameAr : st.nameEn}</Text>
                  <Text style={styles.muted}>{isAr ? st.descriptionAr : st.descriptionEn}</Text>
                </Pressable>
              ))}
            </View>
          )}

          {activeTab === 'orders' && (
            <View style={styles.section}>
              <Text style={styles.pageTitle}>{t('طلباتي والتتبع المباشر', 'My Orders & Live Tracking')}</Text>
              {!user ? (
                <View style={styles.card}>
                  <Text style={styles.muted}>{t('سجل الدخول لمتابعة طلباتك ومحادثة المندوب.', 'Sign in to track your orders and chat.')}</Text>
                  <Pressable onPress={() => setActiveTab('account')} style={styles.darkBtn}>
                    <Text style={styles.darkBtnText}>{t('الانتقال لتسجيل الدخول', 'Go to Sign In')}</Text>
                  </Pressable>
                </View>
              ) : orders.length === 0 ? (
                <View style={styles.card}>
                  <Text style={styles.muted}>{t('لا توجد طلبات مسجلة حتى الآن.', 'No orders placed yet.')}</Text>
                </View>
              ) : (
                orders.map((ord) => (
                  <View key={ord.id} style={styles.card}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.cardTitle}>{ord.orderNumber}</Text>
                      <Text style={styles.badgeText}>{ord.status}</Text>
                    </View>
                    <Text style={styles.muted}>
                      {ord.deliveryAddressText} · {formatMoneyApp(ord.totalAmount, lang, ord.currencyCode || currency)} ({ord.paymentMethod})
                    </Text>
                    {!!ord.deliveryOtpCode && ord.status !== 'DELIVERED' && ord.status !== 'CANCELLED' && (
                      <Text style={styles.otpText}>
                        {t('رمز تسليم الطلب للمندوب (OTP)', 'Delivery Handover OTP')}: {ord.deliveryOtpCode}
                      </Text>
                    )}
                    {ord.driver && (
                      <Text style={styles.driverInfo}>
                        {t('المندوب', 'Driver')}: {ord.driver.fullName} ({ord.driver.plateNumber})
                        {ord.driver.currentLat !== null && ord.driver.currentLng !== null
                          ? ` · GPS: ${ord.driver.currentLat.toFixed(5)}, ${ord.driver.currentLng.toFixed(5)}`
                          : ` · ${t('بانتظار إرسال GPS الفعلي', 'Waiting for live GPS')}`}
                      </Text>
                    )}
                    <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 8 }]}>
                      <Pressable onPress={() => openOrderChat(ord)} style={styles.outlineBtn}>
                        <Text style={styles.outlineBtnText}>{t('محادثة الطلب', 'Order Chat')}</Text>
                      </Pressable>
                      <Pressable
                        onPress={async () => {
                          try {
                            const res = await mobileApi<{ store: Store; cartItems: Array<{ product: Product; quantity: number; selectedOptionIds?: string[] }> }>(
                              `/api/customer/orders/${ord.id}/reorder`,
                              { method: 'POST' },
                            );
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
                          style={styles.outlineBtn}
                        >
                          <Text style={[styles.outlineBtnText, { color: '#DC2626' }]}>{t('إلغاء', 'Cancel')}</Text>
                        </Pressable>
                      )}
                      {ord.status === 'DELIVERED' && (
                        <Pressable onPress={() => setSelectedOrderReview(ord)} style={styles.goldBtn}>
                          <Text style={styles.goldBtnText}>{t('تقييم', 'Rate')}</Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                ))
              )}

              {selectedOrderReview && selectedOrderReview.status === 'DELIVERED' && (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>
                    {t('تقييم الطلب', 'Rate Order')} #{selectedOrderReview.orderNumber}
                  </Text>
                  <TextInput
                    value={reviewForm.merchantRating}
                    onChangeText={(v) => setReviewForm({ ...reviewForm, merchantRating: v })}
                    placeholder={t('تقييم المتجر (1-5)', 'Store Rating (1-5)')}
                    keyboardType="numeric"
                    style={styles.input}
                  />
                  <TextInput
                    value={reviewForm.courierRating}
                    onChangeText={(v) => setReviewForm({ ...reviewForm, courierRating: v })}
                    placeholder={t('تقييم المندوب (1-5)', 'Driver Rating (1-5)')}
                    keyboardType="numeric"
                    style={styles.input}
                  />
                  <TextInput
                    value={reviewForm.comment}
                    onChangeText={(v) => setReviewForm({ ...reviewForm, comment: v })}
                    placeholder={t('تعليقك...', 'Comment...')}
                    style={styles.input}
                  />
                  <Pressable
                    onPress={async () => {
                      try {
                        await mobileApi(`/api/customer/orders/${selectedOrderReview.id}/review`, {
                          method: 'POST',
                          body: {
                            merchantRating: Number(reviewForm.merchantRating) || 5,
                            courierRating: Number(reviewForm.courierRating) || 5,
                            comment: reviewForm.comment,
                          },
                        });
                        setSelectedOrderReview(null);
                        onMessage(t('تم حفظ التقييم', 'Review submitted'));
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
              <Text style={styles.pageTitle}>{t('المتاجر المفضلة', 'Favorite Stores')}</Text>
              {favorites.length === 0 ? (
                <View style={styles.card}>
                  <Text style={styles.muted}>{t('لا توجد متاجر في المفضلة بعد.', 'No favorites saved yet.')}</Text>
                </View>
              ) : (
                favorites.map((st) => (
                  <Pressable key={st.id} onPress={() => openStore(st.slug)} style={styles.card}>
                    <Text style={styles.cardTitle}>{isAr ? st.nameAr : st.nameEn}</Text>
                    <Text style={styles.muted}>{st.city} · ★ {st.ratingAvg}</Text>
                  </Pressable>
                ))
              )}
            </View>
          )}

          {activeTab === 'account' && (
            <View style={styles.section}>
              <Text style={styles.pageTitle}>{t('حسابي والمحفظة والدعم', 'Account, Wallet & Support')}</Text>
              {!user ? (
                <AuthGate
                  lang={lang}
                  siteConfig={siteConfig}
                  onAuthenticated={onReload}
                  onMessage={onMessage}
                />
              ) : (
                <>
                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>{user.fullName}</Text>
                    <Text style={styles.muted}>{user.email} · {user.phone}</Text>
                    <View style={styles.rowBetween}>
                      <Text style={styles.price}>
                        {t('رصيد المحفظة', 'Wallet')}: {formatMoneyApp(walletBalance, lang, currency)}
                      </Text>
                      <Text style={styles.badgeText}>{t('نقاط الولاء', 'Points')}: {loyaltyPoints}</Text>
                    </View>
                    {walletTxs.slice(0, 3).map((tx) => (
                      <Text key={tx.id} style={styles.muted}>
                        • {tx.type} {formatMoneyApp(tx.amount, lang, currency)} — {tx.note}
                      </Text>
                    ))}
                    <Pressable onPress={onSignOut} style={styles.outlineBtn}>
                      <Text style={styles.outlineBtnText}>{t('تسجيل الخروج', 'Sign Out')}</Text>
                    </Pressable>
                  </View>

                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>{t('توثيق رقم الجوال (OTP)', 'Phone Verification (OTP)')}</Text>
                    <TextInput
                      value={otpPhone || user.phone}
                      onChangeText={setOtpPhone}
                      placeholder={t('رقم الجوال', 'Phone number')}
                      style={styles.input}
                    />
                    <View style={styles.rowBetween}>
                      <Pressable
                        onPress={async () => {
                          try {
                            await mobileApi('/api/auth/otp/request', {
                              method: 'POST',
                              body: { phone: otpPhone || user.phone },
                            });
                            onMessage(t('تم إرسال رمز التحقق', 'OTP sent'));
                          } catch (err) {
                            onMessage((err as Error).message);
                          }
                        }}
                        style={styles.darkBtn}
                      >
                        <Text style={styles.darkBtnText}>{t('طلب رمز OTP', 'Request OTP')}</Text>
                      </Pressable>
                      <TextInput
                        value={otpCode}
                        onChangeText={setOtpCode}
                        placeholder="OTP"
                        style={[styles.input, { flex: 1, marginBottom: 0 }]}
                      />
                      <Pressable
                        onPress={async () => {
                          try {
                            await mobileApi('/api/auth/otp/verify', {
                              method: 'POST',
                              body: { phone: otpPhone || user.phone, code: otpCode },
                            });
                            onMessage(t('تم توثيق الجوال بنجاح', 'Phone verified'));
                          } catch (err) {
                            onMessage((err as Error).message);
                          }
                        }}
                        style={styles.goldBtn}
                      >
                        <Text style={styles.goldBtnText}>{t('تحقق', 'Verify')}</Text>
                      </Pressable>
                    </View>
                  </View>

                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>{t('عناويني المحفوظة', 'Saved Addresses')}</Text>
                    {addresses.map((a) => (
                      <Text key={a.id} style={styles.muted}>• {a.label} ({a.city}) — {a.district}, {a.street}</Text>
                    ))}
                    <Pressable onPress={detectDeviceLocation} style={styles.goldBtn}>
                      <Text style={styles.goldBtnText}>{t('التقاط موقعي الحالي (GPS)', 'Capture GPS Location')}</Text>
                    </Pressable>
                    <TextInput
                      value={newAddress.city}
                      onChangeText={(v) => setNewAddress({ ...newAddress, city: v })}
                      placeholder={t('المدينة (مثل: صنعاء)', 'City')}
                      style={styles.input}
                    />
                    <TextInput
                      value={newAddress.district}
                      onChangeText={(v) => setNewAddress({ ...newAddress, district: v })}
                      placeholder={t('الحي', 'District')}
                      style={styles.input}
                    />
                    <TextInput
                      value={newAddress.street}
                      onChangeText={(v) => setNewAddress({ ...newAddress, street: v })}
                      placeholder={t('الشارع / معلم بارز', 'Street / Landmark')}
                      style={styles.input}
                    />
                    <Pressable
                      onPress={async () => {
                        try {
                          await mobileApi('/api/customer/addresses', {
                            method: 'POST',
                            body: { ...newAddress, lat: currentCoords.lat, lng: currentCoords.lng, isDefault: true },
                          });
                          await onReload();
                          onMessage(t('تم حفظ العنوان', 'Address saved'));
                        } catch (err) {
                          onMessage((err as Error).message);
                        }
                      }}
                      style={styles.darkBtn}
                    >
                      <Text style={styles.darkBtnText}>{t('حفظ العنوان', 'Save Address')}</Text>
                    </Pressable>
                  </View>

                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>{t('الجلسات النشطة وإشعارات الجهاز', 'Active Sessions & Push Token')}</Text>
                    {sessionsList.slice(0, 5).map((s) => (
                      <View key={s.id} style={styles.rowBetween}>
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
                    <View style={[styles.rowBetween, { marginTop: 6 }]}>
                      <TextInput
                        value={pushTokenInput}
                        onChangeText={setPushTokenInput}
                        placeholder="FCM / Expo Push Token"
                        style={[styles.input, { flex: 1, marginBottom: 0 }]}
                      />
                      <Pressable
                        onPress={async () => {
                          if (!pushTokenInput.trim()) return;
                          await mobileApi('/api/notifications/push-token', {
                            method: 'POST',
                            body: { appId: 'com.mawasil.app', token: pushTokenInput.trim(), platform: 'android' },
                          });
                          onMessage(t('تم تسجيل رمز الإشعارات', 'Push token registered'));
                        }}
                        style={styles.darkBtn}
                      >
                        <Text style={styles.darkBtnText}>{t('حفظ', 'Save')}</Text>
                      </Pressable>
                    </View>
                  </View>

                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>{t('الإشعارات', 'Notifications')}</Text>
                    {notifications.length === 0 ? (
                      <Text style={styles.muted}>{t('لا توجد إشعارات حالياً.', 'No notifications.')}</Text>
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
                        >
                          <Text style={[styles.muted, !n.isRead && { color: '#0D0E11', fontWeight: '700' }]}>
                            • {isAr ? n.titleAr : n.titleEn}: {isAr ? n.bodyAr : n.bodyEn}
                          </Text>
                        </Pressable>
                      ))
                    )}
                  </View>

                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>{t('تواصل مع الدعم', 'Customer Support')}</Text>
                    {tickets.slice(0, 3).map((tk) => (
                      <Text key={tk.id} style={styles.muted}>
                        • #{tk.id} {tk.subject} [{tk.status}] {tk.adminReply ? `— ${tk.adminReply}` : ''}
                      </Text>
                    ))}
                    <TextInput
                      value={supportForm.subject}
                      onChangeText={(v) => setSupportForm({ ...supportForm, subject: v })}
                      placeholder={t('الموضوع', 'Subject')}
                      style={styles.input}
                    />
                    <TextInput
                      value={supportForm.message}
                      onChangeText={(v) => setSupportForm({ ...supportForm, message: v })}
                      placeholder={t('تفاصيل الرسالة', 'Message')}
                      style={styles.input}
                    />
                    <Pressable
                      onPress={async () => {
                        try {
                          await mobileApi('/api/support/tickets', { method: 'POST', body: supportForm });
                          setSupportForm({ subject: '', message: '' });
                          await onReload();
                          onMessage(t('تم إرسال تذكرة الدعم', 'Ticket sent'));
                        } catch (err) {
                          onMessage((err as Error).message);
                        }
                      }}
                      style={styles.darkBtn}
                    >
                      <Text style={styles.darkBtnText}>{t('إرسال', 'Send Ticket')}</Text>
                    </Pressable>
                  </View>
                </>
              )}
            </View>
          )}
        </ScrollView>
      )}

      {/* 5 Bottom Tabs */}
      <View style={styles.tabBar}>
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
              <IconComponent color={active ? '#0D0E11' : '#6B7280'} size={18} />
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{isAr ? tb.ar : tb.en}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Product Modal */}
      <Modal visible={Boolean(productModal)} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            {productModal && selectedStore && (
              <>
                <View style={styles.rowBetween}>
                  <Text style={styles.cardTitle}>{isAr ? productModal.nameAr : productModal.nameEn}</Text>
                  <Pressable onPress={() => setProductModal(null)} style={styles.closeTouch}>
                    <Text style={styles.muted}>✕</Text>
                  </Pressable>
                </View>
                <Text style={styles.muted}>{isAr ? productModal.descriptionAr : productModal.descriptionEn}</Text>
                {!!productModal.ingredientsAr && (
                  <Text style={styles.muted}>
                    {t('المكونات', 'Ingredients')}: {isAr ? productModal.ingredientsAr : productModal.ingredientsEn}
                  </Text>
                )}
                {!!productModal.allergens && (
                  <Text style={styles.muted}>{t('مسببات الحساسية', 'Allergens')}: {productModal.allergens}</Text>
                )}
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
                      style={[styles.chip, chosen && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, chosen && styles.chipTextActive]}>
                        {isAr ? opt.nameAr : opt.nameEn} (+{formatMoneyApp(opt.priceDelta, lang, currency)})
                      </Text>
                    </Pressable>
                  );
                })}
                <View style={styles.rowBetween}>
                  <Pressable onPress={() => setProductQty((q) => Math.max(1, q - 1))} style={styles.outlineBtn}>
                    <Text style={styles.outlineBtnText}>-</Text>
                  </Pressable>
                  <Text style={styles.cardTitle}>{productQty}</Text>
                  <Pressable onPress={() => setProductQty((q) => Math.min(20, q + 1))} style={styles.outlineBtn}>
                    <Text style={styles.outlineBtnText}>+</Text>
                  </Pressable>
                </View>
                <Pressable
                  onPress={() => addConfiguredProductToCart(productModal, selectedStore.store, productQty, selectedOpts)}
                  style={styles.goldBtn}
                >
                  <Text style={styles.goldBtnText}>{t('إضافة للسلة', 'Add to Cart')}</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Order Chat Modal */}
      <Modal visible={Boolean(chatOrder)} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>
                {t('محادثة الطلب', 'Order Chat')} #{chatOrder?.orderNumber}
              </Text>
              <Pressable onPress={() => setChatOrder(null)} style={styles.closeTouch}>
                <Text style={styles.muted}>✕</Text>
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 220 }}>
              {chatMessages.map((m) => (
                <View key={m.id} style={{ paddingVertical: 4 }}>
                  <Text style={styles.cardTitle}>{m.senderName} ({m.senderRole})</Text>
                  <Text style={styles.muted}>{m.message}</Text>
                </View>
              ))}
            </ScrollView>
            <View style={styles.rowBetween}>
              <TextInput
                value={chatInput}
                onChangeText={setChatInput}
                placeholder={t('اكتب رسالة...', 'Write a message...')}
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
              />
              <Pressable onPress={sendOrderChat} style={styles.goldBtn}>
                <Text style={styles.goldBtnText}>{t('إرسال', 'Send')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Cart & Checkout Modal */}
      <Modal visible={cartModalVisible} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>{t('سلة المشتريات وإتمام الطلب', 'Cart & Checkout')}</Text>
              <Pressable onPress={() => setCartModalVisible(false)} style={styles.closeTouch}>
                <Text style={styles.muted}>✕</Text>
              </Pressable>
            </View>
            {cart.length === 0 ? (
              <Text style={styles.muted}>{t('السلة فارغة حالياً.', 'Your cart is empty.')}</Text>
            ) : (
              cart.map((c, idx) => (
                <Text key={`${c.product.id}-${idx}`} style={styles.muted}>
                  {c.quantity} × {isAr ? c.product.nameAr : c.product.nameEn} (
                  {formatMoneyApp(c.product.price, lang, c.store.currencyCode || currency)})
                </Text>
              ))
            )}
            <View style={styles.chipRow}>
              <Pressable
                onPress={() => setPaymentMethod('COD')}
                style={[styles.chip, paymentMethod === 'COD' && styles.chipActive]}
              >
                <Text style={[styles.chipText, paymentMethod === 'COD' && styles.chipTextActive]}>
                  {t('الدفع عند الاستلام', 'Cash on Delivery')}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setPaymentMethod('WALLET')}
                style={[styles.chip, paymentMethod === 'WALLET' && styles.chipActive]}
              >
                <Text style={[styles.chipText, paymentMethod === 'WALLET' && styles.chipTextActive]}>
                  {t('المحفظة', 'Wallet')} ({formatMoneyApp(walletBalance, lang, currency)})
                </Text>
              </Pressable>
            </View>
            <TextInput
              value={couponCode}
              onChangeText={setCouponCode}
              placeholder={t('كود الخصم (اختياري)', 'Coupon Code')}
              style={styles.input}
              autoCapitalize="characters"
            />
            {addresses.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {addresses.map((addr) => {
                  const chosen = (selectedAddressId ?? addresses[0].id) === addr.id;
                  return (
                    <Pressable
                      key={addr.id}
                      onPress={() => setSelectedAddressId(addr.id)}
                      style={[styles.chip, chosen && styles.chipActive, { marginRight: 6 }]}
                    >
                      <Text style={[styles.chipText, chosen && styles.chipTextActive]}>
                        {addr.label} ({addr.city})
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : (
              <TextInput
                value={checkoutAddressText}
                onChangeText={setCheckoutAddressText}
                placeholder={t('عنوان التوصيل التفصيلي (المدينة - الحي - الشارع)', 'Delivery Address')}
                style={styles.input}
              />
            )}
            <TextInput
              value={orderNotes}
              onChangeText={setOrderNotes}
              placeholder={t('ملاحظات للمتجر أو المندوب', 'Delivery notes')}
              style={styles.input}
            />
            <Pressable
              disabled={submittingOrder || cart.length === 0}
              onPress={handlePlaceOrder}
              style={[styles.goldBtn, (submittingOrder || cart.length === 0) && { opacity: 0.5 }]}
            >
              <Text style={styles.goldBtnText}>
                {submittingOrder ? t('جاري الإرسال...', 'Submitting...') : t('تأكيد وإرسال الطلب', 'Confirm Order')}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FAF9F7' },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 12 },
  section: { gap: 10 },
  pageTitle: { fontSize: 20, fontWeight: '700', color: '#0D0E11', marginBottom: 4 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: '#E5E7EB', padding: 14, gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: '700', color: '#0D0E11' },
  muted: { fontSize: 12, color: '#6B7280', lineHeight: 18 },
  badgeText: { fontSize: 11, color: '#92400E', fontWeight: '700' },
  otpText: { fontSize: 13, color: '#B45309', fontWeight: '700' },
  driverInfo: { fontSize: 12, color: '#92400E', fontWeight: '600' },
  price: { fontSize: 15, fontWeight: '700', color: '#0D0E11' },
  strikePrice: { fontSize: 12, color: '#9CA3AF', textDecorationLine: 'line-through' },
  input: { minHeight: 46, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, marginBottom: 4, color: '#0D0E11' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, gap: 8 },
  darkBtn: { minHeight: 44, backgroundColor: '#0D0E11', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  darkBtnText: { color: '#D4AF37', fontSize: 13, fontWeight: '700' },
  goldBtn: { minHeight: 44, backgroundColor: '#C59B27', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  goldBtnText: { color: '#0D0E11', fontSize: 13, fontWeight: '700' },
  outlineBtn: { minHeight: 42, borderWidth: 1, borderColor: '#D1D5DB', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  outlineBtnText: { color: '#141519', fontSize: 12, fontWeight: '600' },
  backBtn: { minHeight: 40, justifyContent: 'center', marginBottom: 4 },
  backBtnText: { color: '#B48418', fontSize: 13, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E5E7EB' },
  chipActive: { backgroundColor: '#0D0E11', borderColor: '#0D0E11' },
  chipText: { fontSize: 12, color: '#374151', fontWeight: '600' },
  chipTextActive: { color: '#D4AF37' },
  tabBar: { backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#E5E7EB', flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 8 },
  tabItem: { minHeight: 44, minWidth: 56, alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 6 },
  tabLabel: { fontSize: 11, color: '#6B7280', fontWeight: '600' },
  tabLabelActive: { color: '#0D0E11', fontWeight: '700' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, gap: 10 },
  closeTouch: { minWidth: 40, minHeight: 40, justifyContent: 'center', alignItems: 'center' },
});
