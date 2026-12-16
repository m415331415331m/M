import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  I18nManager,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Bell, Crown, Fingerprint, Lock, LogOut, ShieldCheck, ShoppingBag, X } from 'lucide-react-native';
import appConfig from './app.json';
import {
  clearBootstrapCache,
  getMobileToken,
  getOfflineGpsQueue,
  mobileApi,
  readBootstrapCache,
  setMobileToken,
  writeBootstrapCache,
} from './src/api/client';
import {
  disableBiometricsOnDevice,
  enrollBiometricsForUser,
  getBiometricCapabilities,
  getRememberMePreference,
  getStoredBiometricConfig,
  isBiometricPromptDismissed,
  markBiometricPromptDismissed,
  setRememberMePreference,
  unlockSavedSessionWithBiometrics,
  updateBiometricAppLock,
  type BiometricCapabilities,
  type StoredBiometricConfig,
} from './src/services/biometrics';
import { AuthGate } from './src/screens/AuthGate';
import { CustomerWorkspace } from './src/screens/CustomerWorkspace';
import { DriverPendingScreen } from './src/screens/DriverPendingScreen';
import { DriverWorkspace } from './src/screens/DriverWorkspace';
import { PALETTE } from './src/theme';
import {
  Address,
  AuthUser,
  CustomerOrder,
  CustomerTabKey,
  DeliveryZone,
  DriverDocument,
  DriverEarnings,
  DriverOffer,
  DriverOrder,
  DriverProfile,
  DriverTabKey,
  Lang,
  NotificationItem,
  Product,
  SessionRecord,
  SiteConfig,
  Store,
  WalletTx,
} from './src/types';

function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

interface BootstrapSnapshot {
  siteConfig?: SiteConfig | null;
  zones?: DeliveryZone[];
  user?: AuthUser | null;
  stores?: Store[];
  customerOrders?: CustomerOrder[];
  addresses?: Address[];
  walletBalance?: number;
  loyaltyPoints?: number;
  driver?: DriverProfile | null;
}

