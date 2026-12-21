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
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import {
  ApiError,
  apiRequest,
  enqueueOfflineAction,
  flushGpsQueue,
  flushOfflineActions,
  getOfflineQueueCounts,
  invalidateApiCache,
  pingServerHealth,
  queueGpsPoint,
  subscribeRealtimeEvents,
} from '../api/client';
import {
  startDriverBackgroundLocation,
  stopDriverBackgroundLocation,
} from '../services/backgroundLocation';
import {
  authenticateWithDeviceBiometrics,
  checkBiometricAvailability,
  disableDeviceBiometrics,
  enrollDeviceBiometrics,
  type BiometricAvailability,
} from '../services/biometrics';
import {
  SUPPORT_ATTRIBUTION_AR,
  SUPPORT_ATTRIBUTION_EN,
  SUPPORT_PHONE,
  SUPPORT_TEL,
  SUPPORT_WHATSAPP,
  formatYER,
  getThemeColors,
  type ThemeMode,
} from '../theme';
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
  themeMode: ThemeMode;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onDriverUpdated: (driver: DriverProfile) => void;
  onUserUpdated?: (user: AuthUser) => void;
  onLogout: () => Promise<void>;
}

export function DriverWorkspace({
  user,
  driver,
  lang,
  themeMode,
  onToggleTheme,
  onToggleLang,
  onDriverUpdated,
  onUserUpdated,
  onLogout,
}: DriverWorkspaceProps) {
  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);
  const c = getThemeColors(themeMode);

  const [tab, setTab] = useState<DriverTab>('radar');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errBanner, setErrBanner] = useState('');
  const [okBanner, setOkBanner] = useState('');
  const [serverOnline, setServerOnline] = useState(true);
  const [queueCounts, setQueueCounts] = useState<{ gps: number; actions: number }>({ gps: 0, actions: 0 });
  const [notifModalOpen, setNotifModalOpen] = useState(false);
  const [notifications, setNotifications] = useState<Array<{ id: number; titleAr: string; titleEn: string; bodyAr: string; bodyEn: string; isRead: boolean; createdAt: string }>>([]);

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

  const [pickupOrderModal, setPickupOrderModal] = useState<DriverOrderRecord | null>(null);
  const [pickupProofUrl, setPickupProofUrl] = useState('');
  const [uploadingPickupProof, setUploadingPickupProof] = useState(false);

  const [chatOrder, setChatOrder] = useState<DriverOrderRecord | null>(null);
  const [chatMessages, setChatMessages] = useState<OrderMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');

  const [editingProfile, setEditingProfile] = useState(false);
  const [profileForm, setProfileForm] = useState({ fullName: user.fullName, phone: user.phone || '' });
  const [profileVerifyOpen, setProfileVerifyOpen] = useState(false);
  const [profileVerifyPass, setProfileVerifyPass] = useState('');

  const [ticketForm, setTicketForm] = useState<{ subject: string; message: string; orderId?: number | null }>({
    subject: '',
    message: '',
    orderId: null,
  });
  const [sessionsList, setSessionsList] = useState<Array<{ id: number; userAgent?: string | null; ipAddress?: string | null; createdAt: string; revokedAt?: string | null }>>([]);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    if (!okBanner) return;
    const timer = setTimeout(() => setOkBanner(''), 3500);
    return () => clearTimeout(timer);
  }, [okBanner]);

  useEffect(() => {
    if (!errBanner) return;
    const timer = setTimeout(() => setErrBanner(''), 5500);
    return () => clearTimeout(timer);
  }, [errBanner]);

  const syncQueuesAndHealth = useCallback(async () => {
    const alive = await pingServerHealth();
    setServerOnline(alive);
    if (alive) {
      await flushGpsQueue();
      const { flushed } = await flushOfflineActions();
      if (flushed > 0) {
        setOkBanner(t(`تمت مزامنة ${flushed} إجراءً ميدانياً بنجاح.`, `Synced ${flushed} offline action(s).`));
      }
    }
    setQueueCounts(await getOfflineQueueCounts());
  }, [t]);

  const loadAll = useCallback(async () => {
    // Non-blocking health & offline queue flush so offers & tasks open immediately
    syncQueuesAndHealth().catch(() => {});
    try {
      const [prof, offRes, earnRes, walRes, tktRes, notifRes, sessRes, bio] = await Promise.all([
        apiRequest<{ driver: DriverProfile; activeOrders: DriverOrderRecord[]; historyOrders: DriverOrderRecord[] }>('/api/driver/profile'),
        apiRequest<{ offers: DriverDispatchOffer[] }>('/api/driver/offers').catch(() => ({ offers: [] })),
        apiRequest<DriverEarningsSummary>('/api/driver/earnings').catch(() => null),
        apiRequest<{ wallet: WalletRecord; transactions: WalletTransaction[] }>('/api/driver/wallet').catch(() => ({ wallet: null, transactions: [] })),
        apiRequest<{ tickets: SupportTicket[] }>('/api/support/tickets').catch(() => ({ tickets: [] })),
        apiRequest<{ notifications: Array<{ id: number; titleAr: string; titleEn: string; bodyAr: string; bodyEn: string; isRead: boolean; createdAt: string }> }>('/api/notifications').catch(() => ({ notifications: [] })),
        apiRequest<{ sessions: Array<{ id: number; userAgent?: string | null; ipAddress?: string | null; createdAt: string; revokedAt?: string | null }> }>('/api/auth/sessions').catch(() => ({ sessions: [] })),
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
      setNotifications(notifRes.notifications ?? []);
      setSessionsList((sessRes.sessions ?? []).filter((s) => !s.revokedAt).slice(0, 5));
      setBioAvail(bio);
    } catch (e) {
      setErrBanner((e as Error).message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onDriverUpdated, syncQueuesAndHealth]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    return subscribeRealtimeEvents((eventName) => {
      if (
        eventName === 'driver:offer_created' ||
        eventName === 'driver:offer_expired' ||
        eventName === 'order:status_changed' ||
        eventName === 'order:reassigned' ||
        eventName === 'order:message_created' ||
        eventName === 'kyc:updated' ||
        eventName === 'notification:created'
      ) {
        invalidateApiCache('/api/driver/');
        invalidateApiCache('/api/notifications');
        loadAll().catch(() => {});
        if (chatOrder && eventName === 'order:message_created') {
          apiRequest<{ messages: OrderMessage[] }>(`/api/orders/${chatOrder.id}/messages`)
            .then((r) => setChatMessages(r.messages ?? []))
            .catch(() => {});
        }
      }
    });
  }, [chatOrder, loadAll]);

  useEffect(() => {
    if (!driver.isOnline && activeOrders.length === 0) return;
    const timer = setInterval(() => {
      loadAll().catch(() => {});
      if (chatOrder) {
        apiRequest<{ messages: OrderMessage[] }>(`/api/orders/${chatOrder.id}/messages`)
          .then((r) => setChatMessages(r.messages ?? []))
          .catch(() => {});
      }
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

  // Honest GPS freshness check (never fabricates live coordinates)
  const gpsAgeMinutes = driver.lastLocationAt
    ? Math.max(0, Math.round((Date.now() - new Date(driver.lastLocationAt).getTime()) / 60000))
    : null;
  const gpsIsStale = gpsAgeMinutes === null || gpsAgeMinutes > 2;

  const openExternalMap = (lat: number, lng: number, label: string) => {
    const url = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
    Linking.openURL(url).catch(() => {
      setOkBanner(`${label}: ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
    });
  };

  const syncSingleGpsFix = async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setErrBanner(t('صلاحية الموقع الجغرافي غير مفعّلة.', 'GPS permission not granted.'));
        return;
      }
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
      setErrBanner(t('تعذر قراءة إحداثيات GPS الحالية من الجهاز.', 'Unable to read live GPS fix from device.'));
    }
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

  const acceptOffer = async (offerId: number) => {
    setErrBanner('');
    try {
      await apiRequest(`/api/driver/offers/${offerId}/accept`, { method: 'POST', idempotencyKey: `acc_${offerId}_${Date.now()}` });
      setOffers((prev) => prev.filter((o) => o.id !== offerId));
      invalidateApiCache('/api/driver/');
      setOkBanner(t('تم قبول العرض وإسناد الطلب إليك!', 'Offer accepted! Delivery assigned.'));
      setTab('tasks');
      await loadAll();
    } catch (e) {
      setErrBanner((e as Error).message);
    }
  };

  const confirmRejectOffer = async () => {
    if (!rejectOfferId) return;
    const declinedId = rejectOfferId;
    try {
      await apiRequest(`/api/driver/offers/${declinedId}/reject`, {
        method: 'POST',
        body: { reason: rejectReason.trim() || 'Busy on another route' },
      });
      setOffers((prev) => prev.filter((o) => o.id !== declinedId));
      invalidateApiCache('/api/driver/');
      setRejectOfferId(null);
      setRejectReason('');
      await loadAll();
    } catch (e) {
      setErrBanner((e as Error).message);
    }
  };

  const sendMilestone = async (orderId: number, milestone: 'ARRIVED_AT_STORE' | 'ARRIVED_AT_CUSTOMER') => {
    const idempotencyKey = `ms_${orderId}_${milestone}_${Date.now()}`;
    try {
      await apiRequest(`/api/driver/orders/${orderId}/milestone`, {
        method: 'POST',
        body: { milestone },
        idempotencyKey,
      });
      setOkBanner(
        milestone === 'ARRIVED_AT_STORE'
          ? t('تم تسجيل الوصول للمتجر بنجاح.', 'Marked Arrived at Store.')
          : t('تم إشعار العميل بوصولك للموقع.', 'Customer notified of your arrival.'),
      );
      await loadAll();
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'OFFLINE' || e.code === 'TIMEOUT')) {
        await enqueueOfflineAction({
          path: `/api/driver/orders/${orderId}/milestone`,
          method: 'POST',
          body: { milestone },
          idempotencyKey,
        });
        setQueueCounts(await getOfflineQueueCounts());
        setOkBanner(t('انقطع الاتصال — تم حفظ التحديث في طابور المزامنة.', 'Offline — update queued.'));
      } else {
        setErrBanner((e as Error).message);
      }
    }
  };

  const advanceOrderStatus = async (orderId: number, status: 'PICKED_UP' | 'ON_THE_WAY', proofPhotoUrl?: string) => {
    const idempotencyKey = `st_${orderId}_${status}_${Date.now()}`;
    const body = { status, proofOfDeliveryUrl: proofPhotoUrl || undefined };
    try {
      await apiRequest(`/api/driver/orders/${orderId}/status`, {
        method: 'POST',
        body,
        idempotencyKey,
      });
      setPickupOrderModal(null);
      setPickupProofUrl('');
      setOkBanner(t('تم تحديث حالة التوصيل بنجاح.', 'Order status updated cleanly.'));
      await loadAll();
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'OFFLINE' || e.code === 'TIMEOUT')) {
        await enqueueOfflineAction({
          path: `/api/driver/orders/${orderId}/status`,
          method: 'POST',
          body,
          idempotencyKey,
        });
        setPickupOrderModal(null);
        setQueueCounts(await getOfflineQueueCounts());
        setOkBanner(t('انقطع الاتصال — حُفظ تحديث الحالة وسيُرسل عند عودة الشبكة.', 'Offline — status queued.'));
      } else {
        setErrBanner((e as Error).message);
      }
    }
  };

  const uploadPhotoHelper = async (
    entityType: string,
    onUploaded: (url: string) => void,
    setBusy: (v: boolean) => void,
    source: 'gallery' | 'camera' = 'gallery',
  ) => {
    const perm =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setErrBanner(
        source === 'camera'
          ? t('يرجى السماح بصلاحية الكاميرا لتصوير الإثبات.', 'Enable camera permission to capture proof photo.')
          : t('يرجى السماح بصلاحية الصور لإرفاق الإثبات.', 'Enable photo permission to upload proof.'),
      );
      return;
    }
    const picked =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], base64: true, quality: 0.7 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.7 });
    if (picked.canceled || !picked.assets?.[0]?.base64) return;
    setBusy(true);
    try {
      const up = await apiRequest<{ fileUrl: string }>('/api/uploads', {
        method: 'POST',
        body: { filename: `proof-${Date.now()}.jpg`, dataBase64: picked.assets[0].base64, entityType },
      });
      onUploaded(up.fileUrl);
      setOkBanner(t('تم رفع صورة الإثبات وتأكيدها من الخادم بنجاح.', 'Proof photo uploaded & verified by server.'));
    } catch (e) {
      setErrBanner((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const completeDelivery = async () => {
    if (!deliverOrderModal) return;
    const idempotencyKey = `deliv_${deliverOrderModal.id}_${Date.now()}`;
    const body = {
      status: 'DELIVERED',
      deliveryOtp: otpInput.trim() || undefined,
      proofOfDeliveryUrl: proofUrl || undefined,
    };
    try {
      await apiRequest(`/api/driver/orders/${deliverOrderModal.id}/status`, {
        method: 'POST',
        body,
        idempotencyKey,
      });
      setDeliverOrderModal(null);
      setOtpInput('');
      setProofUrl('');
      setOkBanner(t('تم تسليم الطلب وإضافة مستحقاتك للمحفظة بنجاح!', 'Order DELIVERED & driver earnings credited!'));
      await loadAll();
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'OFFLINE' || e.code === 'TIMEOUT')) {
        await enqueueOfflineAction({
          path: `/api/driver/orders/${deliverOrderModal.id}/status`,
          method: 'POST',
          body,
          idempotencyKey,
        });
        setDeliverOrderModal(null);
        setQueueCounts(await getOfflineQueueCounts());
        setOkBanner(t('انقطع الاتصال — تم حفظ إتمام التسليم للمزامنة التلقائية.', 'Offline — delivery completion queued.'));
      } else {
        setErrBanner((e as Error).message);
      }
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

  const commitProfileUpdate = async () => {
    try {
      const res = await apiRequest<{ user: AuthUser }>('/api/auth/profile', {
        method: 'PATCH',
        body: { fullName: profileForm.fullName.trim(), phone: profileForm.phone.trim() },
      });
      if (onUserUpdated) onUserUpdated(res.user);
      setEditingProfile(false);
      setProfileVerifyOpen(false);
      setProfileVerifyPass('');
      setOkBanner(t('تم تحديث بيانات المندوب بنجاح بعد التحقق الأمني.', 'Driver profile updated cleanly.'));
    } catch (e) {
      setErrBanner((e as Error).message);
    }
  };

  const saveProfileEdits = async () => {
    if (!profileForm.fullName.trim()) return;
    if (bioAvail?.hardwareSupported && bioAvail.isEnrolled) {
      const ok = await authenticateWithDeviceBiometrics(
        t('أكّد بالبصمة لتعديل بيانات المندوب في وِصَال', 'Confirm with biometrics to edit driver profile'),
      );
      if (!ok) {
        setErrBanner(t('تم إلغاء التحقق بالبصمة.', 'Biometric check cancelled.'));
        return;
      }
      await commitProfileUpdate();
      return;
    }
    setProfileVerifyOpen(true);
  };

  const confirmProfileWithPassword = async () => {
    if (!profileVerifyPass) {
      setErrBanner(t('أدخل كلمة المرور الحالية للتأكيد.', 'Enter current password to confirm.'));
      return;
    }
    try {
      await apiRequest('/api/auth/login', {
        method: 'POST',
        body: { identifier: user.email, password: profileVerifyPass, expectedPortal: 'DRIVER_APP', rememberMe: true },
      });
      await commitProfileUpdate();
    } catch (e) {
      setErrBanner((e as Error).message);
    }
  };

  const submitTicket = async () => {
    if (!ticketForm.subject.trim() || !ticketForm.message.trim()) return;
    try {
      await apiRequest('/api/support/tickets', {
        method: 'POST',
        body: {
          orderId: ticketForm.orderId ?? undefined,
          subject: ticketForm.subject.trim(),
          message: ticketForm.message.trim(),
          priority: 'HIGH',
        },
      });
      setTicketForm({ subject: '', message: '', orderId: null });
      setOkBanner(t('تم إرسال التذكرة لإدارة الأسطول.', 'Fleet support ticket submitted.'));
      await loadAll();
    } catch (e) {
      setErrBanner((e as Error).message);
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: c.headerBg }]} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={c.headerBg} />

      <View style={[styles.header, { backgroundColor: c.headerBg }]}>
        <View style={styles.headerActions}>
          <Pressable
            onPress={onToggleTheme}
            accessibilityRole="button"
            accessibilityLabel={t('تبديل المظهر', 'Toggle theme')}
            style={styles.headerIconBtn}
          >
            <Ionicons name={themeMode === 'dark' ? 'sunny-outline' : 'moon-outline'} size={18} color="#E8C962" />
          </Pressable>
          <Pressable
            onPress={onToggleLang}
            accessibilityRole="button"
            accessibilityLabel={t('تبديل اللغة', 'Switch language')}
            style={styles.headerIconBtn}
          >
            <Text style={{ color: '#F5F4F0', fontSize: 11, fontWeight: '800' }}>{isAr ? 'EN' : 'ع'}</Text>
          </Pressable>
          <Pressable
            onPress={() => setNotifModalOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={t('الإشعارات', 'Notifications')}
            style={styles.headerIconBtn}
          >
            <Ionicons name="notifications-outline" size={19} color="#E8C962" />
            {notifications.filter((n) => !n.isRead).length > 0 ? (
              <View style={styles.headerBadge}>
                <Text style={styles.headerBadgeText}>
                  {notifications.filter((n) => !n.isRead).length > 99 ? '99+' : notifications.filter((n) => !n.isRead).length}
                </Text>
              </View>
            ) : null}
          </Pressable>
          <Pressable
            onPress={toggleOnline}
            style={[
              styles.onlineBtn,
              driver.isOnline
                ? { backgroundColor: 'rgba(34,197,94,0.18)', borderColor: '#4ADE80' }
                : { backgroundColor: 'rgba(255,255,255,0.08)', borderColor: 'rgba(255,255,255,0.2)' },
            ]}
          >
            <Ionicons
              name={driver.isOnline ? 'radio-button-on' : 'pause-circle-outline'}
              size={14}
              color={driver.isOnline ? '#4ADE80' : '#CBD5E1'}
            />
            <Text style={[styles.onlineBtnText, { color: driver.isOnline ? '#86EFAC' : '#E2E8F0' }]}>
              {driver.isOnline ? t('متاح', 'ONLINE') : t('متوقف', 'OFF')}
            </Text>
          </Pressable>
        </View>
        <View style={{ alignItems: isAr ? 'flex-end' : 'flex-start', flex: 1 }}>
          <Text style={[styles.brand, { color: c.goldBright }]} numberOfLines={1}>{t('وِصَال للمندوب', 'WESAL DRIVER')}</Text>
          <Text style={styles.sub} numberOfLines={1}>
            {user.fullName} · ★ {driver.ratingAvg}
          </Text>
        </View>
      </View>

      {!serverOnline || queueCounts.gps > 0 || queueCounts.actions > 0 ? (
        <View style={[styles.offlineBar, { backgroundColor: c.warningBg, borderBottomColor: c.border }]}>
          <Text style={{ color: c.warning, fontSize: 11, fontWeight: '700', flex: 1 }}>
            {!serverOnline
              ? t('انقطاع مؤقت في الشبكة — تم حفظ المواقع والإجراءات محلياً.', 'Offline — GPS & actions cached locally.')
              : t(`بانتظار المزامنة: ${queueCounts.gps} موقع · ${queueCounts.actions} إجراء`, `Queued: ${queueCounts.gps} GPS · ${queueCounts.actions} action(s)`)}
          </Text>
          <Pressable onPress={() => loadAll()} style={[styles.miniSyncBtn, { backgroundColor: c.obsidian }]}>
            <Text style={{ color: c.goldBright, fontSize: 11, fontWeight: '700' }}>{t('مزامنة', 'Sync')}</Text>
          </Pressable>
        </View>
      ) : null}

      {errBanner ? (
        <Pressable onPress={() => setErrBanner('')} style={[styles.errBox, { backgroundColor: c.dangerBg }]}>
          <Text style={[styles.errText, { color: c.danger }]}>{errBanner}</Text>
        </Pressable>
      ) : null}
      {okBanner ? (
        <Pressable onPress={() => setOkBanner('')} style={[styles.okBox, { backgroundColor: c.successBg }]}>
          <Text style={[styles.okText, { color: c.success }]}>{okBanner}</Text>
        </Pressable>
      ) : null}

      <View style={[styles.body, { backgroundColor: c.bg }]}>
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={c.gold} />
            <Text style={[styles.subText, { color: c.muted }]}>{t('جاري تهيئة رادار المندوب...', 'Loading Driver Cockpit...')}</Text>
          </View>
        ) : tab === 'radar' ? (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollPad}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadAll(); }} />}
          >
            <View style={[styles.gpsCard, { backgroundColor: c.panel, borderColor: c.border }]}>
              <View style={styles.rowBetween}>
                <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  <Ionicons name="radio-outline" size={18} color={driver.isOnline ? c.success : c.goldTextOnBg} />
                  <Text style={[styles.cardTitle, { color: c.ink }]}>{t('رادار الطلبات والتتبع الميداني', 'Dispatch Radar & Live GPS')}</Text>
                </View>
                <Text style={[styles.badgeGold, { backgroundColor: c.obsidian, color: !gpsIsStale ? c.success : c.warning }]}>
                  {bgGpsActive
                    ? t('خلفي نشط', 'BG Active')
                    : !gpsIsStale
                      ? t('GPS حديث', 'Live GPS')
                      : t('GPS قديم', 'Stale GPS')}
                </Text>
              </View>
              <Text style={[styles.subText, { color: c.muted }]}>
                {driver.currentLat !== null
                  ? `${t('آخر إحداثي مسجل:', 'Last recorded GPS:')} ${driver.currentLat.toFixed(5)}, ${driver.currentLng?.toFixed(5)} (${
                      gpsAgeMinutes === 0 ? t('الآن', 'just now') : t(`منذ ${gpsAgeMinutes} دقيقة`, `${gpsAgeMinutes}m ago`)
                    })`
                  : t('لم يتم التقاط إحداثيات GPS بعد — اضغط تحديث لتسجيل موقعك الفعلي.', 'No GPS fix recorded yet — tap sync below.')}
              </Text>
              {gpsIsStale ? (
                <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="warning-outline" size={14} color={c.warning} />
                  <Text style={{ color: c.warning, fontSize: 11, fontWeight: '700', flex: 1 }}>
                    {t('تنبيه أمان: الإحداثيات أقدم من دقيقتين — لن يظهر موقعك للعملاء كموقع حي حتى التحديث.', 'Warning: GPS fix is >2 min old; clients see staleness notice.')}
                  </Text>
                </View>
              ) : null}
              <Pressable onPress={syncSingleGpsFix} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong, flexDirection: isAr ? 'row-reverse' : 'row', justifyContent: 'center', gap: 6 }]}>
                <Ionicons name="locate-outline" size={15} color={c.goldBright} />
                <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>{t('تحديث موقعي GPS الآن', 'Sync My GPS Now')}</Text>
              </Pressable>
            </View>

            <Text style={[styles.sectionTitle, { color: c.ink }]}>
              {t('العروض الواردة لك الآن', 'Incoming Delivery Offers')} ({offers.length})
            </Text>

            {offers.length === 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: c.panel, borderColor: c.border, alignItems: 'center', gap: 8 }]}>
                <Ionicons name={driver.isOnline ? 'navigate-circle-outline' : 'power-outline'} size={32} color={driver.isOnline ? c.goldTextOnBg : c.muted} />
                <Text style={[styles.subText, { color: c.muted, textAlign: 'center' }]}>
                  {driver.isOnline
                    ? t('لا توجد طلبات جديدة حالياً — الرادار يراقب الطلبات الجاهزة من المطاعم تلقائياً.', 'No new delivery offers right now — radar is listening for ready orders.')
                    : t('لا توجد طلبات جديدة حالياً — فعّل حالة "متصل الآن" بالأعلى لاستقبال العروض.', 'No new delivery offers right now — switch ONLINE above to receive offers.')}
                </Text>
              </View>
            ) : (
              offers.map((of) => (
                <View key={of.id} style={[styles.offerCard, { backgroundColor: c.panel, borderColor: c.gold }]}>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.offerTitle, { color: c.goldTextOnBg }]}>#{of.order?.orderNumber || of.orderId}</Text>
                    <Text style={[styles.earnBadge, { color: c.success }]}>
                      {t('ربحك:', 'Earning:')} {formatYER(of.order?.driverEarning, lang)}
                    </Text>
                  </View>
                  <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons name="storefront-outline" size={14} color={c.goldTextOnBg} />
                    <Text style={[styles.subText, { color: c.ink, fontWeight: '700', flex: 1 }]}>
                      {of.store ? (isAr ? of.store.nameAr : of.store.nameEn) : '—'}
                    </Text>
                  </View>
                  <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons name="location-outline" size={14} color={c.muted} />
                    <Text style={[styles.subText, { color: c.muted, flex: 1 }]}>
                      {of.order?.deliveryAddressText || '—'}
                    </Text>
                  </View>
                  <View style={styles.rowGap}>
                    <Pressable onPress={() => acceptOffer(of.id)} style={[styles.goldBtn, { flex: 1, backgroundColor: c.gold }]}>
                      <Text style={[styles.goldBtnText, { color: c.obsidian }]}>{t('قبول الطلب الآن', 'Accept Offer')}</Text>
                    </Pressable>
                    <Pressable onPress={() => setRejectOfferId(of.id)} style={[styles.rejectBtn, { backgroundColor: c.dangerBg }]}>
                      <Text style={[styles.rejectBtnText, { color: c.danger }]}>{t('رفض', 'Decline')}</Text>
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
            <Text style={[styles.sectionTitle, { color: c.ink }]}>
              {t('المهام الجارية قيد التوصيل', 'Active Delivery Tasks')} ({activeOrders.length})
            </Text>

            {activeOrders.length === 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: c.panel, borderColor: c.border, alignItems: 'center', gap: 8 }]}>
                <Ionicons name="briefcase-outline" size={30} color={c.muted} />
                <Text style={[styles.subText, { color: c.muted }]}>{t('لا توجد مهام توصيل جارية حالياً.', 'No active deliveries assigned right now.')}</Text>
              </View>
            ) : (
              activeOrders.map((ord) => {
                const steps = [
                  { key: 'COURIER_ASSIGNED', ar: 'إسناد', en: 'Assigned' },
                  { key: 'PICKED_UP', ar: 'استلام + صورة', en: 'Picked Up' },
                  { key: 'ON_THE_WAY', ar: 'في الطريق', en: 'En Route' },
                  { key: 'DELIVERED', ar: 'تسليم + OTP', en: 'Delivered' },
                ];
                const activeIdx = Math.max(0, steps.findIndex((s) => s.key === ord.status));
                const statusLabelMap: Record<string, string> = {
                  COURIER_ASSIGNED: t('تم الإسناد — بانتظار الاستلام', 'Assigned'),
                  PICKED_UP: t('تم الاستلام من المتجر', 'Picked Up'),
                  ON_THE_WAY: t('في الطريق للعميل', 'On The Way'),
                  DELIVERED: t('تم التسليم', 'Delivered'),
                };
                return (
                <View key={ord.id} style={[styles.offerCard, { backgroundColor: c.panel, borderColor: c.gold }]}>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.offerTitle, { color: c.goldTextOnBg }]}>#{ord.orderNumber}</Text>
                    <Text style={[styles.badgeGold, { backgroundColor: c.obsidian, color: c.goldBright }]}>
                      {statusLabelMap[ord.status] || ord.status}
                    </Text>
                  </View>
                  <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', gap: 6, marginVertical: 4 }}>
                    {steps.map((st, idx) => {
                      const done = idx <= activeIdx;
                      return (
                        <View
                          key={st.key}
                          style={{
                            flex: 1,
                            paddingVertical: 5,
                            paddingHorizontal: 4,
                            borderRadius: 8,
                            alignItems: 'center',
                            backgroundColor: done ? c.obsidian : c.panelAlt,
                            borderWidth: 1,
                            borderColor: done ? c.goldBright : c.border,
                          }}
                        >
                          <Text style={{ fontSize: 10, fontWeight: '800', color: done ? c.goldBright : c.muted }}>
                            {isAr ? st.ar : st.en}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                  <Text style={[styles.subText, { color: c.muted }]}>
                    {t('من (الاستلام):', 'Pickup Store:')} {ord.store ? (isAr ? ord.store.nameAr : ord.store.nameEn) : '—'}
                  </Text>
                  <Text style={[styles.subText, { color: c.muted }]}>
                    {t('إلى (مكان التسليم):', 'Dropoff Location:')} {ord.deliveryAddressText}
                  </Text>
                  <Text style={[styles.earnBadge, { color: c.success }]}>
                    {t('التحصيل:', 'Total:')} {formatYER(ord.totalAmount, lang)} ({ord.paymentMethod}) · {t('أرباحك:', 'Earning:')}{' '}
                    {formatYER(ord.driverEarning, lang)}
                  </Text>
                  <Text style={[styles.subText, { color: c.muted }]}>
                    {t(
                      'توثيق المهمة: صورة استلام من المتجر + صورة تسليم ورمز OTP عند العميل.',
                      'Proof required: Store pickup photo + Customer dropoff photo & OTP.',
                    )}
                  </Text>

                  <View style={styles.actionsGrid}>
                    <Pressable onPress={() => sendMilestone(ord.id, 'ARRIVED_AT_STORE')} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}>
                      <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('وصلت للمتجر', 'At Store')}</Text>
                    </Pressable>
                    {ord.status === 'COURIER_ASSIGNED' ? (
                      <Pressable onPress={() => { setPickupOrderModal(ord); setPickupProofUrl(''); }} style={[styles.goldBtn, { backgroundColor: c.gold }]}>
                        <Text style={[styles.goldBtnText, { color: c.obsidian }]}>{t('استلام الطلب + إثبات', 'Pickup + Proof')}</Text>
                      </Pressable>
                    ) : null}
                    {ord.status === 'PICKED_UP' ? (
                      <Pressable onPress={() => advanceOrderStatus(ord.id, 'ON_THE_WAY')} style={[styles.goldBtn, { backgroundColor: c.gold }]}>
                        <Text style={[styles.goldBtnText, { color: c.obsidian }]}>{t('أنا في الطريق', 'On The Way')}</Text>
                      </Pressable>
                    ) : null}
                    <Pressable onPress={() => sendMilestone(ord.id, 'ARRIVED_AT_CUSTOMER')} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}>
                      <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('وصلت للعميل', 'At Customer')}</Text>
                    </Pressable>
                    <Pressable onPress={() => openChat(ord)} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}>
                      <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('محادثة الطلب', 'Chat')}</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        setTicketForm({
                          orderId: ord.id,
                          subject: t(`مساعدة ميدانية في الطلب #${ord.orderNumber}`, `Courier Help #${ord.orderNumber}`),
                          message: '',
                        });
                        setTab('account');
                      }}
                      style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}
                    >
                      <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>{t('بلاغ دعم للطلب', 'Order Support')}</Text>
                    </Pressable>
                    {ord.store?.lat ? (
                      <Pressable
                        onPress={() => openExternalMap(ord.store!.lat, ord.store!.lng, t('موقع المتجر', 'Store'))}
                        style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}
                      >
                        <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('خريطة المتجر ↗', 'Store Map ↗')}</Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      onPress={() => openExternalMap(Number.isFinite(ord.deliveryLat) ? ord.deliveryLat : 15.3694, Number.isFinite(ord.deliveryLng) ? ord.deliveryLng : 44.2066, t('موقع العميل', 'Customer'))}
                      style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}
                    >
                      <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('خريطة العميل ↗', 'Dropoff Map ↗')}</Text>
                    </Pressable>
                  </View>

                  <Pressable onPress={() => setDeliverOrderModal(ord)} style={[styles.deliverBtn, { backgroundColor: c.success, flexDirection: isAr ? 'row-reverse' : 'row', justifyContent: 'center', gap: 6 }]}>
                    <Ionicons name="checkmark-done-circle-outline" size={18} color={c.obsidian} />
                    <Text style={[styles.deliverBtnText, { color: c.obsidian }]}>{t('إتمام التسليم (OTP + صورة إثبات)', 'Complete Delivery (OTP + Proof)')}</Text>
                  </Pressable>
                </View>
                );
              })
            )}

            {historyOrders.length > 0 ? (
              <>
                <Text style={[styles.sectionTitle, { color: c.ink }]}>{t('سجل التسليمات المكتملة', 'Completed Deliveries')}</Text>
                {historyOrders.slice(0, 6).map((h) => (
                  <View key={h.id} style={[styles.card, { backgroundColor: c.panel, borderColor: c.border }]}>
                    <View style={styles.rowBetween}>
                      <Text style={[styles.cardTitle, { color: c.ink }]}>#{h.orderNumber}</Text>
                      <Text style={[styles.earnBadge, { color: c.success }]}>+{formatYER(h.driverEarning, lang)}</Text>
                    </View>
                    <Text style={[styles.subText, { color: c.muted }]}>{h.deliveryAddressText}</Text>
                  </View>
                ))}
              </>
            ) : null}
          </ScrollView>
        ) : tab === 'earnings' ? (
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad}>
            <Text style={[styles.sectionTitle, { color: c.ink }]}>{t('الأرباح ومحفظة المندوب', 'Courier Earnings & Wallet')}</Text>

            <View style={[styles.walletCard, { backgroundColor: c.obsidian, borderColor: c.gold }]}>
              <Text style={styles.sub}>{t('الرصيد المتاح في المحفظة', 'Available Wallet Balance')}</Text>
              <Text style={[styles.walletBal, { color: c.goldBright }]}>{formatYER(wallet?.balance ?? 0, lang)}</Text>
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

            <View style={[styles.card, { backgroundColor: c.panel, borderColor: c.border }]}>
              <Text style={[styles.cardTitle, { color: c.ink }]}>{t('حركات المحفظة', 'Recent Ledger Transactions')}</Text>
              {walletTxs.length === 0 ? (
                <Text style={[styles.subText, { color: c.muted }]}>{t('لا توجد حركات مالية بعد.', 'No wallet transactions yet.')}</Text>
              ) : (
                walletTxs.slice(0, 10).map((tx) => (
                  <View key={tx.id} style={[styles.txRow, { borderTopColor: c.border }]}>
                    <Text style={[styles.cardTitle, { color: c.ink }]}>{tx.type}</Text>
                    <Text style={[styles.earnBadge, { color: c.success }]}>{formatYER(tx.amount, lang)}</Text>
                  </View>
                ))
              )}
            </View>
          </ScrollView>
        ) : (
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad}>
            <Text style={[styles.sectionTitle, { color: c.ink }]}>{t('ملف المندوب والأمان والدعم', 'Driver Profile, Biometrics & Support')}</Text>

            <View style={[styles.card, { backgroundColor: c.panel, borderColor: c.border }]}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { color: c.ink }]}>{user.fullName}</Text>
                  <Text style={[styles.subText, { color: c.muted }]}>{user.email} · {user.phone}</Text>
                  <Text style={[styles.earnBadge, { color: c.success, marginTop: 4 }]}>
                    {driver.vehicleType} · {driver.plateNumber} · {driver.verificationStatus}
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    setProfileForm({ fullName: user.fullName, phone: user.phone || '' });
                    setEditingProfile((v) => !v);
                  }}
                >
                  <Text style={{ color: c.goldTextOnBg, fontWeight: '800', fontSize: 12 }}>
                    {editingProfile ? t('إلغاء', 'Cancel') : t('تعديل', 'Edit')}
                  </Text>
                </Pressable>
              </View>
              {editingProfile ? (
                <View style={{ gap: 8, marginTop: 6 }}>
                  <TextInput
                    value={profileForm.fullName}
                    onChangeText={(v) => setProfileForm({ ...profileForm, fullName: v })}
                    placeholder={t('الاسم الكامل', 'Full Name')}
                    placeholderTextColor="#8E94A0"
                    style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                  />
                  <TextInput
                    value={profileForm.phone}
                    onChangeText={(v) => setProfileForm({ ...profileForm, phone: v })}
                    placeholder={t('رقم الجوال', 'Phone')}
                    placeholderTextColor="#8E94A0"
                    style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
                  />
                  <Pressable onPress={saveProfileEdits} style={[styles.goldBtn, { backgroundColor: c.gold }]}>
                    <Text style={[styles.goldBtnText, { color: c.obsidian }]}>{t('تأكيد وحفظ بالبصمة', 'Verify & Save Profile')}</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>

            <View style={[styles.card, { backgroundColor: c.panel, borderColor: c.border }]}>
              <Text style={[styles.cardTitle, { color: c.ink }]}>{t('البصمة وحفظ تسجيل الدخول', 'Biometric Lock & Session Security')}</Text>
              <Text style={[styles.subText, { color: c.muted }]}>
                {bioAvail?.enrolledCred
                  ? t('البصمة مفعّلة للدخول السريع واستعادة كلمة المرور.', 'Fingerprint / Face ID active on this device.')
                  : t('فعّل البصمة للدخول السريع والآمن في ثوانٍ.', 'Enable Fingerprint / Face ID for rapid sign-in.')}
              </Text>
              <Pressable onPress={handleToggleBiometric} style={[styles.goldBtn, { backgroundColor: c.gold }]}>
                <Text style={[styles.goldBtnText, { color: c.obsidian }]}>
                  {bioAvail?.enrolledCred ? t('إلغاء ربط البصمة', 'Disable Biometrics') : t('تفعيل البصمة الآن', 'Enable Biometrics')}
                </Text>
              </Pressable>
            </View>

            <View style={[styles.card, { backgroundColor: c.panel, borderColor: c.border }]}>
              <Text style={[styles.cardTitle, { color: c.ink }]}>{t('فريق الدعم الفني وتذاكر الأسطول', 'Technical Support & Fleet Tickets')}</Text>
              <Text style={[styles.subText, { color: c.muted }]}>
                {isAr ? SUPPORT_ATTRIBUTION_AR : SUPPORT_ATTRIBUTION_EN}
              </Text>
              <View style={styles.rowGap}>
                <Pressable onPress={() => Linking.openURL(SUPPORT_TEL).catch(() => {})} style={[styles.secondaryBtn, { flex: 1, backgroundColor: c.obsidian, borderColor: c.gold }]}>
                  <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>📞 {SUPPORT_PHONE}</Text>
                </Pressable>
                <Pressable onPress={() => Linking.openURL(SUPPORT_WHATSAPP).catch(() => {})} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.success }]}>
                  <Text style={[styles.secondaryBtnText, { color: c.success }]}>{t('واتساب', 'WhatsApp')}</Text>
                </Pressable>
              </View>

              {ticketForm.orderId ? (
                <Text style={{ color: c.goldTextOnBg, fontSize: 12, fontWeight: '700' }}>
                  {t(`تذكرة مرتبطة بالطلب #${ticketForm.orderId}`, `Linked to Order #${ticketForm.orderId}`)}
                </Text>
              ) : null}
              <TextInput
                value={ticketForm.subject}
                onChangeText={(v) => setTicketForm({ ...ticketForm, subject: v })}
                placeholder={t('الموضوع', 'Subject')}
                placeholderTextColor="#8E94A0"
                style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
              />
              <TextInput
                value={ticketForm.message}
                onChangeText={(v) => setTicketForm({ ...ticketForm, message: v })}
                placeholder={t('التفاصيل...', 'Details...')}
                placeholderTextColor="#8E94A0"
                multiline
                style={[styles.input, { minHeight: 68, backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
              />
              <Pressable onPress={submitTicket} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}>
                <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>{t('إرسال لإدارة الأسطول', 'Submit Ticket')}</Text>
              </Pressable>
              {tickets.slice(0, 3).map((tk) => (
                <View key={tk.id} style={[styles.txRow, { borderTopColor: c.border }]}>
                  <Text style={[styles.subText, { color: c.muted }]}>#{tk.id} {tk.subject} ({tk.status})</Text>
                  {tk.adminReply ? <Text style={[styles.okText, { color: c.success }]}>{tk.adminReply}</Text> : null}
                </View>
              ))}
            </View>

            <View style={[styles.card, { backgroundColor: c.panel, borderColor: c.border }]}>
              <Text style={[styles.cardTitle, { color: c.ink }]}>{t('الأجهزة والجلسات النشطة', 'Active Sessions & Devices')} ({sessionsList.length})</Text>
              {sessionsList.map((s) => (
                <View key={s.id} style={[styles.txRow, { borderTopColor: c.border, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.subText, { color: c.ink }]} numberOfLines={1}>{s.userAgent || t('جهاز وِصَال', 'WESAL Device')}</Text>
                    <Text style={[styles.subText, { color: c.muted, fontSize: 11 }]}>{s.ipAddress || '—'} · {new Date(s.createdAt).toLocaleDateString(isAr ? 'ar-YE' : 'en-US')}</Text>
                  </View>
                  <Pressable
                    onPress={async () => {
                      await apiRequest(`/api/auth/sessions/${s.id}/revoke`, { method: 'POST' }).catch(() => {});
                      setSessionsList((prev) => prev.filter((x) => x.id !== s.id));
                      setOkBanner(t('تم إنهاء الجلسة بنجاح.', 'Session revoked.'));
                    }}
                  >
                    <Text style={{ color: c.danger, fontSize: 12, fontWeight: '700' }}>{t('إنهاء', 'Revoke')}</Text>
                  </Pressable>
                </View>
              ))}
            </View>

            <Pressable onPress={() => setDeleteOpen(true)} style={[styles.secondaryBtn, { borderColor: c.danger, backgroundColor: 'transparent' }]}>
              <Text style={[styles.secondaryBtnText, { color: c.danger }]}>{t('حذف الحساب نهائياً', 'Delete Account')}</Text>
            </Pressable>

            <Pressable onPress={onLogout} style={[styles.logoutBtn, { backgroundColor: c.dangerBg }]}>
              <Text style={[styles.logoutBtnText, { color: c.danger }]}>{t('تسجيل الخروج', 'Sign Out')}</Text>
            </Pressable>
          </ScrollView>
        )}
      </View>

      <View style={[styles.tabBar, { backgroundColor: c.tabBg, borderTopColor: c.border }]}>
        {(
          [
            { key: 'radar', ar: 'الرادار', en: 'Radar', icon: 'radio-outline', activeIcon: 'radio', badge: offers.length },
            { key: 'tasks', ar: 'المهام', en: 'Tasks', icon: 'bicycle-outline', activeIcon: 'bicycle', badge: activeOrders.length },
            { key: 'earnings', ar: 'الأرباح', en: 'Earnings', icon: 'wallet-outline', activeIcon: 'wallet' },
            { key: 'account', ar: 'حسابي', en: 'Profile', icon: 'person-outline', activeIcon: 'person' },
          ] as Array<{
            key: DriverTab;
            ar: string;
            en: string;
            icon: keyof typeof Ionicons.glyphMap;
            activeIcon: keyof typeof Ionicons.glyphMap;
            badge?: number;
          }>
        ).map((it) => {
          const active = tab === it.key;
          return (
            <Pressable key={it.key} onPress={() => setTab(it.key)} style={styles.tabBtn}>
              <View style={[styles.tabActiveBar, { backgroundColor: active ? c.gold : 'transparent' }]} />
              <View style={styles.tabIconWrap}>
                <Ionicons
                  name={active ? it.activeIcon : it.icon}
                  size={20}
                  color={active ? (c.mode === 'dark' ? c.goldBright : c.obsidian) : c.muted}
                />
                {it.badge && it.badge > 0 ? (
                  <View style={styles.tabBadge}>
                    <Text style={styles.tabBadgeText}>{it.badge > 99 ? '99+' : it.badge}</Text>
                  </View>
                ) : null}
              </View>
              <Text
                style={[
                  styles.tabBtnText,
                  {
                    color: active ? (c.mode === 'dark' ? c.goldBright : c.obsidian) : c.muted,
                    fontWeight: active ? '800' : '600',
                  },
                ]}
                numberOfLines={1}
              >
                {isAr ? it.ar : it.en}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Driver Notifications Center Modal */}
      <Modal visible={notifModalOpen} transparent animationType="slide" onRequestClose={() => setNotifModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setNotifModalOpen(false)} />
          <View style={[styles.modalSheet, { backgroundColor: c.panel, borderColor: c.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="notifications-outline" size={20} color={c.gold} />
                <Text style={[styles.cardTitle, { color: c.ink }]}>
                  {t('إشعارات المندوب والإنذارات', 'Driver Alerts & Notifications')} ({notifications.filter((n) => !n.isRead).length})
                </Text>
              </View>
              {notifications.some((n) => !n.isRead) ? (
                <Pressable
                  onPress={async () => {
                    await apiRequest('/api/notifications/read-all', { method: 'POST' }).catch(() => {});
                    setNotifications((prev) => prev.map((x) => ({ ...x, isRead: true })));
                  }}
                >
                  <Text style={{ color: c.goldTextOnBg, fontSize: 12, fontWeight: '700' }}>
                    {t('تعليم الكل كمقروء', 'Mark all read')}
                  </Text>
                </Pressable>
              ) : null}
            </View>
            <ScrollView style={{ maxHeight: 320 }} showsVerticalScrollIndicator={false}>
              {notifications.length === 0 ? (
                <View style={{ alignItems: 'center', paddingVertical: 28, gap: 8 }}>
                  <Ionicons name="notifications-off-outline" size={30} color={c.muted} />
                  <Text style={[styles.subText, { color: c.muted }]}>{t('لا توجد إشعارات جديدة حالياً.', 'No alerts right now.')}</Text>
                </View>
              ) : (
                notifications.slice(0, 20).map((n) => (
                  <Pressable
                    key={n.id}
                    onPress={async () => {
                      if (!n.isRead) {
                        await apiRequest(`/api/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});
                        setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
                      }
                    }}
                    style={[
                      styles.chatBubble,
                      {
                        borderColor: !n.isRead ? c.gold : c.border,
                        backgroundColor: !n.isRead ? 'rgba(212,175,55,0.12)' : c.panelAlt,
                      },
                    ]}
                  >
                    <Text style={{ color: !n.isRead ? c.goldTextOnBg : c.ink, fontSize: 13, fontWeight: '700' }}>
                      {isAr ? n.titleAr : n.titleEn}
                    </Text>
                    <Text style={[styles.subText, { color: c.muted, marginTop: 2 }]}>
                      {isAr ? n.bodyAr : n.bodyEn}
                    </Text>
                  </Pressable>
                ))
              )}
            </ScrollView>
            <Pressable onPress={() => setNotifModalOpen(false)} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}>
              <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>{t('إغلاق', 'Close')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Pickup Proof Modal */}
      <Modal visible={Boolean(pickupOrderModal)} transparent animationType="slide" onRequestClose={() => setPickupOrderModal(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: c.panel, borderColor: c.border }]}>
            <Text style={[styles.cardTitle, { color: c.ink }]}>
              {t('توثيق استلام الطلب من المتجر', 'Confirm Pickup Proof')} #{pickupOrderModal?.orderNumber}
            </Text>
            <View style={styles.rowGap}>
              <Pressable
                onPress={() => uploadPhotoHelper('PICKUP', setPickupProofUrl, setUploadingPickupProof, 'camera')}
                disabled={uploadingPickupProof}
                style={[styles.secondaryBtn, { flex: 1, backgroundColor: c.obsidian, borderColor: c.gold, flexDirection: 'row', gap: 6 }]}
              >
                <Ionicons name="camera-outline" size={16} color={c.goldBright} />
                <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>
                  {uploadingPickupProof ? t('جاري الرفع...', 'Uploading...') : t('تصوير بالكاميرا', 'Take Photo')}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => uploadPhotoHelper('PICKUP', setPickupProofUrl, setUploadingPickupProof, 'gallery')}
                disabled={uploadingPickupProof}
                style={[styles.secondaryBtn, { flex: 1, backgroundColor: c.obsidian, borderColor: c.borderStrong, flexDirection: 'row', gap: 6 }]}
              >
                <Ionicons name="image-outline" size={16} color="#FFFFFF" />
                <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('من المعرض', 'Gallery')}</Text>
              </Pressable>
            </View>
            {pickupProofUrl ? (
              <Text style={{ color: c.success, fontSize: 12, fontWeight: '700', textAlign: 'center' }}>
                {t('✓ تم رفع وتأكيد صورة الاستلام من الخادم', '✓ Pickup photo uploaded & verified')}
              </Text>
            ) : null}
            <View style={styles.rowGap}>
              <Pressable onPress={() => setPickupOrderModal(null)} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}>
                <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('إلغاء', 'Cancel')}</Text>
              </Pressable>
              <Pressable
                onPress={() => pickupOrderModal && advanceOrderStatus(pickupOrderModal.id, 'PICKED_UP', pickupProofUrl)}
                style={[styles.goldBtn, { flex: 1, backgroundColor: c.gold }]}
              >
                <Text style={[styles.goldBtnText, { color: c.obsidian }]}>{t('تأكيد استلام الطلب', 'Confirm Picked Up')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Profile Security Password Fallback Modal */}
      <Modal visible={profileVerifyOpen} transparent animationType="fade" onRequestClose={() => setProfileVerifyOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: c.panel, borderColor: c.border }]}>
            <Text style={[styles.cardTitle, { color: c.ink }]}>{t('تأكيد أمني قبل حفظ البيانات', 'Security Confirmation Required')}</Text>
            <TextInput
              value={profileVerifyPass}
              onChangeText={setProfileVerifyPass}
              secureTextEntry
              placeholder="••••••••"
              placeholderTextColor="#8E94A0"
              style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
            />
            <View style={styles.rowGap}>
              <Pressable onPress={() => { setProfileVerifyOpen(false); setProfileVerifyPass(''); }} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}>
                <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('إلغاء', 'Cancel')}</Text>
              </Pressable>
              <Pressable onPress={confirmProfileWithPassword} style={[styles.goldBtn, { flex: 1, backgroundColor: c.gold }]}>
                <Text style={[styles.goldBtnText, { color: c.obsidian }]}>{t('تأكيد وحفظ', 'Confirm & Save')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Reject Reason Modal */}
      <Modal visible={Boolean(rejectOfferId)} transparent animationType="fade" onRequestClose={() => setRejectOfferId(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: c.panel, borderColor: c.border }]}>
            <Text style={[styles.cardTitle, { color: c.ink }]}>{t('سبب رفض العرض', 'Decline Offer Reason')}</Text>
            <TextInput
              value={rejectReason}
              onChangeText={setRejectReason}
              placeholder={t('ازدحام مروري / بعيد جداً / غير متاح', 'Traffic / Too far / Unavailable')}
              placeholderTextColor="#8E94A0"
              style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
            />
            <View style={styles.rowGap}>
              <Pressable onPress={() => setRejectOfferId(null)} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}>
                <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('إلغاء', 'Cancel')}</Text>
              </Pressable>
              <Pressable onPress={confirmRejectOffer} style={[styles.rejectBtn, { flex: 1, backgroundColor: c.dangerBg }]}>
                <Text style={[styles.rejectBtnText, { color: c.danger }]}>{t('تأكيد الرفض', 'Confirm Decline')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Complete Delivery Modal (OTP & Proof Upload) */}
      <Modal visible={Boolean(deliverOrderModal)} transparent animationType="slide" onRequestClose={() => setDeliverOrderModal(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: c.panel, borderColor: c.border }]}>
            <Text style={[styles.cardTitle, { color: c.ink }]}>
              {t('تأكيد تسليم الطلب', 'Complete Delivery')} #{deliverOrderModal?.orderNumber}
            </Text>
            {deliverOrderModal ? (
              <View style={[styles.codBanner, { borderColor: c.gold }]}>
                <Text style={[styles.codBannerText, { color: c.goldTextOnBg }]}>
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
              placeholderTextColor="#8E94A0"
              style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
            />
            <View style={styles.rowGap}>
              <Pressable
                onPress={() => uploadPhotoHelper('DELIVERY', setProofUrl, setUploadingProof, 'camera')}
                disabled={uploadingProof}
                style={[styles.secondaryBtn, { flex: 1, backgroundColor: c.obsidian, borderColor: c.gold, flexDirection: 'row', gap: 6 }]}
              >
                <Ionicons name="camera-outline" size={16} color={c.goldBright} />
                <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>
                  {uploadingProof ? t('جاري الرفع...', 'Uploading...') : t('تصوير التسليم', 'Take Photo')}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => uploadPhotoHelper('DELIVERY', setProofUrl, setUploadingProof, 'gallery')}
                disabled={uploadingProof}
                style={[styles.secondaryBtn, { flex: 1, backgroundColor: c.obsidian, borderColor: c.borderStrong, flexDirection: 'row', gap: 6 }]}
              >
                <Ionicons name="image-outline" size={16} color="#FFFFFF" />
                <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('من المعرض', 'Gallery')}</Text>
              </Pressable>
            </View>
            {proofUrl ? (
              <Text style={{ color: c.success, fontSize: 12, fontWeight: '700', textAlign: 'center' }}>
                {t('✓ تم رفع وتأكيد صورة التسليم من الخادم', '✓ Delivery proof uploaded & verified')}
              </Text>
            ) : null}
            <View style={styles.rowGap}>
              <Pressable onPress={() => setDeliverOrderModal(null)} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}>
                <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('إلغاء', 'Cancel')}</Text>
              </Pressable>
              <Pressable onPress={completeDelivery} style={[styles.deliverBtn, { flex: 1, backgroundColor: c.success }]}>
                <Text style={[styles.deliverBtnText, { color: c.obsidian }]}>{t('اعتماد التسليم النهائي', 'Confirm Delivered')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Delete Account Confirmation Modal */}
      <Modal visible={deleteOpen} transparent animationType="fade" onRequestClose={() => setDeleteOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: c.panel, borderColor: c.danger }]}>
            <Text style={[styles.cardTitle, { color: c.danger }]}>{t('تأكيد حذف حساب المندوب', 'Confirm Driver Account Deletion')}</Text>
            <Text style={[styles.subText, { color: c.muted }]}>
              {t('سيتم تعطيل حسابك وإلغاء جميع الجلسات والبصمة بشكل فوري. اكتب DELETE للتأكيد.', 'Your account will be deactivated and all sessions revoked. Type DELETE to confirm.')}
            </Text>
            <TextInput
              value={deleteConfirmText}
              onChangeText={setDeleteConfirmText}
              autoCapitalize="characters"
              placeholder="DELETE"
              placeholderTextColor="#8E94A0"
              style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.danger, color: c.ink }]}
            />
            <View style={styles.rowGap}>
              <Pressable onPress={() => { setDeleteOpen(false); setDeleteConfirmText(''); }} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}>
                <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('إلغاء', 'Cancel')}</Text>
              </Pressable>
              <Pressable
                disabled={deletingAccount || deleteConfirmText.trim().toUpperCase() !== 'DELETE'}
                onPress={async () => {
                  setDeletingAccount(true);
                  try {
                    await apiRequest('/api/auth/account', { method: 'DELETE', body: { confirmText: deleteConfirmText.trim() } });
                    setDeleteOpen(false);
                    onLogout();
                  } catch (e) {
                    setErrBanner((e as Error).message);
                  } finally {
                    setDeletingAccount(false);
                  }
                }}
                style={[styles.rejectBtn, { flex: 1, backgroundColor: c.dangerBg, opacity: deleteConfirmText.trim().toUpperCase() === 'DELETE' ? 1 : 0.45 }]}
              >
                <Text style={[styles.rejectBtnText, { color: c.danger }]}>{deletingAccount ? t('جاري الحذف...', 'Deleting...') : t('تأكيد الحذف', 'Confirm Delete')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Chat Modal */}
      <Modal visible={Boolean(chatOrder)} transparent animationType="slide" onRequestClose={() => setChatOrder(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: c.panel, borderColor: c.border }]}>
            <Text style={[styles.cardTitle, { color: c.ink }]}>
              {t('محادثة الطلب', 'Order Chat')} #{chatOrder?.orderNumber}
            </Text>
            <ScrollView style={{ maxHeight: 220 }}>
              {chatMessages.length === 0 ? (
                <Text style={[styles.subText, { color: c.muted }]}>{t('لا توجد رسائل بعد.', 'No messages yet.')}</Text>
              ) : (
                chatMessages.map((m) => (
                  <View key={m.id} style={[styles.chatBubble, { backgroundColor: c.inputBg, borderColor: c.border }]}>
                    <Text style={[styles.earnBadge, { color: c.goldTextOnBg }]}>{m.senderName}</Text>
                    <Text style={{ color: c.ink, fontSize: 13 }}>{m.message}</Text>
                  </View>
                ))
              )}
            </ScrollView>
            <View style={styles.rowGap}>
              <TextInput
                value={chatDraft}
                onChangeText={setChatDraft}
                placeholder={t('اكتب رسالة للعميل أو المتجر...', 'Message customer or store...')}
                placeholderTextColor="#8E94A0"
                style={[styles.input, { flex: 1, backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
              />
              <Pressable onPress={sendChatMessage} style={[styles.goldBtn, { backgroundColor: c.gold }]}>
                <Text style={[styles.goldBtnText, { color: c.obsidian }]}>{t('إرسال', 'Send')}</Text>
              </Pressable>
            </View>
            <Pressable onPress={() => setChatOrder(null)} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}>
              <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>{t('إغلاق', 'Close')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  header: {
    backgroundColor: '#14171F',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? 8 : 4,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#232836',
  },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#D4AF37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBadgeText: { color: '#0E121A', fontSize: 10, fontWeight: '900' },
  onlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    height: 38,
    borderRadius: 11,
    borderWidth: 1,
  },
  onlineBtnText: { fontSize: 11, fontWeight: '800' },
  brand: { fontSize: 15, fontWeight: '800' },
  sub: { color: '#A3A8B4', fontSize: 11 },
  subText: { fontSize: 12 },
  offlineBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1 },
  miniSyncBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  errBox: { padding: 10 },
  errText: { fontSize: 12, fontWeight: '700', textAlign: 'center' },
  okBox: { padding: 10 },
  okText: { fontSize: 12, fontWeight: '700', textAlign: 'center' },
  body: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  scroll: { flex: 1 },
  scrollPad: { padding: 14, paddingBottom: 30, gap: 12 },
  gpsCard: { borderRadius: 16, padding: 14, borderWidth: 1, gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: 14, fontWeight: '800' },
  badgeGold: { fontSize: 11, fontWeight: '800', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  sectionTitle: { fontSize: 16, fontWeight: '800', marginTop: 4 },
  emptyCard: { borderRadius: 16, padding: 20, borderWidth: 1, alignItems: 'center' },
  offerCard: { borderRadius: 16, padding: 14, borderWidth: 1, gap: 8 },
  offerTitle: { fontSize: 15, fontWeight: '800' },
  earnBadge: { fontSize: 12, fontWeight: '800' },
  actionsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { borderRadius: 16, padding: 14, borderWidth: 1, gap: 8 },
  goldBtn: { borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14, alignItems: 'center' },
  goldBtnText: { fontSize: 12, fontWeight: '800' },
  secondaryBtn: { borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, alignItems: 'center', borderWidth: 1 },
  secondaryBtnText: { fontSize: 12, fontWeight: '700' },
  rejectBtn: { borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(248,113,113,0.4)' },
  rejectBtnText: { fontSize: 12, fontWeight: '800' },
  deliverBtn: { borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginTop: 4 },
  deliverBtnText: { fontSize: 13, fontWeight: '900' },
  walletCard: { borderRadius: 16, padding: 16, borderWidth: 1, gap: 10 },
  walletBal: { fontSize: 26, fontWeight: '900' },
  metricsRow: { flexDirection: 'row', gap: 8 },
  metricBox: { flex: 1, backgroundColor: '#1D222D', borderRadius: 12, padding: 10, alignItems: 'center' },
  metricVal: { color: '#FFFFFF', fontSize: 13, fontWeight: '800', marginTop: 2 },
  txRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderTopWidth: 1 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13 },
  logoutBtn: { borderRadius: 12, paddingVertical: 13, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(248,113,113,0.4)' },
  logoutBtnText: { fontSize: 13, fontWeight: '800' },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingTop: 2,
    paddingBottom: Platform.OS === 'android' ? 12 : 8,
    paddingHorizontal: 4,
  },
  tabBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 50, gap: 2 },
  tabActiveBar: { width: 26, height: 3, borderRadius: 2, marginBottom: 3 },
  tabIconWrap: { position: 'relative', alignItems: 'center', justifyContent: 'center' },
  tabBadge: {
    position: 'absolute',
    top: -4,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3,
    backgroundColor: '#C59B27',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBadgeText: { color: '#0E121A', fontSize: 9, fontWeight: '900' },
  tabBtnText: { fontSize: 10 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
  modalSheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, gap: 12, borderTopWidth: 1 },
  chatBubble: { borderRadius: 10, padding: 10, marginBottom: 6, borderWidth: 1 },
  codBanner: { backgroundColor: 'rgba(212,175,55,0.14)', borderRadius: 10, padding: 10, borderWidth: 1 },
  codBannerText: { fontSize: 13, fontWeight: '800', textAlign: 'center' },
  drawerRoot: { flex: 1, flexDirection: 'row', backgroundColor: 'rgba(0,0,0,0.52)' },
  drawerBackdrop: { flex: 1 },
  drawerPanel: { width: '78%', maxWidth: 320, padding: 18, paddingTop: 48, gap: 12, borderLeftWidth: 1 },
  drawerItem: { paddingVertical: 12, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1 },
  drawerSupportBox: { padding: 12, borderRadius: 12, borderWidth: 1, gap: 8, marginTop: 6 },
});
