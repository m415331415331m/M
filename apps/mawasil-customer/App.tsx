import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  I18nManager,
  Image,
  Modal,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import {
  customerApi,
  getApiBaseUrl,
  setApiBaseUrl,
  setAuthToken,
} from './src/api/client';

type TabKey = 'home' | 'categories' | 'orders' | 'favorites' | 'account';
type Lang = 'ar' | 'en';

interface Store {
  id: number;
  nameAr: string;
  nameEn: string;
  slug: string;
  type: string;
  descriptionAr: string;
  descriptionEn: string;
  imageUrl: string;
  deliveryFee: string;
  minOrderAmount: string;
  prepTimeMins: number;
  ratingAvg: string;
  isOpen: boolean;
  lat: number;
  lng: number;
}

interface Product {
  id: number;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  price: string;
  stockQty: number;
  isAvailable: boolean;
}

interface Order {
  id: number;
  orderNumber: string;
  status: string;
  totalAmount: string;
  deliveryAddressText: string;
  paymentMethod: string;
  store?: { nameAr: string; nameEn: string } | null;
  driver?: {
    fullName: string;
    phone: string;
    plateNumber: string;
    currentLat: number | null;
    currentLng: number | null;
    lastLocationAt: string | null;
  } | null;
}

interface Address {
  id: number;
  label: string;
  city: string;
  district: string;
  street: string;
  lat: number;
  lng: number;
}

