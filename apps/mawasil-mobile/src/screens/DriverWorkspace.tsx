import React, { useEffect, useState } from 'react';
import {
  Image,
  ImageBackground,
  KeyboardAvoidingView,
  Linking,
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
import * as ImagePicker from 'expo-image-picker';
import {
  AlertTriangle,
  Bell,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  Compass,
  FileCheck,
  Fingerprint,
  Home,
  LogOut,
  MapPin,
  MessageCircle,
  Navigation,
  Radio,
  Send,
  ShieldCheck,
  Star,
  Truck,
  UploadCloud,
  User,
  Wallet,
  X,
} from 'lucide-react-native';
import {
  flushOfflineGpsQueue,
  mobileApi,
  pushOfflineGpsPoint,
} from '../api/client';
import type { BiometricCapabilities, StoredBiometricConfig } from '../services/biometrics';
import { startDriverBackgroundGps, stopDriverBackgroundGps } from '../services/backgroundLocation';
import { getImageSource, getOrderStatusLabel, PALETTE, UI_IMAGES } from '../theme';
import {
  AuthUser,
  DriverDocument,
  DriverEarnings,
  DriverOffer,
  DriverOrder,
  DriverProfile,
  DriverTabKey,
  formatMoneyApp,
  Lang,
  OrderMessage,
  SessionRecord,
  WalletTx,
} from '../types';

interface DriverWorkspaceProps {
  lang: Lang;
  user: AuthUser;
  driver: DriverProfile;
  activeTab: DriverTabKey;
  setActiveTab: (t: DriverTabKey) => void;
  activeOrders: DriverOrder[];
  historyOrders: DriverOrder[];
  offers: DriverOffer[];
  earnings: DriverEarnings | null;
  walletBalance: number;
  walletTxs: WalletTx[];
  reviewsList: Array<{ id: number; courierRating: number; comment: string }>;
  docs: DriverDocument[];
  sessionsList: SessionRecord[];
  notifications: Array<{ id: number; titleAr: string; titleEn: string; bodyAr?: string; bodyEn?: string; isRead?: boolean }>;
  offlineQueueCount: number;
  setOfflineQueueCount: (n: number) => void;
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

export function DriverWorkspace({
  lang,
  user,
  driver,
  activeTab: tab,
  setActiveTab: setTab,
  activeOrders,
  historyOrders,
  offers,
  earnings,
  walletBalance,
  walletTxs,
  reviewsList,
  docs,
  sessionsList,
  notifications,
  offlineQueueCount,
  setOfflineQueueCount,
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
}: DriverWorkspaceProps) {
  const isAr = lang === 'ar';
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const textAlign = isAr ? 'right' : 'left';
  const rowDir = isAr ? 'row-reverse' : 'row';

  const [nowMs, setNowMs] = useState(Date.now());
  const [bgGpsActive, setBgGpsActive] = useState(false);
  const [gpsPermission, setGpsPermission] = useState<'granted' | 'denied' | 'unknown'>('unknown');
  const [tasksSubTab, setTasksSubTab] = useState<'OFFERS' | 'ACTIVE' | 'COMPLETED'>('OFFERS');
  const [docType, setDocType] = useState('NATIONAL_ID');
  const [supportIssueType, setSupportIssueType] = useState('');
  const [supportForm, setSupportForm] = useState({ subject: '', message: '' });

  // Reject Offer Reason Modal
  const [rejectOfferTarget, setRejectOfferTarget] = useState<DriverOffer | null>(null);
  const [rejectReasonPreset, setRejectReasonPreset] = useState('');
  const [rejectReasonCustom, setRejectReasonCustom] = useState('');

  // Handover Modal
  const [handoverOrder, setHandoverOrder] = useState<DriverOrder | null>(null);
  const [deliveryOtp, setDeliveryOtp] = useState('');
  const [proofPhotoUrl, setProofPhotoUrl] = useState('');
  const [proofNote, setProofNote] = useState('');

  // Order Chat Modal
  const [chatOrder, setChatOrder] = useState<DriverOrder | null>(null);
  const [chatMessages, setChatMessages] = useState<OrderMessage[]>([]);
  const [chatInput, setChatInput] = useState('');

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web') {
      Location.getForegroundPermissionsAsync()
        .then((res) => setGpsPermission(res.status === 'granted' ? 'granted' : 'denied'))
        .catch(() => setGpsPermission('unknown'));
    } else if (typeof navigator !== 'undefined' && navigator.geolocation) {
      setGpsPermission('granted');
    }
  }, []);

  useEffect(() => {
    if (offers.length === 0 && activeOrders.length > 0 && tasksSubTab === 'OFFERS') {
      setTasksSubTab('ACTIVE');
    }
  }, [offers.length, activeOrders.length, tasksSubTab]);

  const sendRealLocationOnce = async () => {
    let lat = driver.currentLat ?? 15.3694;
    let lng = driver.currentLng ?? 44.191;
    let heading = 0;
    let speedKmh = 0;
    let recordedAt = new Date().toISOString();

    if (Platform.OS !== 'web') {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        onMessage(t('صلاحية الموقع مطلوبة لإرسال موقعك الفعلي', 'Location permission required'));
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      lat = pos.coords.latitude;
      lng = pos.coords.longitude;
      heading = pos.coords.heading ?? 0;
      speedKmh = pos.coords.speed ? Math.max(0, pos.coords.speed * 3.6) : 0;
      recordedAt = new Date(pos.timestamp || Date.now()).toISOString();
    } else if (typeof navigator !== 'undefined' && navigator.geolocation) {
      await new Promise<void>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            lat = pos.coords.latitude;
            lng = pos.coords.longitude;
            recordedAt = new Date(pos.timestamp || Date.now()).toISOString();
            resolve();
          },
          () => resolve(),
          { timeout: 3000 },
        );
      });
    }

    const point = { lat, lng, heading, speedKmh, orderId: activeOrders[0]?.id, recordedAt };
    try {
      await flushOfflineGpsQueue();
      await mobileApi('/api/driver/location', { method: 'POST', body: point });
      await onReload();
      onMessage(t('تم تحديث موقعك الحالي بنجاح', 'Location updated successfully'));
    } catch {
      const count = await pushOfflineGpsPoint(point);
      setOfflineQueueCount(count);
      onMessage(
        t(
          `انقطع الاتصال: تم حفظ النقطة محلياً (${count} نقطة بانتظار المزامنة)`,
          `Offline: queued GPS point (${count} pending)`,
        ),
      );
    }
  };

  const syncOfflineQueueNow = async () => {
    const res = await flushOfflineGpsQueue();
    setOfflineQueueCount(res.remaining);
    if (res.flushed > 0) {
      await onReload();
      onMessage(t(`تمت مزامنة ${res.flushed} نقطة GPS بنجاح`, `Synced ${res.flushed} queued GPS points`));
    } else if (res.remaining > 0) {
      onMessage(t('تعذرت المزامنة حالياً، يرجى المحاولة بعد قليل', 'Sync failed; server unreachable'));
    }
  };

  const toggleOnline = async (nextVal: boolean) => {
    try {
      await mobileApi('/api/driver/availability', { method: 'POST', body: { isOnline: nextVal } });
      if (nextVal) {
        await sendRealLocationOnce().catch(() => {});
      } else if (bgGpsActive) {
        await stopDriverBackgroundGps();
        setBgGpsActive(false);
      }
      await onReload();
    } catch (err) {
      onMessage((err as Error).message);
    }
  };

  const pickAndUploadImage = async (entityType: string): Promise<string | null> => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      onMessage(t('صلاحية الوصول للصور مطلوبة', 'Media library permission required'));
      return null;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
      base64: true,
    });
    if (result.canceled || !result.assets?.[0]?.base64) return null;
    const asset = result.assets[0];
    const uploaded = await mobileApi<{ fileUrl: string }>('/api/uploads', {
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
      await mobileApi('/api/driver/documents', {
        method: 'POST',
        body: { docType, fileUrl },
      });
      await onReload();
      onMessage(t('تم رفع المستند بنجاح للمراجعة', 'KYC document uploaded for review'));
    } catch (err) {
      onMessage((err as Error).message);
    }
  };

  const openOrderChat = async (order: DriverOrder) => {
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

  const submitDeliveredHandover = async () => {
    if (!handoverOrder) return;
    try {
      await mobileApi(`/api/driver/orders/${handoverOrder.id}/status`, {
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
      await onReload();
      onMessage(t('تم تأكيد تسليم الطلب وإضافة الأرباح لمحفظتك', 'Delivery confirmed & earnings credited'));
    } catch (err) {
      onMessage((err as Error).message);
    }
  };

  const openNavigation = (lat: number, lng: number) => {
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`);
  };

  const tabs: Array<{ key: DriverTabKey; ar: string; en: string; Icon: typeof Home }> = [
    { key: 'home', ar: 'الرئيسية', en: 'Cockpit', Icon: Home },
    { key: 'tasks', ar: 'المهام', en: 'Tasks', Icon: ClipboardList },
    { key: 'map', ar: 'الرادار', en: 'Radar', Icon: MapPin },
    { key: 'earnings', ar: 'الأرباح', en: 'Earnings', Icon: Wallet },
    { key: 'account', ar: 'حسابي', en: 'Account', Icon: User },
  ];

  const primaryActiveOrder = activeOrders[0] ?? null;

  return (
    <View style={styles.root}>
      {offlineQueueCount > 0 && (
        <Pressable onPress={syncOfflineQueueNow} style={styles.offlineBanner}>
          <Text style={styles.offlineText}>
            {t(
              `يوجد ${offlineQueueCount} نقطة GPS غير متزامنة — اضغط للمزامنة الآن`,
              `${offlineQueueCount} queued GPS points — Tap to sync now`,
            )}
          </Text>
        </Pressable>
      )}

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {tab === 'home' && (
          <View style={styles.section}>
            {/* Editorial Courier Shift Hero Card */}
            <ImageBackground
              source={UI_IMAGES.courierCockpit}
              resizeMode="cover"
              style={styles.shiftHero}
              imageStyle={{ borderRadius: 20 }}
            >
              <View style={styles.shiftHeroScrim}>
                <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                  <View style={[styles.shiftBadge, driver.isOnline ? styles.shiftBadgeOnline : styles.shiftBadgeOffline, { flexDirection: rowDir }]}>
                    <View style={[styles.liveDot, { backgroundColor: driver.isOnline ? '#34D399' : '#9CA3AF' }]} />
                    <Text style={styles.shiftBadgeText}>
                      {driver.isOnline ? t('متصل · جاهز لاستقبال الطلبات', 'ONLINE · DISPATCH READY') : t('غير متصل', 'OFFLINE')}
                    </Text>
                  </View>

                  <Switch
                    value={driver.isOnline}
                    onValueChange={toggleOnline}
                    trackColor={{ false: '#374151', true: PALETTE.goldBtn }}
                    thumbColor={driver.isOnline ? '#FAF9F7' : '#D1D5DB'}
                  />
                </View>

                <View style={{ gap: 4 }}>
                  <Text style={[styles.shiftDriverName, { textAlign }]}>{user.fullName}</Text>
                  <View style={[styles.shiftMetaRow, { flexDirection: rowDir }]}>
                    <Truck color={PALETTE.gold} size={14} />
                    <Text style={styles.shiftDriverMeta}>
                      {driver.vehicleType} ({driver.plateNumber}) · ★ {Number(driver.ratingAvg || 5).toFixed(1)} · {driver.verificationStatus}
                    </Text>
                  </View>
                </View>
              </View>
            </ImageBackground>

            {/* 2x2 Tactical KPI Grid */}
            <View style={styles.kpiGrid}>
              <Pressable onPress={() => setTab('tasks')} style={[styles.kpiCard, offers.length > 0 && styles.kpiCardAlert]}>
                <Text style={[styles.kpiLabel, { textAlign }]}>{t('العروض الجديدة', 'Pending Offers')}</Text>
                <Text style={[styles.kpiValue, offers.length > 0 && { color: PALETTE.gold }]}>{offers.length}</Text>
              </Pressable>
              <Pressable onPress={() => setTab('tasks')} style={styles.kpiCard}>
                <Text style={[styles.kpiLabel, { textAlign }]}>{t('المهام الجارية', 'Active Tasks')}</Text>
                <Text style={styles.kpiValue}>{activeOrders.length}</Text>
              </Pressable>
              <View style={styles.kpiCard}>
                <Text style={[styles.kpiLabel, { textAlign }]}>{t('إجمالي التوصيلات', 'Deliveries')}</Text>
                <Text style={styles.kpiValue}>{driver.totalDeliveries}</Text>
              </View>
              <Pressable onPress={() => setTab('earnings')} style={styles.kpiCard}>
                <Text style={[styles.kpiLabel, { textAlign }]}>{t('رصيد المحفظة', 'Wallet Balance')}</Text>
                <Text style={[styles.kpiValue, { color: PALETTE.gold }]}>{formatMoneyApp(walletBalance, lang, 'YER')}</Text>
              </Pressable>
            </View>

            {/* Quick Dispatch Action Shortcut */}
            {offers.length > 0 || activeOrders.length > 0 ? (
              <Pressable onPress={() => setTab('tasks')} style={[styles.dispatchAlertCard, { flexDirection: rowDir }]}>
                <View style={styles.dispatchIconBox}>
                  <ClipboardList color={PALETTE.obsidian} size={20} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { textAlign }]}>
                    {offers.length > 0
                      ? t(`لديك ${offers.length} عرض توصيل متاح الآن`, `${offers.length} Dispatch Offer Available`)
                      : t(`لديك ${activeOrders.length} مهمة توصيل قيد التنفيذ`, `${activeOrders.length} Active Delivery in Progress`)}
                  </Text>
                  <Text style={[styles.muted, { textAlign }]}>
                    {t('اضغط هنا لعرض المسار وإدارة المهمة', 'Tap to review route stops & manage handover')}
                  </Text>
                </View>
              </Pressable>
            ) : (
              <View style={styles.card}>
                <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                  <Text style={styles.cardTitle}>{t('جاهزية الرادار والاتصال', 'GPS Radar Readiness')}</Text>
                  <Radio color={driver.isOnline ? '#34D399' : '#9CA3AF'} size={18} />
                </View>
                <Text style={[styles.muted, { textAlign }]}>
                  {driver.currentLat !== null && driver.currentLng !== null
                    ? `${t('آخر نقطة مسجلة', 'Last Ping')}: ${driver.currentLat.toFixed(5)}, ${driver.currentLng.toFixed(5)}`
                    : t('قم بتشغيل الاتصال وإرسال إحداثياتك لاستقبال أقرب الطلبات.', 'Go online and send a GPS ping to receive nearby dispatch offers.')}
                </Text>
                <Pressable onPress={sendRealLocationOnce} style={[styles.goldBtn, { flexDirection: rowDir }]}>
                  <Navigation color={PALETTE.obsidian} size={16} />
                  <Text style={styles.goldBtnText}>{t('تحديث موقعي الفعلي الآن', 'Broadcast Live GPS')}</Text>
                </Pressable>
              </View>
            )}
          </View>
        )}

        {tab === 'tasks' && (
          <View style={styles.section}>
            <Text style={[styles.title, { textAlign }]}>{t('إدارة مهام التوصيل', 'Dispatch Tasks & Offers')}</Text>

            <View style={[styles.subTabsRow, { flexDirection: rowDir }]}>
              {[
                { id: 'OFFERS' as const, label: `${t('عروض جديدة', 'Offers')} (${offers.length})` },
                { id: 'ACTIVE' as const, label: `${t('نشطة', 'Active')} (${activeOrders.length})` },
                { id: 'COMPLETED' as const, label: `${t('السجل', 'History')} (${historyOrders.length})` },
              ].map((st) => {
                const active = tasksSubTab === st.id;
                return (
                  <Pressable
                    key={st.id}
                    onPress={() => setTasksSubTab(st.id)}
                    style={[styles.subTabBtn, active && styles.subTabBtnActive]}
                  >
                    <Text style={[styles.subTabText, active && styles.subTabTextActive]}>{st.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {tasksSubTab === 'OFFERS' && (
              <>
                {offers.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Compass color={PALETTE.gold} size={28} />
                    <Text style={styles.cardTitle}>{t('لا توجد عروض جديدة حالياً', 'No Pending Dispatch Offers')}</Text>
                    <Text style={[styles.muted, { textAlign: 'center' }]}>
                      {t('حافظ على تفعيل الاتصال وإرسال موقعك الفعلي لاستقبال أقرب الطلبات.', 'Stay online with active GPS to receive nearby offers.')}
                    </Text>
                  </View>
                ) : (
                  offers.map((of) => {
                    const remainSec = Math.max(0, Math.floor((new Date(of.expiresAt).getTime() - nowMs) / 1000));
                    const mins = Math.floor(remainSec / 60);
                    const secs = String(remainSec % 60).padStart(2, '0');
                    const pct = Math.max(4, Math.min(100, Math.round((remainSec / 180) * 100)));

                    return (
                      <View key={of.id} style={styles.offerCard}>
                        <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                          <View style={[styles.offerHeaderLeft, { flexDirection: rowDir }]}>
                            <Clock color={PALETTE.gold} size={15} />
                            <Text style={styles.goldText}>{t('عرض مهمة عاجل', 'New Dispatch Offer')}</Text>
                          </View>
                          <Text style={styles.timerDigits}>
                            {mins}:{secs}
                          </Text>
                        </View>

                        <View style={styles.timerTrack}>
                          <View style={[styles.timerFill, { width: `${pct}%` }]} />
                        </View>

                        <Text style={[styles.cardTitle, { textAlign }]}>
                          #{of.order?.orderNumber} · {of.store ? (isAr ? of.store.nameAr : of.store.nameEn) : ''}
                        </Text>

                        {/* Route Stops Connector */}
                        <View style={styles.routeTimeline}>
                          <View style={[styles.routeStopRow, { flexDirection: rowDir }]}>
                            <View style={[styles.stopDot, { backgroundColor: '#34D399' }]} />
                            <View style={{ flex: 1 }}>
                              <Text style={[styles.stopLabel, { textAlign }]}>{t('الاستلام من المتجر', 'Pickup Store')}</Text>
                              <Text style={[styles.stopAddr, { textAlign }]}>{of.store?.addressText || '—'}</Text>
                            </View>
                          </View>
                          <View style={styles.routeConnectorLine} />
                          <View style={[styles.routeStopRow, { flexDirection: rowDir }]}>
                            <View style={[styles.stopDot, { backgroundColor: PALETTE.gold }]} />
                            <View style={{ flex: 1 }}>
                              <Text style={[styles.stopLabel, { textAlign }]}>{t('التسليم للعميل', 'Dropoff Address')}</Text>
                              <Text style={[styles.stopAddr, { textAlign }]}>{of.order?.deliveryAddressText || '—'}</Text>
                            </View>
                          </View>
                        </View>

                        <View style={[styles.offerPayoutStrip, { flexDirection: rowDir }]}>
                          <Text style={styles.muted}>
                            {t('المسافة', 'Distance')}: <Text style={{ color: '#FAF9F7', fontWeight: '700' }}>{of.distanceKm.toFixed(2)} km</Text>
                          </Text>
                          <Text style={styles.earningBig}>
                            +{formatMoneyApp(of.order?.driverEarning || 0, lang, of.order?.currencyCode || 'YER')}
                          </Text>
                        </View>

                        <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                          <Pressable
                            onPress={async () => {
                              try {
                                await mobileApi(`/api/driver/offers/${of.id}/accept`, { method: 'POST' });
                                setTasksSubTab('ACTIVE');
                                await onReload();
                                onMessage(t('تم قبول المهمة — توجه لاستلام الطلب من المتجر', 'Task accepted — proceed to pickup'));
                              } catch (err) {
                                onMessage((err as Error).message);
                              }
                            }}
                            style={[styles.goldBtn, { flex: 2 }]}
                          >
                            <Text style={styles.goldBtnText}>{t('قبول المهمة والانطلاق', 'Accept Task')}</Text>
                          </Pressable>
                          <Pressable
                            onPress={() => {
                              setRejectOfferTarget(of);
                              setRejectReasonPreset('');
                              setRejectReasonCustom('');
                            }}
                            style={[styles.rejectBtn, { flex: 1 }]}
                          >
                            <Text style={styles.rejectBtnText}>{t('رفض', 'Reject')}</Text>
                          </Pressable>
                        </View>
                      </View>
                    );
                  })
                )}
              </>
            )}

            {tasksSubTab === 'ACTIVE' && (
              <>
                {activeOrders.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Compass color={PALETTE.gold} size={28} />
                    <Text style={styles.cardTitle}>{t('لا توجد مهام نشطة حالياً', 'No Active Tasks')}</Text>
                    <Text style={[styles.muted, { textAlign: 'center' }]}>
                      {t('انتقل إلى تبويب العروض لقبول المهام الواردة.', 'Switch to Offers tab to accept incoming dispatches.')}
                    </Text>
                  </View>
                ) : (
                  activeOrders.map((ord) => (
                    <View key={ord.id} style={styles.card}>
                      <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                        <Text style={styles.cardTitle}>#{ord.orderNumber}</Text>
                        <View style={styles.statusTagBox}>
                          <Text style={styles.statusTagText}>{getOrderStatusLabel(ord.status, lang)}</Text>
                        </View>
                      </View>

                      <View style={styles.routeTimeline}>
                        <View style={[styles.routeStopRow, { flexDirection: rowDir }]}>
                          <View style={[styles.stopDot, { backgroundColor: '#34D399' }]} />
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.stopLabel, { textAlign }]}>
                              {ord.store ? (isAr ? ord.store.nameAr : ord.store.nameEn) : t('المتجر', 'Store')}
                            </Text>
                            <Text style={[styles.stopAddr, { textAlign }]}>{ord.store?.addressText}</Text>
                          </View>
                        </View>
                        <View style={styles.routeConnectorLine} />
                        <View style={[styles.routeStopRow, { flexDirection: rowDir }]}>
                          <View style={[styles.stopDot, { backgroundColor: PALETTE.gold }]} />
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.stopLabel, { textAlign }]}>{t('موقع العميل', 'Customer Dropoff')}</Text>
                            <Text style={[styles.stopAddr, { textAlign }]}>{ord.deliveryAddressText}</Text>
                          </View>
                        </View>
                      </View>

                      <View style={[styles.collectBox, { flexDirection: rowDir }]}>
                        <Text style={styles.muted}>{t('التحصيل من العميل', 'Collect from Customer')}</Text>
                        <Text style={styles.collectAmount}>
                          {formatMoneyApp(ord.totalAmount, lang, ord.currencyCode || 'YER')} · {ord.paymentMethod}
                        </Text>
                      </View>

                      <View style={[styles.actionsWrap, { flexDirection: rowDir }]}>
                        {ord.store && (
                          <Pressable onPress={() => openNavigation(ord.store!.lat, ord.store!.lng)} style={[styles.outlineBtn, { flexDirection: rowDir, gap: 5 }]}>
                            <Navigation color="#FAF9F7" size={14} />
                            <Text style={styles.outlineBtnText}>{t('ملاحة للمتجر', 'Nav Store')}</Text>
                          </Pressable>
                        )}
                        <Pressable onPress={() => openNavigation(ord.deliveryLat, ord.deliveryLng)} style={[styles.outlineBtn, { flexDirection: rowDir, gap: 5 }]}>
                          <MapPin color={PALETTE.gold} size={14} />
                          <Text style={styles.outlineBtnText}>{t('ملاحة للعميل', 'Nav Customer')}</Text>
                        </Pressable>
                        <Pressable onPress={() => openOrderChat(ord)} style={[styles.outlineBtn, { flexDirection: rowDir, gap: 5 }]}>
                          <MessageCircle color="#FAF9F7" size={14} />
                          <Text style={styles.outlineBtnText}>{t('محادثة', 'Chat')}</Text>
                        </Pressable>
                      </View>

                      {ord.status === 'COURIER_ASSIGNED' && (
                        <View style={{ gap: 8 }}>
                          <Pressable
                            onPress={async () => {
                              try {
                                await mobileApi(`/api/driver/orders/${ord.id}/milestone`, {
                                  method: 'POST',
                                  body: { milestone: 'ARRIVED_AT_STORE' },
                                });
                                onMessage(t('تم تسجيل وصولك للمتجر وإشعار العميل', 'Store arrival logged & customer notified'));
                              } catch (err) {
                                onMessage((err as Error).message);
                              }
                            }}
                            style={styles.outlineBtn}
                          >
                            <Text style={styles.outlineBtnText}>{t('تأكيد الوصول للمتجر', 'Arrived at Store')}</Text>
                          </Pressable>
                          <Pressable
                            onPress={async () => {
                              try {
                                await mobileApi(`/api/driver/orders/${ord.id}/status`, { method: 'POST', body: { status: 'PICKED_UP' } });
                                await onReload();
                              } catch (err) {
                                onMessage((err as Error).message);
                              }
                            }}
                            style={styles.goldBtn}
                          >
                            <Text style={styles.goldBtnText}>{t('تم استلام الطلب من المتجر', 'Confirm Pickup from Store')}</Text>
                          </Pressable>
                        </View>
                      )}
                      {ord.status === 'PICKED_UP' && (
                        <Pressable
                          onPress={async () => {
                            try {
                              await mobileApi(`/api/driver/orders/${ord.id}/status`, { method: 'POST', body: { status: 'ON_THE_WAY' } });
                              await onReload();
                            } catch (err) {
                              onMessage((err as Error).message);
                            }
                          }}
                          style={styles.goldBtn}
                        >
                          <Text style={styles.goldBtnText}>{t('بدء التوصيل (في الطريق للعميل)', 'Start Trip (On The Way)')}</Text>
                        </Pressable>
                      )}
                      {ord.status === 'ON_THE_WAY' && (
                        <View style={{ gap: 8 }}>
                          <Pressable
                            onPress={async () => {
                              try {
                                await mobileApi(`/api/driver/orders/${ord.id}/milestone`, {
                                  method: 'POST',
                                  body: { milestone: 'ARRIVED_AT_CUSTOMER' },
                                });
                                onMessage(t('تم تسجيل الوصول للعميل وإرسال تنبيه الاستلام', 'Customer arrival milestone sent'));
                              } catch (err) {
                                onMessage((err as Error).message);
                              }
                            }}
                            style={styles.outlineBtn}
                          >
                            <Text style={styles.outlineBtnText}>{t('تأكيد الوصول لموقع العميل', 'Arrived at Customer')}</Text>
                          </Pressable>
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
                        </View>
                      )}
                    </View>
                  ))
                )}
              </>
            )}

            {tasksSubTab === 'COMPLETED' && (
              <>
                {historyOrders.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Compass color={PALETTE.gold} size={28} />
                    <Text style={styles.cardTitle}>{t('لا توجد مهام مكتملة بعد', 'No Completed Tasks Yet')}</Text>
                  </View>
                ) : (
                  historyOrders.map((h) => (
                    <View key={h.id} style={styles.card}>
                      <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                        <Text style={styles.cardTitle}>#{h.orderNumber}</Text>
                        <Text style={styles.earningBig}>+{formatMoneyApp(h.driverEarning, lang, h.currencyCode || 'YER')}</Text>
                      </View>
                      <Text style={[styles.muted, { textAlign }]}>
                        {h.store ? `${isAr ? h.store.nameAr : h.store.nameEn} · ` : ''}{h.deliveryAddressText}
                      </Text>
                    </View>
                  ))
                )}
              </>
            )}
          </View>
        )}

        {tab === 'map' && (
          <View style={styles.section}>
            <Text style={[styles.title, { textAlign }]}>{t('رادار الموقع والملاحة الميدانية', 'GPS Radar & Live Navigation')}</Text>

            <View style={[styles.radarBadgesRow, { flexDirection: rowDir }]}>
              <View style={styles.radarStatusPill}>
                <Text style={styles.radarStatusText}>
                  GPS: {gpsPermission === 'granted' ? t('مصرح به', 'Granted') : gpsPermission === 'denied' ? t('مرفوض', 'Denied') : t('فحص...', 'Check')}
                </Text>
              </View>
              <View style={styles.radarStatusPill}>
                <Text style={styles.radarStatusText}>
                  {driver.isOnline ? t('الحالة: متصل', 'Status: Online') : t('الحالة: غير متصل', 'Status: Offline')}
                </Text>
              </View>
            </View>

            <View style={styles.trafficNoticeBox}>
              <AlertTriangle color={PALETTE.gold} size={16} />
              <Text style={[styles.muted, { flex: 1, textAlign }]}>
                {t(
                  'ملاحظة حركة المرور: لا تتوفر تغذية ازدحام مروري حية في هذا النطاق؛ يتم عرض الإحداثيات الفعلية ومسار النقاط فقط دون تقدير زمني مختلق.',
                  'Traffic Notice: Live traffic congestion telemetry is not connected in this region; real GPS coordinates and stops are shown without fabricated ETA.',
                )}
              </Text>
            </View>

            <View style={styles.telemetryHero}>
              <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                <Text style={styles.cardTitle}>{t('إحداثيات المندوب الحية', 'Active Courier Telemetry')}</Text>
                <Radio color={driver.isOnline ? '#34D399' : PALETTE.gold} size={18} />
              </View>
              <Text style={styles.coordsBig}>
                {driver.currentLat !== null && driver.currentLng !== null
                  ? `${driver.currentLat.toFixed(6)}, ${driver.currentLng.toFixed(6)}`
                  : t('لم يتم إرسال إحداثيات بعد', 'No GPS Ping Recorded Yet')}
              </Text>
              <Text style={[styles.muted, { textAlign }]}>
                {driver.lastLocationAt
                  ? `${t('آخر تحديث', 'Updated')}: ${new Date(driver.lastLocationAt).toLocaleTimeString()}`
                  : t('اضغط إرسال الموقع لتحديث موقعك على خريطة الإدارة والعملاء', 'Send a ping to update live admin & customer tracking')}
              </Text>

              <Pressable onPress={sendRealLocationOnce} style={[styles.goldBtn, { flexDirection: rowDir }]}>
                <Navigation color={PALETTE.obsidian} size={16} />
                <Text style={styles.goldBtnText}>{t('إرسال موقعي الفعلي الآن', 'Send Live GPS Ping Now')}</Text>
              </Pressable>

              <Pressable
                onPress={async () => {
                  if (bgGpsActive) {
                    await stopDriverBackgroundGps();
                    setBgGpsActive(false);
                  } else {
                    const res = await startDriverBackgroundGps();
                    if (res.ok) setBgGpsActive(true);
                    else onMessage(res.reason || 'GPS error');
                  }
                }}
                style={[styles.outlineBtn, bgGpsActive && { borderColor: PALETTE.emerald }]}
              >
                <Text style={[styles.outlineBtnText, bgGpsActive && { color: '#34D399' }]}>
                  {bgGpsActive ? t('إيقاف التتبع في الخلفية', 'Stop Background GPS') : t('تفعيل التتبع الفعلي بالخلفية', 'Start Background GPS')}
                </Text>
              </Pressable>

              <Pressable onPress={syncOfflineQueueNow} style={styles.outlineBtn}>
                <Text style={styles.outlineBtnText}>
                  {t(`مزامنة الطابور غير المتصل (${offlineQueueCount})`, `Sync Offline GPS Queue (${offlineQueueCount})`)}
                </Text>
              </Pressable>
            </View>

            {primaryActiveOrder && (
              <View style={styles.card}>
                <Text style={[styles.cardTitle, { textAlign }]}>
                  {t('ملاحة المهمة النشطة', 'Active Route Navigation')} #{primaryActiveOrder.orderNumber}
                </Text>
                {primaryActiveOrder.store && (
                  <Text style={[styles.muted, { textAlign }]}>
                    {t('نقطة الاستلام:', 'Pickup:')} {primaryActiveOrder.store.lat.toFixed(5)}, {primaryActiveOrder.store.lng.toFixed(5)}
                  </Text>
                )}
                <Text style={[styles.muted, { textAlign }]}>
                  {t('نقطة التسليم:', 'Dropoff:')} {primaryActiveOrder.deliveryLat.toFixed(5)}, {primaryActiveOrder.deliveryLng.toFixed(5)}
                </Text>
                <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                  {primaryActiveOrder.store && (
                    <Pressable
                      onPress={() => openNavigation(primaryActiveOrder.store!.lat, primaryActiveOrder.store!.lng)}
                      style={[styles.outlineBtn, { flex: 1 }]}
                    >
                      <Text style={styles.outlineBtnText}>{t('خريطة المتجر', 'Open Store Map')}</Text>
                    </Pressable>
                  )}
                  <Pressable
                    onPress={() => openNavigation(primaryActiveOrder.deliveryLat, primaryActiveOrder.deliveryLng)}
                    style={[styles.goldBtn, { flex: 1 }]}
                  >
                    <Text style={styles.goldBtnText}>{t('خريطة العميل', 'Open Customer Map')}</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>
        )}

        {tab === 'earnings' && (
          <View style={styles.section}>
            <Text style={[styles.title, { textAlign }]}>{t('الأرباح والمحفظة وسجل التوصيلات', 'Earnings, Wallet & Reviews')}</Text>

            <View style={styles.earningsHero}>
              <Text style={[styles.muted, { textAlign }]}>{t('الرصيد المتاح في المحفظة', 'Available Wallet Balance')}</Text>
              <Text style={[styles.walletBig, { textAlign }]}>{formatMoneyApp(walletBalance, lang, 'YER')}</Text>

              {earnings && (
                <View style={{ gap: 8, marginTop: 4 }}>
                  <View style={[styles.earnStatsGrid, { flexDirection: rowDir }]}>
                    <View style={styles.earnStatBox}>
                      <Text style={styles.earnStatLabel}>{t('أرباح اليوم', 'Today')}</Text>
                      <Text style={styles.earnStatVal}>{formatMoneyApp(earnings.todayEarnings, lang, 'YER')}</Text>
                    </View>
                    <View style={styles.earnStatBox}>
                      <Text style={styles.earnStatLabel}>{t('أرباح الأسبوع', 'This Week')}</Text>
                      <Text style={styles.earnStatVal}>{formatMoneyApp(earnings.weekEarnings, lang, 'YER')}</Text>
                    </View>
                    <View style={styles.earnStatBox}>
                      <Text style={styles.earnStatLabel}>{t('أرباح الشهر', 'This Month')}</Text>
                      <Text style={styles.earnStatVal}>{formatMoneyApp(earnings.monthEarnings, lang, 'YER')}</Text>
                    </View>
                  </View>

                  <View style={[styles.earnStatsGrid, { flexDirection: rowDir }]}>
                    <View style={styles.earnStatBox}>
                      <Text style={styles.earnStatLabel}>{t('إجمالي الأرباح', 'Total Earned')}</Text>
                      <Text style={styles.earnStatVal}>{formatMoneyApp(earnings.totalEarnings, lang, 'YER')}</Text>
                    </View>
                    <View style={styles.earnStatBox}>
                      <Text style={styles.earnStatLabel}>{t('نقداً (COD)', 'COD Held')}</Text>
                      <Text style={styles.earnStatVal}>{formatMoneyApp(earnings.codCollected, lang, 'YER')}</Text>
                    </View>
                  </View>

                  <View style={[styles.earnStatsGrid, { flexDirection: rowDir }]}>
                    <View style={styles.earnStatBox}>
                      <Text style={styles.earnStatLabel}>{t('الرحلات المكتملة', 'Completed')}</Text>
                      <Text style={styles.earnStatVal}>{earnings.totalDeliveries}</Text>
                    </View>
                    <View style={styles.earnStatBox}>
                      <Text style={styles.earnStatLabel}>{t('الملغاة', 'Cancelled')}</Text>
                      <Text style={styles.earnStatVal}>{earnings.cancelledCount}</Text>
                    </View>
                    <View style={styles.earnStatBox}>
                      <Text style={styles.earnStatLabel}>{t('متوسط التوصيل', 'Avg Time')}</Text>
                      <Text style={styles.earnStatVal}>
                        {earnings.avgDeliveryMinutes > 0 ? `${earnings.avgDeliveryMinutes} ${t('د', 'm')}` : '—'}
                      </Text>
                    </View>
                  </View>
                </View>
              )}
            </View>

            {walletTxs.slice(0, 6).map((tx) => (
              <View key={tx.id} style={[styles.txCardRow, { flexDirection: rowDir }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { textAlign }]}>{tx.type}</Text>
                  <Text style={[styles.muted, { textAlign }]}>{tx.note}</Text>
                </View>
                <Text style={styles.goldText}>{formatMoneyApp(tx.amount, lang, 'YER')}</Text>
              </View>
            ))}

            {historyOrders.map((h) => (
              <View key={h.id} style={styles.card}>
                <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                  <Text style={styles.cardTitle}>#{h.orderNumber}</Text>
                  <Text style={styles.earningBig}>+{formatMoneyApp(h.driverEarning, lang, h.currencyCode || 'YER')}</Text>
                </View>
                <Text style={[styles.muted, { textAlign }]}>{h.deliveryAddressText}</Text>
              </View>
            ))}

            {reviewsList.length > 0 && (
              <View style={styles.card}>
                <Text style={[styles.cardTitle, { textAlign }]}>{t('تقييمات العملاء لك', 'Customer Ratings')}</Text>
                {reviewsList.map((rv) => (
                  <View key={rv.id} style={styles.reviewRow}>
                    <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Star color={PALETTE.gold} fill={PALETTE.gold} size={14} />
                        <Text style={styles.goldText}>{rv.courierRating}/5</Text>
                      </View>
                    </View>
                    <Text style={[styles.muted, { textAlign }]}>{rv.comment}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}

        {tab === 'account' && (
          <View style={styles.section}>
            <Text style={[styles.title, { textAlign }]}>{t('حساب المندوب والوثائق والدعم', 'Courier Profile, KYC & Support')}</Text>

            <View style={styles.card}>
              <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { textAlign }]}>{user.fullName}</Text>
                  <Text style={[styles.muted, { textAlign }]}>
                    {user.email} · {driver.vehicleType} ({driver.plateNumber})
                  </Text>
                </View>
                <ShieldCheck color={PALETTE.emerald} size={22} />
              </View>
              <Pressable
                onPress={async () => {
                  await stopDriverBackgroundGps().catch(() => {});
                  await onSignOut();
                }}
                style={[styles.rejectBtn, { flexDirection: rowDir }]}
              >
                <LogOut color="#FCA5A5" size={16} />
                <Text style={styles.rejectBtnText}>{t('تسجيل الخروج الآمن', 'Sign Out')}</Text>
              </Pressable>
            </View>

            <View style={styles.card}>
              <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                <Text style={styles.cardTitle}>{t('مستندات التوثيق (KYC)', 'KYC Documents')}</Text>
                <FileCheck color={PALETTE.gold} size={18} />
              </View>
              <View style={[styles.actionsWrap, { flexDirection: rowDir }]}>
                {[
                  { id: 'NATIONAL_ID', ar: 'الهوية الوطنية', en: 'National ID' },
                  { id: 'DRIVING_LICENSE', ar: 'رخصة القيادة', en: 'License' },
                  { id: 'VEHICLE_REGISTRATION', ar: 'المركبة', en: 'Vehicle Reg.' },
                ].map((dt) => (
                  <Pressable
                    key={dt.id}
                    onPress={() => setDocType(dt.id)}
                    style={[styles.outlineBtn, docType === dt.id && { borderColor: PALETTE.gold, backgroundColor: '#1E1B12' }]}
                  >
                    <Text style={[styles.outlineBtnText, docType === dt.id && { color: PALETTE.gold }]}>
                      {isAr ? dt.ar : dt.en}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Pressable onPress={uploadDriverDocument} style={[styles.goldBtn, { flexDirection: rowDir }]}>
                <UploadCloud color={PALETTE.obsidian} size={17} />
                <Text style={styles.goldBtnText}>{t('اختيار ورفع صورة المستند', 'Pick & Upload Document')}</Text>
              </Pressable>
              {docs.map((d) => (
                <View key={d.id} style={[styles.rowBetween, { flexDirection: rowDir }]}>
                  <Text style={styles.muted}>{d.docType}</Text>
                  <Text style={styles.goldText}>{d.status}</Text>
                </View>
              ))}
            </View>

            <View style={styles.card}>
              <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                <Text style={[styles.cardTitle, { textAlign }]}>
                  {t('البصمة وحفظ تسجيل الدخول والأمان', 'Biometrics, Auto-Login & Security')}
                </Text>
                <Fingerprint color={PALETTE.gold} size={18} />
              </View>

              <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[{ color: '#FFFFFF', fontSize: 13, fontWeight: '700', textAlign }]}>
                    {t('حفظ تسجيل الدخول تلقائياً', 'Keep Me Signed In (Remember Me)')}
                  </Text>
                  <Text style={[styles.muted, { textAlign }]}>
                    {t('استمرار الجلسة بعد إغلاق التطبيق', 'Stay logged in across app restarts')}
                  </Text>
                </View>
                <Switch
                  value={rememberMePref}
                  onValueChange={(v) => {
                    onToggleRememberMe(v).catch(() => {});
                  }}
                  trackColor={{ false: '#374151', true: PALETTE.goldBtn }}
                />
              </View>

              {(() => {
                const linkedToMe = Boolean(storedBio && storedBio.email.toLowerCase() === user.email.toLowerCase());
                return (
                  <View style={{ gap: 8, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#252A36' }}>
                    <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                      <Text style={[{ color: '#FFFFFF', fontSize: 13, fontWeight: '700', textAlign }]}>
                        {isAr ? bioCaps?.labelAr || 'بصمة الإصبع' : bioCaps?.labelEn || 'Fingerprint'}
                      </Text>
                      <Text style={{ color: linkedToMe ? PALETTE.emerald : '#9CA3AF', fontSize: 12, fontWeight: '800' }}>
                        {linkedToMe ? t('مفعّلة لهذا الحساب', 'Active') : t('غير مفعّلة', 'Not Enabled')}
                      </Text>
                    </View>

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
                          trackColor={{ false: '#374151', true: PALETTE.goldBtn }}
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
              <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                <Text style={styles.cardTitle}>{t('الإشعارات', 'Notifications')}</Text>
                <Bell color={PALETTE.gold} size={17} />
              </View>
              {notifications.length === 0 ? (
                <Text style={[styles.muted, { textAlign }]}>{t('لا توجد إشعارات جديدة.', 'No notifications.')}</Text>
              ) : (
                notifications.map((n) => (
                  <Text key={n.id} style={[styles.muted, { textAlign }]}>• {isAr ? n.titleAr : n.titleEn}</Text>
                ))
              )}
            </View>

            <View style={styles.card}>
              <Text style={[styles.cardTitle, { textAlign }]}>{t('الدعم الفني للمندوبين', 'Driver Support Desk')}</Text>
              <View style={[styles.actionsWrap, { flexDirection: rowDir }]}>
                {[
                  { id: 'OFFER', ar: 'مشكلة في قبول المهمة', en: 'Offer Issue' },
                  { id: 'STORE', ar: 'مشكلة في المتجر', en: 'Store Issue' },
                  { id: 'ACCESS', ar: 'تعذر الوصول', en: 'Unreachable' },
                  { id: 'GPS', ar: 'مشكلة GPS', en: 'GPS Issue' },
                  { id: 'DELIVERY', ar: 'مشكلة في التسليم', en: 'Handover Issue' },
                  { id: 'EARNINGS', ar: 'مشكلة في الأرباح', en: 'Earnings Issue' },
                ].map((cat) => {
                  const label = isAr ? cat.ar : cat.en;
                  const active = supportIssueType === label;
                  return (
                    <Pressable
                      key={cat.id}
                      onPress={() => setSupportIssueType(active ? '' : label)}
                      style={[styles.outlineBtn, active && { borderColor: PALETTE.gold, backgroundColor: '#1E1B12' }]}
                    >
                      <Text style={[styles.outlineBtnText, active && { color: PALETTE.gold }]}>{label}</Text>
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
                placeholder={t('الرسالة', 'Message')}
                placeholderTextColor="#9CA3AF"
                style={[styles.input, { textAlign }]}
              />
              <Pressable
                onPress={async () => {
                  try {
                    const combinedSubject = supportIssueType
                      ? `[${supportIssueType}] ${supportForm.subject.trim() || supportIssueType}`
                      : supportForm.subject.trim();
                    await mobileApi('/api/support/tickets', {
                      method: 'POST',
                      body: { subject: combinedSubject, message: supportForm.message },
                    });
                    setSupportIssueType('');
                    setSupportForm({ subject: '', message: '' });
                    onMessage(t('تم إرسال طلب الدعم بنجاح', 'Support ticket sent'));
                  } catch (err) {
                    onMessage((err as Error).message);
                  }
                }}
                style={styles.goldBtn}
              >
                <Text style={styles.goldBtnText}>{t('إرسال التذكرة', 'Send Ticket')}</Text>
              </Pressable>
            </View>
          </View>
        )}
      </ScrollView>

      {/* 5 Bottom Tabs */}
      <View style={[styles.tabBar, { flexDirection: rowDir }]}>
        {tabs.map((tb) => {
          const active = tab === tb.key;
          const IconComponent = tb.Icon;
          return (
            <Pressable key={tb.key} onPress={() => setTab(tb.key)} style={styles.tabItem}>
              <IconComponent color={active ? PALETTE.gold : '#9CA3AF'} size={20} />
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{isAr ? tb.ar : tb.en}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Handover Delivery Bottom Sheet */}
      <Modal visible={Boolean(handoverOrder)} animationType="slide" transparent>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.dragHandle} />
              <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                <Text style={styles.cardTitle}>
                  {t('تأكيد تسليم الطلب', 'Confirm Handover')} #{handoverOrder?.orderNumber}
                </Text>
                <Pressable onPress={() => setHandoverOrder(null)} style={styles.closeTouch}>
                  <X color="#9CA3AF" size={20} />
                </Pressable>
              </View>
              <Text style={[styles.muted, { textAlign }]}>
                {t('أدخل رمز التسليم المكون من أرقام من شاشة العميل لإتمام التسليم وتوثيق الإيصال.', 'Enter the customer OTP code to confirm handover and credit earnings.')}
              </Text>
              <TextInput
                value={deliveryOtp}
                onChangeText={setDeliveryOtp}
                placeholder={t('رمز التسليم (OTP)', 'Customer Delivery OTP')}
                placeholderTextColor="#9CA3AF"
                keyboardType="numeric"
                style={[styles.input, { textAlign: 'center', fontSize: 18, fontWeight: '800', letterSpacing: 4 }]}
              />
              <Pressable
                onPress={async () => {
                  try {
                    const url = await pickAndUploadImage('PROOF_OF_DELIVERY');
                    if (url) {
                      setProofPhotoUrl(url);
                      onMessage(t('تم رفع صورة إثبات التسليم', 'Proof photo uploaded'));
                    }
                  } catch (err) {
                    onMessage((err as Error).message);
                  }
                }}
                style={[styles.outlineBtn, { flexDirection: rowDir, gap: 8 }]}
              >
                {proofPhotoUrl ? <CheckCircle2 color="#34D399" size={16} /> : <Camera color={PALETTE.gold} size={16} />}
                <Text style={styles.outlineBtnText}>
                  {proofPhotoUrl
                    ? t('تم إرفاق صورة إثبات التسليم', 'Proof Photo Attached')
                    : t('إرفاق صورة إثبات التسليم (اختياري)', 'Attach Proof Photo (Optional)')}
                </Text>
              </Pressable>
              {!!proofPhotoUrl && (
                <Image source={getImageSource(proofPhotoUrl, UI_IMAGES.courierCockpit)} style={styles.proofThumb} />
              )}
              <TextInput
                value={proofNote}
                onChangeText={setProofNote}
                placeholder={t('ملاحظة التسليم (اختياري)', 'Handover note (optional)')}
                placeholderTextColor="#9CA3AF"
                style={[styles.input, { textAlign }]}
              />
              <Pressable onPress={submitDeliveredHandover} style={styles.goldBtn}>
                <Text style={styles.goldBtnText}>{t('إتمام التسليم وإيداع الأرباح', 'Complete Delivery')}</Text>
              </Pressable>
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
                <Text style={styles.cardTitle}>{t('محادثة الطلب', 'Order Chat')} #{chatOrder?.orderNumber}</Text>
                <Pressable onPress={() => setChatOrder(null)} style={styles.closeTouch}>
                  <X color="#9CA3AF" size={20} />
                </Pressable>
              </View>
              <ScrollView style={{ maxHeight: 240 }}>
                {chatMessages.length === 0 ? (
                  <Text style={[styles.muted, { textAlign: 'center', paddingVertical: 18 }]}>
                    {t('ابدأ المراسلة المباشرة مع العميل أو المتجر.', 'Start live chat with customer or store.')}
                  </Text>
                ) : (
                  chatMessages.map((m) => (
                    <View key={m.id} style={styles.chatBubble}>
                      <Text style={[styles.goldText, { textAlign }]}>{m.senderName} ({m.senderRole})</Text>
                      <Text style={[styles.chatBody, { textAlign }]}>{m.message}</Text>
                    </View>
                  ))
                )}
              </ScrollView>
              <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
                <TextInput
                  value={chatInput}
                  onChangeText={setChatInput}
                  placeholder={t('اكتب رسالة...', 'Write message...')}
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

      {/* Offer Rejection Reason Modal */}
      <Modal visible={Boolean(rejectOfferTarget)} animationType="slide" transparent>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.dragHandle} />
            <View style={[styles.rowBetween, { flexDirection: rowDir }]}>
              <Text style={styles.cardTitle}>{t('سبب رفض عرض التوصيل', 'Decline Offer Reason')}</Text>
              <Pressable onPress={() => setRejectOfferTarget(null)} style={styles.closeTouch}>
                <X color="#9CA3AF" size={20} />
              </Pressable>
            </View>
            <View style={[styles.actionsWrap, { flexDirection: rowDir }]}>
              {[
                { id: 'FAR', ar: 'مسافة بعيدة', en: 'Distance too far' },
                { id: 'TRAFFIC', ar: 'ازدحام / عطل', en: 'Traffic / Vehicle issue' },
                { id: 'SHIFT', ar: 'انتهاء الدوام', en: 'End of shift' },
                { id: 'OTHER', ar: 'سبب آخر', en: 'Other reason' },
              ].map((r) => {
                const label = isAr ? r.ar : r.en;
                const active = rejectReasonPreset === label;
                return (
                  <Pressable
                    key={r.id}
                    onPress={() => setRejectReasonPreset(label)}
                    style={[styles.outlineBtn, active && { borderColor: PALETTE.gold, backgroundColor: '#1E1B12' }]}
                  >
                    <Text style={[styles.outlineBtnText, active && { color: PALETTE.gold }]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <TextInput
              value={rejectReasonCustom}
              onChangeText={setRejectReasonCustom}
              placeholder={t('تفاصيل إضافية (اختياري)', 'Additional details (optional)')}
              placeholderTextColor="#9CA3AF"
              style={[styles.input, { textAlign }]}
            />
            <Pressable
              onPress={async () => {
                if (!rejectOfferTarget) return;
                const finalReason = [rejectReasonPreset, rejectReasonCustom.trim()].filter(Boolean).join(' - ') || 'Declined by courier';
                try {
                  await mobileApi(`/api/driver/offers/${rejectOfferTarget.id}/reject`, {
                    method: 'POST',
                    body: { reason: finalReason },
                  });
                  setRejectOfferTarget(null);
                  await onReload();
                  onMessage(t('تم تسجيل رفض العرض وإعادة توجيه الطلب', 'Offer declined & order re-dispatched'));
                } catch (err) {
                  onMessage((err as Error).message);
                }
              }}
              style={styles.rejectBtn}
            >
              <Text style={styles.rejectBtnText}>{t('تأكيد رفض العرض', 'Confirm Decline')}</Text>
            </Pressable>
          </View>
        </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: PALETTE.obsidian },
  offlineBanner: { backgroundColor: '#F59E0B', padding: 10 },
  offlineText: { color: PALETTE.obsidian, fontSize: 12, fontWeight: '800', textAlign: 'center' },
  scroll: { flex: 1 },
  scrollContent: { padding: 14, gap: 14, paddingBottom: 24 },
  section: { gap: 14 },
  title: { color: '#FAF9F7', fontSize: 19, fontWeight: '800' },

  // Hero Shift Card
  shiftHero: { height: 170, borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: PALETTE.goldBtn },
  shiftHeroScrim: {
    flex: 1,
    backgroundColor: 'rgba(13, 14, 17, 0.72)',
    padding: 16,
    justifyContent: 'space-between',
  },
  shiftBadge: {
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    alignItems: 'center',
    gap: 6,
  },
  shiftBadgeOnline: { backgroundColor: 'rgba(5, 150, 105, 0.28)', borderWidth: 1, borderColor: '#34D399' },
  shiftBadgeOffline: { backgroundColor: 'rgba(55, 65, 81, 0.55)', borderWidth: 1, borderColor: '#4B5563' },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  shiftBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  shiftDriverName: { color: '#FFFFFF', fontSize: 20, fontWeight: '800' },
  shiftMetaRow: { alignItems: 'center', gap: 6 },
  shiftDriverMeta: { color: '#D1D5DB', fontSize: 12, fontWeight: '600' },

  // KPI Grid
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiCard: {
    width: '48.4%',
    backgroundColor: PALETTE.obsidianSurface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: PALETTE.obsidianBorder,
    padding: 14,
    gap: 5,
  },
  kpiCardAlert: { borderColor: PALETTE.goldBtn, backgroundColor: '#1E1B12' },
  kpiLabel: { color: '#9CA3AF', fontSize: 11, fontWeight: '600' },
  kpiValue: { color: '#FAF9F7', fontSize: 19, fontWeight: '800', fontVariant: ['tabular-nums'] },

  dispatchAlertCard: {
    backgroundColor: '#1E1B12',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    padding: 14,
    alignItems: 'center',
    gap: 12,
  },
  dispatchIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: PALETTE.goldBtn,
    justifyContent: 'center',
    alignItems: 'center',
  },

  // Offers & Timeline
  offerCard: {
    backgroundColor: '#1B1912',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    padding: 15,
    gap: 10,
  },
  offerHeaderLeft: { alignItems: 'center', gap: 6 },
  timerDigits: { color: PALETTE.gold, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  timerTrack: { height: 5, backgroundColor: '#2D2A1F', borderRadius: 3, overflow: 'hidden' },
  timerFill: { height: '100%', backgroundColor: PALETTE.goldBtn },

  routeTimeline: {
    backgroundColor: '#111318',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#242832',
    padding: 12,
    gap: 4,
  },
  routeStopRow: { alignItems: 'flex-start', gap: 10 },
  stopDot: { width: 10, height: 10, borderRadius: 5, marginTop: 4 },
  routeConnectorLine: { width: 1, height: 14, backgroundColor: '#374151', marginHorizontal: 4 },
  stopLabel: { color: '#9CA3AF', fontSize: 11, fontWeight: '700' },
  stopAddr: { color: '#FAF9F7', fontSize: 13, fontWeight: '600', marginTop: 1 },

  offerPayoutStrip: { justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  earningBig: { color: '#34D399', fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },

  statusTagBox: { backgroundColor: '#252114', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  statusTagText: { color: PALETTE.gold, fontSize: 11, fontWeight: '800' },
  collectBox: {
    backgroundColor: '#111318',
    borderRadius: 12,
    padding: 10,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  collectAmount: { color: '#FAF9F7', fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },

  // Radar & Map
  radarBadgesRow: { gap: 8, flexWrap: 'wrap' },
  radarStatusPill: {
    backgroundColor: PALETTE.obsidianSurface,
    borderWidth: 1,
    borderColor: PALETTE.obsidianBorder,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  radarStatusText: { color: '#FAF9F7', fontSize: 11, fontWeight: '700' },
  trafficNoticeBox: {
    backgroundColor: '#1B1912',
    borderWidth: 1,
    borderColor: '#4A3D17',
    borderRadius: 14,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  subTabsRow: { gap: 8 },
  subTabBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 11,
    backgroundColor: PALETTE.obsidianSurface,
    borderWidth: 1,
    borderColor: PALETTE.obsidianBorder,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  subTabBtnActive: { backgroundColor: PALETTE.goldBtn, borderColor: PALETTE.goldBtn },
  subTabText: { color: '#D1D5DB', fontSize: 12, fontWeight: '700' },
  subTabTextActive: { color: PALETTE.obsidian, fontWeight: '800' },
  telemetryHero: {
    backgroundColor: PALETTE.obsidianSurface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    padding: 16,
    gap: 10,
  },
  coordsBig: { color: PALETTE.gold, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },

  // Earnings
  earningsHero: {
    backgroundColor: PALETTE.obsidianSurface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    padding: 16,
    gap: 10,
  },
  walletBig: { color: PALETTE.gold, fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] },
  earnStatsGrid: { gap: 8, marginTop: 4 },
  earnStatBox: { flex: 1, backgroundColor: '#111318', borderRadius: 12, padding: 10, gap: 3 },
  earnStatLabel: { color: '#9CA3AF', fontSize: 10 },
  earnStatVal: { color: '#FAF9F7', fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  txCardRow: {
    backgroundColor: PALETTE.obsidianSurface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: PALETTE.obsidianBorder,
    padding: 12,
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  reviewRow: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#222630', gap: 4 },

  // Base Cards & Buttons
  card: {
    backgroundColor: PALETTE.obsidianSurface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: PALETTE.obsidianBorder,
    padding: 14,
    gap: 10,
  },
  emptyCard: {
    backgroundColor: PALETTE.obsidianSurface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: PALETTE.obsidianBorder,
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  cardTitle: { color: '#FAF9F7', fontSize: 15, fontWeight: '800' },
  muted: { color: '#9CA3AF', fontSize: 12, lineHeight: 18 },
  goldText: { color: PALETTE.gold, fontSize: 13, fontWeight: '700' },
  input: {
    minHeight: 46,
    backgroundColor: PALETTE.obsidian,
    borderWidth: 1,
    borderColor: '#374151',
    borderRadius: 12,
    paddingHorizontal: 12,
    color: '#FAF9F7',
    fontSize: 13,
  },
  rowBetween: { justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  actionsWrap: { flexWrap: 'wrap', gap: 8 },
  goldBtn: {
    minHeight: 46,
    backgroundColor: PALETTE.goldBtn,
    paddingHorizontal: 14,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 7,
  },
  goldBtnText: { color: PALETTE.obsidian, fontSize: 13, fontWeight: '800' },
  outlineBtn: {
    minHeight: 42,
    borderWidth: 1,
    borderColor: '#4B5563',
    paddingHorizontal: 12,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
  },
  outlineBtnText: { color: '#FAF9F7', fontSize: 12, fontWeight: '700' },
  rejectBtn: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: '#EF4444',
    paddingHorizontal: 12,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 7,
  },
  rejectBtnText: { color: '#FCA5A5', fontSize: 12, fontWeight: '800' },

  // Bottom Tab Bar
  tabBar: {
    backgroundColor: '#121418',
    borderTopWidth: 1,
    borderTopColor: '#23262E',
    justifyContent: 'space-around',
    paddingVertical: 6,
  },
  tabItem: { minHeight: 48, minWidth: 58, alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 6 },
  tabLabel: { fontSize: 11, color: '#9CA3AF', fontWeight: '600' },
  tabLabelActive: { color: PALETTE.gold, fontWeight: '800' },

  // Modals
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.68)', justifyContent: 'flex-end' },
  modalCard: {
    backgroundColor: PALETTE.obsidianSurface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 22,
    gap: 10,
    borderTopWidth: 1,
    borderColor: PALETTE.obsidianBorder,
  },
  dragHandle: { width: 42, height: 4, borderRadius: 2, backgroundColor: '#4B5563', alignSelf: 'center', marginBottom: 4 },
  closeTouch: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  proofThumb: { width: '100%', height: 120, borderRadius: 12 },
  chatBubble: { backgroundColor: '#111318', borderRadius: 12, padding: 10, marginBottom: 8, gap: 2 },
  chatBody: { color: '#FAF9F7', fontSize: 13 },
});
