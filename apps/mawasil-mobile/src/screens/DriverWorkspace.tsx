import React, { useEffect, useState } from 'react';
import {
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
import { Home, ClipboardList, MapPin, Wallet, User } from 'lucide-react-native';
import {
  flushOfflineGpsQueue,
  mobileApi,
  pushOfflineGpsPoint,
} from '../api/client';
import { startDriverBackgroundGps, stopDriverBackgroundGps } from '../services/backgroundLocation';
import {
  AuthUser,
  DriverDocument,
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
  activeOrders: DriverOrder[];
  historyOrders: DriverOrder[];
  offers: DriverOffer[];
  earnings: { totalDeliveries: number; totalEarnings: number; codCollected: number } | null;
  walletBalance: number;
  walletTxs: WalletTx[];
  reviewsList: Array<{ id: number; courierRating: number; comment: string }>;
  docs: DriverDocument[];
  sessionsList: SessionRecord[];
  notifications: Array<{ id: number; titleAr: string; titleEn: string; bodyAr?: string; bodyEn?: string; isRead?: boolean }>;
  offlineQueueCount: number;
  setOfflineQueueCount: (n: number) => void;
  onReload: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onMessage: (msg: string) => void;
}

export function DriverWorkspace({
  lang,
  user,
  driver,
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
  onReload,
  onSignOut,
  onMessage,
}: DriverWorkspaceProps) {
  const isAr = lang === 'ar';
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [tab, setTab] = useState<DriverTabKey>('home');
  const [nowMs, setNowMs] = useState(Date.now());
  const [bgGpsActive, setBgGpsActive] = useState(false);
  const [docType, setDocType] = useState('NATIONAL_ID');
  const [pushTokenInput, setPushTokenInput] = useState('');
  const [supportForm, setSupportForm] = useState({ subject: '', message: '' });

  // Handover Modal (OTP + Proof Photo + Note)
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

  const sendRealLocationOnce = async () => {
    let lat = 15.3694;
    let lng = 44.191;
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
      onMessage(t('تم إرسال إحداثيات GPS الفعلية إلى الخادم', 'Live GPS coordinates sent to server'));
    } catch {
      const count = await pushOfflineGpsPoint(point);
      setOfflineQueueCount(count);
      onMessage(t(`انقطع الاتصال: تم حفظ النقطة محلياً (${count} نقطة بانتظار المزامنة)`, `Offline: queued GPS point (${count} pending)`));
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
      onMessage(t('تم تأكيد تسليم الطلب وإضافة الأرباح', 'Delivery confirmed & earnings credited'));
    } catch (err) {
      onMessage((err as Error).message);
    }
  };

  const openNavigation = (lat: number, lng: number) => {
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`);
  };

  const tabs: Array<{ key: DriverTabKey; ar: string; en: string; Icon: typeof Home }> = [
    { key: 'home', ar: 'الرئيسية', en: 'Home', Icon: Home },
    { key: 'tasks', ar: 'المهام', en: 'Tasks', Icon: ClipboardList },
    { key: 'map', ar: 'الخريطة', en: 'Map', Icon: MapPin },
    { key: 'earnings', ar: 'الأرباح', en: 'Earnings', Icon: Wallet },
    { key: 'account', ar: 'حسابي', en: 'Account', Icon: User },
  ];

  return (
    <View style={styles.root}>
      {offlineQueueCount > 0 && (
        <Pressable onPress={syncOfflineQueueNow} style={styles.offlineBanner}>
          <Text style={styles.offlineText}>
            {t(`يوجد ${offlineQueueCount} نقطة GPS غير متزامنة — اضغط للمزامنة الآن`, `${offlineQueueCount} queued GPS points — Tap to sync`)}
          </Text>
        </Pressable>
      )}

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {tab === 'home' && (
          <View style={styles.section}>
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{user.fullName}</Text>
                  <Text style={styles.muted}>
                    {t('حالة الاعتماد', 'KYC')}: {driver.verificationStatus} · ★ {driver.ratingAvg}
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

            <View style={styles.kpiGrid}>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>{t('العروض الجديدة', 'Pending Offers')}</Text>
                <Text style={styles.kpiValue}>{offers.length}</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>{t('المهام الجارية', 'Active Tasks')}</Text>
                <Text style={styles.kpiValue}>{activeOrders.length}</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>{t('التوصيلات', 'Deliveries')}</Text>
                <Text style={styles.kpiValue}>{driver.totalDeliveries}</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>{t('المحفظة', 'Wallet')}</Text>
                <Text style={styles.kpiValue}>{formatMoneyApp(walletBalance, lang, 'YER')}</Text>
              </View>
            </View>
          </View>
        )}

        {tab === 'tasks' && (
          <View style={styles.section}>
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
                          await mobileApi(`/api/driver/offers/${of.id}/accept`, { method: 'POST' });
                          await onReload();
                        } catch (err) {
                          onMessage((err as Error).message);
                        }
                      }}
                      style={[styles.goldBtn, { flex: 1 }]}
                    >
                      <Text style={styles.goldBtnText}>{t('قبول المهمة', 'Accept')}</Text>
                    </Pressable>
                    <Pressable
                      onPress={async () => {
                        try {
                          await mobileApi(`/api/driver/offers/${of.id}/reject`, { method: 'POST' });
                          await onReload();
                        } catch (err) {
                          onMessage((err as Error).message);
                        }
                      }}
                      style={[styles.rejectBtn, { flex: 1 }]}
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

                <View style={styles.actionsWrap}>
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
                        await mobileApi(`/api/driver/orders/${ord.id}/status`, { method: 'POST', body: { status: 'PICKED_UP' } });
                        await onReload();
                      } catch (err) {
                        onMessage((err as Error).message);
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
                        await mobileApi(`/api/driver/orders/${ord.id}/status`, { method: 'POST', body: { status: 'ON_THE_WAY' } });
                        await onReload();
                      } catch (err) {
                        onMessage((err as Error).message);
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

        {tab === 'map' && (
          <View style={styles.section}>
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
                    else onMessage(res.reason || 'GPS error');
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

        {tab === 'earnings' && (
          <View style={styles.section}>
            <Text style={styles.title}>{t('الأرباح والمحفظة والتقييمات', 'Earnings, Wallet & Reviews')}</Text>
            {earnings && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>
                  {t('إجمالي أرباح التوصيل', 'Total Earnings')}: {formatMoneyApp(earnings.totalEarnings, lang, 'YER')}
                </Text>
                <Text style={styles.muted}>{t('رصيد المحفظة الحالي', 'Wallet Balance')}: {formatMoneyApp(walletBalance, lang, 'YER')}</Text>
                <Text style={styles.muted}>{t('المبالغ المحصلة نقداً (COD)', 'COD Collected')}: {formatMoneyApp(earnings.codCollected, lang, 'YER')}</Text>
                <Text style={styles.muted}>{t('عدد الطلبات المسلمة', 'Total Deliveries')}: {earnings.totalDeliveries}</Text>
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
                <Text style={styles.muted}>+{formatMoneyApp(h.driverEarning, lang, h.currencyCode || 'YER')} · {h.deliveryAddressText}</Text>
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

        {tab === 'account' && (
          <View style={styles.section}>
            <Text style={styles.title}>{t('حساب المندوب والوثائق والدعم', 'Driver Account, KYC & Support')}</Text>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{user.fullName}</Text>
              <Text style={styles.muted}>{user.email} · {driver.vehicleType} ({driver.plateNumber})</Text>
              <Pressable
                onPress={async () => {
                  await stopDriverBackgroundGps().catch(() => {});
                  await onSignOut();
                }}
                style={styles.rejectBtn}
              >
                <Text style={styles.rejectBtnText}>{t('تسجيل الخروج', 'Sign Out')}</Text>
              </Pressable>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>{t('مستندات التوثيق (KYC)', 'KYC Verification Documents')}</Text>
              <View style={styles.actionsWrap}>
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

            <View style={styles.card}>
              <Text style={styles.cardTitle}>{t('الجلسات النشطة وإشعارات الجهاز', 'Sessions & Push Token')}</Text>
              {sessionsList.slice(0, 4).map((s) => (
                <View key={s.id} style={styles.rowBetween}>
                  <Text style={styles.muted}>{s.portal} · {s.revokedAt ? t('ملغاة', 'Revoked') : t('نشطة', 'Active')}</Text>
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
                    await mobileApi('/api/notifications/push-token', {
                      method: 'POST',
                      body: { appId: 'com.mawasil.app', token: pushTokenInput.trim(), platform: 'android' },
                    });
                    onMessage(t('تم تسجيل رمز الإشعارات', 'Push token saved'));
                  }}
                  style={styles.goldBtn}
                >
                  <Text style={styles.goldBtnText}>{t('حفظ', 'Save')}</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>{t('الإشعارات', 'Notifications')}</Text>
              {notifications.length === 0 ? (
                <Text style={styles.muted}>{t('لا توجد إشعارات جديدة.', 'No notifications.')}</Text>
              ) : (
                notifications.map((n) => (
                  <Text key={n.id} style={styles.muted}>• {isAr ? n.titleAr : n.titleEn}</Text>
                ))
              )}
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
                    await mobileApi('/api/support/tickets', { method: 'POST', body: supportForm });
                    setSupportForm({ subject: '', message: '' });
                    onMessage(t('تم إرسال طلب الدعم', 'Support ticket sent'));
                  } catch (err) {
                    onMessage((err as Error).message);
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

      {/* 5 Bottom Tabs */}
      <View style={styles.tabBar}>
        {tabs.map((tb) => {
          const active = tab === tb.key;
          const IconComponent = tb.Icon;
          return (
            <Pressable key={tb.key} onPress={() => setTab(tb.key)} style={styles.tabItem}>
              <IconComponent color={active ? '#D4AF37' : '#9CA3AF'} size={18} />
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{isAr ? tb.ar : tb.en}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Handover Delivery Modal */}
      <Modal visible={Boolean(handoverOrder)} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>
                {t('تأكيد تسليم الطلب', 'Confirm Handover')} #{handoverOrder?.orderNumber}
              </Text>
              <Pressable onPress={() => setHandoverOrder(null)} style={styles.closeTouch}>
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
                    onMessage(t('تم رفع صورة إثبات التسليم', 'Proof photo uploaded'));
                  }
                } catch (err) {
                  onMessage((err as Error).message);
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
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0D0E11' },
  offlineBanner: { backgroundColor: '#F59E0B', padding: 10 },
  offlineText: { color: '#0D0E11', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 12 },
  section: { gap: 12 },
  title: { color: '#FAF9F7', fontSize: 19, fontWeight: '700', marginBottom: 4 },
  card: { backgroundColor: '#16181D', borderRadius: 14, borderWidth: 1, borderColor: '#272A33', padding: 14, gap: 8 },
  offerCard: { backgroundColor: '#1B1A14', borderRadius: 14, borderWidth: 1, borderColor: '#C59B27', padding: 14, gap: 8 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiCard: { width: '48%', backgroundColor: '#16181D', borderRadius: 12, borderWidth: 1, borderColor: '#272A33', padding: 14, gap: 4 },
  kpiLabel: { color: '#9CA3AF', fontSize: 11, fontWeight: '600' },
  kpiValue: { color: '#FAF9F7', fontSize: 18, fontWeight: '700' },
  cardTitle: { color: '#FAF9F7', fontSize: 15, fontWeight: '700' },
  muted: { color: '#9CA3AF', fontSize: 12 },
  goldText: { color: '#D4AF37', fontSize: 13, fontWeight: '700' },
  input: { minHeight: 46, backgroundColor: '#0D0E11', borderWidth: 1, borderColor: '#374151', borderRadius: 10, paddingHorizontal: 12, color: '#FAF9F7', fontSize: 13, marginBottom: 4 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  actionsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  goldBtn: { minHeight: 44, backgroundColor: '#C59B27', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  goldBtnText: { color: '#0D0E11', fontSize: 13, fontWeight: '700' },
  outlineBtn: { minHeight: 42, borderWidth: 1, borderColor: '#4B5563', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  outlineBtnText: { color: '#FAF9F7', fontSize: 12, fontWeight: '600' },
  rejectBtn: { minHeight: 44, borderWidth: 1, borderColor: '#EF4444', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  rejectBtnText: { color: '#FCA5A5', fontSize: 12, fontWeight: '700' },
  tabBar: { backgroundColor: '#121418', borderTopWidth: 1, borderTopColor: '#23262E', flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 8 },
  tabItem: { minHeight: 44, minWidth: 56, alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 6 },
  tabLabel: { fontSize: 11, color: '#9CA3AF', fontWeight: '600' },
  tabLabelActive: { color: '#D4AF37', fontWeight: '700' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#16181D', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, gap: 10, borderTopWidth: 1, borderColor: '#272A33' },
  closeTouch: { minWidth: 40, minHeight: 40, justifyContent: 'center', alignItems: 'center' },
});
