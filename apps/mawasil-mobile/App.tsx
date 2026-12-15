import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  I18nManager,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Crown, ShoppingBag, X } from 'lucide-react-native';
import { getMobileToken, getOfflineGpsQueue, mobileApi, setMobileToken } from './src/api/client';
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
  DriverOffer,
  DriverOrder,
  DriverProfile,
  DriverTabKey,
  Lang,
  Product,
  SessionRecord,
  SiteConfig,
  Store,
  WalletTx,
} from './src/types';

export default function App() {
  const [lang, setLang] = useState<Lang>('ar');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');

  const [siteConfig, setSiteConfig] = useState<SiteConfig | null>(null);
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [user, setUser] = useState<AuthUser | null>(null);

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
  const [notifications, setNotifications] = useState<
    Array<{ id: number; titleAr: string; titleEn: string; bodyAr: string; bodyEn: string; isRead: boolean }>
  >([]);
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
  const [driverEarnings, setDriverEarnings] = useState<{ totalDeliveries: number; totalEarnings: number; codCollected: number } | null>(null);
  const [driverReviews, setDriverReviews] = useState<Array<{ id: number; courierRating: number; comment: string }>>([]);
  const [driverDocs, setDriverDocs] = useState<DriverDocument[]>([]);
  const [offlineQueueCount, setOfflineQueueCount] = useState(0);

  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  const loadAll = useCallback(async () => {
    try {
      const [cfg, zonesRes] = await Promise.all([
        mobileApi<SiteConfig>('/api/public/site-config'),
        mobileApi<{ zones: DeliveryZone[] }>('/api/public/zones'),
      ]);
      setSiteConfig(cfg);
      setZones(zonesRes.zones ?? []);

      let authenticatedUser: AuthUser | null = null;
      let userAddresses: Address[] = [];
      const existingToken = await getMobileToken();
      if (existingToken) {
        try {
          const me = await mobileApi<{ user: AuthUser; addresses: Address[] }>('/api/auth/me');
          authenticatedUser = me.user;
          userAddresses = me.addresses ?? [];
        } catch {
          authenticatedUser = null;
        }
      }

      if (authenticatedUser && !['CUSTOMER', 'DRIVER'].includes(authenticatedUser.roleCode)) {
        await mobileApi('/api/auth/logout', { method: 'POST' }).catch(() => {});
        await setMobileToken(null);
        setUser(null);
        setDriver(null);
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
        const q = await getOfflineGpsQueue();
        setOfflineQueueCount(q.length);

        const [profileRes, notifRes, docsRes, sessRes] = await Promise.all([
          mobileApi<{ driver: DriverProfile; user: AuthUser; activeOrders: DriverOrder[]; historyOrders: DriverOrder[] }>('/api/driver/profile'),
          mobileApi<{ notifications: typeof notifications }>('/api/notifications'),
          mobileApi<{ documents: DriverDocument[] }>('/api/driver/documents'),
          mobileApi<{ sessions: SessionRecord[] }>('/api/auth/sessions'),
        ]);

        setDriver(profileRes.driver);
        setDriverActiveOrders(profileRes.activeOrders ?? []);
        setDriverHistoryOrders(profileRes.historyOrders ?? []);
        setNotifications(notifRes.notifications ?? []);
        setDriverDocs(docsRes.documents ?? []);
        setSessionsList(sessRes.sessions ?? []);

        if (profileRes.driver?.verificationStatus === 'APPROVED') {
          const [offersRes, earnRes, walletRes] = await Promise.all([
            mobileApi<{ offers: DriverOffer[] }>('/api/driver/offers'),
            mobileApi<{ totalDeliveries: number; totalEarnings: number; codCollected: number }>('/api/driver/earnings'),
            mobileApi<{ wallet: { balance: string }; transactions: WalletTx[]; reviews: typeof driverReviews }>('/api/driver/wallet'),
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
      } else {
        setDriver(null);
        const params = new URLSearchParams();
        if (categoryFilter !== 'all') params.set('type', categoryFilter);
        if (searchText.trim()) params.set('q', searchText.trim());
        if (selectedCity) params.set('city', selectedCity);
        if (openOnly) params.set('openNow', 'true');
        params.set('sort', sortBy);

        const searchRes = await mobileApi<{ stores: Store[] }>(`/api/public/search?${params.toString()}`);
        setStores(searchRes.stores ?? []);

        if (authenticatedUser) {
          setAddresses(userAddresses);
          const [ordRes, favRes, notifRes, walletRes, sessRes, ticketRes] = await Promise.all([
            mobileApi<{ orders: CustomerOrder[] }>('/api/customer/orders'),
            mobileApi<{ favorites: Store[] }>('/api/customer/favorites'),
            mobileApi<{ notifications: typeof notifications }>('/api/notifications'),
            mobileApi<{ wallet: { balance: string }; loyaltyPoints: number; transactions: WalletTx[] }>('/api/customer/wallet'),
            mobileApi<{ sessions: SessionRecord[] }>('/api/auth/sessions'),
            mobileApi<{ tickets: typeof tickets }>('/api/support/tickets'),
          ]);
          setCustomerOrders(ordRes.orders ?? []);
          setFavorites(favRes.favorites ?? []);
          setNotifications(notifRes.notifications ?? []);
          setWalletBalance(Number(walletRes.wallet?.balance ?? 0));
          setLoyaltyPoints(walletRes.loyaltyPoints ?? 0);
          setWalletTxs(walletRes.transactions ?? []);
          setSessionsList(sessRes.sessions ?? []);
          setTickets(ticketRes.tickets ?? []);
        } else {
          setAddresses([]);
          setCustomerOrders([]);
          setFavorites([]);
          setNotifications([]);
          setWalletBalance(0);
          setLoyaltyPoints(0);
          setWalletTxs([]);
          setSessionsList([]);
          setTickets([]);
        }
      }
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, openOnly, searchText, selectedCity, sortBy, t]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), 5500);
    return () => clearTimeout(timer);
  }, [message]);

  const handleSignOut = async () => {
    await mobileApi('/api/auth/logout', { method: 'POST' }).catch(() => {});
    await setMobileToken(null);
    setUser(null);
    setDriver(null);
    setCustomerOrders([]);
    setCart([]);
    setCustomerTab('home');
    setDriverTab('home');
    await loadAll();
  };

  const isDriverMode = user?.roleCode === 'DRIVER' && driver !== null;
  const isDriverApproved = isDriverMode && driver?.verificationStatus === 'APPROVED';
  const totalCartItems = cart.reduce((s, c) => s + c.quantity, 0);
  const isErrorMsg = /خطأ|فشل|غير|مرفوض|error|failed|invalid|denied|unavailable|required/i.test(message);

  return (
    <SafeAreaView style={[styles.container, isDriverMode && styles.containerDark]}>
      <StatusBar style="light" />

      <View style={[styles.header, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
        <View style={[styles.brandCluster, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
          <View style={styles.crestBox}>
            <Crown color={PALETTE.gold} size={17} />
          </View>
          <View style={{ alignItems: isAr ? 'flex-end' : 'flex-start' }}>
            <Text style={styles.brand}>MAWASIL GOLD</Text>
            <Text style={styles.roleCaption}>
              {isDriverMode
                ? driver?.isOnline
                  ? t('مندوب توصيل · متصل بالشبكة', 'Courier · Online Dispatch')
                  : t('مندوب توصيل · غير متصل', 'Courier · Offline')
                : user
                  ? `${user.fullName} · ${selectedCity || siteConfig?.deliveryDefaults.defaultCity || t('صنعاء', 'Sanaa')}`
                  : t('التسوق والتوصيل الفاخر', 'Luxury Commerce & Delivery')}
            </Text>
          </View>
        </View>

        <View style={[styles.headerActions, { flexDirection: isAr ? 'row-reverse' : 'row' }]}>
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

          {!isDriverMode && (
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
            {t('جاري الاتصال بالخادم وتحديث البيانات...', 'Syncing live server state...')}
          </Text>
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
            onReload={loadAll}
            onSignOut={handleSignOut}
            onMessage={setMessage}
          />
        ) : (
          <DriverPendingScreen
            lang={lang}
            user={user!}
            driver={driver}
            docs={driverDocs}
            onReload={loadAll}
            onSignOut={handleSignOut}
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
          onReload={loadAll}
          onSignOut={handleSignOut}
          onMessage={setMessage}
        />
      )}
    </SafeAreaView>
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
  brandCluster: { alignItems: 'center', gap: 10, flex: 1 },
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
});
