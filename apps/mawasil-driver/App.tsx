import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  I18nManager,
  Linking,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import {
  driverApi,
  getDriverApiBaseUrl,
  setDriverApiBaseUrl,
  setDriverToken,
} from './src/api/client';
import { startDriverBackgroundGps, stopDriverBackgroundGps } from './src/services/backgroundLocation';

type DriverTab = 'home' | 'tasks' | 'map' | 'earnings' | 'account';
type Lang = 'ar' | 'en';

interface DriverProfile {
  id: number;
  vehicleType: string;
  plateNumber: string;
  verificationStatus: string;
  isOnline: boolean;
  currentLat: number | null;
  currentLng: number | null;
  lastLocationAt: string | null;
  ratingAvg: string;
  totalDeliveries: number;
}

interface DriverOrder {
  id: number;
  orderNumber: string;
  status: string;
  totalAmount: string;
  driverEarning: string;
  paymentMethod: string;
  deliveryAddressText: string;
  deliveryLat: number;
  deliveryLng: number;
  store?: { nameAr: string; nameEn: string; addressText: string; lat: number; lng: number } | null;
}

interface DriverOffer {
  id: number;
  orderId: number;
  distanceKm: number;
  expiresAt: string;
  order?: DriverOrder | null;
  store?: { nameAr: string; nameEn: string; addressText: string; lat: number; lng: number } | null;
}

