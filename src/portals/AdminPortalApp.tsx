import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  DollarSign,
  LogOut,
  MapPin,
  Settings,
  Shield,
  ShoppingBag,
  Store,
  Tag,
  Truck,
  Users,
} from 'lucide-react';
import { signInWithPopup, GoogleAuthProvider } from 'firebase/auth';
import { auth as firebaseAuth } from '../lib/firebase';
import { apiRequest, setInMemoryToken, subscribeRealtimeEvents } from '../lib/apiClient';
import type { AuthUserDto, DeliveryZoneDto, OrderDto, StoreDto, SupportTicketDto } from '../types/ecosystem';
import { ORDER_STATUS_LABELS, type OrderStatus } from '../core/orderEngine';

type Lang = 'ar' | 'en';
type AdminTab = 'overview' | 'orders' | 'merchants' | 'drivers' | 'zones' | 'finance' | 'coupons' | 'users' | 'settings';

export function AdminPortalApp() {
  const [lang, setLang] = useState<Lang>('ar');
  const [tab, setTab] = useState<AdminTab>('overview');
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [bootstrap, setBootstrap] = useState<{ needsClaim: boolean; defaultAdminEmail: string }>({
    needsClaim: false,
    defaultAdminEmail: 'saeed.mamri2017@gmail.com',
  });

  const [loginForm, setLoginForm] = useState({ email: 'saeed.mamri2017@gmail.com', password: '', fullName: 'سعيد المعمري' });
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [dashboard, setDashboard] = useState<{
    kpis: {
      totalOrders: number;
      activeOrders: number;
      deliveredOrders: number;
      totalRevenue: number;
      totalCommission: number;
      totalStores: number;
      pendingMerchants: number;
      totalDrivers: number;
      onlineDrivers: number;
      pendingDrivers: number;
    };
    orders: OrderDto[];
    stores: StoreDto[];
    merchants: Array<{ id: number; nameAr: string; nameEn: string; verificationStatus: string; crNumber: string; commissionRateBps: number }>;
    drivers: Array<{
      id: number;
      fullName: string;
      email: string;
      phone: string;
      vehicleType: string;
      plateNumber: string;
      verificationStatus: string;
      isOnline: boolean;
      currentLat: number | null;
      currentLng: number | null;
      lastLocationAt: string | null;
      totalDeliveries: number;
    }>;
    zones: DeliveryZoneDto[];
    auditLogs: Array<{ id: number; action: string; entityType: string; entityId: string; createdAt: string; ipAddress: string }>;
  } | null>(null);

  const [finance, setFinance] = useState<{
    payments: Array<{ id: number; orderId: number; method: string; amount: string; status: string }>;
    commissions: Array<{ id: number; orderId: number; merchantId: number; grossAmount: string; commissionAmount: string; netMerchantAmount: string }>;
    settlements: Array<{ id: number; merchantId: number; netPayout: string; status: string; createdAt: string }>;
    refunds: Array<{ id: number; orderId: number; amount: string; reason: string; createdAt: string }>;
  } | null>(null);

  const [adminUsers, setAdminUsers] = useState<Array<{ id: number; email: string; fullName: string; roleCode: string; isActive: boolean }>>([]);
  const [adminCoupons, setAdminCoupons] = useState<Array<{ id: number; code: string; discountType: string; discountValue: string; usedCount: number; isActive: boolean }>>([]);
  const [tickets, setTickets] = useState<SupportTicketDto[]>([]);
  const [settingsForm, setSettingsForm] = useState({
    baseDeliveryFeeSar: 9,
    extraPerKmSar: 1.5,
    defaultCommissionBps: 1500,
    driverOfferTimeoutSec: 90,
    supportPhone: '920001122',
  });

  const [newZone, setNewZone] = useState({ nameAr: '', nameEn: '', city: 'الرياض', centerLat: '24.7136', centerLng: '46.6753', radiusKm: '18', baseFee: '9' });
  const [newCoupon, setNewCoupon] = useState({ code: '', discountType: 'PERCENT', discountValue: '10', minOrderAmount: '40' });
  const [settlementForm, setSettlementForm] = useState({ merchantId: '', totalGross: '', totalCommission: '' });
  const [refundForm, setRefundForm] = useState({ orderId: '', amount: '', reason: '' });
  const [reassignDriverId, setReassignDriverId] = useState<Record<number, string>>({});

  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = isAr ? 'rtl' : 'ltr';
  }, [lang, isAr]);

  const loadAdminData = useCallback(async () => {
    try {
      const boot = await apiRequest<{ needsClaim: boolean; defaultAdminEmail: string }>('/api/auth/admin/bootstrap-status');
      setBootstrap(boot);

      const session = await apiRequest<{ authenticated: boolean; user: AuthUserDto | null }>('/api/auth/session');
      if (!session.authenticated || !session.user || (session.user.roleCode !== 'ADMIN' && session.user.roleCode !== 'SUPER_ADMIN')) {
        setUser(null);
        setLoading(false);
        return;
      }
      setUser(session.user);

      const [dashRes, finRes, usersRes, coupRes, tickRes, settRes] = await Promise.all([
        apiRequest<NonNullable<typeof dashboard>>('/api/admin/dashboard'),
        apiRequest<NonNullable<typeof finance>>('/api/admin/finance'),
        apiRequest<{ users: typeof adminUsers }>('/api/admin/users'),
        apiRequest<{ coupons: typeof adminCoupons }>('/api/admin/coupons'),
        apiRequest<{ tickets: SupportTicketDto[] }>('/api/admin/tickets'),
        apiRequest<{ settings: Array<{ key: string; valueJson: typeof settingsForm }> }>('/api/admin/settings'),
      ]);
      setDashboard(dashRes);
      setFinance(finRes);
      setAdminUsers(usersRes.users ?? []);
      setAdminCoupons(coupRes.coupons ?? []);
      setTickets(tickRes.tickets ?? []);
      const defaults = settRes.settings.find((s) => s.key === 'delivery_defaults');
      if (defaults?.valueJson) {
        setSettingsForm((prev) => ({ ...prev, ...defaults.valueJson }));
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  useEffect(() => {
    if (!user) return;
    const unsub = subscribeRealtimeEvents(() => {
      loadAdminData();
    });
    return unsub;
  }, [user, loadAdminData]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      if (bootstrap.needsClaim) {
        const res = await apiRequest<{ token: string }>('/api/auth/admin/claim', {
          method: 'POST',
          body: loginForm,
        });
        setInMemoryToken(res.token);
      } else {
        const res = await apiRequest<{ token: string }>('/api/auth/login', {
          method: 'POST',
          body: { email: loginForm.email, password: loginForm.password, expectedPortal: 'ADMIN' },
        });
        setInMemoryToken(res.token);
      }
      await loadAdminData();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleGoogleAdmin = async () => {
    setErrorMsg('');
    try {
      const provider = new GoogleAuthProvider();
      const cred = await signInWithPopup(firebaseAuth, provider);
      const idToken = await cred.user.getIdToken();
      const res = await apiRequest<{ token: string }>('/api/auth/firebase', {
        method: 'POST',
        body: { idToken },
      });
      setInMemoryToken(res.token);
      await loadAdminData();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleLogout = async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setInMemoryToken(null);
    setUser(null);
    setDashboard(null);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0D0E11] text-[#FAF9F7] flex items-center justify-center">
        <p className="text-sm">{t('جاري تحميل لوحة الإدارة العليا...', 'Loading MAWASIL ADMIN...')}</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#0D0E11] text-[#FAF9F7] flex flex-col justify-between p-6">
        <header className="max-w-5xl w-full mx-auto flex items-center justify-between">
          <span className="text-xl font-bold text-[#D4AF37]">{t('مواصل للإدارة العليا', 'MAWASIL ADMIN')}</span>
          <div className="flex items-center gap-4 text-xs">
            <a href="/" className="text-stone-300 hover:text-white">
              {t('موقع العملاء', 'Customer Storefront')}
            </a>
            <button type="button" onClick={() => setLang(isAr ? 'en' : 'ar')} className="px-3 py-1.5 rounded border border-stone-700 cursor-pointer">
              {isAr ? 'English' : 'العربية'}
            </button>
          </div>
        </header>

        <main className="max-w-md w-full mx-auto bg-white text-[#141519] rounded-2xl p-8 space-y-6 my-8">
          <div>
            <h1 className="text-2xl font-bold text-[#0D0E11]">
              {bootstrap.needsClaim
                ? t('إعداد كلمة مرور المدير العام لأول مرة', 'First-Run Super Admin Setup')
                : t('دخول الإدارة العليا للمنظومة', 'Super Admin Governance Sign In')}
            </h1>
            <p className="text-xs text-stone-500 mt-1">
              {bootstrap.needsClaim
                ? t('أنشئ كلمة مرور قوية لحساب المدير العام الأول ليتم حفظها مشفرة على الخادم.', 'Claim and hash the initial Super Admin password on the server.')
                : t('صلاحية مخصصة لمراقبة المنظومة والاعتمادات والتسويات المالية.', 'Restricted governance console for operations, verifications, and ledger.')}
            </p>
          </div>

          {errorMsg && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">{errorMsg}</div>}

          <form onSubmit={handleAuth} className="space-y-3">
            {bootstrap.needsClaim && (
              <input
                required
                value={loginForm.fullName}
                onChange={(e) => setLoginForm({ ...loginForm, fullName: e.target.value })}
                placeholder={t('اسم المدير العام', 'Admin Full Name')}
                className="w-full px-3 py-2.5 rounded-lg border border-stone-300 text-sm"
              />
            )}
            <input
              type="email"
              required
              value={loginForm.email}
              onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
              placeholder={t('بريد الإدارة', 'Admin Email')}
              className="w-full px-3 py-2.5 rounded-lg border border-stone-300 text-sm"
            />
            <input
              type="password"
              required
              minLength={8}
              value={loginForm.password}
              onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
              placeholder={t('كلمة المرور (8 أحرف فأكثر)', 'Password (min 8 chars)')}
              className="w-full px-3 py-2.5 rounded-lg border border-stone-300 text-sm"
            />
            <button type="submit" className="w-full py-3 rounded-xl bg-[#0D0E11] text-[#D4AF37] font-bold text-sm cursor-pointer">
              {bootstrap.needsClaim ? t('تأكيد وإعداد الإدارة', 'Claim Admin Account') : t('دخول الإدارة', 'Sign In')}
            </button>
          </form>

          <button
            type="button"
            onClick={handleGoogleAdmin}
            className="w-full py-2.5 rounded-lg border border-stone-300 text-sm font-semibold hover:bg-stone-50 cursor-pointer"
          >
            {t('الدخول عبر حساب Google المعتمد', 'Sign In with Authorized Google Account')}
          </button>
        </main>

        <footer className="text-center text-xs text-stone-500">MAWASIL ADMIN · Enterprise Governance Console</footer>
      </div>
    );
  }

  const navItems: Array<{ id: AdminTab; ar: string; en: string; icon: React.ReactNode }> = [
    { id: 'overview', ar: 'نظرة عامة', en: 'Overview', icon: <Activity className="w-4 h-4" /> },
    { id: 'orders', ar: 'الطلبات والتوجيه', en: 'Orders & Dispatch', icon: <ShoppingBag className="w-4 h-4" /> },
    { id: 'merchants', ar: 'التجار والمتاجر', en: 'Merchants & Stores', icon: <Store className="w-4 h-4" /> },
    { id: 'drivers', ar: 'المندوبون', en: 'Drivers Fleet', icon: <Truck className="w-4 h-4" /> },
    { id: 'zones', ar: 'مناطق التوصيل', en: 'Delivery Zones', icon: <MapPin className="w-4 h-4" /> },
    { id: 'finance', ar: 'المالية والتسويات', en: 'Finance & Ledger', icon: <DollarSign className="w-4 h-4" /> },
    { id: 'coupons', ar: 'الكوبونات والدعم', en: 'Coupons & Support', icon: <Tag className="w-4 h-4" /> },
    { id: 'users', ar: 'المستخدمون والسجل', en: 'Users & Audit', icon: <Users className="w-4 h-4" /> },
    { id: 'settings', ar: 'إعدادات المنصة', en: 'Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-[#F7F6F3] text-[#141519] flex flex-col lg:flex-row">
      <aside className="lg:w-64 bg-[#0D0E11] text-[#FAF9F7] p-6 flex flex-col justify-between shrink-0">
        <div className="space-y-6">
          <div>
            <div className="text-lg font-bold text-[#D4AF37] flex items-center gap-2">
              <Shield className="w-5 h-5" />
              <span>{t('مواصل للإدارة', 'MAWASIL ADMIN')}</span>
            </div>
            <div className="text-xs text-stone-400 mt-1">{user.fullName}</div>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium cursor-pointer ${
                  tab === item.id ? 'bg-[#C59B27] text-[#0D0E11] font-bold' : 'text-stone-300 hover:bg-white/10'
                }`}
              >
                {item.icon}
                <span>{isAr ? item.ar : item.en}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="space-y-2 pt-6 border-t border-stone-800 text-xs">
          <button type="button" onClick={() => setLang(isAr ? 'en' : 'ar')} className="w-full py-2 rounded border border-stone-700 cursor-pointer">
            {isAr ? 'English' : 'العربية'}
          </button>
          <button type="button" onClick={handleLogout} className="w-full py-2 rounded bg-white/10 hover:bg-white/20 flex items-center justify-center gap-2 cursor-pointer">
            <LogOut className="w-3.5 h-3.5" />
            <span>{t('تسجيل الخروج', 'Sign Out')}</span>
          </button>
        </div>
      </aside>

      <main className="flex-1 p-6 sm:p-8 space-y-6 overflow-y-auto">
        {(errorMsg || successMsg) && (
          <div className="space-y-2">
            {errorMsg && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">{errorMsg}</div>}
            {successMsg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">{successMsg}</div>}
          </div>
        )}

        {/* OVERVIEW */}
        {tab === 'overview' && dashboard && (
          <div className="space-y-6">
            <h1 className="text-2xl font-bold">{t('مركز القيادة التنفيذي — بيانات حقيقية مباشرة', 'Executive Operations Overview')}</h1>
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="p-4 bg-white rounded-xl border border-stone-200">
                <div className="text-xs text-stone-500">{t('إجمالي الطلبات', 'Total Orders')}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">{dashboard.kpis.totalOrders}</div>
              </div>
              <div className="p-4 bg-white rounded-xl border border-stone-200">
                <div className="text-xs text-stone-500">{t('طلبات نشطة', 'Active Orders')}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">{dashboard.kpis.activeOrders}</div>
              </div>
              <div className="p-4 bg-white rounded-xl border border-stone-200">
                <div className="text-xs text-stone-500">{t('الإيرادات المحققة', 'Delivered Revenue')}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">{dashboard.kpis.totalRevenue} {t('ر.س', 'SAR')}</div>
              </div>
              <div className="p-4 bg-white rounded-xl border border-stone-200">
                <div className="text-xs text-stone-500">{t('عمولات المنصة', 'Commissions')}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#A67812]">{dashboard.kpis.totalCommission} {t('ر.س', 'SAR')}</div>
              </div>
              <div className="p-4 bg-white rounded-xl border border-stone-200">
                <div className="text-xs text-stone-500">{t('المندوبون المتصلون', 'Online Drivers')}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">{dashboard.kpis.onlineDrivers} / {dashboard.kpis.totalDrivers}</div>
              </div>
            </div>

            <div className="p-6 bg-white rounded-xl border border-stone-200 space-y-3">
              <h2 className="text-base font-bold">{t('أحدث الطلبات في المنظومة', 'Latest Platform Orders')}</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-start">
                  <thead>
                    <tr className="border-b border-stone-200 text-stone-500">
                      <th className="py-2 text-start">{t('رقم الطلب', 'Order #')}</th>
                      <th className="py-2 text-start">{t('الحالة', 'Status')}</th>
                      <th className="py-2 text-start">{t('المبلغ', 'Amount')}</th>
                      <th className="py-2 text-start">{t('العمولة', 'Commission')}</th>
                      <th className="py-2 text-start">{t('العنوان', 'Address')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {dashboard.orders.slice(0, 12).map((o) => (
                      <tr key={o.id}>
                        <td className="py-2.5 font-mono font-semibold">{o.orderNumber}</td>
                        <td className="py-2.5">{ORDER_STATUS_LABELS[o.status as OrderStatus]?.[lang] ?? o.status}</td>
                        <td className="py-2.5 font-mono tabular-nums">{o.totalAmount} SAR</td>
                        <td className="py-2.5 font-mono tabular-nums">{o.commissionAmount} SAR</td>
                        <td className="py-2.5 truncate max-w-xs">{o.deliveryAddressText}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ORDERS & DISPATCH */}
        {tab === 'orders' && dashboard && (
          <div className="space-y-4">
            <h1 className="text-xl font-bold">{t('إدارة الطلبات وإعادة التوجيه', 'Orders & Manual Dispatch Override')}</h1>
            {dashboard.orders.map((ord) => (
              <div key={ord.id} className="p-4 bg-white rounded-xl border border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                <div>
                  <div className="font-mono font-bold text-sm">{ord.orderNumber}</div>
                  <div className="text-stone-600">
                    {ORDER_STATUS_LABELS[ord.status as OrderStatus]?.[lang] ?? ord.status} · {ord.totalAmount} SAR · Driver #{ord.driverId ?? 'None'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={reassignDriverId[ord.id] ?? ''}
                    onChange={(e) => setReassignDriverId({ ...reassignDriverId, [ord.id]: e.target.value })}
                    className="px-3 py-1.5 border border-stone-300 rounded-lg"
                  >
                    <option value="">{t('توجيه تلقائي لأقرب مندوب', 'Auto Dispatch Nearest Driver')}</option>
                    {dashboard.drivers
                      .filter((d) => d.verificationStatus === 'APPROVED')
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.fullName} ({d.isOnline ? 'Online' : 'Offline'})
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/admin/orders/${ord.id}/reassign`, {
                        method: 'POST',
                        body: { driverId: reassignDriverId[ord.id] ? Number(reassignDriverId[ord.id]) : undefined },
                      });
                      setSuccessMsg(t('تم إرسال عرض التوجيه للمندوب', 'Dispatch offer sent'));
                      await loadAdminData();
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold cursor-pointer"
                  >
                    {t('توجيه', 'Dispatch')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* MERCHANTS */}
        {tab === 'merchants' && dashboard && (
          <div className="space-y-4">
            <h1 className="text-xl font-bold">{t('اعتماد المتاجر والشركاء', 'Merchants & Store Verifications')}</h1>
            {dashboard.merchants.map((m) => (
              <div key={m.id} className="p-4 bg-white rounded-xl border border-stone-200 flex items-center justify-between gap-4 text-sm">
                <div>
                  <div className="font-bold">{isAr ? m.nameAr : m.nameEn}</div>
                  <div className="text-xs text-stone-500">
                    CR: {m.crNumber || '-'} · {t('الحالة', 'Status')}: {m.verificationStatus} · {t('العمولة', 'Fee')}: {(m.commissionRateBps / 100).toFixed(1)}%
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/admin/merchants/${m.id}/verify`, { method: 'POST', body: { status: 'APPROVED' } });
                      await loadAdminData();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer"
                  >
                    {t('اعتماد', 'Approve')}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/admin/merchants/${m.id}/verify`, { method: 'POST', body: { status: 'REJECTED' } });
                      await loadAdminData();
                    }}
                    className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 font-semibold cursor-pointer"
                  >
                    {t('رفض', 'Reject')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* DRIVERS */}
        {tab === 'drivers' && dashboard && (
          <div className="space-y-4">
            <h1 className="text-xl font-bold">{t('اعتماد المندوبين وحالة GPS الفعلية', 'Drivers Fleet & Real GPS Status')}</h1>
            {dashboard.drivers.map((d) => (
              <div key={d.id} className="p-4 bg-white rounded-xl border border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-sm">
                <div>
                  <div className="font-bold">{d.fullName}</div>
                  <div className="text-xs text-stone-500">
                    {d.email} · {d.vehicleType} ({d.plateNumber}) · {d.verificationStatus} · {d.isOnline ? t('متصل', 'Online') : t('غير متصل', 'Offline')}
                  </div>
                  <div className="text-xs font-mono text-stone-500 mt-1">
                    {d.currentLat !== null && d.currentLng !== null
                      ? `GPS: ${d.currentLat.toFixed(5)}, ${d.currentLng.toFixed(5)}`
                      : t('لا توجد إحداثيات GPS فعلية مرسلة بعد', 'No real GPS ping recorded yet')}
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/admin/drivers/${d.id}/verify`, { method: 'POST', body: { status: 'APPROVED' } });
                      await loadAdminData();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer"
                  >
                    {t('اعتماد المندوب', 'Approve')}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/admin/drivers/${d.id}/verify`, { method: 'POST', body: { status: 'REJECTED' } });
                      await loadAdminData();
                    }}
                    className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 font-semibold cursor-pointer"
                  >
                    {t('رفض', 'Reject')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ZONES */}
        {tab === 'zones' && dashboard && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiRequest('/api/admin/zones', { method: 'POST', body: newZone });
                setNewZone({ nameAr: '', nameEn: '', city: 'الرياض', centerLat: '24.7136', centerLng: '46.6753', radiusKm: '18', baseFee: '9' });
                await loadAdminData();
              }}
              className="lg:col-span-5 p-5 bg-white rounded-xl border border-stone-200 space-y-3 h-fit"
            >
              <h2 className="text-base font-bold">{t('إضافة منطقة توصيل', 'Add Delivery Zone')}</h2>
              <input
                required
                value={newZone.nameAr}
                onChange={(e) => setNewZone({ ...newZone, nameAr: e.target.value })}
                placeholder={t('اسم المنطقة (عربي)', 'Zone Name (AR)')}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
              />
              <input
                value={newZone.nameEn}
                onChange={(e) => setNewZone({ ...newZone, nameEn: e.target.value })}
                placeholder={t('اسم المنطقة (إنجليزي)', 'Zone Name (EN)')}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  value={newZone.centerLat}
                  onChange={(e) => setNewZone({ ...newZone, centerLat: e.target.value })}
                  placeholder="Lat"
                  className="px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono"
                />
                <input
                  required
                  value={newZone.centerLng}
                  onChange={(e) => setNewZone({ ...newZone, centerLng: e.target.value })}
                  placeholder="Lng"
                  className="px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono"
                />
              </div>
              <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold text-xs cursor-pointer">
                {t('حفظ المنطقة', 'Create Zone')}
              </button>
            </form>

            <div className="lg:col-span-7 space-y-3">
              {dashboard.zones.map((z) => (
                <div key={z.id} className="p-4 bg-white rounded-xl border border-stone-200 flex justify-between text-sm">
                  <div>
                    <div className="font-bold">{isAr ? z.nameAr : z.nameEn}</div>
                    <div className="text-xs text-stone-500 font-mono">
                      {z.city} · {z.radiusKm} km · Base {z.baseFee} SAR
                    </div>
                  </div>
                  <span className="text-xs text-emerald-700 font-semibold">{z.isActive ? t('نشطة', 'Active') : t('معطلة', 'Inactive')}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* FINANCE */}
        {tab === 'finance' && finance && dashboard && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiRequest('/api/admin/finance/settlements', { method: 'POST', body: settlementForm });
                  setSettlementForm({ merchantId: '', totalGross: '', totalCommission: '' });
                  setSuccessMsg(t('تم تسجيل التسوية المالية', 'Settlement recorded'));
                  await loadAdminData();
                }}
                className="p-5 bg-white rounded-xl border border-stone-200 space-y-3"
              >
                <h2 className="text-base font-bold">{t('إنشاء تسوية مالية لتاجر', 'Record Merchant Settlement')}</h2>
                <select
                  required
                  value={settlementForm.merchantId}
                  onChange={(e) => setSettlementForm({ ...settlementForm, merchantId: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
                >
                  <option value="">{t('اختر التاجر', 'Select Merchant')}</option>
                  {dashboard.merchants.map((m) => (
                    <option key={m.id} value={m.id}>
                      {isAr ? m.nameAr : m.nameEn}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    type="number"
                    value={settlementForm.totalGross}
                    onChange={(e) => setSettlementForm({ ...settlementForm, totalGross: e.target.value })}
                    placeholder={t('إجمالي المبيعات', 'Gross SAR')}
                    className="px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono"
                  />
                  <input
                    required
                    type="number"
                    value={settlementForm.totalCommission}
                    onChange={(e) => setSettlementForm({ ...settlementForm, totalCommission: e.target.value })}
                    placeholder={t('العمولة المستقطعة', 'Commission SAR')}
                    className="px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono"
                  />
                </div>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-xs font-bold cursor-pointer">
                  {t('اعتماد الصرف', 'Issue Settlement')}
                </button>
              </form>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiRequest('/api/admin/finance/refunds', { method: 'POST', body: refundForm });
                  setRefundForm({ orderId: '', amount: '', reason: '' });
                  setSuccessMsg(t('تمت معالجة الاسترداد', 'Refund processed'));
                  await loadAdminData();
                }}
                className="p-5 bg-white rounded-xl border border-stone-200 space-y-3"
              >
                <h2 className="text-base font-bold">{t('استرداد مالي لطلب', 'Issue Order Refund')}</h2>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    type="number"
                    value={refundForm.orderId}
                    onChange={(e) => setRefundForm({ ...refundForm, orderId: e.target.value })}
                    placeholder="Order ID"
                    className="px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono"
                  />
                  <input
                    required
                    type="number"
                    value={refundForm.amount}
                    onChange={(e) => setRefundForm({ ...refundForm, amount: e.target.value })}
                    placeholder={t('المبلغ', 'Amount SAR')}
                    className="px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono"
                  />
                </div>
                <input
                  required
                  value={refundForm.reason}
                  onChange={(e) => setRefundForm({ ...refundForm, reason: e.target.value })}
                  placeholder={t('سبب الاسترداد', 'Reason')}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
                />
                <button type="submit" className="px-4 py-2 rounded-lg border border-red-300 text-red-700 text-xs font-bold cursor-pointer">
                  {t('تنفيذ الاسترداد', 'Process Refund')}
                </button>
              </form>
            </div>

            <div className="p-5 bg-white rounded-xl border border-stone-200 space-y-2 text-xs">
              <h3 className="text-sm font-bold">{t('سجل التسويات والعمولات', 'Recent Settlements')}</h3>
              {finance.settlements.map((s) => (
                <div key={s.id} className="flex justify-between py-2 border-b border-stone-100">
                  <span>Merchant #{s.merchantId} · {s.status}</span>
                  <span className="font-mono font-bold">{s.netPayout} SAR</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* COUPONS & SUPPORT */}
        {tab === 'coupons' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-5 bg-white rounded-xl border border-stone-200 space-y-4">
              <h2 className="text-base font-bold">{t('كوبونات المنصة', 'Platform Coupons')}</h2>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiRequest('/api/admin/coupons', { method: 'POST', body: newCoupon });
                  setNewCoupon({ code: '', discountType: 'PERCENT', discountValue: '10', minOrderAmount: '40' });
                  await loadAdminData();
                }}
                className="flex gap-2"
              >
                <input
                  required
                  value={newCoupon.code}
                  onChange={(e) => setNewCoupon({ ...newCoupon, code: e.target.value })}
                  placeholder="GOLD20"
                  className="flex-1 px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono uppercase"
                />
                <input
                  required
                  type="number"
                  value={newCoupon.discountValue}
                  onChange={(e) => setNewCoupon({ ...newCoupon, discountValue: e.target.value })}
                  className="w-20 px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono"
                />
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#0D0E11] text-white text-xs font-bold cursor-pointer">
                  {t('إضافة', 'Add')}
                </button>
              </form>
              <div className="space-y-2 text-xs">
                {adminCoupons.map((c) => (
                  <div key={c.id} className="p-2.5 rounded bg-stone-50 flex justify-between">
                    <span className="font-mono font-bold">{c.code}</span>
                    <span>{c.discountValue} {c.discountType === 'PERCENT' ? '%' : 'SAR'} · Used {c.usedCount}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-5 bg-white rounded-xl border border-stone-200 space-y-3">
              <h2 className="text-base font-bold">{t('تذاكر الدعم والشكاوى', 'Support Tickets')}</h2>
              {tickets.map((tk) => (
                <div key={tk.id} className="p-3 rounded-lg border border-stone-200 text-xs flex justify-between items-center gap-3">
                  <div>
                    <div className="font-bold">{tk.subject}</div>
                    <div className="text-stone-500">{tk.contactName} · {tk.status}</div>
                  </div>
                  {tk.status !== 'RESOLVED' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/admin/tickets/${tk.id}`, { method: 'PATCH', body: { status: 'RESOLVED' } });
                        await loadAdminData();
                      }}
                      className="px-3 py-1.5 rounded bg-[#0D0E11] text-white font-semibold cursor-pointer"
                    >
                      {t('إغلاق التذكرة', 'Resolve')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* USERS & AUDIT LOGS */}
        {tab === 'users' && dashboard && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-5 bg-white rounded-xl border border-stone-200 space-y-3">
              <h2 className="text-base font-bold">{t('الحسابات والصلاحيات', 'Accounts & RBAC')}</h2>
              <div className="space-y-2 text-xs">
                {adminUsers.map((u) => (
                  <div key={u.id} className="p-3 rounded-lg border border-stone-100 flex items-center justify-between">
                    <div>
                      <div className="font-bold">{u.fullName}</div>
                      <div className="text-stone-500">{u.email} · {u.roleCode}</div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/admin/users/${u.id}`, { method: 'PATCH', body: { isActive: !u.isActive } });
                        await loadAdminData();
                      }}
                      className="px-3 py-1 rounded border border-stone-300 cursor-pointer"
                    >
                      {u.isActive ? t('تعطيل', 'Disable') : t('تفعيل', 'Activate')}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-5 bg-white rounded-xl border border-stone-200 space-y-3">
              <h2 className="text-base font-bold">{t('سجل التدقيق الأمني والعمليات', 'Sensitive Audit Logs')}</h2>
              <div className="space-y-2 text-xs font-mono">
                {dashboard.auditLogs.map((log) => (
                  <div key={log.id} className="p-2.5 rounded bg-stone-50 border border-stone-100">
                    <div className="font-bold">{log.action}</div>
                    <div className="text-stone-500">
                      {log.entityType} #{log.entityId} · {new Date(log.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* SETTINGS */}
        {tab === 'settings' && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiRequest('/api/admin/settings', {
                method: 'POST',
                body: { key: 'delivery_defaults', valueJson: settingsForm },
              });
              setSuccessMsg(t('تم حفظ إعدادات المنصة', 'Platform settings saved'));
            }}
            className="max-w-xl p-6 bg-white rounded-xl border border-stone-200 space-y-4"
          >
            <h2 className="text-lg font-bold">{t('إعدادات التسعير والتوجيه المركزية', 'Central Delivery & Commission Settings')}</h2>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span>{t('الرسوم الأساسية للتوصيل (ر.س)', 'Base Delivery Fee (SAR)')}</span>
                <input
                  type="number"
                  step="0.5"
                  value={settingsForm.baseDeliveryFeeSar}
                  onChange={(e) => setSettingsForm({ ...settingsForm, baseDeliveryFeeSar: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg font-mono"
                />
              </label>
              <label className="space-y-1">
                <span>{t('رسوم كل كم إضافي (ر.س)', 'Extra Per KM (SAR)')}</span>
                <input
                  type="number"
                  step="0.5"
                  value={settingsForm.extraPerKmSar}
                  onChange={(e) => setSettingsForm({ ...settingsForm, extraPerKmSar: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg font-mono"
                />
              </label>
              <label className="space-y-1">
                <span>{t('العمولة الافتراضية (bps)', 'Default Commission (bps)')}</span>
                <input
                  type="number"
                  value={settingsForm.defaultCommissionBps}
                  onChange={(e) => setSettingsForm({ ...settingsForm, defaultCommissionBps: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg font-mono"
                />
              </label>
              <label className="space-y-1">
                <span>{t('مهلة قبول عرض المندوب (ثانية)', 'Driver Offer Timeout (sec)')}</span>
                <input
                  type="number"
                  value={settingsForm.driverOfferTimeoutSec}
                  onChange={(e) => setSettingsForm({ ...settingsForm, driverOfferTimeoutSec: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg font-mono"
                />
              </label>
            </div>
            <button type="submit" className="px-6 py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold text-sm cursor-pointer">
              {t('حفظ الإعدادات', 'Save Settings')}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