export default function App() {
  const [lang, setLang] = useState<Lang>('ar');
  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const [apiUrlInput, setApiUrlInput] = useState('');
  const [loading, setLoading] = useState(true);

  const [user, setUser] = useState<{ id: number; email: string; fullName: string; phone: string } | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [favorites, setFavorites] = useState<Store[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [notifications, setNotifications] = useState<Array<{ id: number; titleAr: string; titleEn: string; bodyAr: string; bodyEn: string }>>([]);

  const [searchText, setSearchText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [selectedStore, setSelectedStore] = useState<{ store: Store; products: Product[] } | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  const [cart, setCart] = useState<Array<{ product: Product; store: Store; quantity: number }>>([]);
  const [cartModalVisible, setCartModalVisible] = useState(false);
  const [couponCode, setCouponCode] = useState('');
  const [selectedAddressId, setSelectedAddressId] = useState<number | null>(null);
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lng: number }>({ lat: 24.7115, lng: 46.6745 });
  const [checkoutAddressText, setCheckoutAddressText] = useState('الرياض - العليا - طريق التحلية');

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authForm, setAuthForm] = useState({ email: '', password: '', fullName: '', phone: '' });
  const [newAddress, setNewAddress] = useState({ label: 'المنزل', district: 'العليا', street: 'طريق التحلية' });
  const [reviewForm, setReviewForm] = useState({ merchantRating: '5', courierRating: '5', comment: '' });
  const [supportForm, setSupportForm] = useState({ subject: '', message: '' });
  const [message, setMessage] = useState('');

  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const url = await getApiBaseUrl();
      setApiUrlInput(url);

      const params = new URLSearchParams();
      if (categoryFilter !== 'all') params.set('type', categoryFilter);
      if (searchText.trim()) params.set('search', searchText.trim());

      const storesRes = await customerApi<{ stores: Store[] }>(`/api/public/stores?${params.toString()}`);
      setStores(storesRes.stores ?? []);

      try {
        const me = await customerApi<{ user: typeof user; addresses: Address[] }>('/api/auth/me');
        setUser(me.user);
        setAddresses(me.addresses ?? []);
        if (me.addresses?.length && !selectedAddressId) {
          setSelectedAddressId(me.addresses[0].id);
        }
        const [ordRes, favRes, notifRes] = await Promise.all([
          customerApi<{ orders: Order[] }>('/api/customer/orders'),
          customerApi<{ favorites: Store[] }>('/api/customer/favorites'),
          customerApi<{ notifications: typeof notifications }>('/api/notifications'),
        ]);
        setOrders(ordRes.orders ?? []);
        setFavorites(favRes.favorites ?? []);
        setNotifications(notifRes.notifications ?? []);
      } catch {
        setUser(null);
      }
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, searchText, selectedAddressId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const detectDeviceLocation = async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') {
      setMessage(t('يرجى السماح بصلاحية الموقع لتحديد موقع التوصيل', 'Location permission is required'));
      return;
    }
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    setCurrentCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    setMessage(t('تم التقاط إحداثيات GPS الفعلية بنجاح', 'Real GPS coordinates captured'));
  };

  const openStore = async (slug: string) => {
    const res = await customerApi<{ store: Store; products: Product[] }>(`/api/public/stores/${encodeURIComponent(slug)}`);
    setSelectedStore(res);
  };

  const handlePlaceCodOrder = async () => {
    if (!user) {
      setCartModalVisible(false);
      setActiveTab('account');
      setMessage(t('سجل الدخول أولاً لإتمام الطلب', 'Sign in first to place order'));
      return;
    }
    if (cart.length === 0) return;

    try {
      const res = await customerApi<{ order: Order }>('/api/customer/orders', {
        method: 'POST',
        body: {
          storeId: cart[0].store.id,
          addressId: selectedAddressId ?? undefined,
          deliveryAddressText: selectedAddressId ? undefined : checkoutAddressText,
          deliveryLat: selectedAddressId ? undefined : currentCoords.lat,
          deliveryLng: selectedAddressId ? undefined : currentCoords.lng,
          paymentMethod: 'COD',
          couponCode: couponCode.trim() || undefined,
          items: cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
        },
      });
      setCart([]);
      setCartModalVisible(false);
      setSelectedOrder(res.order);
      setActiveTab('orders');
      await loadAll();
      setMessage(t(`تم إنشاء الطلب ${res.order.orderNumber} بنجاح`, `Order ${res.order.orderNumber} placed`));
    } catch (err) {
      setMessage((err as Error).message);
    }
  };

  const handleAuth = async () => {
    try {
      if (authMode === 'login') {
        const res = await customerApi<{ token: string }>('/api/auth/login', {
          method: 'POST',
          body: { email: authForm.email, password: authForm.password },
        });
        await setAuthToken(res.token);
      } else {
        const res = await customerApi<{ token: string }>('/api/auth/register', {
          method: 'POST',
          body: { ...authForm, role: 'CUSTOMER', preferredLang: lang },
        });
        await setAuthToken(res.token);
      }
      await loadAll();
      setMessage(t('تم تسجيل الدخول بنجاح', 'Signed in successfully'));
    } catch (err) {
      setMessage((err as Error).message);
    }
  };

  const tabs: Array<{ key: TabKey; ar: string; en: string }> = [
    { key: 'home', ar: 'الرئيسية', en: 'Home' },
    { key: 'categories', ar: 'التصنيفات', en: 'Categories' },
    { key: 'orders', ar: 'طلباتي', en: 'My Orders' },
    { key: 'favorites', ar: 'المفضلة', en: 'Favorites' },
    { key: 'account', ar: 'حسابي', en: 'Account' },
  ];

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />

      {/* Top App Bar */}
      <View style={styles.header}>
        <Text style={styles.brand}>MAWASIL CUSTOMER</Text>
        <View style={styles.headerActions}>
          <Pressable
            onPress={() => {
              const next = isAr ? 'en' : 'ar';
              setLang(next);
              I18nManager.allowRTL(next === 'ar');
            }}
            style={styles.headerBtn}
          >
            <Text style={styles.headerBtnText}>{isAr ? 'EN' : 'AR'}</Text>
          </Pressable>
          <Pressable onPress={() => setCartModalVisible(true)} style={styles.cartBtn}>
            <Text style={styles.cartBtnText}>
              {t('السلة', 'Cart')} ({cart.reduce((s, c) => s + c.quantity, 0)})
            </Text>
          </Pressable>
        </View>
      </View>

      {!!message && (
        <Pressable onPress={() => setMessage('')} style={styles.toastBanner}>
          <Text style={styles.toastText}>{message}</Text>
        </Pressable>
      )}

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator color="#C59B27" size="large" />
        </View>
      ) : selectedStore ? (
        /* STORE DETAILS VIEW */
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
          <Pressable onPress={() => setSelectedStore(null)} style={styles.backBtn}>
            <Text style={styles.backBtnText}>{t('العودة إلى المتاجر', 'Back to Stores')}</Text>
          </Pressable>
          <Text style={styles.pageTitle}>{isAr ? selectedStore.store.nameAr : selectedStore.store.nameEn}</Text>
          <Text style={styles.muted}>
            {selectedStore.store.deliveryFee} {t('ر.س توصيل', 'SAR Delivery')} · {selectedStore.store.prepTimeMins} {t('دقيقة', 'min')}
          </Text>

          {selectedStore.products.map((prod) => (
            <View key={prod.id} style={styles.card}>
              <Text style={styles.cardTitle}>{isAr ? prod.nameAr : prod.nameEn}</Text>
              <Text style={styles.muted}>{isAr ? prod.descriptionAr : prod.descriptionEn}</Text>
              <View style={styles.rowBetween}>
                <Text style={styles.price}>{prod.price} {t('ر.س', 'SAR')}</Text>
                <Pressable
                  disabled={!prod.isAvailable || prod.stockQty <= 0}
                  onPress={() => {
                    setCart((prev) => {
                      const clean = prev.length > 0 && prev[0].store.id !== selectedStore.store.id ? [] : prev;
                      const idx = clean.findIndex((i) => i.product.id === prod.id);
                      if (idx >= 0) return clean.map((i, k) => (k === idx ? { ...i, quantity: i.quantity + 1 } : i));
                      return [...clean, { product: prod, store: selectedStore.store, quantity: 1 }];
                    });
                    setMessage(t('تمت الإضافة للسلة', 'Added to bag'));
                  }}
                  style={styles.goldBtn}
                >
                  <Text style={styles.goldBtnText}>{t('أضف للسلة', 'Add')}</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </ScrollView>
      ) : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
          {/* TAB 1: الرئيسية */}
          {activeTab === 'home' && (
            <View>
              <Text style={styles.pageTitle}>{t('المتاجر والمطاعم والصيدليات', 'Stores, Restaurants & Pharmacies')}</Text>
              <TextInput
                value={searchText}
                onChangeText={setSearchText}
                placeholder={t('ابحث عن متجر أو مطعم...', 'Search stores...')}
                style={styles.input}
              />
              {stores.map((st) => (
                <View key={st.id} style={styles.card}>
                  <Text style={styles.cardTitle}>{isAr ? st.nameAr : st.nameEn}</Text>
                  <Text style={styles.muted}>
                    {st.type} · ★ {st.ratingAvg} · {st.deliveryFee} {t('ر.س', 'SAR')}
                  </Text>
                  <View style={styles.rowBetween}>
                    <Pressable onPress={() => openStore(st.slug)} style={styles.darkBtn}>
                      <Text style={styles.darkBtnText}>{t('فتح المتجر', 'Open Store')}</Text>
                    </Pressable>
                    {user && (
                      <Pressable
                        onPress={async () => {
                          try {
                            await customerApi(`/api/customer/favorites/${st.id}`, { method: 'POST' });
                            await loadAll();
                          } catch (err) {
                            setMessage((err as Error).message);
                          }
                        }}
                        style={styles.outlineBtn}
                      >
                        <Text style={styles.outlineBtnText}>{t('مفضلة', 'Favorite')}</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              ))}
            </View>
          )}

          {/* TAB 2: التصنيفات */}
          {activeTab === 'categories' && (
            <View>
              <Text style={styles.pageTitle}>{t('التصنيفات والفلاتر', 'Categories & Filters')}</Text>
              <View style={styles.chipRow}>
                {[
                  { id: 'all', ar: 'الكل', en: 'All' },
                  { id: 'restaurant', ar: 'مطاعم', en: 'Restaurants' },
                  { id: 'grocery', ar: 'تموينات', en: 'Groceries' },
                  { id: 'pharmacy', ar: 'صيدليات', en: 'Pharmacies' },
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
              {stores.map((st) => (
                <Pressable key={st.id} onPress={() => openStore(st.slug)} style={styles.card}>
                  <Text style={styles.cardTitle}>{isAr ? st.nameAr : st.nameEn}</Text>
                  <Text style={styles.muted}>{isAr ? st.descriptionAr : st.descriptionEn}</Text>
                </Pressable>
              ))}
            </View>
          )}

          {/* TAB 3: طلباتي */}
          {activeTab === 'orders' && (
            <View>
              <Text style={styles.pageTitle}>{t('طلباتي والتتبع المباشر', 'My Orders & Live Tracking')}</Text>
              {orders.map((ord) => (
                <View key={ord.id} style={styles.card}>
                  <Text style={styles.cardTitle}>{ord.orderNumber} · {ord.status}</Text>
                  <Text style={styles.muted}>{ord.deliveryAddressText} · {ord.totalAmount} {t('ر.س', 'SAR')}</Text>
                  {ord.driver && (
                    <Text style={styles.driverInfo}>
                      {t('المندوب', 'Driver')}: {ord.driver.fullName} ({ord.driver.plateNumber})
                      {ord.driver.currentLat !== null && ord.driver.currentLng !== null
                        ? ` · GPS: ${ord.driver.currentLat.toFixed(5)}, ${ord.driver.currentLng.toFixed(5)}`
                        : ` · ${t('بانتظار إرسال GPS الفعلي', 'Waiting for live GPS')}`}
                    </Text>
                  )}
                  <View style={styles.rowBetween}>
                    <Pressable
                      onPress={async () => {
                        try {
                          const res = await customerApi<{ store: Store; cartItems: Array<{ product: Product; quantity: number }> }>(
                            `/api/customer/orders/${ord.id}/reorder`,
                            { method: 'POST' },
                          );
                          if (res.store && res.cartItems.length > 0) {
                            setCart(res.cartItems.map((ci) => ({ product: ci.product, store: res.store, quantity: ci.quantity })));
                            setCartModalVisible(true);
                          }
                        } catch (err) {
                          setMessage((err as Error).message);
                        }
                      }}
                      style={styles.darkBtn}
                    >
                      <Text style={styles.darkBtnText}>{t('إعادة الطلب', 'Reorder')}</Text>
                    </Pressable>
                    {ord.status === 'DELIVERED' && (
                      <Pressable onPress={() => setSelectedOrder(ord)} style={styles.goldBtn}>
                        <Text style={styles.goldBtnText}>{t('تقييم الطلب', 'Rate')}</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              ))}

              {selectedOrder && selectedOrder.status === 'DELIVERED' && (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>{t('إرسال تقييم للطلب', 'Submit Order Review')} #{selectedOrder.orderNumber}</Text>
                  <TextInput
                    value={reviewForm.comment}
                    onChangeText={(v) => setReviewForm({ ...reviewForm, comment: v })}
                    placeholder={t('تعليقك...', 'Comment...')}
                    style={styles.input}
                  />
                  <Pressable
                    onPress={async () => {
                      try {
                        await customerApi(`/api/customer/orders/${selectedOrder.id}/review`, {
                          method: 'POST',
                          body: {
                            merchantRating: Number(reviewForm.merchantRating) || 5,
                            courierRating: Number(reviewForm.courierRating) || 5,
                            comment: reviewForm.comment,
                          },
                        });
                        setSelectedOrder(null);
                        setMessage(t('تم حفظ التقييم', 'Review submitted'));
                      } catch (err) {
                        setMessage((err as Error).message);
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

          {/* TAB 4: المفضلة */}
          {activeTab === 'favorites' && (
            <View>
              <Text style={styles.pageTitle}>{t('المتاجر المفضلة', 'Favorite Stores')}</Text>
              {favorites.length === 0 ? (
                <Text style={styles.muted}>{t('لا توجد متاجر في المفضلة بعد.', 'No favorites saved yet.')}</Text>
              ) : (
                favorites.map((st) => (
                  <Pressable key={st.id} onPress={() => openStore(st.slug)} style={styles.card}>
                    <Text style={styles.cardTitle}>{isAr ? st.nameAr : st.nameEn}</Text>
                    <Text style={styles.muted}>{st.type} · ★ {st.ratingAvg}</Text>
                  </Pressable>
                ))
              )}
            </View>
          )}

          {/* TAB 5: حسابي */}
          {activeTab === 'account' && (
            <View>
              <Text style={styles.pageTitle}>{t('حسابي والعناوين والدعم', 'Account, Addresses & Support')}</Text>
              {!user ? (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>
                    {authMode === 'login' ? t('تسجيل دخول العميل', 'Customer Login') : t('إنشاء حساب جديد', 'Register Customer')}
                  </Text>
                  {authMode === 'register' && (
                    <>
                      <TextInput
                        value={authForm.fullName}
                        onChangeText={(v) => setAuthForm({ ...authForm, fullName: v })}
                        placeholder={t('الاسم الكامل', 'Full Name')}
                        style={styles.input}
                      />
                      <TextInput
                        value={authForm.phone}
                        onChangeText={(v) => setAuthForm({ ...authForm, phone: v })}
                        placeholder={t('رقم الجوال', 'Phone')}
                        style={styles.input}
                      />
                    </>
                  )}
                  <TextInput
                    value={authForm.email}
                    onChangeText={(v) => setAuthForm({ ...authForm, email: v })}
                    placeholder={t('البريد الإلكتروني', 'Email')}
                    autoCapitalize="none"
                    style={styles.input}
                  />
                  <TextInput
                    value={authForm.password}
                    onChangeText={(v) => setAuthForm({ ...authForm, password: v })}
                    placeholder={t('كلمة المرور', 'Password')}
                    secureTextEntry
                    style={styles.input}
                  />
                  <Pressable onPress={handleAuth} style={styles.darkBtn}>
                    <Text style={styles.darkBtnText}>{authMode === 'login' ? t('دخول', 'Sign In') : t('تسجيل', 'Register')}</Text>
                  </Pressable>
                  <Pressable onPress={() => setAuthMode(authMode === 'login' ? 'register' : 'login')} style={{ marginTop: 10 }}>
                    <Text style={styles.muted}>
                      {authMode === 'login' ? t('إنشاء حساب عميل جديد', 'Switch to Registration') : t('لديك حساب؟ تسجيل الدخول', 'Switch to Login')}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <>
                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>{user.fullName}</Text>
                    <Text style={styles.muted}>{user.email} · {user.phone}</Text>
                    <Pressable
                      onPress={async () => {
                        await setAuthToken(null);
                        setUser(null);
                        setOrders([]);
                      }}
                      style={styles.outlineBtn}
                    >
                      <Text style={styles.outlineBtnText}>{t('تسجيل الخروج', 'Sign Out')}</Text>
                    </Pressable>
                  </View>

                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>{t('عناويني المحفوظة', 'Saved Addresses')}</Text>
                    {addresses.map((a) => (
                      <Text key={a.id} style={styles.muted}>• {a.label} — {a.district}, {a.street}</Text>
                    ))}
                    <Pressable onPress={detectDeviceLocation} style={styles.goldBtn}>
                      <Text style={styles.goldBtnText}>{t('التقاط موقعي الحالي (GPS)', 'Capture GPS Location')}</Text>
                    </Pressable>
                    <TextInput
                      value={newAddress.district}
                      onChangeText={(v) => setNewAddress({ ...newAddress, district: v })}
                      placeholder={t('الحي', 'District')}
                      style={styles.input}
                    />
                    <TextInput
                      value={newAddress.street}
                      onChangeText={(v) => setNewAddress({ ...newAddress, street: v })}
                      placeholder={t('الشارع', 'Street')}
                      style={styles.input}
                    />
                    <Pressable
                      onPress={async () => {
                        try {
                          await customerApi('/api/customer/addresses', {
                            method: 'POST',
                            body: { ...newAddress, city: 'الرياض', lat: currentCoords.lat, lng: currentCoords.lng, isDefault: true },
                          });
                          await loadAll();
                          setMessage(t('تم حفظ العنوان', 'Address saved'));
                        } catch (err) {
                          setMessage((err as Error).message);
                        }
                      }}
                      style={styles.darkBtn}
                    >
                      <Text style={styles.darkBtnText}>{t('حفظ العنوان', 'Save Address')}</Text>
                    </Pressable>
                  </View>

                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>{t('الإشعارات', 'Notifications')}</Text>
                    {notifications.map((n) => (
                      <Text key={n.id} style={styles.muted}>• {isAr ? n.titleAr : n.titleEn}: {isAr ? n.bodyAr : n.bodyEn}</Text>
                    ))}
                  </View>

                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>{t('تواصل مع الدعم', 'Customer Support')}</Text>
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
                          await customerApi('/api/support/tickets', { method: 'POST', body: supportForm });
                          setSupportForm({ subject: '', message: '' });
                          setMessage(t('تم إرسال تذكرة الدعم', 'Ticket sent'));
                        } catch (err) {
                          setMessage((err as Error).message);
                        }
                      }}
                      style={styles.darkBtn}
                    >
                      <Text style={styles.darkBtnText}>{t('إرسال', 'Send Ticket')}</Text>
                    </Pressable>
                  </View>
                </>
              )}

              <View style={styles.card}>
                <Text style={styles.cardTitle}>{t('عنوان الخادم المركزي API', 'Central API Endpoint')}</Text>
                <TextInput value={apiUrlInput} onChangeText={setApiUrlInput} style={styles.input} autoCapitalize="none" />
                <Pressable
                  onPress={async () => {
                    await setApiBaseUrl(apiUrlInput);
                    await loadAll();
                  }}
                  style={styles.outlineBtn}
                >
                  <Text style={styles.outlineBtnText}>{t('حفظ والاتصال', 'Save & Reconnect')}</Text>
                </Pressable>
              </View>
            </View>
          )}
        </ScrollView>
      )}

      {/* Exact 5 Bottom Tabs */}
      <View style={styles.tabBar}>
        {tabs.map((tb) => {
          const active = activeTab === tb.key && !selectedStore;
          return (
            <Pressable
              key={tb.key}
              onPress={() => {
                setSelectedStore(null);
                setActiveTab(tb.key);
              }}
              style={styles.tabItem}
            >
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{isAr ? tb.ar : tb.en}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Cart & Checkout Modal */}
      <Modal visible={cartModalVisible} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>{t('سلة المشتريات — الدفع عند الاستلام', 'Cart & COD Checkout')}</Text>
              <Pressable onPress={() => setCartModalVisible(false)}>
                <Text style={styles.muted}>✕</Text>
              </Pressable>
            </View>
            {cart.map((c) => (
              <Text key={c.product.id} style={styles.muted}>
                {c.quantity} × {isAr ? c.product.nameAr : c.product.nameEn} ({c.product.price} SAR)
              </Text>
            ))}
            <TextInput
              value={couponCode}
              onChangeText={setCouponCode}
              placeholder="MAWASIL20"
              style={styles.input}
              autoCapitalize="characters"
            />
            <TextInput
              value={checkoutAddressText}
              onChangeText={setCheckoutAddressText}
              placeholder={t('عنوان التوصيل', 'Delivery Address')}
              style={styles.input}
            />
            <Pressable onPress={handlePlaceCodOrder} style={styles.goldBtn}>
              <Text style={styles.goldBtnText}>{t('تأكيد الطلب (الدفع عند الاستلام)', 'Confirm COD Order')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FAF9F7' },
  header: { backgroundColor: '#0D0E11', paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { color: '#D4AF37', fontSize: 16, fontWeight: '700' },
  headerActions: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  headerBtn: { borderColor: '#3A3D45', borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  headerBtnText: { color: '#FAF9F7', fontSize: 12, fontWeight: '600' },
  cartBtn: { backgroundColor: '#C59B27', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 },
  cartBtnText: { color: '#0D0E11', fontSize: 12, fontWeight: '700' },
  toastBanner: { backgroundColor: '#FEF3C7', padding: 10, borderBottomWidth: 1, borderBottomColor: '#F59E0B' },
  toastText: { color: '#141519', fontSize: 12, textAlign: 'center' },
  centerBox: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 12 },
  pageTitle: { fontSize: 20, fontWeight: '700', color: '#0D0E11', marginBottom: 8 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 12, borderWidth: 1, borderColor: '#E5E7EB', padding: 14, marginBottom: 10, gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: '700', color: '#0D0E11' },
  muted: { fontSize: 12, color: '#6B7280' },
  driverInfo: { fontSize: 12, color: '#92400E', fontWeight: '600' },
  price: { fontSize: 15, fontWeight: '700', color: '#0D0E11' },
  input: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 8, padding: 10, fontSize: 13, marginBottom: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  darkBtn: { backgroundColor: '#0D0E11', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  darkBtnText: { color: '#D4AF37', fontSize: 12, fontWeight: '700' },
  goldBtn: { backgroundColor: '#C59B27', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  goldBtnText: { color: '#0D0E11', fontSize: 12, fontWeight: '700' },
  outlineBtn: { borderWidth: 1, borderColor: '#D1D5DB', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  outlineBtnText: { color: '#141519', fontSize: 12, fontWeight: '600' },
  backBtn: { marginBottom: 8 },
  backBtnText: { color: '#B48418', fontSize: 13, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E5E7EB' },
  chipActive: { backgroundColor: '#0D0E11', borderColor: '#0D0E11' },
  chipText: { fontSize: 12, color: '#374151', fontWeight: '600' },
  chipTextActive: { color: '#D4AF37' },
  tabBar: { backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#E5E7EB', flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 10 },
  tabItem: { paddingHorizontal: 6, paddingVertical: 4 },
  tabLabel: { fontSize: 12, color: '#6B7280', fontWeight: '600' },
  tabLabelActive: { color: '#0D0E11', fontWeight: '700' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, gap: 10 },
});
