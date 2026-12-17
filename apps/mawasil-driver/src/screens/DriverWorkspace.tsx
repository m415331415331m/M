import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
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
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { apiRequest, flushGpsQueue, queueGpsPoint } from '../api/client';
import {
  startDriverBackgroundLocation,
  stopDriverBackgroundLocation,
} from '../services/backgroundLocation';
import {
  checkBiometricAvailability,
  disableDeviceBiometrics,
  enrollDeviceBiometrics,
  type BiometricAvailability,
} from '../services/biometrics';
import { COLORS, formatYER } from '../theme';
import type {
  AuthUser,
  DriverDispatchOffer,
  DriverEarningsSummary,
  DriverOrderRecord,
  DriverProfile,
  OrderMessage,
  SupportTicket,
  WalletRecord,
  WalletTransaction,
} from '../types';

type DriverTab = 'radar' | 'tasks' | 'earnings' | 'account';

interface DriverWorkspaceProps {
  user: AuthUser;
  driver: DriverProfile;
  lang: 'ar' | 'en';
  onToggleLang: () => void;
  onDriverUpdated: (driver: DriverProfile) => void;
  onLogout: () => Promise<void>;
}

export function DriverWorkspace({
  user,
  driver,
  lang,
  onToggleLang,
  onDriverUpdated,
  onLogout,
}: DriverWorkspaceProps) {
  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  const [tab, setTab] = useState<DriverTab>('radar');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errBanner, setErrBanner] = useState('');
  const [okBanner, setOkBanner] = useState('');

  const [bgGpsActive, setBgGpsActive] = useState(false);
  const [offers, setOffers] = useState<DriverDispatchOffer[]>([]);
  const [activeOrders, setActiveOrders] = useState<DriverOrderRecord[]>([]);
  const [historyOrders, setHistoryOrders] = useState<DriverOrderRecord[]>([]);
  const [earnings, setEarnings] = useState<DriverEarningsSummary | null>(null);
  const [wallet, setWallet] = useState<WalletRecord | null>(null);
  const [walletTxs, setWalletTxs] = useState<WalletTransaction[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [bioAvail, setBioAvail] = useState<BiometricAvailability | null>(null);

  const [rejectOfferId, setRejectOfferId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [deliverOrderModal, setDeliverOrderModal] = useState<DriverOrderRecord | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [uploadingProof, setUploadingProof] = useState(false);

  const [chatOrder, setChatOrder] = useState<DriverOrderRecord | null>(null);
  const [chatMessages, setChatMessages] = useState<OrderMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');

  const [ticketForm, setTicketForm] = useState({ subject: '', message: '' });

  const loadAll = useCallback(async () => {
    try {
      const [prof, offRes, earnRes, walRes, tktRes, bio] = await Promise.all([
        apiRequest<{ driver: DriverProfile; activeOrders: DriverOrderRecord[]; historyOrders: DriverOrderRecord[] }>('/api/driver/profile'),
        apiRequest<{ offers: DriverDispatchOffer[] }>('/api/driver/offers').catch(() => ({ offers: [] })),
        apiRequest<DriverEarningsSummary>('/api/driver/earnings').catch(() => null),
        apiRequest<{ wallet: WalletRecord; transactions: WalletTransaction[] }>('/api/driver/wallet').catch(() => ({ wallet: null, transactions: [] })),
        apiRequest<{ tickets: SupportTicket[] }>('/api/support/tickets').catch(() => ({ tickets: [] })),
        checkBiometricAvailability().catch(() => null),
      ]);
      onDriverUpdated(prof.driver);
      setActiveOrders(prof.activeOrders ?? []);
      setHistoryOrders(prof.historyOrders ?? []);
      setOffers(offRes.offers ?? []);
      setEarnings(earnRes);
      setWallet(walRes.wallet);
      setWalletTxs(walRes.transactions ?? []);
      setTickets(tktRes.tickets ?? []);
      setBioAvail(bio);
      await flushGpsQueue();
    } catch (e) {
      setErrBanner((e as Error).message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onDriverUpdated]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Live Radar polling every 8 seconds when online or managing an active delivery
  useEffect(() => {
    if (!driver.isOnline && activeOrders.length === 0) return;
    const timer = setInterval(() => {
      loadAll().catch(() => {});
      if (chatOrder) {
        apiRequest<{ messages: OrderMessage[] }>(`/api/orders/${chatOrder.id}/messages`)
          .then((r) => setChatMessages(r.messages ?? []))
          .catch(() => {});
      }
      // Periodic foreground GPS heartbeat while online
      if (driver.isOnline && Platform.OS !== 'web') {
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
          .then((pos) =>
            apiRequest('/api/driver/location', {
              method: 'POST',
              body: { lat: pos.coords.latitude, lng: pos.coords.longitude, orderId: activeOrders[0]?.id },
            }).catch(() =>
              queueGpsPoint({
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
                orderId: activeOrders[0]?.id,
                recordedAt: new Date().toISOString(),
              }),
            ),
          )
          .catch(() => {});
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [driver.isOnline, activeOrders, chatOrder, loadAll]);

  const openExternalMap = (lat: number, lng: number, label: string) => {
    const url = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
    Linking.openURL(url).catch(() => {
      setOkBanner(`${label}: ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
    });
  };

  const toggleOnline = async () => {
    setErrBanner('');
    setOkBanner('');
    const nextOnline = !driver.isOnline;
    try {
      const res = await apiRequest<{ driver: DriverProfile }>('/api/driver/availability', {
        method: 'POST',
        body: { isOnline: nextOnline },
      });
      onDriverUpdated(res.driver);
      if (nextOnline) {
        const bgStarted = await startDriverBackgroundLocation().catch(() => false);
        setBgGpsActive(bgStarted);
        await syncSingleGpsFix();
        setOkBanner(t('أنت الآن متصل وتستقبل طلبات التوصيل.', 'You are now ONLINE and receiving offers.'));
      } else {
        await stopDriverBackgroundLocation();
        setBgGpsActive(false);
        setOkBanner(t('تم التحويل إلى غير متصل.', 'Switched to OFFLINE.'));
      }
    } catch (e) {
      setErrBanner((e as Error).message);
    }
  };

  const syncSingleGpsFix = async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') return;
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const res = await apiRequest<{ driver: DriverProfile }>('/api/driver/location', {
        method: 'POST',
        body: {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          orderId: activeOrders[0]?.id,
        },
      });
      onDriverUpdated(res.driver);
      setOkBanner(t('تم تحديث إحداثيات GPS المباشرة.', 'Live GPS coordinates synced.'));
    } catch {
      // keep silent if web geolocation rejected
    }
  };

  const acceptOffer = async (offerId: number) => {
    setErrBanner('');
    try {
      await apiRequest(`/api/driver/offers/${offerId}/accept`, { method: 'POST' });
      setOkBanner(t('تم قبول العرض وإسناد الطلب إليك!', 'Offer accepted! Delivery assigned.'));
      setTab('tasks');
      await loadAll();
    } catch (e) {
      setErrBanner((e as Error).message);
    }
  };

  const confirmRejectOffer = async () => {
    if (!rejectOfferId) return;
    try {
      await apiRequest(`/api/driver/offers/${rejectOfferId}/reject`, {
        method: 'POST',
        body: { reason: rejectReason.trim() || 'Busy on another route' },
      });
      setRejectOfferId(null);
      setRejectReason('');
      await loadAll();
    } catch (e) {
      setErrBanner((e as Error).message);
    }
  };

  const sendMilestone = async (orderId: number, milestone: 'ARRIVED_AT_STORE' | 'ARRIVED_AT_CUSTOMER') => {
    try {
      await apiRequest(`/api/driver/orders/${orderId}/milestone`, {
        method: 'POST',
        body: { milestone },
      });
      setOkBanner(
        milestone === 'ARRIVED_AT_STORE'
          ? t('تم تسجيل الوصول للمتجر بنجاح.', 'Marked Arrived at Store.')
          : t('تم إشعار العميل بوصولك للموقع.', 'Customer notified of your arrival.'),
      );
      await loadAll();
    } catch (e) {
      setErrBanner((e as Error).message);
    }
  };

  const advanceOrderStatus = async (orderId: number, status: 'PICKED_UP' | 'ON_THE_WAY') => {
    try {
      await apiRequest(`/api/driver/orders/${orderId}/status`, {
        method: 'POST',
        body: { status },
      });
      setOkBanner(t('تم تحديث حالة التوصيل بنجاح.', 'Order status updated cleanly.'));
      await loadAll();
    } catch (e) {
      setErrBanner((e as Error).message);
    }
  };

  const uploadProofPhoto = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setErrBanner(t('يرجى السماح بصلاحية الصور لإرفاق إثبات التسليم.', 'Enable photo permission to upload proof.'));
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.7 });
    if (picked.canceled || !picked.assets?.[0]?.base64) return;
    setUploadingProof(true);
    try {
      const up = await apiRequest<{ fileUrl: string }>('/api/uploads', {
        method: 'POST',
        body: { filename: `pod-${Date.now()}.jpg`, dataBase64: picked.assets[0].base64, entityType: 'DELIVERY' },
      });
      setProofUrl(up.fileUrl);
      setOkBanner(t('تم رفع صورة إثبات التسليم.', 'Proof of delivery photo attached.'));
    } catch (e) {
      setErrBanner((e as Error).message);
    } finally {
      setUploadingProof(false);
    }
  };

  const completeDelivery = async () => {
    if (!deliverOrderModal) return;
    try {
      await apiRequest(`/api/driver/orders/${deliverOrderModal.id}/status`, {
        method: 'POST',
        body: {
          status: 'DELIVERED',
          deliveryOtp: otpInput.trim() || undefined,
          proofOfDeliveryUrl: proofUrl || undefined,
        },
      });
      setDeliverOrderModal(null);
      setOtpInput('');
      setProofUrl('');
      setOkBanner(t('تم تسليم الطلب وإضافة مستحقاتك للمحفظة بنجاح!', 'Order DELIVERED & driver earnings credited!'));
      await loadAll();
    } catch (e) {
      setErrBanner((e as Error).message);
    }
  };

  const openChat = async (order: DriverOrderRecord) => {
    setChatOrder(order);
    try {
      const res = await apiRequest<{ messages: OrderMessage[] }>(`/api/orders/${order.id}/messages`);
      setChatMessages(res.messages ?? []);
    } catch {
      setChatMessages([]);
    }
  };

  const sendChatMessage = async () => {
    if (!chatOrder || !chatDraft.trim()) return;
    try {
      await apiRequest(`/api/orders/${chatOrder.id}/messages`, {
        method: 'POST',
        body: { message: chatDraft.trim() },
      });
      setChatDraft('');
      const res = await apiRequest<{ messages: OrderMessage[] }>(`/api/orders/${chatOrder.id}/messages`);
      setChatMessages(res.messages ?? []);
    } catch (e) {
      setErrBanner((e as Error).message);
    }
  };

  const handleToggleBiometric = async () => {
    setErrBanner('');
    try {
      if (bioAvail?.enrolledCred) {
        await disableDeviceBiometrics();
        setOkBanner(t('تم تعطيل البصمة على هذا الجهاز.', 'Biometrics disabled.'));
      } else {
        await enrollDeviceBiometrics(user.email);
        setOkBanner(t('تم تفعيل البصمة للدخول السريع بنجاح!', 'Biometrics activated!'));
      }
      setBioAvail(await checkBiometricAvailability());
    } catch (e) {
      setErrBanner((e as Error).message);
    }
  };

  const submitTicket = async () => {
    if (!ticketForm.subject.trim() || !ticketForm.message.trim()) return;
    try {
      await apiRequest('/api/support/tickets', {
        method: 'POST',
        body: { subject: ticketForm.subject.trim(), message: ticketForm.message.trim(), priority: 'HIGH' },
      });
      setTicketForm({ subject: '', message: '' });
      setOkBanner(t('تم إرسال التذكرة لإدارة الأسطول.', 'Fleet support ticket submitted.'));
      await loadAll();
    } catch (e) {
      setErrBanner((e as Error).message);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.obsidian} />

      <View style={styles.header}>
        <View style={styles.headerActions}>
          <Pressable onPress={onToggleLang} style={styles.pillBtn}>
            <Text style={styles.pillBtnText}>{isAr ? 'EN' : 'عربي'}</Text>
          </Pressable>
          <Pressable
            onPress={toggleOnline}
            style={[styles.onlineBtn, driver.isOnline ? styles.onlineBtnOn : styles.onlineBtnOff]}
          >
            <Text style={styles.onlineBtnText}>
              {driver.isOnline ? t('متصل الآن ●', 'ONLINE ●') : t('غير متصل', 'OFFLINE')}
            </Text>
          </Pressable>
        </View>
        <View style={{ alignItems: isAr ? 'flex-end' : 'flex-start' }}>
          <Text style={styles.brand}>MAWASIL DRIVER</Text>
          <Text style={styles.sub}>
            {user.fullName} · ★ {driver.ratingAvg}
          </Text>
        </View>
      </View>

      {errBanner ? (
        <Pressable onPress={() => setErrBanner('')} style={styles.errBox}>
          <Text style={styles.errText}>{errBanner}</Text>
        </Pressable>
      ) : null}
      {okBanner ? (
        <Pressable onPress={() => setOkBanner('')} style={styles.okBox}>
          <Text style={styles.okText}>{okBanner}</Text>
        </Pressable>
      ) : null}

      <View style={styles.body}>
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={COLORS.gold} />
            <Text style={styles.sub}>{t('جاري تهيئة رادار المندوب...', 'Loading Driver Cockpit...')}</Text>
          </View>
        ) : tab === 'radar' ? (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollPad}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadAll(); }} />}
          >
            <View style={styles.gpsCard}>
              <View style={styles.rowBetween}>
                <Text style={styles.cardTitle}>{t('رادار الطلبات والتتبع الميداني GPS', 'Dispatch Radar & Live GPS')}</Text>
                <Text style={[styles.badgeGold, bgGpsActive && { color: COLORS.success }]}>
                  {bgGpsActive ? t('خلفي نشط', 'BG Active') : driver.currentLat ? t('متصل', 'Synced') : t('بانتظار GPS', 'Waiting')}
                </Text>
              </View>
              <Text style={styles.sub}>
                {driver.currentLat !== null
                  ? `${t('الإحداثيات:', 'GPS:')} ${driver.currentLat.toFixed(5)}, ${driver.currentLng?.toFixed(5)}`
                  : t('فعّل الموقع الجغرافي لمزامنة إحداثياتك تلقائياً.', 'Enable GPS permissions for dispatch allocation.')}
              </Text>
              <Pressable onPress={syncSingleGpsFix} style={styles.secondaryBtn}>
                <Text style={styles.secondaryBtnText}>{t('تحديث موقعي GPS الآن', 'Sync My GPS Now')}</Text>
              </Pressable>
            </View>

            <Text style={styles.sectionTitle}>
              {t('العروض الواردة لك الآن', 'Incoming Delivery Offers')} ({offers.length})
            </Text>

            {offers.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.sub}>
                  {driver.isOnline
                    ? t('لا توجد عروض حالياً — الرادار يراقب الطلبات القريبة تلقائياً.', 'No pending offers right now — radar is listening.')
                    : t('فعّل حالة "متصل الآن" بالأعلى لاستقبال عروض الطلبات.', 'Switch ONLINE above to receive nearby delivery offers.')}
                </Text>
              </View>
            ) : (
              offers.map((of) => (
                <View key={of.id} style={styles.offerCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.offerTitle}>
                      #{of.order?.orderNumber || of.orderId}
                    </Text>
                    <Text style={styles.earnBadge}>
                      {t('ربحك:', 'Earning:')} {formatYER(of.order?.driverEarning, lang)}
                    </Text>
                  </View>
                  <Text style={styles.sub}>
                    {t('المتجر:', 'Pickup:')} {of.store ? (isAr ? of.store.nameAr : of.store.nameEn) : '—'}
                  </Text>
                  <Text style={styles.sub}>
                    {t('عنوان التسليم:', 'Dropoff:')} {of.order?.deliveryAddressText || '—'}
                  </Text>
                  <View style={styles.rowGap}>
                    <Pressable onPress={() => acceptOffer(of.id)} style={[styles.goldBtn, { flex: 1 }]}>
                      <Text style={styles.goldBtnText}>{t('قبول الطلب الآن', 'Accept Offer')}</Text>
                    </Pressable>
                    <Pressable onPress={() => setRejectOfferId(of.id)} style={styles.rejectBtn}>
                      <Text style={styles.rejectBtnText}>{t('رفض', 'Decline')}</Text>
                    </Pressable>
                  </View>
                </View>
              ))
            )}
          </ScrollView>
        ) : tab === 'tasks' ? (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollPad}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadAll(); }} />}
          >
            <Text style={styles.sectionTitle}>
              {t('المهام الجارية قيد التوصيل', 'Active Delivery Tasks')} ({activeOrders.length})
            </Text>

            {activeOrders.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.sub}>{t('لا توجد مهام توصيل جارية حالياً.', 'No active deliveries assigned right now.')}</Text>
              </View>
            ) : (
              activeOrders.map((ord) => (
                <View key={ord.id} style={styles.offerCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.offerTitle}>#{ord.orderNumber}</Text>
                    <Text style={styles.badgeGold}>{ord.status}</Text>
                  </View>
                  <Text style={styles.sub}>
                    {t('من:', 'Store:')} {ord.store ? (isAr ? ord.store.nameAr : ord.store.nameEn) : '—'}
                  </Text>
                  <Text style={styles.sub}>
                    {t('إلى:', 'Customer:')} {ord.deliveryAddressText}
                  </Text>
                  <Text style={styles.earnBadge}>
                    {t('التحصيل:', 'Total:')} {formatYER(ord.totalAmount, lang)} ({ord.paymentMethod}) · {t('عمولتك:', 'Fee:')}{' '}
                    {formatYER(ord.driverEarning, lang)}
                  </Text>

                  <View style={styles.actionsGrid}>
                    <Pressable onPress={() => sendMilestone(ord.id, 'ARRIVED_AT_STORE')} style={styles.secondaryBtn}>
                      <Text style={styles.secondaryBtnText}>{t('وصلت للمتجر', 'At Store')}</Text>
                    </Pressable>
                    {ord.status === 'COURIER_ASSIGNED' ? (
                      <Pressable onPress={() => advanceOrderStatus(ord.id, 'PICKED_UP')} style={styles.goldBtn}>
                        <Text style={styles.goldBtnText}>{t('تم استلام الطلب', 'Picked Up')}</Text>
                      </Pressable>
                    ) : null}
                    {ord.status === 'PICKED_UP' ? (
                      <Pressable onPress={() => advanceOrderStatus(ord.id, 'ON_THE_WAY')} style={styles.goldBtn}>
                        <Text style={styles.goldBtnText}>{t('أنا في الطريق', 'On The Way')}</Text>
                      </Pressable>
                    ) : null}
                    <Pressable onPress={() => sendMilestone(ord.id, 'ARRIVED_AT_CUSTOMER')} style={styles.secondaryBtn}>
                      <Text style={styles.secondaryBtnText}>{t('وصلت للعميل', 'At Customer')}</Text>
                    </Pressable>
                    <Pressable onPress={() => openChat(ord)} style={styles.secondaryBtn}>
                      <Text style={styles.secondaryBtnText}>{t('محادثة الطلب', 'Chat')}</Text>
                    </Pressable>
                    {ord.store?.lat ? (
                      <Pressable
                        onPress={() => openExternalMap(ord.store!.lat, ord.store!.lng, t('موقع المتجر', 'Store'))}
                        style={styles.secondaryBtn}
                      >
                        <Text style={styles.secondaryBtnText}>{t('خريطة المتجر ↗', 'Store Map ↗')}</Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      onPress={() => openExternalMap(ord.deliveryLat, ord.deliveryLat ? ord.deliveryLng : 44.2066, t('موقع العميل', 'Customer'))}
                      style={styles.secondaryBtn}
                    >
                      <Text style={styles.secondaryBtnText}>{t('خريطة العميل ↗', 'Dropoff Map ↗')}</Text>
                    </Pressable>
                  </View>

                  <Pressable onPress={() => setDeliverOrderModal(ord)} style={styles.deliverBtn}>
                    <Text style={styles.deliverBtnText}>{t('إتمام التسليم (OTP / إثبات)', 'Complete Delivery (OTP / Proof)')}</Text>
                  </Pressable>
                </View>
              ))
            )}

            {historyOrders.length > 0 ? (
              <>
                <Text style={styles.sectionTitle}>{t('سجل التسليمات المكتملة', 'Completed Deliveries')}</Text>
                {historyOrders.slice(0, 6).map((h) => (
                  <View key={h.id} style={styles.card}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.cardTitle}>#{h.orderNumber}</Text>
                      <Text style={styles.earnBadge}>+{formatYER(h.driverEarning, lang)}</Text>
                    </View>
                    <Text style={styles.sub}>{h.deliveryAddressText}</Text>
                  </View>
                ))}
              </>
            ) : null}
          </ScrollView>
        ) : tab === 'earnings' ? (
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad}>
            <Text style={styles.sectionTitle}>{t('الأرباح ومحفظة المندوب', 'Courier Earnings & Wallet')}</Text>

            <View style={styles.walletCard}>
              <Text style={styles.sub}>{t('الرصيد المتاح في المحفظة', 'Available Wallet Balance')}</Text>
              <Text style={styles.walletBal}>{formatYER(wallet?.balance ?? 0, lang)}</Text>
              {earnings ? (
                <View style={styles.metricsRow}>
                  <View style={styles.metricBox}>
                    <Text style={styles.sub}>{t('اليوم', 'Today')}</Text>
                    <Text style={styles.metricVal}>{formatYER(earnings.todayEarnings, lang)}</Text>
                  </View>
                  <View style={styles.metricBox}>
                    <Text style={styles.sub}>{t('الأسبوع', 'Week')}</Text>
                    <Text style={styles.metricVal}>{formatYER(earnings.weekEarnings, lang)}</Text>
                  </View>
                  <View style={styles.metricBox}>
                    <Text style={styles.sub}>{t('التوصيلات', 'Trips')}</Text>
                    <Text style={styles.metricVal}>{earnings.totalDeliveries}</Text>
                  </View>
                </View>
              ) : null}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>{t('حركات المحفظة', 'Recent Ledger Transactions')}</Text>
              {walletTxs.length === 0 ? (
                <Text style={styles.sub}>{t('لا توجد حركات مالية بعد.', 'No wallet transactions yet.')}</Text>
              ) : (
                walletTxs.slice(0, 10).map((tx) => (
                  <View key={tx.id} style={styles.txRow}>
                    <Text style={styles.cardTitle}>{tx.type}</Text>
                    <Text style={styles.earnBadge}>{formatYER(tx.amount, lang)}</Text>
                  </View>
                ))
              )}
            </View>
          </ScrollView>
        ) : (
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad}>
            <Text style={styles.sectionTitle}>{t('ملف المندوب والأمان والدعم', 'Driver Profile, Biometrics & Support')}</Text>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>{user.fullName}</Text>
              <Text style={styles.sub}>{user.email} · {user.phone}</Text>
              <Text style={styles.earnBadge}>
                {driver.vehicleType} · {driver.plateNumber} · {driver.verificationStatus}
              </Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>{t('البصمة وحفظ تسجيل الدخول', 'Biometric Lock & Session Security')}</Text>
              <Text style={styles.sub}>
                {bioAvail?.enrolledCred
                  ? t('البصمة مفعّلة للدخول السريع واستعادة كلمة المرور.', 'Fingerprint / Face ID active on this device.')
                  : t('فعّل البصمة للدخول السريع والآمن في ثوانٍ.', 'Enable Fingerprint / Face ID for rapid sign-in.')}
              </Text>
              <Pressable onPress={handleToggleBiometric} style={styles.goldBtn}>
                <Text style={styles.goldBtnText}>
                  {bioAvail?.enrolledCred ? t('إلغاء ربط البصمة', 'Disable Biometrics') : t('تفعيل البصمة الآن', 'Enable Biometrics')}
                </Text>
              </Pressable>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>{t('دعم الكباتن والتذاكر', 'Fleet Support Tickets')}</Text>
              <TextInput
                value={ticketForm.subject}
                onChangeText={(v) => setTicketForm({ ...ticketForm, subject: v })}
                placeholder={t('الموضوع', 'Subject')}
                placeholderTextColor="#78716C"
                style={styles.input}
              />
              <TextInput
                value={ticketForm.message}
                onChangeText={(v) => setTicketForm({ ...ticketForm, message: v })}
                placeholder={t('التفاصيل...', 'Details...')}
                placeholderTextColor="#78716C"
                multiline
                style={[styles.input, { minHeight: 68 }]}
              />
              <Pressable onPress={submitTicket} style={styles.secondaryBtn}>
                <Text style={styles.secondaryBtnText}>{t('إرسال لإدارة الأسطول', 'Submit Ticket')}</Text>
              </Pressable>
              {tickets.slice(0, 3).map((tk) => (
                <View key={tk.id} style={styles.txRow}>
                  <Text style={styles.sub}>#{tk.id} {tk.subject} ({tk.status})</Text>
                  {tk.adminReply ? <Text style={styles.okText}>{tk.adminReply}</Text> : null}
                </View>
              ))}
            </View>

            <Pressable onPress={onLogout} style={styles.logoutBtn}>
              <Text style={styles.logoutBtnText}>{t('تسجيل الخروج', 'Sign Out')}</Text>
            </Pressable>
          </ScrollView>
        )}
      </View>

      <View style={styles.tabBar}>
        {(
          [
            { key: 'radar', ar: 'الرادار', en: 'Radar' },
            { key: 'tasks', ar: `المهام (${activeOrders.length})`, en: `Tasks (${activeOrders.length})` },
            { key: 'earnings', ar: 'الأرباح', en: 'Earnings' },
            { key: 'account', ar: 'حسابي', en: 'Profile' },
          ] as Array<{ key: DriverTab; ar: string; en: string }>
        ).map((it) => {
          const active = tab === it.key;
          return (
            <Pressable key={it.key} onPress={() => setTab(it.key)} style={[styles.tabBtn, active && styles.tabBtnActive]}>
              <Text style={[styles.tabBtnText, active && styles.tabBtnTextActive]}>{isAr ? it.ar : it.en}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Reject Reason Modal */}
      <Modal visible={Boolean(rejectOfferId)} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <Text style={styles.cardTitle}>{t('سبب رفض العرض', 'Decline Offer Reason')}</Text>
            <TextInput
              value={rejectReason}
              onChangeText={setRejectReason}
              placeholder={t('ازدحام مروري / بعيد جداً / غير متاح', 'Traffic / Too far / Unavailable')}
              placeholderTextColor="#78716C"
              style={styles.input}
            />
            <View style={styles.rowGap}>
              <Pressable onPress={() => setRejectOfferId(null)} style={styles.secondaryBtn}>
                <Text style={styles.secondaryBtnText}>{t('إلغاء', 'Cancel')}</Text>
              </Pressable>
              <Pressable onPress={confirmRejectOffer} style={[styles.rejectBtn, { flex: 1 }]}>
                <Text style={styles.rejectBtnText}>{t('تأكيد الرفض', 'Confirm Decline')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Complete Delivery Modal (OTP & Proof Upload) */}
      <Modal visible={Boolean(deliverOrderModal)} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <Text style={styles.cardTitle}>
              {t('تأكيد تسليم الطلب', 'Complete Delivery')} #{deliverOrderModal?.orderNumber}
            </Text>
            {deliverOrderModal ? (
              <View style={styles.codBanner}>
                <Text style={styles.codBannerText}>
                  {deliverOrderModal.paymentMethod === 'COD'
                    ? t(`المطلوب تحصيله نقداً من العميل: ${formatYER(deliverOrderModal.totalAmount, lang)}`, `Collect Cash (COD): ${formatYER(deliverOrderModal.totalAmount, lang)}`)
                    : t('مدفوع إلكترونياً مسبقاً — لا يتم تحصيل نقدي', 'Prepaid via Wallet — No cash to collect')}
                </Text>
              </View>
            ) : null}
            <TextInput
              value={otpInput}
              onChangeText={setOtpInput}
              keyboardType="number-pad"
              placeholder={t('رمز التسليم من العميل (OTP)', 'Customer Delivery OTP Code')}
              placeholderTextColor="#78716C"
              style={styles.input}
            />
            <Pressable onPress={uploadProofPhoto} disabled={uploadingProof} style={styles.secondaryBtn}>
              <Text style={styles.secondaryBtnText}>
                {uploadingProof
                  ? t('جاري رفع الصورة...', 'Uploading photo...')
                  : proofUrl
                    ? t('تم إرفاق صورة الإثبات ✓', 'Proof Photo Attached ✓')
                    : t('إرفاق صورة إثبات التسليم (اختياري)', 'Attach Proof Photo (Optional)')}
              </Text>
            </Pressable>
            <View style={styles.rowGap}>
              <Pressable onPress={() => setDeliverOrderModal(null)} style={styles.secondaryBtn}>
                <Text style={styles.secondaryBtnText}>{t('إلغاء', 'Cancel')}</Text>
              </Pressable>
              <Pressable onPress={completeDelivery} style={[styles.deliverBtn, { flex: 1 }]}>
                <Text style={styles.deliverBtnText}>{t('اعتماد التسليم النهائي', 'Confirm Delivered')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Chat Modal */}
      <Modal visible={Boolean(chatOrder)} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <Text style={styles.cardTitle}>
              {t('محادثة الطلب', 'Order Chat')} #{chatOrder?.orderNumber}
            </Text>
            <ScrollView style={{ maxHeight: 220 }}>
              {chatMessages.length === 0 ? (
                <Text style={styles.sub}>{t('لا توجد رسائل بعد.', 'No messages yet.')}</Text>
              ) : (
                chatMessages.map((m) => (
                  <View key={m.id} style={styles.chatBubble}>
                    <Text style={styles.earnBadge}>{m.senderName}</Text>
                    <Text style={{ color: COLORS.ink, fontSize: 13 }}>{m.message}</Text>
                  </View>
                ))
              )}
            </ScrollView>
            <View style={styles.rowGap}>
              <TextInput
                value={chatDraft}
                onChangeText={setChatDraft}
                placeholder={t('اكتب رسالة للعميل أو المتجر...', 'Message customer or store...')}
                placeholderTextColor="#78716C"
                style={[styles.input, { flex: 1 }]}
              />
              <Pressable onPress={sendChatMessage} style={styles.goldBtn}>
                <Text style={styles.goldBtnText}>{t('إرسال', 'Send')}</Text>
              </Pressable>
            </View>
            <Pressable onPress={() => setChatOrder(null)} style={styles.secondaryBtn}>
              <Text style={styles.secondaryBtnText}>{t('إغلاق', 'Close')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.obsidian },
  header: {
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? 8 : 4,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderDark,
  },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pillBtn: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 10, backgroundColor: COLORS.panel, borderWidth: 1, borderColor: COLORS.borderDark },
  pillBtnText: { color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  onlineBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, borderWidth: 1 },
  onlineBtnOn: { backgroundColor: COLORS.successBg, borderColor: COLORS.success },
  onlineBtnOff: { backgroundColor: COLORS.panel, borderColor: COLORS.borderDark },
  onlineBtnText: { color: COLORS.ink, fontSize: 12, fontWeight: '800' },
  brand: { color: COLORS.goldBright, fontSize: 15, fontWeight: '800' },
  sub: { color: COLORS.muted, fontSize: 12 },
  errBox: { backgroundColor: COLORS.dangerBg, padding: 10 },
  errText: { color: COLORS.danger, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  okBox: { backgroundColor: COLORS.successBg, padding: 10 },
  okText: { color: COLORS.success, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  body: { flex: 1, backgroundColor: COLORS.charcoal },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  scroll: { flex: 1 },
  scrollPad: { padding: 14, paddingBottom: 28, gap: 12 },
  gpsCard: { backgroundColor: COLORS.panel, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: COLORS.borderDark, gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { color: COLORS.ink, fontSize: 14, fontWeight: '800' },
  badgeGold: { color: COLORS.goldBright, fontSize: 11, fontWeight: '800', backgroundColor: COLORS.obsidian, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  sectionTitle: { color: COLORS.ink, fontSize: 16, fontWeight: '800', marginTop: 4 },
  emptyCard: { backgroundColor: COLORS.panel, borderRadius: 16, padding: 20, borderWidth: 1, borderColor: COLORS.borderDark, alignItems: 'center' },
  offerCard: { backgroundColor: COLORS.panel, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: COLORS.gold, gap: 8 },
  offerTitle: { color: COLORS.goldBright, fontSize: 15, fontWeight: '800' },
  earnBadge: { color: COLORS.success, fontSize: 12, fontWeight: '800' },
  actionsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { backgroundColor: COLORS.panel, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: COLORS.borderDark, gap: 8 },
  goldBtn: { backgroundColor: COLORS.gold, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14, alignItems: 'center' },
  goldBtnText: { color: COLORS.obsidian, fontSize: 12, fontWeight: '800' },
  secondaryBtn: { backgroundColor: COLORS.obsidian, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, alignItems: 'center', borderWidth: 1, borderColor: COLORS.borderDark },
  secondaryBtnText: { color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  rejectBtn: { backgroundColor: COLORS.dangerBg, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(248,113,113,0.4)' },
  rejectBtnText: { color: COLORS.danger, fontSize: 12, fontWeight: '800' },
  deliverBtn: { backgroundColor: COLORS.success, borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginTop: 4 },
  deliverBtnText: { color: COLORS.obsidian, fontSize: 13, fontWeight: '900' },
  walletCard: { backgroundColor: COLORS.obsidian, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: COLORS.gold, gap: 10 },
  walletBal: { color: COLORS.goldBright, fontSize: 26, fontWeight: '900' },
  metricsRow: { flexDirection: 'row', gap: 8 },
  metricBox: { flex: 1, backgroundColor: COLORS.panel, borderRadius: 12, padding: 10, alignItems: 'center' },
  metricVal: { color: COLORS.ink, fontSize: 13, fontWeight: '800', marginTop: 2 },
  txRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderTopWidth: 1, borderTopColor: COLORS.borderDark },
  input: { backgroundColor: COLORS.obsidian, borderWidth: 1, borderColor: COLORS.borderDark, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, color: COLORS.ink, fontSize: 13 },
  logoutBtn: { backgroundColor: COLORS.dangerBg, borderRadius: 12, paddingVertical: 13, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(248,113,113,0.4)' },
  logoutBtnText: { color: COLORS.danger, fontSize: 13, fontWeight: '800' },
  tabBar: { flexDirection: 'row', backgroundColor: COLORS.obsidian, borderTopWidth: 1, borderTopColor: COLORS.borderDark, paddingVertical: 6, paddingHorizontal: 6, gap: 4 },
  tabBtn: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center' },
  tabBtnActive: { backgroundColor: COLORS.gold },
  tabBtnText: { color: COLORS.muted, fontSize: 11, fontWeight: '700' },
  tabBtnTextActive: { color: COLORS.obsidian, fontWeight: '800' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: COLORS.panel, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, gap: 12, borderTopWidth: 1, borderTopColor: COLORS.borderDark },
  chatBubble: { backgroundColor: COLORS.obsidian, borderRadius: 10, padding: 10, marginBottom: 6, borderWidth: 1, borderColor: COLORS.borderDark },
  codBanner: { backgroundColor: 'rgba(212,175,55,0.14)', borderRadius: 10, padding: 10, borderWidth: 1, borderColor: COLORS.gold },
  codBannerText: { color: COLORS.goldBright, fontSize: 13, fontWeight: '800', textAlign: 'center' },
});