export default function App() {
  const [lang, setLang] = useState<Lang>('ar');
  const [tab, setTab] = useState<DriverTab>('home');
  const [loading, setLoading] = useState(true);
  const [apiUrlInput, setApiUrlInput] = useState('');

  const [user, setUser] = useState<{ id: number; email: string; fullName: string; phone: string } | null>(null);
  const [driver, setDriver] = useState<DriverProfile | null>(null);
  const [activeOrders, setActiveOrders] = useState<DriverOrder[]>([]);
  const [historyOrders, setHistoryOrders] = useState<DriverOrder[]>([]);
  const [offers, setOffers] = useState<DriverOffer[]>([]);
  const [earnings, setEarnings] = useState<{ totalDeliveries: number; totalEarnings: number; codCollected: number } | null>(null);
  const [notifications, setNotifications] = useState<Array<{ id: number; titleAr: string; titleEn: string; bodyAr: string; bodyEn: string }>>([]);

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authForm, setAuthForm] = useState({
    email: '',
    password: '',
    fullName: '',
    phone: '',
    vehicleType: 'MOTORCYCLE',
    plateNumber: '',
    nationalId: '',
  });
  const [bgGpsActive, setBgGpsActive] = useState(false);
  const [supportForm, setSupportForm] = useState({ subject: '', message: '' });
  const [message, setMessage] = useState('');

  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  const loadDriverState = useCallback(async () => {
    setLoading(true);
    try {
      const url = await getDriverApiBaseUrl();
      setApiUrlInput(url);

      const [profileRes, offersRes, earnRes, notifRes] = await Promise.all([
        driverApi<{ driver: DriverProfile; user: typeof user; activeOrders: DriverOrder[]; historyOrders: DriverOrder[] }>('/api/driver/profile'),
        driverApi<{ offers: DriverOffer[] }>('/api/driver/offers'),
        driverApi<{ totalDeliveries: number; totalEarnings: number; codCollected: number }>('/api/driver/earnings'),
        driverApi<{ notifications: typeof notifications }>('/api/notifications'),
      ]);

      setDriver(profileRes.driver);
      setUser(profileRes.user);
      setActiveOrders(profileRes.activeOrders ?? []);
      setHistoryOrders(profileRes.historyOrders ?? []);
      setOffers(offersRes.offers ?? []);
      setEarnings(earnRes);
      setNotifications(notifRes.notifications ?? []);
    } catch {
      setUser(null);
      setDriver(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDriverState();
  }, [loadDriverState]);

  const sendRealLocationOnce = async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') {
      setMessage(t('صلاحية الموقع مطلوبة لإرسال موقعك الفعلي', 'Location permission required'));
      return;
    }
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    await driverApi('/api/driver/location', {
      method: 'POST',
      body: {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        heading: pos.coords.heading ?? 0,
        speedKmh: pos.coords.speed ? Math.max(0, pos.coords.speed * 3.6) : 0,
        orderId: activeOrders[0]?.id,
      },
    });
    await loadDriverState();
    setMessage(t('تم إرسال إحداثيات GPS الفعلية إلى الخادم', 'Live GPS coordinates sent to server'));
  };

  const toggleOnline = async (nextVal: boolean) => {
    try {
      await driverApi('/api/driver/availability', {
        method: 'POST',
        body: { isOnline: nextVal },
      });
      if (nextVal) {
        await sendRealLocationOnce().catch(() => {});
      } else if (bgGpsActive) {
        await stopDriverBackgroundGps();
        setBgGpsActive(false);
      }
      await loadDriverState();
    } catch (err) {
      setMessage((err as Error).message);
    }
  };

  const openNavigation = (lat: number, lng: number) => {
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`);
  };

  const handleAuth = async () => {
    try {
      if (authMode === 'login') {
        const res = await driverApi<{ token: string }>('/api/auth/login', {
          method: 'POST',
          body: { email: authForm.email, password: authForm.password, expectedPortal: 'DRIVER' },
        });
        await setDriverToken(res.token);
      } else {
        const res = await driverApi<{ token: string }>('/api/auth/register', {
          method: 'POST',
          body: { ...authForm, role: 'DRIVER', preferredLang: lang },
        });
        await setDriverToken(res.token);
      }
      await loadDriverState();
      setMessage(t('تم تسجيل دخول المندوب بنجاح', 'Driver signed in'));
    } catch (err) {
      setMessage((err as Error).message);
    }
  };

  const tabs: Array<{ key: DriverTab; ar: string; en: string }> = [
    { key: 'home', ar: 'الرئيسية', en: 'Home' },
    { key: 'tasks', ar: 'المهام', en: 'Tasks' },
    { key: 'map', ar: 'الخريطة', en: 'Map' },
    { key: 'earnings', ar: 'الأرباح', en: 'Earnings' },
    { key: 'account', ar: 'حسابي', en: 'Account' },
  ];

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />

      <View style={styles.header}>
        <Text style={styles.brand}>MAWASIL DRIVER</Text>
        <View style={styles.row}>
          <Pressable
            onPress={() => {
              const next = isAr ? 'en' : 'ar';
              setLang(next);
              I18nManager.allowRTL(next === 'ar');
            }}
            style={styles.langBtn}
          >
            <Text style={styles.langText}>{isAr ? 'EN' : 'AR'}</Text>
          </Pressable>
        </View>
      </View>

      {!!message && (
        <Pressable onPress={() => setMessage('')} style={styles.toast}>
          <Text style={styles.toastText}>{message}</Text>
        </Pressable>
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color="#D4AF37" size="large" />
        </View>
      ) : !user || !driver ? (
        /* DRIVER AUTH SCREEN */
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <Text style={styles.title}>{authMode === 'login' ? t('تسجيل دخول المندوب', 'Driver Sign In') : t('تسجيل مندوب توصيل جديد', 'Driver Registration')}</Text>
          {authMode === 'register' && (
            <>
              <TextInput
                value={authForm.fullName}
                onChangeText={(v) => setAuthForm({ ...authForm, fullName: v })}
                placeholder={t('الاسم الكامل', 'Full Name')}
                placeholderTextColor="#9CA3AF"
                style={styles.input}
              />
              <TextInput
                value={authForm.phone}
                onChangeText={(v) => setAuthForm({ ...authForm, phone: v })}
                placeholder={t('رقم الجوال', 'Phone')}
                placeholderTextColor="#9CA3AF"
                style={styles.input}
              />
              <TextInput
                value={authForm.plateNumber}
                onChangeText={(v) => setAuthForm({ ...authForm, plateNumber: v })}
                placeholder={t('رقم اللوحة', 'Plate Number')}
                placeholderTextColor="#9CA3AF"
                style={styles.input}
              />
              <TextInput
                value={authForm.nationalId}
                onChangeText={(v) => setAuthForm({ ...authForm, nationalId: v })}
                placeholder={t('رقم الهوية / الإقامة', 'National ID')}
                placeholderTextColor="#9CA3AF"
                style={styles.input}
              />
            </>
          )}
          <TextInput
            value={authForm.email}
            onChangeText={(v) => setAuthForm({ ...authForm, email: v })}
            placeholder={t('البريد الإلكتروني', 'Email')}
            placeholderTextColor="#9CA3AF"
            autoCapitalize="none"
            style={styles.input}
          />
          <TextInput
            value={authForm.password}
            onChangeText={(v) => setAuthForm({ ...authForm, password: v })}
            placeholder={t('كلمة المرور', 'Password')}
            placeholderTextColor="#9CA3AF"
            secureTextEntry
            style={styles.input}
          />
          <Pressable onPress={handleAuth} style={styles.goldBtn}>
            <Text style={styles.goldBtnText}>{authMode === 'login' ? t('دخول', 'Sign In') : t('تسجيل', 'Register')}</Text>
          </Pressable>
          <Pressable onPress={() => setAuthMode(authMode === 'login' ? 'register' : 'login')} style={{ marginTop: 14 }}>
            <Text style={styles.muted}>
              {authMode === 'login' ? t('تقديم طلب انضمام كمندوب جديد', 'New driver? Register account') : t('لديك حساب؟ سجل الدخول', 'Already have an account? Sign in')}
            </Text>
          </Pressable>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t('رابط الخادم المركزي', 'Central API Endpoint')}</Text>
            <TextInput value={apiUrlInput} onChangeText={setApiUrlInput} style={styles.input} autoCapitalize="none" />
            <Pressable
              onPress={async () => {
                await setDriverApiBaseUrl(apiUrlInput);
                await loadDriverState();
              }}
              style={styles.outlineBtn}
            >
              <Text style={styles.outlineBtnText}>{t('حفظ الرابط', 'Save URL')}</Text>
            </Pressable>
          </View>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {/* TAB 1: الرئيسية */}
          {tab === 'home' && (
            <View>
              <View style={styles.card}>
                <View style={styles.rowBetween}>
                  <View>
                    <Text style={styles.cardTitle}>{user.fullName}</Text>
                    <Text style={styles.muted}>
                      {t('حالة الحساب', 'Verification')}: {driver.verificationStatus} · ★ {driver.ratingAvg}
                    </Text>
                  </View>
                  <Switch
                    value={driver.isOnline}
                    onValueChange={toggleOnline}
                    trackColor={{ false: '#374151', true: '#C59B27' }}
                  />
                </View>
                <Text style={styles.goldText}>
                  {driver.isOnline ? t('متصل ومستعد لاستقبال الطلبات', 'Online & Available for Dispatch') : t('غير متصل حالياً', 'Offline')}
                </Text>
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>{t('ملخص اليوم الفعلي', 'Real Operational Summary')}</Text>
                <Text style={styles.muted}>{t('عروض التوصيل الجديدة', 'Pending Offers')}: {offers.length}</Text>
                <Text style={styles.muted}>{t('المهام الجارية', 'Active Deliveries')}: {activeOrders.length}</Text>
                <Text style={styles.muted}>{t('إجمالي التوصيلات المكتملة', 'Completed Deliveries')}: {driver.totalDeliveries}</Text>
              </View>
            </View>
          )}

          {/* TAB 2: المهام */}
          {tab === 'tasks' && (
            <View>
              <Text style={styles.title}>{t('عروض التوصيل والمهام النشطة', 'Offers & Active Tasks')}</Text>

              {offers.map((of) => (
                <View key={of.id} style={styles.offerCard}>
                  <Text style={styles.goldText}>{t('عرض مهمة جديد', 'New Delivery Offer')}</Text>
                  <Text style={styles.cardTitle}>
                    {of.order?.orderNumber} · {of.store ? (isAr ? of.store.nameAr : of.store.nameEn) : ''}
                  </Text>
                  <Text style={styles.muted}>
                    {t('الاستلام', 'Pickup')}: {of.store?.addressText}
                  </Text>
                  <Text style={styles.muted}>
                    {t('التسليم', 'Dropoff')}: {of.order?.deliveryAddressText}
                  </Text>
                  <Text style={styles.muted}>
                    {t('المكسب المتوقع', 'Earning')}: {of.order?.driverEarning} SAR · {of.distanceKm.toFixed(2)} km
                  </Text>
                  <View style={styles.rowBetween}>
                    <Pressable
                      onPress={async () => {
                        try {
                          await driverApi(`/api/driver/offers/${of.id}/accept`, { method: 'POST' });
                          await loadDriverState();
                        } catch (err) {
                          setMessage((err as Error).message);
                        }
                      }}
                      style={styles.goldBtn}
                    >
                      <Text style={styles.goldBtnText}>{t('قبول المهمة', 'Accept')}</Text>
                    </Pressable>
                    <Pressable
                      onPress={async () => {
                        try {
                          await driverApi(`/api/driver/offers/${of.id}/reject`, { method: 'POST' });
                          await loadDriverState();
                        } catch (err) {
                          setMessage((err as Error).message);
                        }
                      }}
                      style={styles.rejectBtn}
                    >
                      <Text style={styles.rejectBtnText}>{t('رفض', 'Reject')}</Text>
                    </Pressable>
                  </View>
                </View>
              ))}

              {activeOrders.map((ord) => (
                <View key={ord.id} style={styles.card}>
                  <Text style={styles.cardTitle}>{ord.orderNumber} · {ord.status}</Text>
                  <Text style={styles.muted}>{t('الاستلام', 'Pickup')}: {ord.store?.addressText}</Text>
                  <Text style={styles.muted}>{t('التسليم', 'Dropoff')}: {ord.deliveryAddressText}</Text>
                  <Text style={styles.muted}>{t('التحصيل', 'Collect')}: {ord.totalAmount} SAR ({ord.paymentMethod})</Text>

                  <View style={styles.rowBetween}>
                    {ord.store && (
                      <Pressable onPress={() => openNavigation(ord.store!.lat, ord.store!.lng)} style={styles.outlineBtn}>
                        <Text style={styles.outlineBtnText}>{t('ملاحة للمتجر', 'Nav Store')}</Text>
                      </Pressable>
                    )}
                    <Pressable onPress={() => openNavigation(ord.deliveryLat, ord.deliveryLng)} style={styles.outlineBtn}>
                      <Text style={styles.outlineBtnText}>{t('ملاحة للعميل', 'Nav Customer')}</Text>
                    </Pressable>
                  </View>

                  {ord.status === 'COURIER_ASSIGNED' && (
                    <Pressable
                      onPress={async () => {
                        try {
                          await driverApi(`/api/driver/orders/${ord.id}/status`, { method: 'POST', body: { status: 'PICKED_UP' } });
                          await loadDriverState();
                        } catch (err) {
                          setMessage((err as Error).message);
                        }
                      }}
                      style={styles.goldBtn}
                    >
                      <Text style={styles.goldBtnText}>{t('تم الاستلام من المتجر', 'Mark Picked Up')}</Text>
                    </Pressable>
                  )}
                  {ord.status === 'PICKED_UP' && (
                    <Pressable
                      onPress={async () => {
                        try {
                          await driverApi(`/api/driver/orders/${ord.id}/status`, { method: 'POST', body: { status: 'ON_THE_WAY' } });
                          await loadDriverState();
                        } catch (err) {
                          setMessage((err as Error).message);
                        }
                      }}
                      style={styles.goldBtn}
                    >
                      <Text style={styles.goldBtnText}>{t('في الطريق للعميل', 'Mark On The Way')}</Text>
                    </Pressable>
                  )}
                  {ord.status === 'ON_THE_WAY' && (
                    <Pressable
                      onPress={async () => {
                        try {
                          await driverApi(`/api/driver/orders/${ord.id}/status`, { method: 'POST', body: { status: 'DELIVERED' } });
                          await loadDriverState();
                        } catch (err) {
                          setMessage((err as Error).message);
                        }
                      }}
                      style={styles.goldBtn}
                    >
                      <Text style={styles.goldBtnText}>{t('تم التسليم للعميل', 'Mark Delivered')}</Text>
                    </Pressable>
                  )}
                </View>
              ))}
            </View>
          )}

          {/* TAB 3: الخريطة */}
          {tab === 'map' && (
            <View>
              <Text style={styles.title}>{t('التتبع الفعلي وإحداثيات GPS', 'Live GPS Tracking & Navigation')}</Text>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{t('إحداثيات الجهاز الحالية المرسلة', 'Last Recorded Device GPS')}</Text>
                <Text style={styles.goldText}>
                  {driver.currentLat !== null && driver.currentLng !== null
                    ? `${driver.currentLat.toFixed(6)}, ${driver.currentLng.toFixed(6)}`
                    : t('لم يتم إرسال أي إحداثيات فعلية بعد', 'No real GPS ping recorded yet')}
                </Text>
                <Pressable onPress={sendRealLocationOnce} style={styles.goldBtn}>
                  <Text style={styles.goldBtnText}>{t('إرسال موقعي الفعلي الآن', 'Send Real GPS Ping Now')}</Text>
                </Pressable>
                <Pressable
                  onPress={async () => {
                    if (bgGpsActive) {
                      await stopDriverBackgroundGps();
                      setBgGpsActive(false);
                    } else {
                      const res = await startDriverBackgroundGps();
                      if (res.ok) setBgGpsActive(true);
                      else setMessage(res.reason || 'GPS error');
                    }
                  }}
                  style={styles.outlineBtn}
                >
                  <Text style={styles.outlineBtnText}>
                    {bgGpsActive
                      ? t('إيقاف التتبع في الخلفية (توفير البطارية)', 'Stop Background GPS')
                      : t('تفعيل التتبع الفعلي بالخلفية', 'Start Background GPS')}
                  </Text>
                </Pressable>
              </View>
            </View>
          )}

          {/* TAB 4: الأرباح */}
          {tab === 'earnings' && (
            <View>
              <Text style={styles.title}>{t('الأرباح والمستحقات وسجل التوصيلات', 'Earnings & Delivery History')}</Text>
              {earnings && (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>{t('إجمالي أرباح التوصيل', 'Total Driver Earnings')}: {earnings.totalEarnings} SAR</Text>
                  <Text style={styles.muted}>{t('المبالغ المحصلة نقداً (COD)', 'COD Cash Collected')}: {earnings.codCollected} SAR</Text>
                  <Text style={styles.muted}>{t('عدد الطلبات المسلمة', 'Total Deliveries')}: {earnings.totalDeliveries}</Text>
                </View>
              )}
              {historyOrders.map((h) => (
                <View key={h.id} style={styles.card}>
                  <Text style={styles.cardTitle}>{h.orderNumber}</Text>
                  <Text style={styles.muted}>+{h.driverEarning} SAR · {h.deliveryAddressText}</Text>
                </View>
              ))}
            </View>
          )}

          {/* TAB 5: حسابي */}
          {tab === 'account' && (
            <View>
              <Text style={styles.title}>{t('حساب المندوب والدعم', 'Driver Account & Support')}</Text>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{user.fullName}</Text>
                <Text style={styles.muted}>{user.email} · {driver.vehicleType} ({driver.plateNumber})</Text>
                <Pressable
                  onPress={async () => {
                    await stopDriverBackgroundGps().catch(() => {});
                    await setDriverToken(null);
                    setUser(null);
                    setDriver(null);
                  }}
                  style={styles.rejectBtn}
                >
                  <Text style={styles.rejectBtnText}>{t('تسجيل الخروج', 'Sign Out')}</Text>
                </Pressable>
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>{t('الإشعارات', 'Notifications')}</Text>
                {notifications.map((n) => (
                  <Text key={n.id} style={styles.muted}>• {isAr ? n.titleAr : n.titleEn}</Text>
                ))}
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>{t('الدعم الفني للمندوبين', 'Driver Support')}</Text>
                <TextInput
                  value={supportForm.subject}
                  onChangeText={(v) => setSupportForm({ ...supportForm, subject: v })}
                  placeholder={t('الموضوع', 'Subject')}
                  placeholderTextColor="#9CA3AF"
                  style={styles.input}
                />
                <TextInput
                  value={supportForm.message}
                  onChangeText={(v) => setSupportForm({ ...supportForm, message: v })}
                  placeholder={t('الرسالة', 'Message')}
                  placeholderTextColor="#9CA3AF"
                  style={styles.input}
                />
                <Pressable
                  onPress={async () => {
                    await driverApi('/api/support/tickets', { method: 'POST', body: supportForm });
                    setSupportForm({ subject: '', message: '' });
                    setMessage(t('تم إرسال طلب الدعم', 'Support ticket sent'));
                  }}
                  style={styles.goldBtn}
                >
                  <Text style={styles.goldBtnText}>{t('إرسال', 'Send')}</Text>
                </Pressable>
              </View>
            </View>
          )}
        </ScrollView>
      )}

      {/* Exact 5 Bottom Tabs */}
      <View style={styles.tabBar}>
        {tabs.map((tb) => {
          const active = tab === tb.key;
          return (
            <Pressable key={tb.key} onPress={() => setTab(tb.key)} style={styles.tabItem}>
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{isAr ? tb.ar : tb.en}</Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0D0E11' },
  header: { paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#23262E', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { color: '#D4AF37', fontSize: 16, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 8 },
  langBtn: { borderColor: '#3A3D45', borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  langText: { color: '#FAF9F7', fontSize: 12 },
  toast: { backgroundColor: '#C59B27', padding: 10 },
  toastText: { color: '#0D0E11', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  scrollContent: { padding: 16, gap: 12 },
  title: { color: '#FAF9F7', fontSize: 19, fontWeight: '700', marginBottom: 8 },
  card: { backgroundColor: '#16181D', borderRadius: 12, borderWidth: 1, borderColor: '#272A33', padding: 14, marginBottom: 10, gap: 8 },
  offerCard: { backgroundColor: '#1B1A14', borderRadius: 12, borderWidth: 1, borderColor: '#C59B27', padding: 14, marginBottom: 10, gap: 8 },
  cardTitle: { color: '#FAF9F7', fontSize: 15, fontWeight: '700' },
  muted: { color: '#9CA3AF', fontSize: 12 },
  goldText: { color: '#D4AF37', fontSize: 13, fontWeight: '700' },
  input: { backgroundColor: '#16181D', borderWidth: 1, borderColor: '#374151', borderRadius: 8, padding: 11, color: '#FAF9F7', fontSize: 13, marginBottom: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, gap: 8 },
  goldBtn: { backgroundColor: '#C59B27', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8, alignItems: 'center', marginTop: 4 },
  goldBtnText: { color: '#0D0E11', fontSize: 12, fontWeight: '700' },
  outlineBtn: { borderWidth: 1, borderColor: '#4B5563', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, alignItems: 'center', marginTop: 4 },
  outlineBtnText: { color: '#FAF9F7', fontSize: 12, fontWeight: '600' },
  rejectBtn: { borderWidth: 1, borderColor: '#EF4444', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, alignItems: 'center', marginTop: 4 },
  rejectBtnText: { color: '#FCA5A5', fontSize: 12, fontWeight: '700' },
  tabBar: { backgroundColor: '#121418', borderTopWidth: 1, borderTopColor: '#23262E', flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 10 },
  tabItem: { paddingHorizontal: 6, paddingVertical: 4 },
  tabLabel: { fontSize: 12, color: '#9CA3AF', fontWeight: '600' },
  tabLabelActive: { color: '#D4AF37', fontWeight: '700' },
});
