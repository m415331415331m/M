import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  I18nManager,
  Linking,
  Modal,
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
import * as ImagePicker from 'expo-image-picker';
import {
  driverApi,
  flushOfflineGpsQueue,
  getDriverApiBaseUrl,
  getOfflineGpsQueue,
  pushOfflineGpsPoint,
  setDriverApiBaseUrl,
  setDriverToken,
} from './src/api/client';
import { startDriverBackgroundGps, stopDriverBackgroundGps } from './src/services/backgroundLocation';
import {
  DriverDocument,
  DriverOffer,
  DriverOrder,
  DriverProfile,
  DriverTab,
  formatMoneyApp,
  Lang,
  OrderMessage,
  SessionRecord,
  WalletTx,
} from './src/types';

export default function App() {
  const [lang, setLang] = useState<Lang>('ar');
  const [tab, setTab] = useState<DriverTab>('home');
  const [loading, setLoading] = useState(true);
  const [apiUrlInput, setApiUrlInput] = useState('');
  const [nowMs, setNowMs] = useState(Date.now());

  const [user, setUser] = useState<{ id: number; email: string; fullName: string; phone: string } | null>(null);
  const [driver, setDriver] = useState<DriverProfile | null>(null);
  const [activeOrders, setActiveOrders] = useState<DriverOrder[]>([]);
  const [historyOrders, setHistoryOrders] = useState<DriverOrder[]>([]);
  const [offers, setOffers] = useState<DriverOffer[]>([]);
  const [earnings, setEarnings] = useState<{ totalDeliveries: number; totalEarnings: number; codCollected: number } | null>(null);
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [walletTxs, setWalletTxs] = useState<WalletTx[]>([]);
  const [reviewsList, setReviewsList] = useState<Array<{ id: number; courierRating: number; comment: string }>>([]);
  const [docs, setDocs] = useState<DriverDocument[]>([]);
  const [sessionsList, setSessionsList] = useState<SessionRecord[]>([]);
  const [notifications, setNotifications] = useState<Array<{ id: number; titleAr: string; titleEn: string }>>([]);
  const [offlineQueueCount, setOfflineQueueCount] = useState(0);

  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [authForm, setAuthForm] = useState({
    email: '',
    password: '',
    fullName: '',
    phone: '',
    vehicleType: 'MOTORCYCLE',
    plateNumber: '',
    nationalId: '',
  });
  const [resetForm, setResetForm] = useState({ token: '', newPassword: '' });
  const [bgGpsActive, setBgGpsActive] = useState(false);
  const [supportForm, setSupportForm] = useState({ subject: '', message: '' });
  const [docType, setDocType] = useState('NATIONAL_ID');
  const [pushTokenInput, setPushTokenInput] = useState('');
  const [message, setMessage] = useState('');

  // Delivery Handover Modal (OTP + Proof Photo + Note)
  const [handoverOrder, setHandoverOrder] = useState<DriverOrder | null>(null);
  const [deliveryOtp, setDeliveryOtp] = useState('');
  const [proofPhotoUrl, setProofPhotoUrl] = useState('');
  const [proofNote, setProofNote] = useState('');

  // Order Chat Modal
  const [chatOrder, setChatOrder] = useState<DriverOrder | null>(null);
  const [chatMessages, setChatMessages] = useState<OrderMessage[]>([]);
  const [chatInput, setChatInput] = useState('');

  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const loadDriverState = useCallback(async () => {
    setLoading(true);
    try {
      const url = await getDriverApiBaseUrl();
      setApiUrlInput(url);

      const q = await getOfflineGpsQueue();
      setOfflineQueueCount(q.length);

      const [profileRes, offersRes, earnRes, notifRes, walletRes, docsRes, sessRes] = await Promise.all([
        driverApi<{ driver: DriverProfile; user: typeof user; activeOrders: DriverOrder[]; historyOrders: DriverOrder[] }>('/api/driver/profile'),
        driverApi<{ offers: DriverOffer[] }>('/api/driver/offers'),
        driverApi<{ totalDeliveries: number; totalEarnings: number; codCollected: number }>('/api/driver/earnings'),
        driverApi<{ notifications: typeof notifications }>('/api/notifications'),
        driverApi<{ wallet: { balance: string }; transactions: WalletTx[]; reviews: typeof reviewsList }>('/api/driver/wallet'),
        driverApi<{ documents: DriverDocument[] }>('/api/driver/documents'),
        driverApi<{ sessions: SessionRecord[] }>('/api/auth/sessions'),
      ]);

      setDriver(profileRes.driver);
      setUser(profileRes.user);
      setActiveOrders(profileRes.activeOrders ?? []);
      setHistoryOrders(profileRes.historyOrders ?? []);
      setOffers(offersRes.offers ?? []);
      setEarnings(earnRes);
      setNotifications(notifRes.notifications ?? []);
      setWalletBalance(Number(walletRes.wallet?.balance ?? 0));
      setWalletTxs(walletRes.transactions ?? []);
      setReviewsList(walletRes.reviews ?? []);
      setDocs(docsRes.documents ?? []);
      setSessionsList(sessRes.sessions ?? []);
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
    const point = {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      heading: pos.coords.heading ?? 0,
      speedKmh: pos.coords.speed ? Math.max(0, pos.coords.speed * 3.6) : 0,
      orderId: activeOrders[0]?.id,
      recordedAt: new Date(pos.timestamp || Date.now()).toISOString(),
    };

    try {
      await flushOfflineGpsQueue();
      await driverApi('/api/driver/location', { method: 'POST', body: point });
      await loadDriverState();
      setMessage(t('تم إرسال إحداثيات GPS الفعلية إلى الخادم', 'Live GPS coordinates sent to server'));
    } catch {
      const count = await pushOfflineGpsPoint(point);
      setOfflineQueueCount(count);
      setMessage(t(`انقطع الاتصال: تم حفظ النقطة محلياً (${count} نقطة بانتظار المزامنة)`, `Offline: queued GPS point (${count} pending)`));
    }
  };

  const syncOfflineQueueNow = async () => {
    const res = await flushOfflineGpsQueue();
    setOfflineQueueCount(res.remaining);
    if (res.flushed > 0) {
      await loadDriverState();
      setMessage(t(`تمت مزامنة ${res.flushed} نقطة GPS بنجاح`, `Synced ${res.flushed} queued GPS points`));
    } else if (res.remaining > 0) {
      setMessage(t('تعذرت المزامنة حالياً، الخادم غير متصل', 'Sync failed; server unreachable'));
    }
  };

  const toggleOnline = async (nextVal: boolean) => {
    try {
      await driverApi('/api/driver/availability', { method: 'POST', body: { isOnline: nextVal } });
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

  const pickAndUploadImage = async (entityType: string): Promise<string | null> => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setMessage(t('صلاحية الوصول للصور مطلوبة', 'Media library permission required'));
      return null;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
      base64: true,
    });
    if (result.canceled || !result.assets?.[0]?.base64) return null;
    const asset = result.assets[0];
    const uploaded = await driverApi<{ fileUrl: string }>('/api/uploads', {
      method: 'POST',
      body: {
        filename: asset.fileName || `${entityType.toLowerCase()}.jpg`,
        dataBase64: asset.base64,
        entityType,
      },
    });
    return uploaded.fileUrl;
  };

  const uploadDriverDocument = async () => {
    try {
      const fileUrl = await pickAndUploadImage('DRIVER_KYC');
      if (!fileUrl) return;
      await driverApi('/api/driver/documents', {
        method: 'POST',
        body: { docType, fileUrl },
      });
      await loadDriverState();
      setMessage(t('تم رفع المستند بنجاح للمراجعة', 'KYC document uploaded for review'));
    } catch (err) {
      setMessage((err as Error).message);
    }
  };

  const openOrderChat = async (order: DriverOrder) => {
    setChatOrder(order);
    try {
      const res = await driverApi<{ messages: OrderMessage[] }>(`/api/orders/${order.id}/messages`);
      setChatMessages(res.messages ?? []);
    } catch (err) {
      setMessage((err as Error).message);
    }
  };

  const sendOrderChat = async () => {
    if (!chatOrder || !chatInput.trim()) return;
    try {
      const res = await driverApi<{ message: OrderMessage }>(`/api/orders/${chatOrder.id}/messages`, {
        method: 'POST',
        body: { message: chatInput.trim() },
      });
      setChatMessages((prev) => [...prev, res.message]);
      setChatInput('');
    } catch (err) {
      setMessage((err as Error).message);
    }
  };

  const submitDeliveredHandover = async () => {
    if (!handoverOrder) return;
    try {
      await driverApi(`/api/driver/orders/${handoverOrder.id}/status`, {
        method: 'POST',
        body: {
          status: 'DELIVERED',
          deliveryOtp: deliveryOtp.trim() || undefined,
          proofOfDeliveryUrl: proofPhotoUrl || undefined,
          proofNote: proofNote.trim() || undefined,
        },
      });
      setHandoverOrder(null);
      setDeliveryOtp('');
      setProofPhotoUrl('');
      setProofNote('');
      await loadDriverState();
      setMessage(t('تم تأكيد تسليم الطلب وإضافة الأرباح', 'Delivery confirmed & earnings credited'));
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
        await loadDriverState();
        setMessage(t('تم تسجيل دخول المندوب بنجاح', 'Driver signed in'));
      } else if (authMode === 'register') {
        const res = await driverApi<{ token: string }>('/api/auth/register', {
          method: 'POST',
          body: { ...authForm, role: 'DRIVER', preferredLang: lang },
        });
        await setDriverToken(res.token);
        await loadDriverState();
        setMessage(t('تم تقديم طلب الانضمام وتسجيل الدخول', 'Driver account registered'));
      } else {
        const res = await driverApi<{ messageAr?: string; messageEn?: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: { email: authForm.email },
        });
        setMessage(isAr ? res.messageAr || 'تم إرسال الطلب' : res.messageEn || 'Request logged');
      }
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

      {offlineQueueCount > 0 && (
        <Pressable onPress={syncOfflineQueueNow} style={styles.offlineBanner}>
          <Text style={styles.toastText}>
            {t(`يوجد ${offlineQueueCount} نقطة GPS غير متزامنة — اضغط للمزامنة الآن`, `${offlineQueueCount} queued GPS points — Tap to sync`)}
          </Text>
        </Pressable>
      )}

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
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <Text style={styles.title}>
            {authMode === 'login'
              ? t('تسجيل دخول المندوب', 'Driver Sign In')
              : authMode === 'register'
                ? t('تسجيل مندوب توصيل جديد', 'Driver Registration')
                : t('استعادة كلمة المرور', 'Reset Password')}
          </Text>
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
                placeholder={t('رقم الجوال (+967...)', 'Phone (+967...)')}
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
                placeholder={t('رقم الهوية / البطاقة الشخصية', 'National ID')}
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
          {authMode !== 'forgot' && (
            <TextInput
              value={authForm.password}
              onChangeText={(v) => setAuthForm({ ...authForm, password: v })}
              placeholder={t('كلمة المرور', 'Password')}
              placeholderTextColor="#9CA3AF"
              secureTextEntry
              style={styles.input}
            />
          )}
          <Pressable onPress={handleAuth} style={styles.goldBtn}>
            <Text style={styles.goldBtnText}>
              {authMode === 'login' ? t('دخول', 'Sign In') : authMode === 'register' ? t('تسجيل', 'Register') : t('إرسال طلب الاستعادة', 'Send Reset')}
            </Text>
          </Pressable>

          {authMode === 'forgot' && (
            <View style={styles.card}>
              <TextInput
                value={resetForm.token}
                onChangeText={(v) => setResetForm({ ...resetForm, token: v })}
                placeholder={t('رمز الاستعادة', 'Reset Token')}
                placeholderTextColor="#9CA3AF"
                style={styles.input}
              />
              <TextInput
                value={resetForm.newPassword}
                onChangeText={(v) => setResetForm({ ...resetForm, newPassword: v })}
                placeholder={t('كلمة المرور الجديدة', 'New Password')}
                placeholderTextColor="#9CA3AF"
                secureTextEntry
                style={styles.input}
              />
              <Pressable
                onPress={async () => {
                  try {
                    await driverApi('/api/auth/reset-password', {
                      method: 'POST',
                      body: { email: authForm.email, token: resetForm.token, newPassword: resetForm.newPassword },
                    });
                    setAuthMode('login');
                    setMessage(t('تم تحديث كلمة المرور', 'Password updated'));
                  } catch (err) {
                    setMessage((err as Error).message);
                  }
                }}
                style={styles.goldBtn}
              >
                <Text style={styles.goldBtnText}>{t('تأكيد الاستعادة', 'Confirm Reset')}</Text>
              </Pressable>
            </View>
          )}

          <View style={styles.rowBetween}>
            <Pressable onPress={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}>
              <Text style={styles.muted}>
                {authMode === 'login' ? t('انضمام كمندوب جديد', 'Register Driver') : t('تسجيل الدخول', 'Sign In')}
              </Text>
            </Pressable>
            <Pressable onPress={() => setAuthMode(authMode === 'forgot' ? 'login' : 'forgot')}>
              <Text style={styles.muted}>{t('نسيت كلمة المرور؟', 'Forgot Password?')}</Text>
            </Pressable>
          </View>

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
                      {t('حالة الاعتماد', 'Verification')}: {driver.verificationStatus} · ★ {driver.ratingAvg}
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
                <Text style={styles.cardTitle}>{t('ملخص العمليات الفعلي', 'Real Operational Summary')}</Text>
                <Text style={styles.muted}>{t('عروض التوصيل الجديدة', 'Pending Offers')}: {offers.length}</Text>
                <Text style={styles.muted}>{t('المهام الجارية', 'Active Deliveries')}: {activeOrders.length}</Text>
                <Text style={styles.muted}>{t('إجمالي التوصيلات المكتملة', 'Completed Deliveries')}: {driver.totalDeliveries}</Text>
                <Text style={styles.muted}>{t('رصيد المحفظة', 'Wallet Balance')}: {formatMoneyApp(walletBalance, lang, 'YER')}</Text>
              </View>
            </View>
          )}

          {/* TAB 2: المهام */}
          {tab === 'tasks' && (
            <View>
              <Text style={styles.title}>{t('عروض التوصيل والمهام النشطة', 'Offers & Active Tasks')}</Text>

              {offers.map((of) => {
                const remainSec = Math.max(0, Math.floor((new Date(of.expiresAt).getTime() - nowMs) / 1000));
                const mins = Math.floor(remainSec / 60);
                const secs = String(remainSec % 60).padStart(2, '0');
                return (
                  <View key={of.id} style={styles.offerCard}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.goldText}>{t('عرض مهمة جديد', 'New Delivery Offer')}</Text>
                      <Text style={styles.goldText}>{mins}:{secs}</Text>
                    </View>
                    <Text style={styles.cardTitle}>
                      {of.order?.orderNumber} · {of.store ? (isAr ? of.store.nameAr : of.store.nameEn) : ''}
                    </Text>
                    <Text style={styles.muted}>{t('الاستلام', 'Pickup')}: {of.store?.addressText}</Text>
                    <Text style={styles.muted}>{t('التسليم', 'Dropoff')}: {of.order?.deliveryAddressText}</Text>
                    <Text style={styles.muted}>
                      {t('المكسب المتوقع', 'Earning')}: {formatMoneyApp(of.order?.driverEarning || 0, lang, of.order?.currencyCode || 'YER')} ·{' '}
                      {of.distanceKm.toFixed(2)} km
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
                );
              })}

              {activeOrders.length === 0 && offers.length === 0 && (
                <View style={styles.card}>
                  <Text style={styles.muted}>{t('لا توجد عروض أو مهام نشطة حالياً.', 'No pending offers or active tasks.')}</Text>
                </View>
              )}

              {activeOrders.map((ord) => (
                <View key={ord.id} style={styles.card}>
                  <Text style={styles.cardTitle}>{ord.orderNumber} · {ord.status}</Text>
                  <Text style={styles.muted}>{t('الاستلام', 'Pickup')}: {ord.store?.addressText}</Text>
                  <Text style={styles.muted}>{t('التسليم', 'Dropoff')}: {ord.deliveryAddressText}</Text>
                  <Text style={styles.muted}>
                    {t('التحصيل', 'Collect')}: {formatMoneyApp(ord.totalAmount, lang, ord.currencyCode || 'YER')} ({ord.paymentMethod})
                  </Text>

                  <View style={[styles.rowBetween, { flexWrap: 'wrap' }]}>
                    {ord.store && (
                      <Pressable onPress={() => openNavigation(ord.store!.lat, ord.store!.lng)} style={styles.outlineBtn}>
                        <Text style={styles.outlineBtnText}>{t('ملاحة للمتجر', 'Nav Store')}</Text>
                      </Pressable>
                    )}
                    <Pressable onPress={() => openNavigation(ord.deliveryLat, ord.deliveryLng)} style={styles.outlineBtn}>
                      <Text style={styles.outlineBtnText}>{t('ملاحة للعميل', 'Nav Customer')}</Text>
                    </Pressable>
                    <Pressable onPress={() => openOrderChat(ord)} style={styles.outlineBtn}>
                      <Text style={styles.outlineBtnText}>{t('محادثة', 'Chat')}</Text>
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
                      onPress={() => {
                        setHandoverOrder(ord);
                        setDeliveryOtp('');
                        setProofPhotoUrl('');
                        setProofNote('');
                      }}
                      style={styles.goldBtn}
                    >
                      <Text style={styles.goldBtnText}>{t('تأكيد التسليم للعميل (OTP / إثبات)', 'Complete Delivery (OTP & Proof)')}</Text>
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
                    {bgGpsActive ? t('إيقاف التتبع في الخلفية', 'Stop Background GPS') : t('تفعيل التتبع الفعلي بالخلفية', 'Start Background GPS')}
                  </Text>
                </Pressable>
                <Pressable onPress={syncOfflineQueueNow} style={styles.outlineBtn}>
                  <Text style={styles.outlineBtnText}>
                    {t(`مزامنة الطابور غير المتصل (${offlineQueueCount})`, `Sync Offline GPS Queue (${offlineQueueCount})`)}
                  </Text>
                </Pressable>
              </View>
            </View>
          )}

          {/* TAB 4: الأرباح */}
          {tab === 'earnings' && (
            <View>
              <Text style={styles.title}>{t('الأرباح والمحفظة والتقييمات', 'Earnings, Wallet & Reviews')}</Text>
              {earnings && (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>
                    {t('إجمالي أرباح التوصيل', 'Total Earnings')}: {formatMoneyApp(earnings.totalEarnings, lang, 'YER')}
                  </Text>
                  <Text style={styles.muted}>
                    {t('رصيد المحفظة الحالي', 'Wallet Balance')}: {formatMoneyApp(walletBalance, lang, 'YER')}
                  </Text>
                  <Text style={styles.muted}>
                    {t('المبالغ المحصلة نقداً (COD)', 'COD Collected')}: {formatMoneyApp(earnings.codCollected, lang, 'YER')}
                  </Text>
                  <Text style={styles.muted}>
                    {t('عدد الطلبات المسلمة', 'Total Deliveries')}: {earnings.totalDeliveries}
                  </Text>
                </View>
              )}
              {walletTxs.slice(0, 6).map((tx) => (
                <View key={tx.id} style={styles.card}>
                  <Text style={styles.cardTitle}>{tx.type} · {formatMoneyApp(tx.amount, lang, 'YER')}</Text>
                  <Text style={styles.muted}>{tx.note}</Text>
                </View>
              ))}
              {historyOrders.map((h) => (
                <View key={h.id} style={styles.card}>
                  <Text style={styles.cardTitle}>{h.orderNumber}</Text>
                  <Text style={styles.muted}>
                    +{formatMoneyApp(h.driverEarning, lang, h.currencyCode || 'YER')} · {h.deliveryAddressText}
                  </Text>
                </View>
              ))}
              {reviewsList.length > 0 && (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>{t('تقييمات العملاء', 'Customer Reviews')}</Text>
                  {reviewsList.map((rv) => (
                    <Text key={rv.id} style={styles.muted}>★ {rv.courierRating}/5 — {rv.comment}</Text>
                  ))}
                </View>
              )}
            </View>
          )}

          {/* TAB 5: حسابي */}
          {tab === 'account' && (
            <View>
              <Text style={styles.title}>{t('حساب المندوب والوثائق والدعم', 'Driver Account, KYC & Support')}</Text>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{user.fullName}</Text>
                <Text style={styles.muted}>{user.email} · {driver.vehicleType} ({driver.plateNumber})</Text>
                <Pressable
                  onPress={async () => {
                    await stopDriverBackgroundGps().catch(() => {});
                    await driverApi('/api/auth/logout', { method: 'POST' }).catch(() => {});
                    await setDriverToken(null);
                    setUser(null);
                    setDriver(null);
                  }}
                  style={styles.rejectBtn}
                >
                  <Text style={styles.rejectBtnText}>{t('تسجيل الخروج', 'Sign Out')}</Text>
                </Pressable>
              </View>

              {/* KYC Document Upload */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{t('مستندات التوثيق (KYC)', 'KYC Verification Documents')}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {['NATIONAL_ID', 'DRIVING_LICENSE', 'VEHICLE_REGISTRATION'].map((dt) => (
                    <Pressable
                      key={dt}
                      onPress={() => setDocType(dt)}
                      style={[styles.outlineBtn, docType === dt && { borderColor: '#D4AF37', backgroundColor: '#1B1A14' }]}
                    >
                      <Text style={styles.outlineBtnText}>{dt}</Text>
                    </Pressable>
                  ))}
                </View>
                <Pressable onPress={uploadDriverDocument} style={styles.goldBtn}>
                  <Text style={styles.goldBtnText}>{t('اختيار ورفع صورة المستند', 'Pick & Upload Document')}</Text>
                </Pressable>
                {docs.map((d) => (
                  <Text key={d.id} style={styles.muted}>• {d.docType} — [{d.status}]</Text>
                ))}
              </View>

              {/* Active Sessions & Push Token */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{t('الجلسات النشطة وإشعارات الجهاز', 'Sessions & Push Token')}</Text>
                {sessionsList.slice(0, 4).map((s) => (
                  <View key={s.id} style={styles.rowBetween}>
                    <Text style={styles.muted}>{s.portal} · {s.revokedAt ? t('ملغاة', 'Revoked') : t('نشطة', 'Active')}</Text>
                    {!s.revokedAt && (
                      <Pressable
                        onPress={async () => {
                          await driverApi(`/api/auth/sessions/${s.id}/revoke`, { method: 'POST' });
                          await loadDriverState();
                        }}
                        style={styles.outlineBtn}
                      >
                        <Text style={styles.outlineBtnText}>{t('إلغاء', 'Revoke')}</Text>
                      </Pressable>
                    )}
                  </View>
                ))}
                <View style={styles.rowBetween}>
                  <TextInput
                    value={pushTokenInput}
                    onChangeText={setPushTokenInput}
                    placeholder="FCM Push Token"
                    placeholderTextColor="#9CA3AF"
                    style={[styles.input, { flex: 1, marginBottom: 0 }]}
                  />
                  <Pressable
                    onPress={async () => {
                      if (!pushTokenInput.trim()) return;
                      await driverApi('/api/notifications/push-token', {
                        method: 'POST',
                        body: { appId: 'com.mawasil.driver', token: pushTokenInput.trim(), platform: 'android' },
                      });
                      setMessage(t('تم تسجيل رمز الإشعارات', 'Push token saved'));
                    }}
                    style={styles.goldBtn}
                  >
                    <Text style={styles.goldBtnText}>{t('حفظ', 'Save')}</Text>
                  </Pressable>
                </View>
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
                    try {
                      await driverApi('/api/support/tickets', { method: 'POST', body: supportForm });
                      setSupportForm({ subject: '', message: '' });
                      setMessage(t('تم إرسال طلب الدعم', 'Support ticket sent'));
                    } catch (err) {
                      setMessage((err as Error).message);
                    }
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

      {/* Handover Delivery Modal (OTP + Proof Photo + Note) */}
      <Modal visible={Boolean(handoverOrder)} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>
                {t('تأكيد تسليم الطلب', 'Confirm Handover')} #{handoverOrder?.orderNumber}
              </Text>
              <Pressable onPress={() => setHandoverOrder(null)}>
                <Text style={styles.muted}>✕</Text>
              </Pressable>
            </View>
            <TextInput
              value={deliveryOtp}
              onChangeText={setDeliveryOtp}
              placeholder={t('رمز التسليم من العميل (OTP)', 'Customer Delivery OTP')}
              placeholderTextColor="#9CA3AF"
              keyboardType="numeric"
              style={styles.input}
            />
            <Pressable
              onPress={async () => {
                try {
                  const url = await pickAndUploadImage('PROOF_OF_DELIVERY');
                  if (url) {
                    setProofPhotoUrl(url);
                    setMessage(t('تم رفع صورة إثبات التسليم', 'Proof photo uploaded'));
                  }
                } catch (err) {
                  setMessage((err as Error).message);
                }
              }}
              style={styles.outlineBtn}
            >
              <Text style={styles.outlineBtnText}>
                {proofPhotoUrl ? t('تم إرفاق صورة إثبات التسليم ✓', 'Proof Photo Attached ✓') : t('إرفاق صورة إثبات التسليم (اختياري)', 'Attach Proof Photo (Optional)')}
              </Text>
            </Pressable>
            <TextInput
              value={proofNote}
              onChangeText={setProofNote}
              placeholder={t('ملاحظة التسليم', 'Handover note')}
              placeholderTextColor="#9CA3AF"
              style={styles.input}
            />
            <Pressable onPress={submitDeliveredHandover} style={styles.goldBtn}>
              <Text style={styles.goldBtnText}>{t('إتمام التسليم نهائياً', 'Complete Delivery')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Order Chat Modal */}
      <Modal visible={Boolean(chatOrder)} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>{t('محادثة الطلب', 'Order Chat')} #{chatOrder?.orderNumber}</Text>
              <Pressable onPress={() => setChatOrder(null)}>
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
                placeholder={t('اكتب رسالة...', 'Write message...')}
                placeholderTextColor="#9CA3AF"
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
              />
              <Pressable onPress={sendOrderChat} style={styles.goldBtn}>
                <Text style={styles.goldBtnText}>{t('إرسال', 'Send')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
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
  offlineBanner: { backgroundColor: '#F59E0B', padding: 10 },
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
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#16181D', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, gap: 10, borderTopWidth: 1, borderColor: '#272A33' },
});
