import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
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
  getApiBaseUrl,
  getOfflineQueueCounts,
  invalidateApiCache,
  pingServerHealth,
  queueGpsPoint,
  readCachedGet,
  setCachedUser,
  subscribeConnectionState,
  subscribeRealtimeEvents,
  type RealtimeConnectionState,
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
  DriverSettlementItem,
  NotificationItem,
  NotificationPreferences,
  OrderMessage,
  SupportTicket,
  WalletRecord,
  WalletTransaction,
} from '../types';
import { AnimatedSideDrawer } from '../components/AnimatedSideDrawer';
import { LiveRouteMap } from '../components/LiveRouteMap';
import {
  isDriverSoundMuted,
  setDriverSoundMuted,
  triggerDriverAlertFeedback,
} from '../services/alertFeedback';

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
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errBanner, setErrBanner] = useState('');
  const [okBanner, setOkBanner] = useState('');
  const [serverOnline, setServerOnline] = useState(true);
  const [connState, setConnState] = useState<RealtimeConnectionState>('connecting');
  const [dataNetworkError, setDataNetworkError] = useState('');
  const [offersNetworkError, setOffersNetworkError] = useState('');
  const [queueCounts, setQueueCounts] = useState<{ gps: number; actions: number }>({ gps: 0, actions: 0 });
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notifModalOpen, setNotifModalOpen] = useState(false);
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [soundMuted, setSoundMuted] = useState(false);
  const [delayAlarmBanner, setDelayAlarmBanner] = useState<{
    orderId: number;
    orderNumber: string;
    title: string;
    body: string;
  } | null>(null);
  const [sendingDelayId, setSendingDelayId] = useState<number | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifCategory, setNotifCategory] = useState<'ALL' | 'ORDER' | 'DELAY' | 'OTHER'>('ALL');
  const [showNotifPrefs, setShowNotifPrefs] = useState(false);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>({
    ordersEnabled: true,
    delaysEnabled: true,
    chatEnabled: true,
    promotionsEnabled: true,
    walletEnabled: true,
    supportEnabled: true,
    systemAlertsEnabled: true,
    soundEnabled: true,
    pushEnabled: true,
  });

  const [bgGpsActive, setBgGpsActive] = useState(false);
  const [offers, setOffers] = useState<DriverDispatchOffer[]>([]);
  const [offerNowMs, setOfferNowMs] = useState(() => Date.now());
  const [activeOrders, setActiveOrders] = useState<DriverOrderRecord[]>([]);
  const [historyOrders, setHistoryOrders] = useState<DriverOrderRecord[]>([]);
  const [earnings, setEarnings] = useState<DriverEarningsSummary | null>(null);
  const [wallet, setWallet] = useState<WalletRecord | null>(null);
  const [walletTxs, setWalletTxs] = useState<WalletTransaction[]>([]);
  const [settlements, setSettlements] = useState<DriverSettlementItem[]>([]);
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutMethod, setPayoutMethod] = useState('BANK_TRANSFER');
  const [payoutAccount, setPayoutAccount] = useState('');
  const [requestingPayout, setRequestingPayout] = useState(false);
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
  const [profileForm, setProfileForm] = useState({ fullName: user.fullName, phone: user.phone || '', avatarUrl: user.avatarUrl || '' });
  const [profileVerifyOpen, setProfileVerifyOpen] = useState(false);
  const [profileVerifyPass, setProfileVerifyPass] = useState('');

  const [ticketForm, setTicketForm] = useState<{ subject: string; message: string; category: string; orderId?: number | null; photoUrl?: string }>({
    subject: '',
    message: '',
    category: 'FLEET',
    orderId: null,
    photoUrl: '',
  });
  const [uploadingTicketPhoto, setUploadingTicketPhoto] = useState(false);
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [issueModalOrder, setIssueModalOrder] = useState<DriverOrderRecord | null>(null);
  const [issueKind, setIssueKind] = useState<'TRAFFIC_CONGESTION' | 'KITCHEN_CONGESTION' | 'STORE_CLOSED' | 'ORDER_ISSUE'>('KITCHEN_CONGESTION');
  const [issueExtraMins, setIssueExtraMins] = useState<number>(10);
  const [issueNote, setIssueNote] = useState('');
  const [issuePhotoUrl, setIssuePhotoUrl] = useState('');
  const [uploadingIssuePhoto, setUploadingIssuePhoto] = useState(false);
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

  const loadAll = useCallback(async (forceFresh = true) => {
    // Non-blocking health & offline queue flush so offers & tasks open immediately
    syncQueuesAndHealth().catch(() => {});
    if (forceFresh) {
      await Promise.all([
        invalidateApiCache('/api/driver/'),
        invalidateApiCache('/api/notifications'),
        invalidateApiCache('/api/support/'),
      ]);
    }
    const reqOpts = { swr: !forceFresh };
    let offersFailedMsg = '';
    try {
      const [prof, offRes, earnRes, walRes, tktRes, notifRes, prefRes, sessRes, bio] = await Promise.all([
        apiRequest<{ driver: DriverProfile; activeOrders: DriverOrderRecord[]; historyOrders: DriverOrderRecord[] }>('/api/driver/profile', reqOpts),
        apiRequest<{ offers: DriverDispatchOffer[] }>('/api/driver/offers', reqOpts).catch((err) => {
          offersFailedMsg = (err as Error)?.message || 'تعذر تحميل العروض بسبب مشكلة في الشبكة.';
          return null;
        }),
        apiRequest<DriverEarningsSummary>('/api/driver/earnings', reqOpts).catch(() => null),
        apiRequest<{ wallet: WalletRecord; transactions: WalletTransaction[]; settlements?: DriverSettlementItem[] }>('/api/driver/wallet', reqOpts).catch(() => ({ wallet: null, transactions: [], settlements: [] })),
        apiRequest<{ tickets: SupportTicket[] }>('/api/support/tickets', reqOpts).catch(() => ({ tickets: [] })),
        apiRequest<{ notifications: NotificationItem[] }>('/api/notifications', reqOpts).catch(() => ({ notifications: [] })),
        apiRequest<{ preferences?: NotificationPreferences }>('/api/notifications/preferences', reqOpts).catch(() => ({ preferences: undefined })),
        apiRequest<{ sessions: Array<{ id: number; userAgent?: string | null; ipAddress?: string | null; createdAt: string; revokedAt?: string | null }> }>('/api/auth/sessions', reqOpts).catch(() => ({ sessions: [] })),
        checkBiometricAvailability().catch(() => null),
      ]);
      setDataNetworkError('');
      onDriverUpdated(prof.driver);
      setActiveOrders(prof.activeOrders ?? []);
      setHistoryOrders(prof.historyOrders ?? []);
      if (offRes) {
        setOffersNetworkError('');
        setOffers(offRes.offers ?? []);
      } else {
        setOffersNetworkError(offersFailedMsg);
      }
      setEarnings(earnRes);
      setWallet(walRes.wallet);
      setWalletTxs(walRes.transactions ?? []);
      setSettlements(walRes.settlements ?? []);
      setTickets(tktRes.tickets ?? []);
      setNotifications(notifRes.notifications ?? []);
      if (prefRes?.preferences) {
        setNotifPrefs(prefRes.preferences);
        setSoundMuted(!prefRes.preferences.soundEnabled);
        void setDriverSoundMuted(!prefRes.preferences.soundEnabled);
      }
      setSessionsList((sessRes.sessions ?? []).filter((s) => !s.revokedAt).slice(0, 5));
      setBioAvail(bio);
    } catch (e) {
      const msg = (e as Error)?.message || 'تعذر الاتصال بالخادم، تحقق من الشبكة وحاول مجدداً.';
      setDataNetworkError(msg);
      setErrBanner(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onDriverUpdated, syncQueuesAndHealth]);

  // Instant frame-0 hydration from AsyncStorage/Memory cache before live response arrives
  useEffect(() => {
    let active = true;
    (async () => {
      const [cProf, cOff, cEarn, cWal] = await Promise.all([
        readCachedGet<{ driver: DriverProfile; activeOrders: DriverOrderRecord[]; historyOrders: DriverOrderRecord[] }>('/api/driver/profile'),
        readCachedGet<{ offers: DriverDispatchOffer[] }>('/api/driver/offers'),
        readCachedGet<DriverEarningsSummary>('/api/driver/earnings'),
        readCachedGet<{ wallet: WalletRecord; transactions: WalletTransaction[]; settlements?: DriverSettlementItem[] }>('/api/driver/wallet'),
      ]);
      if (!active) return;
      if (cProf?.activeOrders?.length) setActiveOrders((prev) => (prev.length ? prev : cProf.activeOrders));
      if (cProf?.historyOrders?.length) setHistoryOrders((prev) => (prev.length ? prev : cProf.historyOrders));
      if (cOff?.offers?.length) setOffers((prev) => (prev.length ? prev : cOff.offers));
      if (cEarn) setEarnings((prev) => prev ?? cEarn);
      if (cWal?.wallet) setWallet((prev) => prev ?? cWal.wallet);
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    loadAll(true);
  }, [loadAll]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        loadAll(true).catch(() => {});
      }
    });
    return () => sub.remove();
  }, [loadAll]);

  useEffect(() => {
    if (offers.length === 0) return;
    setOfferNowMs(Date.now());
    const timer = setInterval(() => setOfferNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [offers.length]);

  useEffect(() => {
    void isDriverSoundMuted().then(setSoundMuted);
  }, []);

  useEffect(() => {
    return subscribeConnectionState(setConnState);
  }, []);

  const chatOrderRef = useRef(chatOrder);
  chatOrderRef.current = chatOrder;
  const activeOrdersRef = useRef(activeOrders);
  activeOrdersRef.current = activeOrders;
  const driverOnlineRef = useRef(driver.isOnline);
  driverOnlineRef.current = driver.isOnline;
  const loadAllRef = useRef(loadAll);
  loadAllRef.current = loadAll;
  const onLogoutRef = useRef(onLogout);
  onLogoutRef.current = onLogout;
  const onUserUpdatedRef = useRef(onUserUpdated);
  onUserUpdatedRef.current = onUserUpdated;
  const isArRef = useRef(isAr);
  isArRef.current = isAr;

  useEffect(() => {
    return subscribeRealtimeEvents(
      (eventName, payload) => {
        const ar = isArRef.current;
        const reload = loadAllRef.current;
        const currentChat = chatOrderRef.current;
        if (eventName === 'order:delay_alarm' || eventName === 'order:delay_alert') {
          void triggerDriverAlertFeedback('alarm');
          setDelayAlarmBanner({
            orderId: Number(payload.orderId || 0),
            orderNumber: String(payload.orderNumber || payload.orderId || ''),
            title: ar
              ? String(payload.titleAr || 'إنذار تأخر طلب')
              : String(payload.titleEn || 'Order Delay Alarm'),
            body: ar
              ? String(payload.bodyAr || 'يرجى متابعة حالة التوصيل أو إرسال تحديث للعميل.')
              : String(payload.bodyEn || 'Please inspect active delivery ETA or alert the customer.'),
          });
          invalidateApiCache('/api/driver/');
          invalidateApiCache('/api/notifications');
          reload().catch(() => {});
          return;
        }
        if (eventName === 'driver:offer_expired' || eventName === 'order:reassigned') {
          const targetOfferId = Number(payload.offerId || payload.assignmentId || 0);
          const targetOrderId = Number(payload.orderId || 0);
          setOffers((prev) =>
            prev.filter(
              (o) => (targetOfferId ? o.id !== targetOfferId : true) && (targetOrderId ? o.orderId !== targetOrderId : true),
            ),
          );
        }
        if (eventName === 'notification:read') {
          const nid = Number(payload.notificationId || 0);
          const readAll = Boolean(payload.readAll);
          setNotifications((prev) =>
            prev.map((n) => (readAll || (nid && n.id === nid) ? { ...n, isRead: true } : n)),
          );
          invalidateApiCache('/api/notifications');
          return;
        }
        if (eventName === 'notification:preferences_updated') {
          if (typeof payload.soundEnabled === 'boolean') {
            setSoundMuted(!payload.soundEnabled);
            void setDriverSoundMuted(!payload.soundEnabled);
          }
          setNotifPrefs((prev) => ({ ...prev, ...(payload as Partial<NotificationPreferences>) }));
          return;
        }
        if (
          (eventName === 'session:revoked' || (eventName === 'user:updated' && payload?.isActive === false)) &&
          Number(payload?.userId) === user.id
        ) {
          setErrBanner(
            ar
              ? 'تم إيقاف حسابك مؤقتاً من قبل الإدارة.'
              : 'Your account was suspended by an administrator.',
          );
          void onLogoutRef.current();
          return;
        }
        if (eventName === 'dispatch:offer_slow_warning') {
          void triggerDriverAlertFeedback('offer');
          const orderNo = String(payload.orderNumber || `#${payload.orderId ?? ''}`);
          const rem = typeof payload.remainingSec === 'number' ? payload.remainingSec : 0;
          setErrBanner(
            ar
              ? `تحذير عاجل: يرجى قبول الطلب ${orderNo} بسرعة (${rem}ث متبقية قبل تحويله لمندوب آخر).`
              : `Urgent warning: Please accept order ${orderNo} quickly (${rem}s left before reassignment).`,
          );
          invalidateApiCache('/api/driver/');
          reload().catch(() => {});
          return;
        }
        if (
          eventName === 'driver:offer_created' ||
          eventName === 'driver:offer_expired' ||
          eventName === 'order:status_changed' ||
          eventName === 'order:reassigned' ||
          eventName === 'order:message_created' ||
          eventName === 'kyc:updated' ||
          eventName === 'user:updated' ||
          eventName === 'notification:created' ||
          eventName === 'settlement:updated' ||
          eventName === 'wallet:updated'
        ) {
          if (eventName === 'driver:offer_created') {
            void triggerDriverAlertFeedback('offer');
          } else if (eventName === 'order:message_created') {
            void triggerDriverAlertFeedback('message');
          } else if (
            eventName === 'order:status_changed' ||
            eventName === 'notification:created' ||
            eventName === 'wallet:updated' ||
            eventName === 'settlement:updated'
          ) {
            void triggerDriverAlertFeedback('status');
          }
          invalidateApiCache('/api/driver/');
          invalidateApiCache('/api/notifications');
          reload().catch(() => {});
          const handleUserUpdated = onUserUpdatedRef.current;
          if (eventName === 'user:updated' && (!payload?.userId || Number(payload.userId) === user.id) && handleUserUpdated) {
            apiRequest<{ authenticated: boolean; user: AuthUser | null }>('/api/auth/session', { swr: false })
              .then((sess) => {
                if (sess.authenticated && sess.user) {
                  handleUserUpdated(sess.user);
                  setCachedUser(JSON.stringify(sess.user)).catch(() => {});
                }
              })
              .catch(() => {});
          }
          if (currentChat && eventName === 'order:message_created') {
            apiRequest<{ messages: OrderMessage[] }>(`/api/orders/${currentChat.id}/messages`)
              .then((r) => setChatMessages(r.messages ?? []))
              .catch(() => {});
          }
        }
      },
      () => {
        loadAllRef.current().catch(() => {});
      },
    );
  }, [user.id]);

  const shouldPoll = driver.isOnline || activeOrders.length > 0;
  useEffect(() => {
    if (!shouldPoll) return;
    const timer = setInterval(() => {
      loadAllRef.current().catch(() => {});
      const currentChat = chatOrderRef.current;
      if (currentChat) {
        apiRequest<{ messages: OrderMessage[] }>(`/api/orders/${currentChat.id}/messages`)
          .then((r) => setChatMessages(r.messages ?? []))
          .catch(() => {});
      }
      const currentOrders = activeOrdersRef.current;
      if (driverOnlineRef.current && Platform.OS !== 'web') {
        Location.getCurrentPositionAsync({
          accuracy: currentOrders.length > 0 ? Location.Accuracy.BestForNavigation : Location.Accuracy.High,
        })
          .then((pos) => {
            const acc = pos.coords.accuracy ? Math.round(pos.coords.accuracy) : undefined;
            if (acc) setGpsAccuracyMeters(acc);
            return apiRequest('/api/driver/location', {
              method: 'POST',
              body: {
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
                accuracyMeters: acc,
                orderId: currentOrders[0]?.id,
              },
            }).catch(() =>
              queueGpsPoint({
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
                orderId: currentOrders[0]?.id,
                recordedAt: new Date().toISOString(),
              }),
            );
          })
          .catch(() => {});
      }
    }, 6000);
    return () => clearInterval(timer);
  }, [shouldPoll]);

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
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.BestForNavigation });
      const acc = pos.coords.accuracy ? Math.round(pos.coords.accuracy) : undefined;
      if (acc) setGpsAccuracyMeters(acc);
      const res = await apiRequest<{ driver: DriverProfile }>('/api/driver/location', {
        method: 'POST',
        body: {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: acc,
          orderId: activeOrders[0]?.id,
        },
      });
      onDriverUpdated(res.driver);
      setOkBanner(
        acc
          ? t(`تم تحديث GPS بدقة ±${acc}م.`, `Live GPS synced (±${acc}m).`)
          : t('تم تحديث إحداثيات GPS المباشرة.', 'Live GPS coordinates synced.'),
      );
    } catch {
      setErrBanner(t('تعذر قراءة إحداثيات GPS الحالية من الجهاز.', 'Unable to read live GPS fix from device.'));
    }
  };

  const toggleOnline = async () => {
    setErrBanner('');
    setOkBanner('');
    const nextOnline = !driver.isOnline;
    try {
      let quickCoords: { lat?: number; lng?: number; accuracyMeters?: number } = {};
      if (nextOnline && driver.currentLat !== null && driver.currentLng !== null) {
        quickCoords = { lat: driver.currentLat, lng: driver.currentLng, accuracyMeters: gpsAccuracyMeters ?? undefined };
      }
      const res = await apiRequest<{ driver: DriverProfile }>('/api/driver/availability', {
        method: 'POST',
        body: { isOnline: nextOnline, ...quickCoords },
      });
      onDriverUpdated(res.driver);
      if (nextOnline) {
        const bgStarted = await startDriverBackgroundLocation().catch(() => false);
        setBgGpsActive(bgStarted);
        await syncSingleGpsFix();
        await loadAll();
        setOkBanner(t('أنت الآن متصل وتستقبل طلبات منطقتك فوراً.', 'You are now ONLINE and receiving zone offers.'));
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

  const sendChatMessage = async (presetText?: string) => {
    const content = (presetText ?? chatDraft).trim();
    if (!chatOrder || !content) return;
    try {
      await apiRequest(`/api/orders/${chatOrder.id}/messages`, {
        method: 'POST',
        body: { message: content },
      });
      if (!presetText) setChatDraft('');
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
        body: { fullName: profileForm.fullName.trim(), phone: profileForm.phone.trim(), avatarUrl: profileForm.avatarUrl.trim() },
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

  const submitTicket = async (): Promise<boolean> => {
    if (submittingTicket) return false;
    const subject = ticketForm.subject.trim();
    const message = ticketForm.message.trim();
    if (!subject || !message) {
      setErrBanner(t('أدخل عنوان البلاغ وتفاصيله أولاً.', 'Enter issue subject and details first.'));
      return false;
    }
    setSubmittingTicket(true);
    setErrBanner('');
    try {
      const res = await apiRequest<{ ticket: SupportTicket }>('/api/support/tickets', {
        method: 'POST',
        idempotencyKey: `drvtkt_${user.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        body: {
          orderId: ticketForm.orderId ?? undefined,
          category: ticketForm.category || 'FLEET',
          subject,
          message,
          priority: 'HIGH',
          photoUrl: ticketForm.photoUrl || undefined,
        },
      });
      if (res?.ticket) {
        setTickets((prev) => [res.ticket, ...prev.filter((item) => item.id !== res.ticket.id)]);
      }
      setTicketForm({ subject: '', message: '', category: 'FLEET', orderId: null, photoUrl: '' });
      setOkBanner(t('تم إرسال التذكرة لإدارة الأسطول بنجاح.', 'Fleet support ticket submitted successfully.'));
      await loadAll();
      return true;
    } catch (e) {
      setErrBanner((e as Error).message || t('تعذر إرسال التذكرة، تحقق من الاتصال.', 'Failed to submit ticket.'));
      return false;
    } finally {
      setSubmittingTicket(false);
    }
  };

  const openIssueModal = (
    order: DriverOrderRecord,
    kind: 'TRAFFIC_CONGESTION' | 'KITCHEN_CONGESTION' | 'STORE_CLOSED' | 'ORDER_ISSUE',
  ) => {
    setIssueModalOrder(order);
    setIssueKind(kind);
    setIssueExtraMins(kind === 'STORE_CLOSED' || kind === 'ORDER_ISSUE' ? 20 : 10);
    setIssueNote('');
    setIssuePhotoUrl('');
  };

  const reportOrderDelay = async (
    orderId: number,
    kind: 'TRAFFIC_CONGESTION' | 'KITCHEN_CONGESTION' | 'STORE_CLOSED' | 'ORDER_ISSUE',
    extraMinutes = 10,
    opts?: { note?: string; photoUrl?: string },
  ) => {
    setSendingDelayId(orderId);
    setErrBanner('');
    try {
      await apiRequest(`/api/orders/${orderId}/delay-alert`, {
        method: 'POST',
        body: {
          kind,
          extraMinutes,
          note: opts?.note?.trim() || undefined,
          photoUrl: opts?.photoUrl || undefined,
        },
      });
      const labelMap: Record<typeof kind, { ar: string; en: string }> = {
        TRAFFIC_CONGESTION: {
          ar: `تم إرسال بلاغ الازدحام المروري (+${extraMinutes}د)${opts?.photoUrl ? ' مع الصورة للإدارة' : ''}.`,
          en: `Traffic delay alert (+${extraMinutes}m) sent${opts?.photoUrl ? ' with photo to Admin' : ''}.`,
        },
        KITCHEN_CONGESTION: {
          ar: `تم إرسال بلاغ ازدحام/تأخير المطعم (+${extraMinutes}د)${opts?.photoUrl ? ' مع الصورة للإدارة' : ''}.`,
          en: `Kitchen delay alert (+${extraMinutes}m) sent${opts?.photoUrl ? ' with photo to Admin' : ''}.`,
        },
        STORE_CLOSED: {
          ar: 'تم إرسال بلاغ إغلاق المتجر للإدارة والعميل فوراً.',
          en: 'Store closed report sent to Admin & customer.',
        },
        ORDER_ISSUE: {
          ar: 'تم إرسال بلاغ مشكلة الطلب للإدارة والعميل فوراً.',
          en: 'Order issue report sent to Admin & customer.',
        },
      };
      setOkBanner(isAr ? labelMap[kind].ar : labelMap[kind].en);
      setIssueModalOrder(null);
      setIssueNote('');
      setIssuePhotoUrl('');
      await loadAll();
    } catch (e) {
      setErrBanner((e as Error).message);
    } finally {
      setSendingDelayId(null);
    }
  };

  const submitPayoutRequest = async () => {
    const amt = Number(payoutAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrBanner(t('أدخل مبلغاً صحيحاً لطلب السحب.', 'Enter a valid payout amount.'));
      return;
    }
    setRequestingPayout(true);
    setErrBanner('');
    try {
      await apiRequest('/api/driver/payout-request', {
        method: 'POST',
        body: {
          amount: amt,
          method: payoutMethod,
          accountInfo: payoutAccount.trim() || undefined,
        },
      });
      setPayoutAmount('');
      setPayoutAccount('');
      setOkBanner(t('تم إرسال طلب سحب الأرباح بنجاح — بانتظار اعتماد المالية.', 'Payout request submitted cleanly!'));
      invalidateApiCache('/api/driver/');
      await loadAll();
    } catch (e) {
      setErrBanner((e as Error).message);
    } finally {
      setRequestingPayout(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: c.headerBg }]} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={c.headerBg} translucent={false} />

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
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, justifyContent: isAr ? 'flex-end' : 'flex-start' }}>
          <View style={{ alignItems: isAr ? 'flex-end' : 'flex-start', flex: 1 }}>
            <Text style={[styles.brand, { color: c.goldBright }]} numberOfLines={1}>{t('وِصَال للمندوب', 'WESAL DRIVER')}</Text>
            <Text style={styles.sub} numberOfLines={1}>
              {user.fullName} · ★ {driver.ratingAvg}
            </Text>
          </View>
          <Pressable
            onPress={() => setDrawerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={t('القائمة الجانبية', 'Side menu')}
            style={styles.headerIconBtn}
          >
            <Ionicons name="menu-outline" size={20} color="#E8C962" />
          </Pressable>
        </View>
      </View>

      {/* Top Horizontal Quick-Switch Bar (Zero Bottom Tabs) */}
      <View style={[styles.topNavBar, { backgroundColor: c.panel, borderBottomColor: c.border }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.topNavScroll}>
          {(
            [
              { key: 'radar', ar: 'الرادار', en: 'Radar', icon: 'radio-outline', badge: offers.length },
              { key: 'tasks', ar: 'المهام', en: 'Tasks', icon: 'bicycle-outline', badge: activeOrders.length },
              { key: 'earnings', ar: 'الأرباح', en: 'Earnings', icon: 'wallet-outline' },
              { key: 'account', ar: 'حسابي', en: 'Profile', icon: 'person-outline' },
            ] as Array<{ key: DriverTab; ar: string; en: string; icon: keyof typeof Ionicons.glyphMap; badge?: number }>
          ).map((it) => {
            const active = tab === it.key;
            return (
              <Pressable
                key={it.key}
                onPress={() => setTab(it.key)}
                style={[
                  styles.topNavItem,
                  {
                    backgroundColor: active ? c.obsidian : c.panelAlt,
                    borderColor: active ? c.gold : c.border,
                    flexDirection: isAr ? 'row-reverse' : 'row',
                  },
                ]}
              >
                <Ionicons name={it.icon} size={15} color={active ? c.goldBright : c.muted} />
                <Text style={[styles.topNavLabel, { color: active ? c.goldBright : c.ink }]}>
                  {isAr ? it.ar : it.en}
                </Text>
                {it.badge && it.badge > 0 ? (
                  <View style={[styles.topNavBadge, { backgroundColor: c.gold }]}>
                    <Text style={styles.topNavBadgeText}>{it.badge > 99 ? '99+' : it.badge}</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {!serverOnline || queueCounts.gps > 0 || queueCounts.actions > 0 || connState === 'polling' || connState === 'offline' ? (
        <View style={[styles.offlineBar, { backgroundColor: c.warningBg, borderBottomColor: c.border }]}>
          <Text style={{ color: c.warning, fontSize: 11, fontWeight: '700', flex: 1 }}>
            {!serverOnline || connState === 'offline'
              ? t('انقطاع مؤقت في الشبكة — نعيد المحاولة تلقائياً.', 'Offline — retrying automatically.')
              : connState === 'polling'
                ? t('اتصال متقطع — تم تفعيل المزامنة الاحتياطية كل 12 ثانية.', 'Unstable connection — backup sync active every 12s.')
                : t(`بانتظار المزامنة: ${queueCounts.gps} موقع · ${queueCounts.actions} إجراء`, `Queued: ${queueCounts.gps} GPS · ${queueCounts.actions} action(s)`)}
          </Text>
          <Pressable onPress={() => loadAll()} style={[styles.miniSyncBtn, { backgroundColor: c.obsidian }]}>
            <Text style={{ color: c.goldBright, fontSize: 11, fontWeight: '700' }}>{t('مزامنة', 'Sync')}</Text>
          </Pressable>
        </View>
      ) : null}

      {delayAlarmBanner ? (
        <View
          style={[
            styles.offlineBar,
            {
              backgroundColor: 'rgba(180,83,9,0.18)',
              borderBottomColor: c.gold,
              flexDirection: isAr ? 'row-reverse' : 'row',
              gap: 8,
            },
          ]}
        >
          <Ionicons name="warning" size={18} color={c.goldBright} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.goldBright, fontSize: 12, fontWeight: '800', textAlign: isAr ? 'right' : 'left' }}>
              {delayAlarmBanner.title}
            </Text>
            <Text style={{ color: c.ink, fontSize: 11, textAlign: isAr ? 'right' : 'left' }}>
              {delayAlarmBanner.body}
            </Text>
          </View>
          <Pressable
            onPress={() => {
              setDelayAlarmBanner(null);
              setTab('tasks');
            }}
            style={[styles.miniSyncBtn, { backgroundColor: c.obsidian }]}
          >
            <Text style={{ color: c.goldBright, fontSize: 11, fontWeight: '800' }}>{t('المهام', 'Tasks')}</Text>
          </Pressable>
          <Pressable onPress={() => setDelayAlarmBanner(null)} style={{ padding: 4 }}>
            <Ionicons name="close" size={16} color={c.muted} />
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
        {loading && offers.length === 0 && activeOrders.length === 0 ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={c.gold} />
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
                  {gpsAccuracyMeters
                    ? `${!gpsIsStale ? 'GPS' : t('قديم', 'Stale')} ±${gpsAccuracyMeters}${t('م', 'm')}`
                    : bgGpsActive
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
              dataNetworkError || offersNetworkError ? (
                <View style={[styles.emptyCard, { backgroundColor: c.panel, borderColor: c.danger, alignItems: 'center', gap: 8 }]}>
                  <Ionicons name="cloud-offline-outline" size={30} color={c.danger} />
                  <Text style={[styles.subText, { color: c.danger, fontWeight: '700', textAlign: 'center' }]}>
                    {t('تعذر جلب العروض بسبب مشكلة في الشبكة.', 'Could not load offers due to a network issue.')}
                  </Text>
                  <Text style={[styles.subText, { color: c.muted, fontSize: 11, textAlign: 'center' }]}>
                    {offersNetworkError || dataNetworkError}
                  </Text>
                  <Pressable onPress={() => { setRefreshing(true); loadAll(true); }} style={[styles.miniSyncBtn, { backgroundColor: c.gold, paddingHorizontal: 14, paddingVertical: 8 }]}>
                    <Text style={{ color: c.obsidian, fontSize: 12, fontWeight: '800' }}>{t('إعادة المحاولة', 'Retry')}</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={[styles.emptyCard, { backgroundColor: c.panel, borderColor: c.border, alignItems: 'center', gap: 8 }]}>
                  <Ionicons name={driver.isOnline ? 'navigate-circle-outline' : 'power-outline'} size={32} color={driver.isOnline ? c.goldTextOnBg : c.muted} />
                  <Text style={[styles.subText, { color: c.muted, textAlign: 'center' }]}>
                    {driver.isOnline
                      ? t('لا توجد طلبات جديدة حالياً — الرادار يراقب الطلبات الجاهزة من المطاعم تلقائياً.', 'No new delivery offers right now — radar is listening for ready orders.')
                      : t('لا توجد طلبات جديدة حالياً — فعّل حالة "متصل الآن" بالأعلى لاستقبال العروض.', 'No new delivery offers right now — switch ONLINE above to receive offers.')}
                  </Text>
                </View>
              )
            ) : (
              offers.map((of) => {
                const secsLeft = of.expiresAt
                  ? Math.max(0, Math.round((new Date(of.expiresAt).getTime() - offerNowMs) / 1000))
                  : of.secondsRemaining ?? null;
                return (
                  <View key={of.id} style={[styles.offerCard, { backgroundColor: c.panel, borderColor: c.gold }]}>
                    <View style={styles.rowBetween}>
                      <Text style={[styles.offerTitle, { color: c.goldTextOnBg }]}>#{of.order?.orderNumber || of.orderId}</Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        {secsLeft !== null ? (
                          <Text
                            style={[
                              styles.badgeGold,
                              {
                                backgroundColor: secsLeft <= 10 ? c.dangerBg : c.obsidian,
                                color: secsLeft <= 10 ? c.danger : c.goldBright,
                              },
                            ]}
                          >
                            ⏱ {t(`${secsLeft}ث`, `${secsLeft}s`)}
                          </Text>
                        ) : null}
                        <Text style={[styles.earnBadge, { color: c.success }]}>
                          {t('ربحك:', 'Earning:')} {formatYER(of.order?.driverEarning, lang)}
                        </Text>
                      </View>
                    </View>
                    <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', gap: 6 }}>
                      <Ionicons name="storefront-outline" size={14} color={c.goldTextOnBg} />
                      <Text style={[styles.subText, { color: c.ink, fontWeight: '700', flex: 1 }]}>
                        {of.store ? (isAr ? of.store.nameAr : of.store.nameEn) : '—'}
                        {of.store?.addressText ? ` · ${of.store.addressText}` : ''}
                      </Text>
                    </View>
                    <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', gap: 6 }}>
                      <Ionicons name="location-outline" size={14} color={c.muted} />
                      <Text style={[styles.subText, { color: c.muted, flex: 1 }]}>
                        {of.order?.deliveryAddressText || '—'}
                      </Text>
                    </View>
                    <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 8 }}>
                      {of.pickupDistanceKm !== null && of.pickupDistanceKm !== undefined ? (
                        <Text style={{ color: c.goldTextOnBg, fontSize: 11, fontWeight: '700' }}>
                          📍 {t(`المتجر: ${of.pickupDistanceKm} كم`, `Pickup: ${of.pickupDistanceKm} km`)}
                        </Text>
                      ) : null}
                      {of.tripDistanceKm !== null && of.tripDistanceKm !== undefined ? (
                        <Text style={{ color: c.muted, fontSize: 11, fontWeight: '700' }}>
                          🛣 {t(`التوصيل: ${of.tripDistanceKm} كم`, `Dropoff: ${of.tripDistanceKm} km`)}
                        </Text>
                      ) : null}
                      {of.itemsCount ? (
                        <Text style={{ color: c.muted, fontSize: 11, fontWeight: '700' }}>
                          🛍 {t(`${of.itemsCount} أصناف`, `${of.itemsCount} items`)}
                        </Text>
                      ) : null}
                      {of.order?.paymentMethod ? (
                        <Text style={{ color: c.ink, fontSize: 11, fontWeight: '700' }}>
                          💳 {of.order.paymentMethod === 'COD' ? t('تحصيل نقدي', 'COD Cash') : t('مدفوع مسبقاً', 'Prepaid')}
                        </Text>
                      ) : null}
                      {of.tipAmount && of.tipAmount > 0 ? (
                        <Text style={{ color: c.success, fontSize: 11, fontWeight: '800' }}>
                          ★ +{formatYER(of.tipAmount, lang)} {t('إكرامية', 'Tip')}
                        </Text>
                      ) : null}
                    </View>
                    {of.store?.lat || of.order?.deliveryLat ? (
                      <LiveRouteMap
                        theme={c}
                        isAr={isAr}
                        accuracyMeters={gpsAccuracyMeters}
                        driver={
                          driver.currentLat !== null && driver.currentLng !== null
                            ? { lat: driver.currentLat, lng: driver.currentLng, label: t('موقعي', 'Me') }
                            : null
                        }
                        store={
                          of.store?.lat
                            ? { lat: Number(of.store.lat), lng: Number(of.store.lng), label: isAr ? of.store.nameAr : of.store.nameEn }
                            : null
                        }
                        dropoff={
                          of.order?.deliveryLat
                            ? { lat: Number(of.order.deliveryLat), lng: Number(of.order.deliveryLng), label: t('العميل', 'Dropoff') }
                            : null
                        }
                        height={145}
                      />
                    ) : null}
                    <View style={styles.rowGap}>
                      <Pressable onPress={() => acceptOffer(of.id)} style={[styles.goldBtn, { flex: 1, backgroundColor: c.gold }]}>
                        <Text style={[styles.goldBtnText, { color: c.obsidian }]}>{t('قبول الطلب الآن', 'Accept Offer')}</Text>
                      </Pressable>
                      <Pressable onPress={() => setRejectOfferId(of.id)} style={[styles.rejectBtn, { backgroundColor: c.dangerBg }]}>
                        <Text style={[styles.rejectBtnText, { color: c.danger }]}>{t('رفض', 'Decline')}</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })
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
              dataNetworkError ? (
                <View style={[styles.emptyCard, { backgroundColor: c.panel, borderColor: c.danger, alignItems: 'center', gap: 8 }]}>
                  <Ionicons name="cloud-offline-outline" size={30} color={c.danger} />
                  <Text style={[styles.subText, { color: c.danger, fontWeight: '700', textAlign: 'center' }]}>
                    {t('تعذر جلب المهام بسبب مشكلة في الشبكة.', 'Could not load active tasks due to a network issue.')}
                  </Text>
                  <Text style={[styles.subText, { color: c.muted, fontSize: 11, textAlign: 'center' }]}>
                    {dataNetworkError}
                  </Text>
                  <Pressable onPress={() => { setRefreshing(true); loadAll(true); }} style={[styles.miniSyncBtn, { backgroundColor: c.gold, paddingHorizontal: 14, paddingVertical: 8 }]}>
                    <Text style={{ color: c.obsidian, fontSize: 12, fontWeight: '800' }}>{t('إعادة المحاولة', 'Retry')}</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={[styles.emptyCard, { backgroundColor: c.panel, borderColor: c.border, alignItems: 'center', gap: 8 }]}>
                  <Ionicons name="briefcase-outline" size={30} color={c.muted} />
                  <Text style={[styles.subText, { color: c.muted }]}>{t('لا توجد مهام توصيل جارية حالياً.', 'No active deliveries assigned right now.')}</Text>
                </View>
              )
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
                    {ord.store?.phone ? ` (${ord.store.phone})` : ''}
                  </Text>
                  <Text style={[styles.subText, { color: c.muted }]}>
                    {t('إلى (العميل):', 'Dropoff:')} {ord.customer?.fullName ? `${ord.customer.fullName} — ` : ''}{ord.deliveryAddressText}
                  </Text>
                  <Text style={[styles.earnBadge, { color: c.success }]}>
                    {t('التحصيل:', 'Total:')} {formatYER(ord.totalAmount, lang)} ({ord.paymentMethod}) · {t('أرباحك:', 'Earning:')}{' '}
                    {formatYER(ord.driverEarning, lang)}
                    {ord.tipAmount && ord.tipAmount > 0 ? ` · +${formatYER(ord.tipAmount, lang)} ${t('إكرامية', 'Tip')}` : ''}
                  </Text>
                  {ord.onTimeGuarantee ? (
                    <Text style={{ color: ord.onTimeGuarantee.isLate ? c.danger : c.goldTextOnBg, fontSize: 11, fontWeight: '700' }}>
                      ⏱ {ord.onTimeGuarantee.isLate
                        ? t(`تجاوز وقت ضمان كيتا (${ord.onTimeGuarantee.promisedMinutes}د)`, `Over SLA (${ord.onTimeGuarantee.promisedMinutes}m)`)
                        : t(`ضمان كيتا: متبقي ${ord.onTimeGuarantee.remainingMinutes}د`, `SLA: ${ord.onTimeGuarantee.remainingMinutes}m left`)}
                      {ord.scheduledSlot ? ` · 🗓 ${ord.scheduledSlot}` : ''}
                    </Text>
                  ) : null}
                  {(ord.items?.length ?? 0) > 0 ? (
                    <View style={{ backgroundColor: c.panelAlt, padding: 8, borderRadius: 10, borderWidth: 1, borderColor: c.border, gap: 2 }}>
                      <Text style={{ color: c.ink, fontSize: 11, fontWeight: '800' }}>
                        {t('قائمة الأصناف للتحقق عند الاستلام:', 'Items Checklist:')}
                      </Text>
                      {ord.items?.map((it) => (
                        <Text key={it.id} style={{ color: c.muted, fontSize: 11 }}>
                          • {it.quantity}× {isAr ? it.productNameAr : it.productNameEn}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                  <LiveRouteMap
                    theme={c}
                    isAr={isAr}
                    accuracyMeters={gpsAccuracyMeters}
                    driver={
                      driver.currentLat !== null && driver.currentLng !== null
                        ? { lat: driver.currentLat, lng: driver.currentLng, label: t('موقعي', 'Me') }
                        : null
                    }
                    store={
                      ord.store?.lat
                        ? { lat: Number(ord.store.lat), lng: Number(ord.store.lng), label: isAr ? ord.store.nameAr : ord.store.nameEn }
                        : null
                    }
                    dropoff={
                      Number.isFinite(ord.deliveryLat) && Number.isFinite(ord.deliveryLng) && (ord.deliveryLat !== 0 || ord.deliveryLng !== 0)
                        ? {
                            lat: ord.deliveryLat,
                            lng: ord.deliveryLng,
                            label: ord.customer?.fullName || t('العميل', 'Customer'),
                          }
                        : null
                    }
                    height={175}
                  />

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
                    {ord.customer?.phone ? (
                      <Pressable
                        onPress={() => Linking.openURL(`tel:${ord.customer!.phone}`).catch(() => {})}
                        style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.gold }]}
                      >
                        <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>📞 {t('اتصال بالعميل', 'Call Customer')}</Text>
                      </Pressable>
                    ) : null}
                    {ord.store?.phone ? (
                      <Pressable
                        onPress={() => Linking.openURL(`tel:${ord.store!.phone}`).catch(() => {})}
                        style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}
                      >
                        <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>📞 {t('اتصال بالمتجر', 'Call Store')}</Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      onPress={() => {
                        setTicketForm({
                          orderId: ord.id,
                          category: 'ORDER_ISSUE',
                          subject: t(`مساعدة ميدانية في الطلب #${ord.orderNumber}`, `Courier Help #${ord.orderNumber}`),
                          message: '',
                          photoUrl: '',
                        });
                        setSupportModalOpen(true);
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
                    {Number.isFinite(ord.deliveryLat) && Number.isFinite(ord.deliveryLng) && (ord.deliveryLat !== 0 || ord.deliveryLng !== 0) ? (
                      <Pressable
                        onPress={() => openExternalMap(ord.deliveryLat, ord.deliveryLng, t('موقع العميل', 'Customer'))}
                        style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}
                      >
                        <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('خريطة العميل ↗', 'Dropoff Map ↗')}</Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      disabled={sendingDelayId === ord.id}
                      onPress={() => openIssueModal(ord, 'TRAFFIC_CONGESTION')}
                      style={[styles.secondaryBtn, { backgroundColor: 'rgba(180,83,9,0.18)', borderColor: c.warning }]}
                    >
                      <Text style={[styles.secondaryBtnText, { color: c.warning }]}>🚦 {t('ازدحام مروري', 'Traffic Delay')}</Text>
                    </Pressable>
                    <Pressable
                      disabled={sendingDelayId === ord.id}
                      onPress={() => openIssueModal(ord, 'KITCHEN_CONGESTION')}
                      style={[styles.secondaryBtn, { backgroundColor: 'rgba(180,83,9,0.18)', borderColor: c.gold }]}
                    >
                      <Text style={[styles.secondaryBtnText, { color: c.goldTextOnBg }]}>🍳 {t('تأخير/زحمة بالمطعم', 'Kitchen Delay')}</Text>
                    </Pressable>
                    <Pressable
                      disabled={sendingDelayId === ord.id}
                      onPress={() => openIssueModal(ord, 'ORDER_ISSUE')}
                      style={[styles.secondaryBtn, { backgroundColor: c.dangerBg, borderColor: c.danger }]}
                    >
                      <Text style={[styles.secondaryBtnText, { color: c.danger }]}>📷 {t('بلاغ مشكلة بصورة', 'Issue + Photo')}</Text>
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
                    <Text style={styles.sub}>{t('التحصيل النقدي COD', 'Today COD')}</Text>
                    <Text style={styles.metricVal}>{formatYER(earnings.codCollectedToday ?? 0, lang)}</Text>
                  </View>
                </View>
              ) : null}
            </View>

            {/* Keeta Daily Mission & Bonus Tiers */}
            {earnings?.dailyMission ? (
              <View style={[styles.card, { backgroundColor: c.panel, borderColor: c.gold }]}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.cardTitle, { color: c.ink }]}>🎯 {t('مهام الحافز اليومية — كيتا', 'Daily Mission Incentives')}</Text>
                  <Text style={[styles.earnBadge, { color: c.goldTextOnBg }]}>
                    {t(`مكسب إضافي: +${formatYER(earnings.dailyMission.unlockedBonus, lang)}`, `Unlocked: +${formatYER(earnings.dailyMission.unlockedBonus, lang)}`)}
                  </Text>
                </View>
                <View style={{ height: 8, backgroundColor: c.panelAlt, borderRadius: 4, overflow: 'hidden' }}>
                  <View style={{ width: `${Math.min(100, earnings.dailyMission.progressPercent)}%`, height: '100%', backgroundColor: c.gold }} />
                </View>
                <Text style={[styles.subText, { color: c.muted }]}>
                  {earnings.dailyMission.nextTargetTrips
                    ? t(
                        `أنجزت ${earnings.dailyMission.todayTrips} رحلات اليوم · متبقي ${earnings.dailyMission.nextTargetTrips - earnings.dailyMission.todayTrips} للوصول لمكافأة +${formatYER(earnings.dailyMission.nextBonusAmount, lang)}`,
                        `${earnings.dailyMission.todayTrips} trips today · ${earnings.dailyMission.nextTargetTrips - earnings.dailyMission.todayTrips} more for +${formatYER(earnings.dailyMission.nextBonusAmount, lang)}`,
                      )
                    : t(`مبارك! حققت جميع شرائح الحافز اليوم (${earnings.dailyMission.todayTrips} رحلات)`, `All daily tiers unlocked (${earnings.dailyMission.todayTrips} trips)!`)}
                </Text>
                <View style={styles.rowGap}>
                  {earnings.dailyMission.tiers.map((tier) => (
                    <View
                      key={tier.targetTrips}
                      style={{
                        flex: 1,
                        padding: 8,
                        borderRadius: 10,
                        borderWidth: 1,
                        alignItems: 'center',
                        backgroundColor: tier.completed ? 'rgba(34,197,94,0.12)' : c.panelAlt,
                        borderColor: tier.completed ? c.success : c.border,
                      }}
                    >
                      <Text style={{ color: c.ink, fontSize: 12, fontWeight: '800' }}>{tier.targetTrips} {t('رحلات', 'trips')}</Text>
                      <Text style={{ color: tier.completed ? c.success : c.goldTextOnBg, fontSize: 11, fontWeight: '700' }}>
                        +{formatYER(tier.bonusAmount, lang)} {tier.completed ? '✓' : ''}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Driver Payout / Settlement Request */}
            <View style={[styles.card, { backgroundColor: c.panel, borderColor: c.border }]}>
              <Text style={[styles.cardTitle, { color: c.ink }]}>{t('طلب سحب وتحويل الأرباح', 'Request Earnings Payout')}</Text>
              <Text style={[styles.subText, { color: c.muted }]}>
                {t(
                  `مبالغ قيد المراجعة: ${formatYER(earnings?.pendingSettlementAmount ?? 0, lang)} · تم صرفه: ${formatYER(earnings?.settledAmount ?? 0, lang)}`,
                  `Pending review: ${formatYER(earnings?.pendingSettlementAmount ?? 0, lang)} · Settled: ${formatYER(earnings?.settledAmount ?? 0, lang)}`,
                )}
              </Text>
              <View style={styles.rowGap}>
                {[
                  { key: 'BANK_TRANSFER', ar: 'تحويل بنكي / كريمي', en: 'Bank Transfer' },
                  { key: 'CASH_OFFICE', ar: 'استلام من المركز', en: 'Cash Office' },
                ].map((m) => (
                  <Pressable
                    key={m.key}
                    onPress={() => setPayoutMethod(m.key)}
                    style={[
                      styles.secondaryBtn,
                      {
                        flex: 1,
                        backgroundColor: payoutMethod === m.key ? c.obsidian : c.panelAlt,
                        borderColor: payoutMethod === m.key ? c.gold : c.border,
                      },
                    ]}
                  >
                    <Text style={[styles.secondaryBtnText, { color: payoutMethod === m.key ? c.goldBright : c.ink }]}>
                      {isAr ? m.ar : m.en}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <TextInput
                value={payoutAmount}
                onChangeText={setPayoutAmount}
                keyboardType="numeric"
                placeholder={t('المبلغ المطلوب سحبه', 'Amount to withdraw')}
                placeholderTextColor="#8E94A0"
                style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
              />
              <TextInput
                value={payoutAccount}
                onChangeText={setPayoutAccount}
                placeholder={t('رقم الحساب أو المحفظة البنكية (اختياري)', 'Bank account / wallet reference (optional)')}
                placeholderTextColor="#8E94A0"
                style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink }]}
              />
              <Pressable onPress={submitPayoutRequest} disabled={requestingPayout} style={[styles.goldBtn, { backgroundColor: c.gold }]}>
                <Text style={[styles.goldBtnText, { color: c.obsidian }]}>
                  {requestingPayout ? t('جاري الإرسال...', 'Submitting...') : t('إرسال طلب السحب للمالية', 'Submit Payout Request')}
                </Text>
              </Pressable>

              {settlements.length > 0 ? (
                <View style={{ marginTop: 8, gap: 4 }}>
                  <Text style={[styles.subText, { color: c.ink, fontWeight: '700' }]}>{t('سجل التسويات وطلبات السحب', 'Payout History')}</Text>
                  {settlements.slice(0, 6).map((st) => (
                    <View key={st.id} style={[styles.txRow, { borderTopColor: c.border }]}>
                      <Text style={[styles.subText, { color: c.ink }]}>
                        #{st.id} · {st.status === 'PAID' ? t('مصروف ✓', 'PAID ✓') : st.status === 'REJECTED' ? t('مرفوض', 'REJECTED') : t('قيد المراجعة', 'PENDING')}
                      </Text>
                      <Text style={[styles.earnBadge, { color: st.status === 'PAID' ? c.success : st.status === 'REJECTED' ? c.danger : c.goldTextOnBg }]}>
                        {formatYER(st.netPayout, lang)}
                      </Text>
                    </View>
                  ))}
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
                  {user.avatarUrl ? (
                    <Image
                      source={{ uri: user.avatarUrl.startsWith('/') ? `${getApiBaseUrl()}${user.avatarUrl}` : user.avatarUrl }}
                      style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: c.gold, marginTop: 6 }}
                    />
                  ) : null}
                  <Text style={[styles.earnBadge, { color: c.success, marginTop: 4 }]}>
                    {driver.vehicleType} · {driver.plateNumber} · {driver.verificationStatus}
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    setProfileForm({ fullName: user.fullName, phone: user.phone || '', avatarUrl: user.avatarUrl || '' });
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
                  <TextInput
                    value={profileForm.avatarUrl}
                    onChangeText={(v) => setProfileForm({ ...profileForm, avatarUrl: v })}
                    placeholder={t('رابط الصورة الشخصية', 'Avatar URL')}
                    placeholderTextColor="#8E94A0"
                    autoCapitalize="none"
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
              <View style={styles.rowGap}>
                <Pressable
                  disabled={uploadingTicketPhoto}
                  onPress={() =>
                    void uploadPhotoHelper(
                      'TICKET',
                      (url) => setTicketForm((f) => ({ ...f, photoUrl: url })),
                      setUploadingTicketPhoto,
                      'camera',
                    )
                  }
                  style={[styles.secondaryBtn, { flex: 1, backgroundColor: c.obsidian, borderColor: c.gold, flexDirection: 'row', justifyContent: 'center', gap: 6 }]}
                >
                  <Ionicons name="camera-outline" size={16} color={c.goldBright} />
                  <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>
                    {uploadingTicketPhoto ? t('جاري الرفع...', 'Uploading...') : t('تصوير إثبات', 'Camera')}
                  </Text>
                </Pressable>
                <Pressable
                  disabled={uploadingTicketPhoto}
                  onPress={() =>
                    void uploadPhotoHelper(
                      'TICKET',
                      (url) => setTicketForm((f) => ({ ...f, photoUrl: url })),
                      setUploadingTicketPhoto,
                      'gallery',
                    )
                  }
                  style={[styles.secondaryBtn, { flex: 1, backgroundColor: c.obsidian, borderColor: c.borderStrong, flexDirection: 'row', justifyContent: 'center', gap: 6 }]}
                >
                  <Ionicons name="image-outline" size={16} color="#FFFFFF" />
                  <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('من المعرض', 'Gallery')}</Text>
                </Pressable>
              </View>
              {ticketForm.photoUrl ? (
                <View style={styles.rowBetween}>
                  <Text style={{ color: c.success, fontSize: 12, fontWeight: '700' }}>
                    {t('✓ تم إرفاق الصورة بالبلاغ', '✓ Photo attached')}
                  </Text>
                  <Pressable onPress={() => setTicketForm((f) => ({ ...f, photoUrl: '' }))}>
                    <Text style={{ color: c.danger, fontSize: 11, fontWeight: '700' }}>{t('إزالة', 'Remove')}</Text>
                  </Pressable>
                </View>
              ) : null}
              <Pressable
                disabled={submittingTicket || uploadingTicketPhoto}
                onPress={() => {
                  void submitTicket();
                }}
                style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong, opacity: submittingTicket || uploadingTicketPhoto ? 0.65 : 1 }]}
              >
                <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>
                  {submittingTicket ? t('جاري الإرسال...', 'Submitting...') : t('إرسال لإدارة الأسطول', 'Submit Ticket')}
                </Text>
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

      {/* Bottom tabs removed cleanly: top horizontal quick-switch strip + side drawer handle field navigation */}

      {/* Side-Anchored Gold Driver Notifications Drawer (Right in Arabic / Left in English, folds on backdrop tap) */}
      <Modal visible={notifModalOpen} transparent animationType="fade" onRequestClose={() => setNotifModalOpen(false)}>
        <View style={[styles.sideModalRoot, { justifyContent: isAr ? 'flex-end' : 'flex-start' }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('إغلاق الإشعارات', 'Close alerts')}
            style={styles.sideBackdropScrim}
            onPress={() => setNotifModalOpen(false)}
          />
          <View
            style={[
              styles.sideDrawerPanel,
              {
                backgroundColor: c.panel,
                borderColor: c.gold,
                borderLeftWidth: isAr ? 1.5 : 0,
                borderRightWidth: isAr ? 0 : 1.5,
              },
            ]}
          >
            <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: c.border }}>
              <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="notifications-outline" size={20} color={c.gold} />
                <Text style={[styles.cardTitle, { color: c.ink }]}>
                  {t('إشعارات المندوب والإنذارات', 'Driver Alerts')} ({notifications.filter((n) => !n.isRead).length})
                </Text>
              </View>
              <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', gap: 6 }}>
                <Pressable
                  onPress={() => setShowNotifPrefs((v) => !v)}
                  style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: showNotifPrefs ? c.gold : c.panelAlt, borderWidth: 1, borderColor: c.border }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: showNotifPrefs ? '#101216' : c.goldTextOnBg }}>
                    {showNotifPrefs ? t('الإشعارات', 'Inbox') : t('التفضيلات', 'Prefs')}
                  </Text>
                </Pressable>
                <Pressable onPress={() => setNotifModalOpen(false)} style={{ padding: 4 }}>
                  <Ionicons name="close" size={20} color={c.goldTextOnBg} />
                </Pressable>
              </View>
            </View>
            {showNotifPrefs ? (
              <ScrollView style={{ flex: 1, marginTop: 8 }} showsVerticalScrollIndicator={false}>
                <Text style={[styles.subText, { color: c.muted, marginBottom: 10, textAlign: isAr ? 'right' : 'left' }]}>
                  {t('التنبيهات الحرجة ومهام التوصيل العاجلة تبقى مفعلة تلقائياً.', 'Critical assignment and security alerts remain active at all times.')}
                </Text>
                {(
                  [
                    { key: 'ordersEnabled', ar: 'عروض وتحديثات المهام', en: 'Mission & Offer Updates' },
                    { key: 'delaysEnabled', ar: 'إنذارات التأخير والمسار', en: 'Delay & Route Alerts' },
                    { key: 'chatEnabled', ar: 'رسائل المحادثة', en: 'Order Chat' },
                    { key: 'walletEnabled', ar: 'الأرباح والتسويات', en: 'Earnings & Payouts' },
                    { key: 'supportEnabled', ar: 'ردود الدعم الفني', en: 'Support Replies' },
                    { key: 'pushEnabled', ar: 'الإشعارات الفورية Push', en: 'Push Notifications' },
                    { key: 'soundEnabled', ar: 'الصوت والاهتزاز', en: 'Alert Chime' },
                  ] as Array<{ key: keyof NotificationPreferences; ar: string; en: string }>
                ).map((item) => (
                  <View
                    key={item.key}
                    style={{
                      flexDirection: isAr ? 'row-reverse' : 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingVertical: 10,
                      borderBottomWidth: 1,
                      borderBottomColor: c.border,
                    }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>{t(item.ar, item.en)}</Text>
                    <Switch
                      value={Boolean(notifPrefs[item.key])}
                      trackColor={{ false: c.border, true: c.gold }}
                      onValueChange={async (val) => {
                        setNotifPrefs((prev) => ({ ...prev, [item.key]: val }));
                        if (item.key === 'soundEnabled') {
                          setSoundMuted(!val);
                          await setDriverSoundMuted(!val);
                        }
                        await apiRequest('/api/notifications/preferences', {
                          method: 'PUT',
                          body: { [item.key]: val },
                        }).catch(() => {});
                      }}
                    />
                  </View>
                ))}
              </ScrollView>
            ) : (
              <>
                <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginVertical: 8, flexWrap: 'wrap' }}>
                  <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', gap: 4 }}>
                    {(
                      [
                        { id: 'ALL', ar: 'الكل', en: 'All' },
                        { id: 'ORDER', ar: 'المهام', en: 'Missions' },
                        { id: 'DELAY', ar: 'التأخير', en: 'Delays' },
                        { id: 'OTHER', ar: 'المالية/الدعم', en: 'Finance/KYC' },
                      ] as const
                    ).map((cat) => (
                      <Pressable
                        key={cat.id}
                        onPress={() => setNotifCategory(cat.id)}
                        style={{
                          paddingHorizontal: 9,
                          paddingVertical: 4,
                          borderRadius: 8,
                          backgroundColor: notifCategory === cat.id ? c.gold : c.panelAlt,
                          borderWidth: 1,
                          borderColor: c.border,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '700', color: notifCategory === cat.id ? '#101216' : c.muted }}>
                          {t(cat.ar, cat.en)}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  {notifications.some((n) => !n.isRead) ? (
                    <Pressable
                      onPress={async () => {
                        await apiRequest('/api/notifications/read-all', { method: 'POST' }).catch(() => {});
                        setNotifications((prev) => prev.map((x) => ({ ...x, isRead: true })));
                      }}
                    >
                      <Text style={{ color: c.goldTextOnBg, fontSize: 11, fontWeight: '700' }}>
                        {t('تعليم الكل كمقروء', 'Mark all read')}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
                <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
                  {notifications.length === 0 ? (
                    <View style={{ alignItems: 'center', paddingVertical: 36, gap: 8 }}>
                      <Ionicons name="notifications-off-outline" size={30} color={c.muted} />
                      <Text style={[styles.subText, { color: c.muted }]}>{t('لا توجد إشعارات جديدة حالياً.', 'No alerts right now.')}</Text>
                    </View>
                  ) : (
                    notifications
                      .filter((n) => {
                        if (notifCategory === 'ALL') return true;
                        const cat = String(n.category || n.type || '').toUpperCase();
                        if (notifCategory === 'ORDER') return ['ORDER', 'DELIVERY', 'DISPATCH'].includes(cat);
                        if (notifCategory === 'DELAY') return cat === 'DELAY' || String(n.type || '').includes('DELAY');
                        return !['ORDER', 'DELIVERY', 'DISPATCH', 'DELAY'].includes(cat);
                      })
                      .slice(0, 25)
                      .map((n) => (
                        <Pressable
                          key={n.id}
                          onPress={async () => {
                            if (!n.isRead) {
                              await apiRequest(`/api/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});
                              setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
                            }
                            const route = String(n.targetRoute || '').toLowerCase();
                            setNotifModalOpen(false);
                            if (route.includes('support') || route.includes('ticket')) {
                              setSupportModalOpen(true);
                            } else if (route.includes('earning') || route.includes('wallet') || route.includes('settlement') || route.includes('finance')) {
                              setTab('earnings');
                            } else if (route.includes('kyc') || route.includes('account') || route.includes('security')) {
                              setTab('account');
                            } else if (route.includes('offer') || route.includes('radar')) {
                              setTab('radar');
                            } else if (n.orderId) {
                              setTab('tasks');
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
                          <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                            <Text style={{ flex: 1, color: !n.isRead ? c.goldTextOnBg : c.ink, fontSize: 13, fontWeight: '700', textAlign: isAr ? 'right' : 'left' }}>
                              {isAr ? n.titleAr : n.titleEn}
                            </Text>
                            {n.severity && n.severity !== 'INFO' ? (
                              <Text style={{ fontSize: 10, fontWeight: '800', color: '#DC2626' }}>{n.severity}</Text>
                            ) : null}
                          </View>
                          <Text style={[styles.subText, { color: c.muted, marginTop: 2, textAlign: isAr ? 'right' : 'left' }]}>
                            {isAr ? n.bodyAr : n.bodyEn}
                          </Text>
                        </Pressable>
                      ))
                  )}
                </ScrollView>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Courier Gold Side Support Desk Drawer */}
      <Modal visible={supportModalOpen} transparent animationType="fade" onRequestClose={() => setSupportModalOpen(false)}>
        <View style={[styles.sideModalRoot, { justifyContent: isAr ? 'flex-end' : 'flex-start' }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('إغلاق الدعم', 'Close support desk')}
            style={styles.sideBackdropScrim}
            onPress={() => setSupportModalOpen(false)}
          />
          <View
            style={[
              styles.sideDrawerPanel,
              {
                backgroundColor: c.panel,
                borderColor: c.gold,
                borderLeftWidth: isAr ? 1.5 : 0,
                borderRightWidth: isAr ? 0 : 1.5,
              },
            ]}
          >
            <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: c.border }}>
              <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="headset-outline" size={20} color={c.gold} />
                <Text style={[styles.cardTitle, { color: c.ink }]}>{t('فريق دعم المندوبين المباشر', 'Courier Support Desk')}</Text>
              </View>
              <Pressable onPress={() => setSupportModalOpen(false)} style={{ padding: 4 }}>
                <Ionicons name="close" size={20} color={c.goldTextOnBg} />
              </Pressable>
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 10 }} showsVerticalScrollIndicator={false}>
              <Text style={[styles.subText, { color: c.muted, textAlign: isAr ? 'right' : 'left' }]}>
                {isAr ? SUPPORT_ATTRIBUTION_AR : SUPPORT_ATTRIBUTION_EN}
              </Text>
              <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', gap: 8 }}>
                <Pressable onPress={() => Linking.openURL(SUPPORT_TEL).catch(() => {})} style={[styles.goldBtn, { flex: 1, backgroundColor: c.gold }]}>
                  <Text style={[styles.goldBtnText, { color: c.obsidian }]}>📞 {SUPPORT_PHONE}</Text>
                </Pressable>
                <Pressable onPress={() => Linking.openURL(SUPPORT_WHATSAPP).catch(() => {})} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.gold }]}>
                  <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>WhatsApp</Text>
                </Pressable>
              </View>
              <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 6 }}>
                {[
                  { ar: 'المطعم متأخر في التجهيز', en: 'Store prep delay' },
                  { ar: 'العميل لا يرد على الاتصال', en: 'Customer unreachable' },
                  { ar: 'مشكلة في المحفظة أو التسوية', en: 'Wallet/Payout issue' },
                  { ar: 'بلاغ عطل أو ازدحام طارئ', en: 'Emergency route delay' },
                ].map((tpl) => (
                  <Pressable
                    key={tpl.en}
                    onPress={() => setTicketForm((f) => ({ ...f, subject: isAr ? tpl.ar : tpl.en }))}
                    style={[styles.secondaryBtn, { backgroundColor: c.panelAlt, borderColor: c.gold, paddingVertical: 6, paddingHorizontal: 10 }]}
                  >
                    <Text style={{ color: c.ink, fontSize: 11, fontWeight: '700' }}>{isAr ? tpl.ar : tpl.en}</Text>
                  </Pressable>
                ))}
              </View>
              <TextInput
                value={ticketForm.subject}
                onChangeText={(v) => setTicketForm((f) => ({ ...f, subject: v }))}
                placeholder={t('عنوان البلاغ', 'Issue Subject')}
                placeholderTextColor="#8E94A0"
                style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left' }]}
              />
              <TextInput
                value={ticketForm.message}
                onChangeText={(v) => setTicketForm((f) => ({ ...f, message: v }))}
                multiline
                placeholder={t('تفاصيل البلاغ الميداني لإدارة الأسطول...', 'Field report details...')}
                placeholderTextColor="#8E94A0"
                style={[styles.input, { minHeight: 84, textAlignVertical: 'top', backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left' }]}
              />
              <View style={styles.rowGap}>
                <Pressable
                  disabled={uploadingTicketPhoto}
                  onPress={() =>
                    void uploadPhotoHelper(
                      'TICKET',
                      (url) => setTicketForm((f) => ({ ...f, photoUrl: url })),
                      setUploadingTicketPhoto,
                      'camera',
                    )
                  }
                  style={[styles.secondaryBtn, { flex: 1, backgroundColor: c.obsidian, borderColor: c.gold, flexDirection: 'row', justifyContent: 'center', gap: 6 }]}
                >
                  <Ionicons name="camera-outline" size={16} color={c.goldBright} />
                  <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>
                    {uploadingTicketPhoto ? t('جاري الرفع...', 'Uploading...') : t('تصوير إثبات', 'Camera')}
                  </Text>
                </Pressable>
                <Pressable
                  disabled={uploadingTicketPhoto}
                  onPress={() =>
                    void uploadPhotoHelper(
                      'TICKET',
                      (url) => setTicketForm((f) => ({ ...f, photoUrl: url })),
                      setUploadingTicketPhoto,
                      'gallery',
                    )
                  }
                  style={[styles.secondaryBtn, { flex: 1, backgroundColor: c.obsidian, borderColor: c.borderStrong, flexDirection: 'row', justifyContent: 'center', gap: 6 }]}
                >
                  <Ionicons name="image-outline" size={16} color="#FFFFFF" />
                  <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('من المعرض', 'Gallery')}</Text>
                </Pressable>
              </View>
              {ticketForm.photoUrl ? (
                <View style={styles.rowBetween}>
                  <Text style={{ color: c.success, fontSize: 12, fontWeight: '700' }}>
                    {t('✓ تم إرفاق الصورة وتأكيدها من الخادم', '✓ Photo attached & verified')}
                  </Text>
                  <Pressable onPress={() => setTicketForm((f) => ({ ...f, photoUrl: '' }))}>
                    <Text style={{ color: c.danger, fontSize: 11, fontWeight: '700' }}>{t('إزالة', 'Remove')}</Text>
                  </Pressable>
                </View>
              ) : null}
              <Pressable
                disabled={submittingTicket || uploadingTicketPhoto}
                onPress={async () => {
                  const ok = await submitTicket();
                  if (ok) {
                    setSupportModalOpen(false);
                  }
                }}
                style={[styles.goldBtn, { backgroundColor: c.gold, opacity: submittingTicket || uploadingTicketPhoto ? 0.65 : 1 }]}
              >
                <Text style={[styles.goldBtnText, { color: c.obsidian }]}>
                  {submittingTicket ? t('جاري الإرسال...', 'Submitting...') : t('إرسال بلاغ الدعم الآن', 'Send Support Report')}
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Delay / Field Issue Report Modal (with real Camera / Gallery Photo Upload) */}
      <Modal
        visible={Boolean(issueModalOrder)}
        transparent
        animationType="fade"
        onRequestClose={() => setIssueModalOrder(null)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setIssueModalOrder(null)} />
          <View style={[styles.modalSheet, { backgroundColor: c.panel, borderColor: c.gold }]}>
            <Text style={[styles.cardTitle, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>
              {t('إرسال بلاغ تأخير أو مشكلة للإدارة والعميل', 'Report Delay / Issue to Admin & Customer')} #{issueModalOrder?.orderNumber}
            </Text>
            <View style={{ flexDirection: isAr ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 6 }}>
              {(
                [
                  { id: 'KITCHEN_CONGESTION', ar: '🍳 زحمة بالمطعم', en: 'Kitchen Rush' },
                  { id: 'TRAFFIC_CONGESTION', ar: '🚦 ازدحام مروري', en: 'Traffic' },
                  { id: 'STORE_CLOSED', ar: '🔒 المتجر مغلق', en: 'Store Closed' },
                  { id: 'ORDER_ISSUE', ar: '⚠️ مشكلة بالطلب', en: 'Order Issue' },
                ] as const
              ).map((opt) => {
                const active = issueKind === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => setIssueKind(opt.id)}
                    style={[
                      styles.secondaryBtn,
                      {
                        backgroundColor: active ? c.obsidian : c.panelAlt,
                        borderColor: active ? c.gold : c.border,
                        paddingVertical: 7,
                        paddingHorizontal: 10,
                      },
                    ]}
                  >
                    <Text style={{ color: active ? c.goldBright : c.ink, fontSize: 11, fontWeight: '800' }}>
                      {isAr ? opt.ar : opt.en}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {issueKind === 'TRAFFIC_CONGESTION' || issueKind === 'KITCHEN_CONGESTION' ? (
              <View style={{ gap: 6 }}>
                <Text style={[styles.subText, { color: c.muted, textAlign: isAr ? 'right' : 'left' }]}>
                  {t('الوقت الإضافي المتوقع:', 'Estimated extra delay:')}
                </Text>
                <View style={styles.rowGap}>
                  {[10, 20, 30].map((mins) => {
                    const active = issueExtraMins === mins;
                    return (
                      <Pressable
                        key={mins}
                        onPress={() => setIssueExtraMins(mins)}
                        style={[
                          styles.secondaryBtn,
                          {
                            flex: 1,
                            backgroundColor: active ? c.gold : c.panelAlt,
                            borderColor: active ? c.gold : c.border,
                            paddingVertical: 7,
                          },
                        ]}
                      >
                        <Text style={{ color: active ? c.obsidian : c.ink, fontSize: 12, fontWeight: '800' }}>
                          +{mins}{t('د', 'm')}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
            <TextInput
              value={issueNote}
              onChangeText={setIssueNote}
              multiline
              placeholder={t('اكتب توضيحاً مختصراً للإدارة والعميل (اختياري)...', 'Short note for Admin & customer (optional)...')}
              placeholderTextColor="#8E94A0"
              style={[styles.input, { minHeight: 68, textAlignVertical: 'top', backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left' }]}
            />
            <View style={styles.rowGap}>
              <Pressable
                disabled={uploadingIssuePhoto}
                onPress={() => void uploadPhotoHelper('ORDER_ISSUE', setIssuePhotoUrl, setUploadingIssuePhoto, 'camera')}
                style={[styles.secondaryBtn, { flex: 1, backgroundColor: c.obsidian, borderColor: c.gold, flexDirection: 'row', justifyContent: 'center', gap: 6 }]}
              >
                <Ionicons name="camera-outline" size={16} color={c.goldBright} />
                <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>
                  {uploadingIssuePhoto ? t('جاري الرفع...', 'Uploading...') : t('تصوير الحالة', 'Take Photo')}
                </Text>
              </Pressable>
              <Pressable
                disabled={uploadingIssuePhoto}
                onPress={() => void uploadPhotoHelper('ORDER_ISSUE', setIssuePhotoUrl, setUploadingIssuePhoto, 'gallery')}
                style={[styles.secondaryBtn, { flex: 1, backgroundColor: c.obsidian, borderColor: c.borderStrong, flexDirection: 'row', justifyContent: 'center', gap: 6 }]}
              >
                <Ionicons name="image-outline" size={16} color="#FFFFFF" />
                <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('من المعرض', 'Gallery')}</Text>
              </Pressable>
            </View>
            {issuePhotoUrl ? (
              <View style={styles.rowBetween}>
                <Text style={{ color: c.success, fontSize: 12, fontWeight: '700' }}>
                  {t('✓ تم إرفاق الصورة وتُرسل مباشرة للإدارة', '✓ Photo attached & sent to Admin')}
                </Text>
                <Pressable onPress={() => setIssuePhotoUrl('')}>
                  <Text style={{ color: c.danger, fontSize: 11, fontWeight: '700' }}>{t('إزالة', 'Remove')}</Text>
                </Pressable>
              </View>
            ) : null}
            <View style={styles.rowGap}>
              <Pressable onPress={() => setIssueModalOrder(null)} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}>
                <Text style={[styles.secondaryBtnText, { color: '#FFFFFF' }]}>{t('إلغاء', 'Cancel')}</Text>
              </Pressable>
              <Pressable
                disabled={Boolean(issueModalOrder && sendingDelayId === issueModalOrder.id) || uploadingIssuePhoto}
                onPress={() =>
                  issueModalOrder &&
                  void reportOrderDelay(issueModalOrder.id, issueKind, issueExtraMins, {
                    note: issueNote,
                    photoUrl: issuePhotoUrl,
                  })
                }
                style={[
                  styles.goldBtn,
                  {
                    flex: 1,
                    backgroundColor: c.gold,
                    opacity: (issueModalOrder && sendingDelayId === issueModalOrder.id) || uploadingIssuePhoto ? 0.65 : 1,
                  },
                ]}
              >
                <Text style={[styles.goldBtnText, { color: c.obsidian }]}>
                  {issueModalOrder && sendingDelayId === issueModalOrder.id
                    ? t('جاري الإرسال...', 'Sending...')
                    : t('إرسال البلاغ الآن', 'Send Report Now')}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Pickup Proof Modal */}
      <Modal visible={Boolean(pickupOrderModal)} transparent animationType="fade" onRequestClose={() => setPickupOrderModal(null)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPickupOrderModal(null)} />
          <View style={[styles.modalSheet, { backgroundColor: c.panel, borderColor: c.gold }]}>
            <Text style={[styles.cardTitle, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>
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
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setProfileVerifyOpen(false)} />
          <View style={[styles.modalSheet, { backgroundColor: c.panel, borderColor: c.gold }]}>
            <Text style={[styles.cardTitle, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{t('تأكيد أمني قبل حفظ البيانات', 'Security Confirmation Required')}</Text>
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
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setRejectOfferId(null)} />
          <View style={[styles.modalSheet, { backgroundColor: c.panel, borderColor: c.gold }]}>
            <Text style={[styles.cardTitle, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>{t('سبب رفض العرض', 'Decline Offer Reason')}</Text>
            <TextInput
              value={rejectReason}
              onChangeText={setRejectReason}
              placeholder={t('ازدحام مروري / بعيد جداً / غير متاح', 'Traffic / Too far / Unavailable')}
              placeholderTextColor="#8E94A0"
              style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left' }]}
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
      <Modal visible={Boolean(deliverOrderModal)} transparent animationType="fade" onRequestClose={() => setDeliverOrderModal(null)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setDeliverOrderModal(null)} />
          <View style={[styles.modalSheet, { backgroundColor: c.panel, borderColor: c.gold }]}>
            <Text style={[styles.cardTitle, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>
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
              style={[styles.input, { backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left' }]}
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
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setDeleteOpen(false)} />
          <View style={[styles.modalSheet, { backgroundColor: c.panel, borderColor: c.danger }]}>
            <Text style={[styles.cardTitle, { color: c.danger, textAlign: isAr ? 'right' : 'left' }]}>{t('تأكيد حذف حساب المندوب', 'Confirm Driver Account Deletion')}</Text>
            <Text style={[styles.subText, { color: c.muted, textAlign: isAr ? 'right' : 'left' }]}>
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
      <Modal visible={Boolean(chatOrder)} transparent animationType="fade" onRequestClose={() => setChatOrder(null)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setChatOrder(null)} />
          <View style={[styles.modalSheet, { backgroundColor: c.panel, borderColor: c.gold }]}>
            <Text style={[styles.cardTitle, { color: c.ink, textAlign: isAr ? 'right' : 'left' }]}>
              {t('محادثة الطلب', 'Order Chat')} #{chatOrder?.orderNumber}
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {[
                { ar: 'وصلت للمطعم', en: 'Arrived at store' },
                { ar: 'في الطريق إليك الآن', en: 'On my way now' },
                { ar: 'أنا عند الموقع / الباب', en: 'I am at the location' },
              ].map((qr) => (
                <Pressable
                  key={qr.en}
                  onPress={() => void sendChatMessage(isAr ? qr.ar : qr.en)}
                  style={[styles.secondaryBtn, { backgroundColor: c.panelAlt, borderColor: c.borderStrong, paddingVertical: 6, paddingHorizontal: 10 }]}
                >
                  <Text style={{ color: c.ink, fontSize: 11, fontWeight: '700' }}>{isAr ? qr.ar : qr.en}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <ScrollView style={{ maxHeight: 220 }}>
              {chatMessages.length === 0 ? (
                <Text style={[styles.subText, { color: c.muted }]}>{t('لا توجد رسائل بعد.', 'No messages yet.')}</Text>
              ) : (
                chatMessages.map((m) => (
                  <View key={m.id} style={[styles.chatBubble, { backgroundColor: c.inputBg, borderColor: c.border }]}>
                    <Text style={[styles.earnBadge, { color: c.goldTextOnBg }]}>
                      {m.senderName} {m.senderRole ? `(${m.senderRole})` : ''}
                    </Text>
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
                style={[styles.input, { flex: 1, backgroundColor: c.inputBg, borderColor: c.borderStrong, color: c.ink, textAlign: isAr ? 'right' : 'left' }]}
              />
              <Pressable onPress={() => void sendChatMessage()} style={[styles.goldBtn, { backgroundColor: c.gold }]}>
                <Text style={[styles.goldBtnText, { color: c.obsidian }]}>{t('إرسال', 'Send')}</Text>
              </Pressable>
            </View>
            <Pressable onPress={() => setChatOrder(null)} style={[styles.secondaryBtn, { backgroundColor: c.obsidian, borderColor: c.borderStrong }]}>
              <Text style={[styles.secondaryBtnText, { color: c.goldBright }]}>{t('إغلاق', 'Close')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      <AnimatedSideDrawer
        visible={drawerOpen}
        isAr={isAr}
        theme={c}
        userName={user.fullName}
        userSubtitle={`${driver.vehicleType} · ${driver.plateNumber}`}
        isOnline={driver.isOnline}
        stats={[
          { label: t('عروض', 'Offers'), value: String(offers.length) },
          { label: t('مهام', 'Tasks'), value: String(activeOrders.length) },
          { label: t('اليوم', 'Today'), value: formatYER(earnings?.todayEarnings ?? 0, lang) },
        ]}
        sections={[
          {
            title: t('التحكم الميداني', 'Field Navigation'),
            items: [
              { id: 'radar', label: t('رادار الطلبات والـ GPS', 'Dispatch Radar & GPS'), icon: 'radio-outline', active: tab === 'radar', badge: offers.length, onPress: () => setTab('radar') },
              { id: 'tasks', label: t('المهام النشطة والتسليم', 'Active Delivery Tasks'), icon: 'bicycle-outline', active: tab === 'tasks', badge: activeOrders.length, onPress: () => setTab('tasks') },
              { id: 'earnings', label: t('الأرباح والمكافآت والسحب', 'Earnings, Missions & Payouts'), icon: 'wallet-outline', active: tab === 'earnings', onPress: () => setTab('earnings') },
              { id: 'account', label: t('الملف الشخصي والبصمة والدعم', 'Profile, Security & Support'), icon: 'person-outline', active: tab === 'account', onPress: () => setTab('account') },
            ],
          },
        ]}
        onClose={() => setDrawerOpen(false)}
        onToggleTheme={onToggleTheme}
        onToggleLang={onToggleLang}
        soundMuted={soundMuted}
        onToggleSound={() => {
          const next = !soundMuted;
          setSoundMuted(next);
          void setDriverSoundMuted(next);
        }}
        onOpenSupport={() => setSupportModalOpen(true)}
        onToggleOnline={() => { void toggleOnline(); }}
        onLogout={() => { void onLogout(); }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  header: {
    backgroundColor: '#14171F',
    paddingHorizontal: 14,
    paddingTop: Platform.OS === 'android' ? 8 : 6,
    paddingBottom: 10,
    minHeight: 54,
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
  topNavBar: {
    borderBottomWidth: 1,
    paddingVertical: 6,
  },
  topNavScroll: {
    paddingHorizontal: 12,
    gap: 8,
    alignItems: 'center',
  },
  topNavItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  topNavLabel: { fontSize: 12, fontWeight: '800' },
  topNavBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topNavBadgeText: { color: '#0E121A', fontSize: 10, fontWeight: '900' },
  sideModalRoot: { flex: 1, flexDirection: 'row' },
  sideBackdropScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(6,8,12,0.58)' },
  sideDrawerPanel: {
    width: '84%',
    maxWidth: 332,
    height: '100%',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? 42 : 52,
    paddingBottom: 24,
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 20,
    elevation: 18,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(8,10,14,0.62)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalSheet: {
    borderRadius: 22,
    padding: 18,
    gap: 12,
    borderWidth: 1,
    width: '100%',
    maxWidth: 460,
  },
  chatBubble: { borderRadius: 10, padding: 10, marginBottom: 6, borderWidth: 1 },
  codBanner: { backgroundColor: 'rgba(212,175,55,0.14)', borderRadius: 10, padding: 10, borderWidth: 1 },
  codBannerText: { fontSize: 13, fontWeight: '800', textAlign: 'center' },
  drawerRoot: { flex: 1, flexDirection: 'row', backgroundColor: 'rgba(0,0,0,0.52)' },
  drawerBackdrop: { flex: 1 },
  drawerPanel: { width: '78%', maxWidth: 320, padding: 18, paddingTop: 48, gap: 12, borderLeftWidth: 1 },
  drawerItem: { paddingVertical: 12, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1 },
  drawerSupportBox: { padding: 12, borderRadius: 12, borderWidth: 1, gap: 8, marginTop: 6 },
});
