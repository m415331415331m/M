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
import { ShoppingBag } from 'lucide-react-native';
import { getMobileToken, getOfflineGpsQueue, mobileApi, setMobileToken } from './src/api/client';
import { CustomerWorkspace } from './src/screens/CustomerWorkspace';
import { DriverPendingScreen } from './src/screens/DriverPendingScreen';
import { DriverWorkspace } from './src/screens/DriverWorkspace';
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
    setLoading(true);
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

  const handleSignOut = async () => {
    await mobileApi('/api/auth/logout', { method: 'POST' }).catch(() => {});
    await setMobileToken(null);
    setUser(null);
    setDriver(null);
    setCustomerOrders([]);
    setCustomerTab('home');
    await loadAll();
  };

  const isDriverMode = user?.roleCode === 'DRIVER' && driver !== null;
  const isDriverApproved = isDriverMode && driver?.verificationStatus === 'APPROVED';

  return (
    <SafeAreaView style={[styles.container, isDriverMode && styles.containerDark]}>
      <StatusBar style="light" />

      <View style={styles.header}>
        <View>
          <Text style={styles.brand}>MAWASIL GOLD</Text>
          <Text style={styles.roleCaption}>
            {isDriverMode
              ? t('وضع المندوب الميداني', 'Field Driver Mode')
              : user
                ? t('حساب العميل', 'Customer Account')
                : t('تطبيق مواصل الموحد', 'Unified Delivery & Commerce')}
          </Text>
        </View>

        <View style={styles.headerActions}>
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
            <Pressable onPress={() => setCartModalVisible(true)} style={styles.cartBtn}>
              <ShoppingBag color="#0D0E11" size={14} />
              <Text style={styles.cartBtnText}>
                {cart.reduce((s, c) => s + c.quantity, 0)}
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
        <Pressable onPress={() => setMessage('')} style={styles.toastBanner}>
          <Text style={styles.toastText}>{message}</Text>
        </Pressable>
      )}

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator color="#C59B27" size="large" />
        </View>
      ) : isDriverMode && driver ? (
        isDriverApproved ? (
          <DriverWorkspace
            lang={lang}
            user={user!}
            driver={driver}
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
  container: { flex: 1, backgroundColor: '#FAF9F7' },
  containerDark: { backgroundColor: '#0D0E11' },
  header: {
    backgroundColor: '#0D0E11',
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#23262E',
  },
  brand: { color: '#D4AF37', fontSize: 16, fontWeight: '700', letterSpacing: 0.4 },
  roleCaption: { color: '#9CA3AF', fontSize: 11, marginTop: 1 },
  headerActions: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  langBtn: {
    minHeight: 38,
    minWidth: 44,
    borderColor: '#3A3D45',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  langBtnText: { color: '#FAF9F7', fontSize: 12, fontWeight: '600' },
  cartBtn: {
    minHeight: 38,
    backgroundColor: '#C59B27',
    borderRadius: 8,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cartBtnText: { color: '#0D0E11', fontSize: 13, fontWeight: '700' },
  maintBanner: { backgroundColor: '#7F1D1D', padding: 10 },
  maintText: { color: '#FEF2F2', fontSize: 12, textAlign: 'center', fontWeight: '700' },
  toastBanner: { backgroundColor: '#FEF3C7', padding: 10, borderBottomWidth: 1, borderBottomColor: '#F59E0B' },
  toastText: { color: '#141519', fontSize: 12, fontWeight: '600', textAlign: 'center' },
  centerBox: { flex: 1, justifyContent: 'center', alignItems: 'center' },
});