export default function App() {
  const [lang, setLang] = useState<Lang>('ar');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');

  const [siteConfig, setSiteConfig] = useState<SiteConfig | null>(null);
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [user, setUser] = useState<AuthUser | null>(null);

  const [bioCaps, setBioCaps] = useState<BiometricCapabilities | null>(null);
  const [storedBio, setStoredBio] = useState<StoredBiometricConfig | null>(null);
  const [rememberMePref, setRememberMePref] = useState(true);
  const [biometricLocked, setBiometricLocked] = useState(false);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [bioActivateModalVisible, setBioActivateModalVisible] = useState(false);
  const [bioEnrollBusy, setBioEnrollBusy] = useState(false);
  const sessionUnlockedRef = useRef(false);
  const autoUnlockPromptedRef = useRef(false);

  const [notifDrawerVisible, setNotifDrawerVisible] = useState(false);
  const [logoutConfirmVisible, setLogoutConfirmVisible] = useState(false);

  // Customer State
  const [customerTab, setCustomerTab] = useState<CustomerTabKey>('home');
  const [selectedCity, setSelectedCity] = useState('');
  const [searchText, setSearchText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'rating' | 'deliveryFee' | 'prepTime'>('rating');
  const [openOnly, setOpenOnly] = useState(false);

  const [stores, setStores] = useState<Store[]>([]);
  const [favorites, setFavorites] = useState<Store[]>([]);
  const [customerOrders, setCustomerOrders] = useState<CustomerOrder[]>([]);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [walletBalance, setWalletBalance] = useState(0);
  const [loyaltyPoints, setLoyaltyPoints] = useState(0);
  const [walletTxs, setWalletTxs] = useState<WalletTx[]>([]);
  const [sessionsList, setSessionsList] = useState<SessionRecord[]>([]);
  const [tickets, setTickets] = useState<Array<{ id: number; subject: string; status: string; adminReply?: string }>>([]);
  const [cart, setCart] = useState<Array<{ product: Product; store: Store; quantity: number; selectedOptionIds: string[] }>>([]);
  const [cartModalVisible, setCartModalVisible] = useState(false);

  // Driver State
  const [driverTab, setDriverTab] = useState<DriverTabKey>('home');
  const [driver, setDriver] = useState<DriverProfile | null>(null);
  const [driverActiveOrders, setDriverActiveOrders] = useState<DriverOrder[]>([]);
  const [driverHistoryOrders, setDriverHistoryOrders] = useState<DriverOrder[]>([]);
  const [driverOffers, setDriverOffers] = useState<DriverOffer[]>([]);
  const [driverEarnings, setDriverEarnings] = useState<DriverEarnings | null>(null);
  const [driverReviews, setDriverReviews] = useState<Array<{ id: number; courierRating: number; comment: string }>>([]);
  const [driverDocs, setDriverDocs] = useState<DriverDocument[]>([]);
  const [offlineQueueCount, setOfflineQueueCount] = useState(0);

  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  const loadAll = useCallback(
    async (justSignedIn = false) => {
      const isFreshSignIn = justSignedIn === true;
      let authenticatedUser: AuthUser | null = null;
      try {
        if (isFreshSignIn) {
          sessionUnlockedRef.current = true;
          autoUnlockPromptedRef.current = true;
          setBiometricLocked(false);
        }

        const [existingToken, cached, remPref, bioCfg, caps, dismissedPrompt] = await Promise.all([
          getMobileToken(),
          readBootstrapCache<BootstrapSnapshot>(),
          getRememberMePreference(),
          getStoredBiometricConfig(),
          getBiometricCapabilities(),
          isBiometricPromptDismissed(),
        ]);

        setRememberMePref(remPref);
        setStoredBio(bioCfg);
        setBioCaps(caps);

        if (cached?.siteConfig) setSiteConfig((prev) => prev ?? cached.siteConfig ?? null);
        if (cached?.zones?.length) setZones((prev) => (prev.length > 0 ? prev : cached.zones ?? []));

        if (existingToken && !isFreshSignIn) {
          if (bioCfg?.appLockEnabled && caps.hardwareAvailable && caps.isEnrolled && !sessionUnlockedRef.current) {
            setBiometricLocked(true);
          }
          if (cached?.user && ['CUSTOMER', 'DRIVER'].includes(cached.user.roleCode)) {
            setUser((prev) => prev ?? cached.user ?? null);
            if (cached.stores) setStores((prev) => (prev.length > 0 ? prev : cached.stores ?? []));
            if (cached.customerOrders) setCustomerOrders((prev) => (prev.length > 0 ? prev : cached.customerOrders ?? []));
            if (cached.addresses) setAddresses((prev) => (prev.length > 0 ? prev : cached.addresses ?? []));
            if (typeof cached.walletBalance === 'number') setWalletBalance((prev) => prev || cached.walletBalance || 0);
            if (typeof cached.loyaltyPoints === 'number') setLoyaltyPoints((prev) => prev || cached.loyaltyPoints || 0);
            if (cached.driver) setDriver((prev) => prev ?? cached.driver ?? null);
            setLoading(false);
          }
        }

        const [cfg, zonesRes, meRes] = await Promise.all([
          mobileApi<SiteConfig>('/api/public/site-config').catch(() => null),
          mobileApi<{ zones: DeliveryZone[] }>('/api/public/zones').catch(() => null),
          existingToken
            ? mobileApi<{ user: AuthUser; addresses: Address[] }>('/api/auth/me').catch(() => null)
            : Promise.resolve(null),
        ]);

        if (cfg) setSiteConfig(cfg);
        if (zonesRes?.zones) setZones(zonesRes.zones);

        let userAddresses: Address[] = [];
        if (existingToken && meRes?.user) {
          authenticatedUser = meRes.user;
          userAddresses = meRes.addresses ?? [];
        } else if (existingToken && !meRes) {
          await setMobileToken(null);
          await clearBootstrapCache();
          setBiometricLocked(false);
          authenticatedUser = null;
        }

        if (authenticatedUser && !['CUSTOMER', 'DRIVER'].includes(authenticatedUser.roleCode)) {
          await mobileApi('/api/auth/logout', { method: 'POST' }).catch(() => {});
          await setMobileToken(null);
          await clearBootstrapCache();
          setUser(null);
          setDriver(null);
          setBiometricLocked(false);
          setMessage(
            t(
              'هذا الحساب إداري أو تجاري — يرجى استخدام برنامج سطح المكتب MAWASIL Desktop',
              'Management and merchant accounts must sign in on MAWASIL Desktop Console',
            ),
          );
          authenticatedUser = null;
        }

        setUser(authenticatedUser);

        if (authenticatedUser?.roleCode === 'DRIVER') {
          const [q, profileRes, notifRes, docsRes, sessRes] = await Promise.all([
            getOfflineGpsQueue(),
            mobileApi<{ driver: DriverProfile; user: AuthUser; activeOrders: DriverOrder[]; historyOrders: DriverOrder[] }>(
              '/api/driver/profile',
            ),
            mobileApi<{ notifications: NotificationItem[] }>('/api/notifications'),
            mobileApi<{ documents: DriverDocument[] }>('/api/driver/documents'),
            mobileApi<{ sessions: SessionRecord[] }>('/api/auth/sessions'),
          ]);

          setOfflineQueueCount(q.length);
          setDriver(profileRes.driver);
          setDriverActiveOrders(profileRes.activeOrders ?? []);
          setDriverHistoryOrders(profileRes.historyOrders ?? []);
          setNotifications(notifRes.notifications ?? []);
          setDriverDocs(docsRes.documents ?? []);
          setSessionsList(sessRes.sessions ?? []);

          if (profileRes.driver?.verificationStatus === 'APPROVED') {
            const [offersRes, earnRes, walletRes] = await Promise.all([
              mobileApi<{ offers: DriverOffer[] }>('/api/driver/offers'),
              mobileApi<DriverEarnings>('/api/driver/earnings'),
              mobileApi<{ wallet: { balance: string }; transactions: WalletTx[]; reviews: typeof driverReviews }>(
                '/api/driver/wallet',
              ),
            ]);
            setDriverOffers(offersRes.offers ?? []);
            setDriverEarnings(earnRes);
            setWalletBalance(Number(walletRes.wallet?.balance ?? 0));
            setWalletTxs(walletRes.transactions ?? []);
            setDriverReviews(walletRes.reviews ?? []);
          } else {
            setDriverOffers([]);
            setDriverEarnings(null);
            setWalletBalance(0);
            setWalletTxs([]);
            setDriverReviews([]);
          }

          await writeBootstrapCache({
            siteConfig: cfg ?? cached?.siteConfig ?? null,
            zones: zonesRes?.zones ?? cached?.zones ?? [],
            user: authenticatedUser,
            driver: profileRes.driver,
          });
        } else if (authenticatedUser) {
          setDriver(null);
          const params = new URLSearchParams();
          if (categoryFilter !== 'all') params.set('type', categoryFilter);
          if (searchText.trim()) params.set('q', searchText.trim());
          if (selectedCity) params.set('city', selectedCity);
          if (openOnly) params.set('openNow', 'true');
          params.set('sort', sortBy);

          setAddresses(userAddresses);
          const [searchRes, ordRes, favRes, notifRes, walletRes, sessRes, ticketRes] = await Promise.all([
            mobileApi<{ stores: Store[] }>(`/api/public/search?${params.toString()}`),
            mobileApi<{ orders: CustomerOrder[] }>('/api/customer/orders'),
            mobileApi<{ favorites: Store[] }>('/api/customer/favorites'),
            mobileApi<{ notifications: NotificationItem[] }>('/api/notifications'),
            mobileApi<{ wallet: { balance: string }; loyaltyPoints: number; transactions: WalletTx[] }>(
              '/api/customer/wallet',
            ),
            mobileApi<{ sessions: SessionRecord[] }>('/api/auth/sessions'),
            mobileApi<{ tickets: typeof tickets }>('/api/support/tickets'),
          ]);

          const freshStores = searchRes.stores ?? [];
          const freshOrders = ordRes.orders ?? [];
          const freshBal = Number(walletRes.wallet?.balance ?? 0);
          const freshPts = walletRes.loyaltyPoints ?? 0;

          setStores(freshStores);
          setCustomerOrders(freshOrders);
          setFavorites(favRes.favorites ?? []);
          setNotifications(notifRes.notifications ?? []);
          setWalletBalance(freshBal);
          setLoyaltyPoints(freshPts);
          setWalletTxs(walletRes.transactions ?? []);
          setSessionsList(sessRes.sessions ?? []);
          setTickets(ticketRes.tickets ?? []);

          await writeBootstrapCache({
            siteConfig: cfg ?? cached?.siteConfig ?? null,
            zones: zonesRes?.zones ?? cached?.zones ?? [],
            user: authenticatedUser,
            stores: freshStores.slice(0, 24),
            customerOrders: freshOrders.slice(0, 12),
            addresses: userAddresses,
            walletBalance: freshBal,
            loyaltyPoints: freshPts,
          });
        } else {
          setDriver(null);
          setStores([]);
          setAddresses([]);
          setCustomerOrders([]);
          setFavorites([]);
          setNotifications([]);
          setWalletBalance(0);
          setLoyaltyPoints(0);
          setWalletTxs([]);
          setSessionsList([]);
          setTickets([]);
          setBiometricLocked(false);
        }

        const alreadyBoundToUser =
          bioCfg && authenticatedUser && bioCfg.email.toLowerCase() === authenticatedUser.email.toLowerCase();
        if (
          isFreshSignIn &&
          authenticatedUser &&
          caps.hardwareAvailable &&
          caps.isEnrolled &&
          !alreadyBoundToUser &&
          !dismissedPrompt
        ) {
          setBioActivateModalVisible(true);
        }
      } catch (err) {
        if (authenticatedUser) {
          setMessage((err as Error).message);
        }
      } finally {
        setLoading(false);
      }
    },
    [categoryFilter, openOnly, searchText, selectedCity, sortBy, t],
  );

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), 5500);
    return () => clearTimeout(timer);
  }, [message]);

  const handleBiometricUnlock = useCallback(async () => {
    if (unlockBusy) return;
    setUnlockBusy(true);
    try {
      await unlockSavedSessionWithBiometrics(lang);
      sessionUnlockedRef.current = true;
      setBiometricLocked(false);
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setUnlockBusy(false);
    }
  }, [lang, unlockBusy]);

  useEffect(() => {
    if (biometricLocked && !autoUnlockPromptedRef.current && user) {
      autoUnlockPromptedRef.current = true;
      handleBiometricUnlock().catch(() => {});
    }
  }, [biometricLocked, handleBiometricUnlock, user]);

  const handleEnrollBiometrics = useCallback(async () => {
    if (!user || bioEnrollBusy) return;
    setBioEnrollBusy(true);
    try {
      const nextCfg = await enrollBiometricsForUser(user, lang, true);
      setStoredBio(nextCfg);
      setRememberMePref(true);
      setBioActivateModalVisible(false);
      setMessage(t('تم تفعيل الدخول وقفل التطبيق بالبصمة بنجاح', 'Biometric Sign-In and App Lock enabled'));
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBioEnrollBusy(false);
    }
  }, [bioEnrollBusy, lang, t, user]);

  const handleDisableBiometrics = useCallback(async () => {
    await disableBiometricsOnDevice();
    setStoredBio(null);
    setBiometricLocked(false);
    setMessage(t('تم إلغاء ربط البصمة بهذا الجهاز', 'Biometrics unlinked from this device'));
  }, [t]);

  const handleToggleAppLock = useCallback(
    async (enabled: boolean) => {
      const updated = await updateBiometricAppLock(enabled);
      setStoredBio(updated);
      setMessage(
        enabled
          ? t('تم تفعيل قفل التطبيق بالبصمة عند الفتح', 'Biometric lock on launch enabled')
          : t('تم إيقاف القفل التلقائي عند الفتح مع بقاء الدخول بالبصمة مفعلاً', 'Launch lock paused while quick biometric sign-in stays active'),
      );
    },
    [t],
  );

  const handleToggleRememberMe = useCallback(
    async (enabled: boolean) => {
      setRememberMePref(enabled);
      await setRememberMePreference(enabled);
      if (!enabled) {
        const tok = await getMobileToken();
        if (tok) await setMobileToken(tok, false);
      } else {
        const tok = await getMobileToken();
        if (tok) await setMobileToken(tok, true);
      }
      setMessage(
        enabled
          ? t('تم تفعيل حفظ تسجيل الدخول تلقائياً', 'Keep Me Signed In enabled')
          : t('لن يتم حفظ الجلسة بعد إغلاق التطبيق', 'Session will not persist after closing app'),
      );
    },
    [t],
  );

  const performSignOut = async () => {
    setLogoutConfirmVisible(false);
    setBiometricLocked(false);
    sessionUnlockedRef.current = false;
    autoUnlockPromptedRef.current = false;
    await mobileApi('/api/auth/logout', { method: 'POST' }).catch(() => {});
    await setMobileToken(null);
    await clearBootstrapCache();
    setUser(null);
    setDriver(null);
    setCustomerOrders([]);
    setCart([]);
    setCustomerTab('home');
    setDriverTab('home');
    await loadAll(false);
  };

  const requestSignOut = useCallback(async () => {
    setLogoutConfirmVisible(true);
  }, []);

  const isDriverMode = user?.roleCode === 'DRIVER' && driver !== null;
  const isDriverApproved = isDriverMode && driver?.verificationStatus === 'APPROVED';
  const totalCartItems = cart.reduce((s, c) => s + c.quantity, 0);
  const unreadCount = useMemo(() => notifications.filter((n) => !n.isRead).length, [notifications]);
  const isErrorMsg = /خطأ|فشل|غير|مرفوض|error|failed|invalid|denied|unavailable|required/i.test(message);

  const currentAppVersion = appConfig.expo?.version || '2.1.0';
  const minRequiredVersion =
    siteConfig?.appVersions?.minMobileVersion ||
    siteConfig?.appVersions?.minAndroidVersion ||
    '';
  const updateRequired = Boolean(minRequiredVersion && compareSemver(currentAppVersion, minRequiredVersion) < 0);

  const handleNotificationTap = async (item: NotificationItem) => {
    if (!item.isRead) {
      await mobileApi(`/api/notifications/${item.id}/read`, { method: 'POST' }).catch(() => {});
      setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)));
    }
    setNotifDrawerVisible(false);
    const kind = String(item.type || '').toUpperCase();
    if (isDriverMode) {
      if (kind.includes('ORDER') || kind.includes('DISPATCH') || kind.includes('DELIVERY')) {
        setDriverTab('tasks');
      } else {
        setDriverTab('account');
      }
    } else if (kind.includes('ORDER') || kind.includes('DELIVERY')) {
      setCustomerTab('orders');
    } else {
      setCustomerTab('account');
    }
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={[styles.container, isDriverMode && styles.containerDark]} edges={['top', 'right', 'left', 'bottom']}>
        <StatusBar style="light" backgroundColor={PALETTE.obsidian} translucent={false} />

      <View style={[styles.header, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
        <View style={[styles.brandCluster, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
          <View style={styles.crestBox}>
            <Crown color={PALETTE.gold} size={17} />
          </View>
          <View style={{ alignItems: isAr ? 'flex-end' : 'flex-start', flex: 1, minWidth: 0 }}>
            <Text style={styles.brand}>MAWASIL GOLD</Text>
            <Text style={styles.roleCaption} numberOfLines={1}>
              {isDriverMode
                ? driver?.isOnline
                  ? t('مندوب توصيل · متصل بالشبكة', 'Courier · Online Dispatch')
                  : t('مندوب توصيل · غير متصل', 'Courier · Offline')
                : user
                  ? `${user.fullName} · ${selectedCity || siteConfig?.deliveryDefaults.defaultCity || t('صنعاء', 'Sanaa')}`
                  : t('بوابة تسجيل الدخول', 'Account Sign In')}
            </Text>
          </View>
        </View>

        <View style={[styles.headerActions, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
          {user && (
            <Pressable
              onPress={() => setNotifDrawerVisible(true)}
              style={styles.bellBtn}
              accessibilityLabel={t('الإشعارات', 'Notifications')}
            >
              <Bell color={PALETTE.gold} size={16} />
              {unreadCount > 0 && (
                <View style={styles.bellBadge}>
                  <Text style={styles.bellBadgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
                </View>
              )}
            </Pressable>
          )}

          <Pressable
            onPress={() => {
              const next = isAr ? 'en' : 'ar';
              setLang(next);
              I18nManager.allowRTL(next === 'ar');
            }}
            style={styles.langBtn}
          >
            <Text style={styles.langBtnText}>{isAr ? 'EN' : 'AR'}</Text>
          </Pressable>

          {user && !isDriverMode && (
            <Pressable
              onPress={() => setCartModalVisible(true)}
              style={[styles.cartBtn, totalCartItems === 0 && styles.cartBtnIdle]}
            >
              <ShoppingBag color={totalCartItems > 0 ? PALETTE.obsidian : PALETTE.gold} size={15} />
              <Text style={[styles.cartBtnText, totalCartItems === 0 && styles.cartBtnTextIdle]}>
                {totalCartItems}
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      {siteConfig?.maintenanceMode?.enabled && (
        <View style={styles.maintBanner}>
          <Text style={styles.maintText}>
            {isAr ? siteConfig.maintenanceMode.messageAr : siteConfig.maintenanceMode.messageEn}
          </Text>
        </View>
      )}

      {updateRequired && (
        <View style={styles.versionBanner}>
          <Text style={styles.versionText}>
            {t(
              `يتوفر إصدار أحدث من التطبيق (${minRequiredVersion}). نسختك الحالية: ${currentAppVersion}`,
              `A newer version (${minRequiredVersion}) is available. Current version: ${currentAppVersion}`,
            )}
          </Text>
        </View>
      )}

      {!!message && (
        <Pressable
          onPress={() => setMessage('')}
          style={[
            styles.toastBanner,
            isErrorMsg && styles.toastBannerError,
            { flexDirection: isAr ? 'row-reverse' : 'row' },
          ]}
        >
          <Text style={[styles.toastText, isErrorMsg && styles.toastTextError, { flex: 1, textAlign: isAr ? 'right' : 'left' }]}>
            {message}
          </Text>
          <X color={isErrorMsg ? '#FCA5A5' : PALETTE.gold} size={15} />
        </Pressable>
      )}

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator color={PALETTE.goldBtn} size="large" />
          <Text style={[styles.loadingCaption, isDriverMode && { color: '#9CA3AF' }]}>
            {t('جاري تجهيز حسابك...', 'Loading your account...')}
          </Text>
        </View>
      ) : !user ? (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.authScrollContent}
            keyboardShouldPersistTaps="handled"
          >
            <AuthGate
              lang={lang}
              siteConfig={siteConfig}
              zones={zones}
              onAuthenticated={loadAll}
              onMessage={setMessage}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      ) : biometricLocked ? (
        <View style={styles.lockOverlayBox}>
          <View style={styles.lockCard}>
            <View style={styles.lockIconCircle}>
              <Fingerprint color={PALETTE.gold} size={34} />
            </View>
            <Text style={styles.lockTitle}>{t('حماية الحساب بالبصمة', 'Biometric Session Lock')}</Text>
            <Text style={styles.lockSubTitle}>
              {t(
                `مرحباً ${user.fullName} — تحقق من بصمتك لفتح التطبيق ومتابعة جلستك المحفوظة فوراً`,
                `Welcome back ${user.fullName} — verify your fingerprint to unlock your saved session`,
              )}
            </Text>
            <Pressable
              onPress={handleBiometricUnlock}
              disabled={unlockBusy}
              style={[styles.lockPrimaryBtn, unlockBusy && { opacity: 0.7 }]}
            >
              <Fingerprint color={PALETTE.obsidian} size={20} />
              <Text style={styles.lockPrimaryText}>
                {unlockBusy ? t('جاري التحقق...', 'Verifying...') : t('فتح ببصمة الإصبع الآن', 'Unlock with Biometrics')}
              </Text>
            </Pressable>
            <Pressable onPress={performSignOut} style={styles.lockSecondaryBtn}>
              <Lock color="#9CA3AF" size={15} />
              <Text style={styles.lockSecondaryText}>
                {t('تسجيل الدخول بكلمة المرور أو حساب آخر', 'Use Password or Another Account')}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : isDriverMode && driver ? (
        isDriverApproved ? (
          <DriverWorkspace
            lang={lang}
            user={user!}
            driver={driver}
            activeTab={driverTab}
            setActiveTab={setDriverTab}
            activeOrders={driverActiveOrders}
            historyOrders={driverHistoryOrders}
            offers={driverOffers}
            earnings={driverEarnings}
            walletBalance={walletBalance}
            walletTxs={walletTxs}
            reviewsList={driverReviews}
            docs={driverDocs}
            sessionsList={sessionsList}
            notifications={notifications}
            offlineQueueCount={offlineQueueCount}
            setOfflineQueueCount={setOfflineQueueCount}
            bioCaps={bioCaps}
            storedBio={storedBio}
            rememberMePref={rememberMePref}
            onToggleRememberMe={handleToggleRememberMe}
            onEnrollBiometrics={handleEnrollBiometrics}
            onDisableBiometrics={handleDisableBiometrics}
            onToggleAppLock={handleToggleAppLock}
            onReload={loadAll}
            onSignOut={requestSignOut}
            onMessage={setMessage}
          />
        ) : (
          <DriverPendingScreen
            lang={lang}
            user={user!}
            driver={driver}
            docs={driverDocs}
            onReload={loadAll}
            onSignOut={requestSignOut}
            onMessage={setMessage}
          />
        )
      ) : (
        <CustomerWorkspace
          lang={lang}
          siteConfig={siteConfig}
          zones={zones}
          selectedCity={selectedCity}
          setSelectedCity={setSelectedCity}
          searchText={searchText}
          setSearchText={setSearchText}
          categoryFilter={categoryFilter}
          setCategoryFilter={setCategoryFilter}
          sortBy={sortBy}
          setSortBy={setSortBy}
          openOnly={openOnly}
          setOpenOnly={setOpenOnly}
          user={user}
          stores={stores}
          favorites={favorites}
          orders={customerOrders}
          addresses={addresses}
          notifications={notifications}
          walletBalance={walletBalance}
          loyaltyPoints={loyaltyPoints}
          walletTxs={walletTxs}
          sessionsList={sessionsList}
          tickets={tickets}
          cart={cart}
          setCart={setCart}
          cartModalVisible={cartModalVisible}
          setCartModalVisible={setCartModalVisible}
          activeTab={customerTab}
          setActiveTab={setCustomerTab}
          bioCaps={bioCaps}
          storedBio={storedBio}
          rememberMePref={rememberMePref}
          onToggleRememberMe={handleToggleRememberMe}
          onEnrollBiometrics={handleEnrollBiometrics}
          onDisableBiometrics={handleDisableBiometrics}
          onToggleAppLock={handleToggleAppLock}
          onReload={loadAll}
          onSignOut={requestSignOut}
          onMessage={setMessage}
        />
      )}

      {/* Header Notifications Center Modal */}
      <Modal visible={notifDrawerVisible} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.dragHandle} />
            <View style={[styles.modalHeaderRow, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
              <Text style={styles.modalHeaderTitle}>
                {t('مركز الإشعارات', 'Notifications Center')} ({unreadCount})
              </Text>
              <Pressable onPress={() => setNotifDrawerVisible(false)} style={styles.closeBtn}>
                <X color="#9CA3AF" size={20} />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 360 }}>
              {notifications.length === 0 ? (
                <Text style={[styles.emptyNotifText, { textAlign: 'center' }]}>
                  {t('لا توجد إشعارات حالياً.', 'No notifications right now.')}
                </Text>
              ) : (
                notifications.map((n) => (
                  <Pressable
                    key={n.id}
                    onPress={() => handleNotificationTap(n)}
                    style={[styles.notifCard, !n.isRead && styles.notifCardUnread]}
                  >
                    <View style={[styles.modalHeaderRow, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
                      <Text style={[styles.notifCardTitle, { textAlign: isAr ? 'right' : 'left', flex: 1 }]}>
                        {isAr ? n.titleAr : n.titleEn}
                      </Text>
                      {!n.isRead && <View style={styles.unreadDot} />}
                    </View>
                    <Text style={[styles.notifCardBody, { textAlign: isAr ? 'right' : 'left' }]}>
                      {isAr ? n.bodyAr : n.bodyEn}
                    </Text>
                  </Pressable>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Post-Login Hardware Biometric Enrollment Prompt */}
      <Modal visible={bioActivateModalVisible} animationType="fade" transparent>
        <View style={styles.confirmBackdrop}>
          <View style={styles.confirmDialog}>
            <View style={styles.bioPromptIconWrap}>
              <Fingerprint color={PALETTE.gold} size={28} />
            </View>
            <Text style={styles.confirmTitle}>{t('تفعيل الدخول السريع بالبصمة', 'Enable Biometric Sign-In')}</Text>
            <Text style={styles.confirmBody}>
              {t(
                'فعّل بصمة الإصبع الآن لتسجيل الدخول بنقرة واحدة في كل مرة واستعادة كلمة المرور وحماية حسابك تلقائياً.',
                'Enable fingerprint authentication now for instant one-tap sign-in, quick password recovery, and session lock protection.',
              )}
            </Text>
            <View style={{ width: '100%', gap: 8, marginTop: 4 }}>
              <Pressable
                onPress={handleEnrollBiometrics}
                disabled={bioEnrollBusy}
                style={[styles.bioEnrollProceedBtn, bioEnrollBusy && { opacity: 0.7 }]}
              >
                <ShieldCheck color={PALETTE.obsidian} size={18} />
                <Text style={styles.bioEnrollProceedText}>
                  {bioEnrollBusy ? t('جاري التحقق من البصمة...', 'Verifying...') : t('تفعيل البصمة الآن', 'Enable Biometrics Now')}
                </Text>
              </Pressable>
              <Pressable
                onPress={async () => {
                  await markBiometricPromptDismissed(true);
                  setBioActivateModalVisible(false);
                }}
                style={styles.confirmCancelBtn}
              >
                <Text style={styles.confirmCancelText}>{t('لاحقاً من الإعدادات', 'Later from Settings')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Safe Sign-Out Confirmation Modal */}
      <Modal visible={logoutConfirmVisible} animationType="fade" transparent>
        <View style={styles.confirmBackdrop}>
          <View style={styles.confirmDialog}>
            <View style={styles.confirmIconWrap}>
              <LogOut color="#FCA5A5" size={22} />
            </View>
            <Text style={styles.confirmTitle}>{t('تأكيد تسجيل الخروج', 'Confirm Sign Out')}</Text>
            <Text style={styles.confirmBody}>
              {t(
                'هل تريد إنهاء جلستك الحالية على هذا الجهاز؟ سيتم حفظ بياناتك بأمان في الخادم.',
                'Are you sure you want to end your active session on this device?',
              )}
            </Text>
            <View style={[styles.confirmBtnsRow, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
              <Pressable onPress={() => setLogoutConfirmVisible(false)} style={styles.confirmCancelBtn}>
                <Text style={styles.confirmCancelText}>{t('إلغاء', 'Cancel')}</Text>
              </Pressable>
              <Pressable onPress={performSignOut} style={styles.confirmProceedBtn}>
                <Text style={styles.confirmProceedText}>{t('تسجيل الخروج', 'Sign Out')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: PALETTE.cream },
  containerDark: { backgroundColor: PALETTE.obsidian },
  header: {
    backgroundColor: PALETTE.obsidian,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#222630',
  },
  brandCluster: { alignItems: 'center', gap: 10, flex: 1, minWidth: 0 },
  crestBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#1B1A14',
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    justifyContent: 'center',
    alignItems: 'center',
  },
  brand: { color: PALETTE.gold, fontSize: 15, fontWeight: '800', letterSpacing: 0.6 },
  roleCaption: { color: '#9CA3AF', fontSize: 11, marginTop: 1 },
  headerActions: { gap: 8, alignItems: 'center' },
  bellBtn: {
    minHeight: 38,
    minWidth: 38,
    borderRadius: 10,
    backgroundColor: '#151820',
    borderWidth: 1,
    borderColor: '#373C47',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  bellBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#DC2626',
    paddingHorizontal: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bellBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  langBtn: {
    minHeight: 38,
    minWidth: 44,
    borderColor: '#373C47',
    backgroundColor: '#151820',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  langBtnText: { color: '#FAF9F7', fontSize: 12, fontWeight: '700' },
  cartBtn: {
    minHeight: 38,
    minWidth: 50,
    backgroundColor: PALETTE.goldBtn,
    borderRadius: 10,
    paddingHorizontal: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  cartBtnIdle: {
    backgroundColor: '#181A20',
    borderWidth: 1,
    borderColor: '#343844',
  },
  cartBtnText: { color: PALETTE.obsidian, fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  cartBtnTextIdle: { color: PALETTE.gold },
  maintBanner: { backgroundColor: '#7F1D1D', padding: 10 },
  maintText: { color: '#FEF2F2', fontSize: 12, textAlign: 'center', fontWeight: '700' },
  versionBanner: { backgroundColor: '#3B2F12', padding: 8, borderBottomWidth: 1, borderBottomColor: PALETTE.goldBtn },
  versionText: { color: PALETTE.gold, fontSize: 11, textAlign: 'center', fontWeight: '700' },
  toastBanner: {
    backgroundColor: '#14171D',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: PALETTE.goldBtn,
    alignItems: 'center',
    gap: 10,
  },
  toastBannerError: {
    backgroundColor: '#2B1215',
    borderBottomColor: '#DC2626',
  },
  toastText: { color: '#FAF9F7', fontSize: 12, fontWeight: '600', lineHeight: 18 },
  toastTextError: { color: '#FECACA' },
  centerBox: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  loadingCaption: { color: PALETTE.inkMuted, fontSize: 13, fontWeight: '600' },
  authScrollContent: { padding: 14, paddingBottom: 36, flexGrow: 1, justifyContent: 'center' },

  lockOverlayBox: { flex: 1, backgroundColor: PALETTE.obsidian, justifyContent: 'center', padding: 20 },
  lockCard: {
    backgroundColor: '#151820',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    padding: 24,
    alignItems: 'center',
    gap: 14,
  },
  lockIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#1F1B10',
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    justifyContent: 'center',
    alignItems: 'center',
  },
  lockTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '800', textAlign: 'center' },
  lockSubTitle: { color: '#D1D5DB', fontSize: 13, lineHeight: 20, textAlign: 'center' },
  lockPrimaryBtn: {
    width: '100%',
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: PALETTE.goldBtn,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  lockPrimaryText: { color: PALETTE.obsidian, fontSize: 14, fontWeight: '800' },
  lockSecondaryBtn: {
    width: '100%',
    minHeight: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#374151',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  lockSecondaryText: { color: '#9CA3AF', fontSize: 12, fontWeight: '700' },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.62)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: '#151820',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 24,
    borderTopWidth: 1,
    borderColor: '#2B303C',
    gap: 10,
  },
  dragHandle: { width: 42, height: 4, borderRadius: 2, backgroundColor: '#4B5563', alignSelf: 'center' },
  modalHeaderRow: { justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  modalHeaderTitle: { color: PALETTE.gold, fontSize: 16, fontWeight: '800' },
  closeBtn: { minWidth: 40, minHeight: 40, justifyContent: 'center', alignItems: 'center' },
  emptyNotifText: { color: '#9CA3AF', fontSize: 13, paddingVertical: 24 },
  notifCard: {
    backgroundColor: '#1C202B',
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#2A2F3D',
    gap: 4,
  },
  notifCardUnread: { borderColor: PALETTE.goldBtn, backgroundColor: '#1D1A12' },
  notifCardTitle: { color: '#FAF9F7', fontSize: 13, fontWeight: '800' },
  notifCardBody: { color: '#D1D5DB', fontSize: 12, lineHeight: 18 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: PALETTE.gold },

  confirmBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.68)', justifyContent: 'center', padding: 20 },
  confirmDialog: {
    backgroundColor: '#151820',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    padding: 20,
    alignItems: 'center',
    gap: 12,
  },
  confirmIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#2A1619',
    justifyContent: 'center',
    alignItems: 'center',
  },
  bioPromptIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#241F11',
    borderWidth: 1,
    borderColor: PALETTE.goldBtn,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bioEnrollProceedBtn: {
    width: '100%',
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: PALETTE.goldBtn,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  bioEnrollProceedText: { color: PALETTE.obsidian, fontSize: 14, fontWeight: '800' },
  confirmTitle: { color: '#FFFFFF', fontSize: 17, fontWeight: '800', textAlign: 'center' },
  confirmBody: { color: '#D1D5DB', fontSize: 13, lineHeight: 19, textAlign: 'center' },
  confirmBtnsRow: { width: '100%', gap: 10, marginTop: 4 },
  confirmCancelBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#374151',
    justifyContent: 'center',
    alignItems: 'center',
  },
  confirmCancelText: { color: '#E5E7EB', fontSize: 13, fontWeight: '700' },
  confirmProceedBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: '#991B1B',
    justifyContent: 'center',
    alignItems: 'center',
  },
  confirmProceedText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
});
