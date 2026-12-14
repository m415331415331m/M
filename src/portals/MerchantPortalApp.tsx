import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChefHat,
  LogOut,
  Package,
  Plus,
  Settings,
  ShoppingBag,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, setInMemoryToken, subscribeRealtimeEvents } from '../lib/apiClient';
import type { AuthUserDto, CategoryDto, OrderDto, ProductDto, StoreDto } from '../types/ecosystem';
import { ORDER_STATUS_LABELS, type OrderStatus } from '../core/orderEngine';

type Lang = 'ar' | 'en';
type MerchantTab = 'orders' | 'products' | 'coupons' | 'staff' | 'settings' | 'reports';

export function MerchantPortalApp() {
  const [lang, setLang] = useState<Lang>('ar');
  const [tab, setTab] = useState<MerchantTab>('orders');
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [loading, setLoading] = useState(true);

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authForm, setAuthForm] = useState({
    email: '',
    password: '',
    fullName: '',
    phone: '',
    storeNameAr: '',
    storeNameEn: '',
    storeType: 'restaurant',
    crNumber: '',
    addressText: 'الرياض، حي العليا',
  });
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [storeData, setStoreData] = useState<{
    merchant: { id: number; verificationStatus: string; commissionRateBps: number } | null;
    store: StoreDto | null;
    categories: CategoryDto[];
    products: ProductDto[];
    coupons: Array<{ id: number; code: string; discountType: string; discountValue: string; usedCount: number; isActive: boolean }>;
    staff: Array<{ id: number; fullName: string; email: string; staffRole: string }>;
    stats: {
      totalOrders: number;
      pendingOrders: number;
      activeOrders: number;
      deliveredOrders: number;
      grossSales: number;
      totalCommission: number;
      netEarnings: number;
    } | null;
  } | null>(null);
  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [prepInput, setPrepInput] = useState<Record<number, number>>({});
  const [rejectReason, setRejectReason] = useState<Record<number, string>>({});

  const [newProduct, setNewProduct] = useState({
    nameAr: '',
    nameEn: '',
    descriptionAr: '',
    price: '',
    stockQty: '40',
    categoryId: '',
  });
  const [newCatNameAr, setNewCatNameAr] = useState('');
  const [newCoupon, setNewCoupon] = useState({ code: '', discountType: 'PERCENT', discountValue: '15', minOrderAmount: '30' });
  const [newStaff, setNewStaff] = useState({ fullName: '', email: '', password: '', staffRole: 'CASHIER' });
  const [storeEdit, setStoreEdit] = useState({
    workingHours: '',
    deliveryFee: '',
    minOrderAmount: '',
    deliveryRadiusKm: '',
    isOpen: true,
  });

  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = isAr ? 'rtl' : 'ltr';
  }, [lang, isAr]);

  const loadMerchantWorkspace = useCallback(async () => {
    try {
      const session = await apiRequest<{ authenticated: boolean; user: AuthUserDto | null }>('/api/auth/session');
      if (!session.authenticated || !session.user || !['MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(session.user.roleCode)) {
        setUser(null);
        setLoading(false);
        return;
      }
      setUser(session.user);

      const [myStore, myOrders] = await Promise.all([
        apiRequest<NonNullable<typeof storeData>>('/api/merchant/my-store'),
        apiRequest<{ orders: OrderDto[] }>('/api/merchant/orders'),
      ]);
      setStoreData(myStore);
      setOrders(myOrders.orders ?? []);
      if (myStore.store) {
        setStoreEdit({
          workingHours: myStore.store.workingHours,
          deliveryFee: myStore.store.deliveryFee,
          minOrderAmount: myStore.store.minOrderAmount,
          deliveryRadiusKm: String(myStore.store.deliveryRadiusKm),
          isOpen: myStore.store.isOpen,
        });
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMerchantWorkspace();
  }, [loadMerchantWorkspace]);

  useEffect(() => {
    if (!user) return;
    const unsub = subscribeRealtimeEvents((eventName) => {
      if (['order:created', 'order:status_changed', 'order:reassigned', 'catalog:updated'].includes(eventName)) {
        loadMerchantWorkspace();
      }
    });
    return unsub;
  }, [user, loadMerchantWorkspace]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      if (authMode === 'login') {
        const res = await apiRequest<{ token: string }>('/api/auth/login', {
          method: 'POST',
          body: {
            email: authForm.email,
            password: authForm.password,
            expectedPortal: 'MERCHANT',
          },
        });
        setInMemoryToken(res.token);
      } else {
        const res = await apiRequest<{ token: string }>('/api/auth/register', {
          method: 'POST',
          body: {
            email: authForm.email,
            password: authForm.password,
            fullName: authForm.fullName,
            phone: authForm.phone,
            role: 'MERCHANT',
            preferredLang: lang,
            storeNameAr: authForm.storeNameAr,
            storeNameEn: authForm.storeNameEn,
            storeType: authForm.storeType,
            crNumber: authForm.crNumber,
            addressText: authForm.addressText,
          },
        });
        setInMemoryToken(res.token);
      }
      await loadMerchantWorkspace();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleLogout = async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setInMemoryToken(null);
    setUser(null);
    setStoreData(null);
  };

  const handleOrderAction = async (orderId: number, action: 'accept' | 'reject' | 'preparing' | 'ready') => {
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const body =
        action === 'accept'
          ? { prepMinutes: prepInput[orderId] || 20 }
          : action === 'reject'
          ? { reason: rejectReason[orderId] || t('اعتذر المتجر عن الطلب حالياً', 'Store unavailable') }
          : {};
      await apiRequest(`/api/merchant/orders/${orderId}/${action}`, { method: 'POST', body });
      setSuccessMsg(t('تم تحديث حالة الطلب بنجاح', 'Order status updated'));
      await loadMerchantWorkspace();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0D0E11] text-[#FAF9F7] flex items-center justify-center">
        <p className="text-sm">{t('جاري تحميل بوابة التاجر...', 'Loading MAWASIL MERCHANT...')}</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#0D0E11] text-[#FAF9F7] flex flex-col justify-between p-6">
        <header className="max-w-5xl w-full mx-auto flex items-center justify-between">
          <span className="text-xl font-bold text-[#D4AF37]">{t('مواصل للتجار', 'MAWASIL MERCHANT')}</span>
          <div className="flex items-center gap-4 text-xs">
            <a href="/" className="text-stone-300 hover:text-white">
              {t('موقع العملاء', 'Customer Website')}
            </a>
            <button
              type="button"
              onClick={() => setLang(isAr ? 'en' : 'ar')}
              className="px-3 py-1.5 rounded border border-stone-700 cursor-pointer"
            >
              {isAr ? 'English' : 'العربية'}
            </button>
          </div>
        </header>

        <main className="max-w-md w-full mx-auto bg-white text-[#141519] rounded-2xl p-8 space-y-6 my-8">
          <div>
            <h1 className="text-2xl font-bold text-[#0D0E11]">
              {authMode === 'login' ? t('دخول لوحة التاجر', 'Merchant Portal Sign In') : t('تسجيل متجر شريك جديد', 'Register Partner Store')}
            </h1>
            <p className="text-xs text-stone-500 mt-1">
              {t('بوابة إدارة الطلبات والمنتجات والتقارير الخاصة بالمتاجر المعتمدة', 'Dedicated portal for store orders, catalog CRUD, and sales reports')}
            </p>
          </div>

          {errorMsg && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">{errorMsg}</div>}

          <form onSubmit={handleAuth} className="space-y-3">
            {authMode === 'register' && (
              <>
                <input
                  required
                  value={authForm.fullName}
                  onChange={(e) => setAuthForm({ ...authForm, fullName: e.target.value })}
                  placeholder={t('اسم المسؤول الكامل', 'Owner Full Name')}
                  className="w-full px-3 py-2.5 rounded-lg border border-stone-300 text-sm"
                />
                <input
                  required
                  value={authForm.storeNameAr}
                  onChange={(e) => setAuthForm({ ...authForm, storeNameAr: e.target.value })}
                  placeholder={t('اسم المتجر (بالعربية)', 'Store Name (Arabic)')}
                  className="w-full px-3 py-2.5 rounded-lg border border-stone-300 text-sm"
                />
                <input
                  value={authForm.storeNameEn}
                  onChange={(e) => setAuthForm({ ...authForm, storeNameEn: e.target.value })}
                  placeholder={t('اسم المتجر (بالإنجليزية)', 'Store Name (English)')}
                  className="w-full px-3 py-2.5 rounded-lg border border-stone-300 text-sm"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={authForm.storeType}
                    onChange={(e) => setAuthForm({ ...authForm, storeType: e.target.value })}
                    className="px-3 py-2.5 rounded-lg border border-stone-300 text-sm"
                  >
                    <option value="restaurant">{t('مطعم', 'Restaurant')}</option>
                    <option value="grocery">{t('تموينات', 'Grocery')}</option>
                    <option value="pharmacy">{t('صيدلية', 'Pharmacy')}</option>
                    <option value="retail">{t('متجر تجزئة', 'Retail')}</option>
                  </select>
                  <input
                    value={authForm.crNumber}
                    onChange={(e) => setAuthForm({ ...authForm, crNumber: e.target.value })}
                    placeholder={t('السجل التجاري', 'CR Number')}
                    className="px-3 py-2.5 rounded-lg border border-stone-300 text-sm"
                  />
                </div>
                <input
                  required
                  value={authForm.addressText}
                  onChange={(e) => setAuthForm({ ...authForm, addressText: e.target.value })}
                  placeholder={t('عنوان المتجر', 'Store Address')}
                  className="w-full px-3 py-2.5 rounded-lg border border-stone-300 text-sm"
                />
              </>
            )}

            <input
              type="email"
              required
              value={authForm.email}
              onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
              placeholder={t('البريد الإلكتروني للتاجر', 'Merchant Email')}
              className="w-full px-3 py-2.5 rounded-lg border border-stone-300 text-sm"
            />
            <input
              type="password"
              required
              minLength={6}
              value={authForm.password}
              onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
              placeholder={t('كلمة المرور', 'Password')}
              className="w-full px-3 py-2.5 rounded-lg border border-stone-300 text-sm"
            />

            <button type="submit" className="w-full py-3 rounded-xl bg-[#0D0E11] text-[#D4AF37] font-bold text-sm cursor-pointer">
              {authMode === 'login' ? t('دخول التاجر', 'Sign In to Store') : t('إنشاء حساب المتجر', 'Register Store')}
            </button>
          </form>

          <div className="text-center text-xs text-stone-600">
            <button
              type="button"
              onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}
              className="underline cursor-pointer"
            >
              {authMode === 'login' ? t('انضم كتاجر جديد في مواصل', 'New merchant? Register your store') : t('لديك متجر مسجل؟ سجل الدخول', 'Already registered? Sign in')}
            </button>
          </div>
        </main>

        <footer className="text-center text-xs text-stone-500">MAWASIL MERCHANT · Standalone Partner Portal</footer>
      </div>
    );
  }

  const navItems: Array<{ id: MerchantTab; labelAr: string; labelEn: string; icon: React.ReactNode }> = [
    { id: 'orders', labelAr: 'الطلبات الواردة', labelEn: 'Incoming Orders', icon: <ShoppingBag className="w-4 h-4" /> },
    { id: 'products', labelAr: 'المنتجات والقائمة', labelEn: 'Menu & Products', icon: <Package className="w-4 h-4" /> },
    { id: 'coupons', labelAr: 'الكوبونات والعروض', labelEn: 'Store Coupons', icon: <Tag className="w-4 h-4" /> },
    { id: 'staff', labelAr: 'فريق العمل', labelEn: 'Store Staff', icon: <Users className="w-4 h-4" /> },
    { id: 'settings', labelAr: 'إعدادات المتجر', labelEn: 'Store Settings', icon: <Settings className="w-4 h-4" /> },
    { id: 'reports', labelAr: 'التقارير والعمولات', labelEn: 'Sales Reports', icon: <ChefHat className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-[#F7F6F3] text-[#141519] flex flex-col lg:flex-row">
      {/* Dark Obsidian Sidebar */}
      <aside className="lg:w-64 bg-[#0D0E11] text-[#FAF9F7] p-6 flex flex-col justify-between shrink-0">
        <div className="space-y-8">
          <div>
            <div className="text-lg font-bold text-[#D4AF37]">{t('مواصل للتجار', 'MAWASIL MERCHANT')}</div>
            <div className="text-xs text-stone-400 mt-1">
              {storeData?.store ? (isAr ? storeData.store.nameAr : storeData.store.nameEn) : user.fullName}
            </div>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  tab === item.id ? 'bg-[#C59B27] text-[#0D0E11] font-bold' : 'text-stone-300 hover:bg-white/10'
                }`}
              >
                {item.icon}
                <span>{isAr ? item.labelAr : item.labelEn}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="space-y-3 pt-6 border-t border-stone-800 text-xs">
          <button type="button" onClick={() => setLang(isAr ? 'en' : 'ar')} className="w-full py-2 rounded border border-stone-700 cursor-pointer">
            {isAr ? 'English' : 'العربية'}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full py-2 rounded bg-white/10 hover:bg-white/20 flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t('خروج', 'Sign Out')}</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-6 sm:p-8 space-y-6 overflow-y-auto">
        {storeData?.merchant?.verificationStatus === 'PENDING' && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-sm">
            {t(
              'متجرك قيد المراجعة والاعتماد من الإدارة العليا. يمكنك تجهيز المنتجات والإعدادات الآن، وسيظهر المتجر للعملاء فور التفعيل.',
              'Your store is pending Super Admin verification. You can prepare products now; it will go live upon approval.',
            )}
          </div>
        )}

        {(errorMsg || successMsg) && (
          <div className="space-y-2">
            {errorMsg && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">{errorMsg}</div>}
            {successMsg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">{successMsg}</div>}
          </div>
        )}

        {/* Stats Strip */}
        {storeData?.stats && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 bg-white rounded-xl border border-stone-200">
              <div className="text-xs text-stone-500">{t('طلبات بانتظار القبول', 'Pending Orders')}</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">{storeData.stats.pendingOrders}</div>
            </div>
            <div className="p-4 bg-white rounded-xl border border-stone-200">
              <div className="text-xs text-stone-500">{t('الطلبات النشطة', 'Active Orders')}</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">{storeData.stats.activeOrders}</div>
            </div>
            <div className="p-4 bg-white rounded-xl border border-stone-200">
              <div className="text-xs text-stone-500">{t('إجمالي المبيعات المكتملة', 'Delivered Gross Sales')}</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">{storeData.stats.grossSales} {t('ر.س', 'SAR')}</div>
            </div>
            <div className="p-4 bg-white rounded-xl border border-stone-200">
              <div className="text-xs text-stone-500">{t('صافي مستحقات المتجر', 'Net Store Payout')}</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#A67812]">{storeData.stats.netEarnings} {t('ر.س', 'SAR')}</div>
            </div>
          </div>
        )}

        {/* ORDERS TAB */}
        {tab === 'orders' && (
          <div className="space-y-4">
            <h1 className="text-xl font-bold">{t('إدارة طلبات المتجر الفورية', 'Live Store Orders')}</h1>
            {orders.length === 0 ? (
              <div className="p-8 bg-white rounded-xl border border-stone-200 text-center text-sm text-stone-500">
                {t('لا توجد طلبات واردة لهذا المتجر بعد.', 'No incoming orders yet.')}
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((ord) => (
                  <div key={ord.id} className="p-5 bg-white rounded-xl border border-stone-200 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <span className="font-mono tabular-nums font-bold text-sm">{ord.orderNumber}</span>
                        <span className="mx-2 text-stone-400">·</span>
                        <span className="text-xs font-semibold text-[#A67812]">
                          {ORDER_STATUS_LABELS[ord.status as OrderStatus]?.[lang] ?? ord.status}
                        </span>
                        <div className="text-xs text-stone-500 mt-0.5">{ord.deliveryAddressText}</div>
                      </div>
                      <div className="font-mono tabular-nums font-bold text-base">
                        {ord.totalAmount} {t('ر.س', 'SAR')} ({ord.paymentMethod})
                      </div>
                    </div>

                    <div className="text-xs text-stone-700 space-y-1 bg-stone-50 p-3 rounded-lg">
                      {(ord.items ?? []).map((it) => (
                        <div key={it.id} className="flex justify-between">
                          <span>
                            {it.quantity} × {isAr ? it.productNameAr : it.productNameEn}
                          </span>
                          <span className="font-mono tabular-nums">{it.lineTotal}</span>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      {ord.status === 'PENDING' && (
                        <>
                          <input
                            type="number"
                            min={5}
                            max={90}
                            value={prepInput[ord.id] ?? 20}
                            onChange={(e) => setPrepInput({ ...prepInput, [ord.id]: Number(e.target.value) })}
                            className="w-24 px-2.5 py-1.5 border border-stone-300 rounded-lg text-xs font-mono"
                            aria-label="Prep minutes"
                          />
                          <button
                            type="button"
                            onClick={() => handleOrderAction(ord.id, 'accept')}
                            className="px-4 py-2 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{t('قبول الطلب', 'Accept Order')}</span>
                          </button>
                          <input
                            type="text"
                            value={rejectReason[ord.id] ?? ''}
                            onChange={(e) => setRejectReason({ ...rejectReason, [ord.id]: e.target.value })}
                            placeholder={t('سبب الرفض...', 'Rejection reason...')}
                            className="px-3 py-1.5 border border-stone-300 rounded-lg text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleOrderAction(ord.id, 'reject')}
                            className="px-4 py-2 rounded-lg border border-red-300 text-red-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>{t('رفض', 'Reject')}</span>
                          </button>
                        </>
                      )}

                      {ord.status === 'ACCEPTED' && (
                        <button
                          type="button"
                          onClick={() => handleOrderAction(ord.id, 'preparing')}
                          className="px-4 py-2 rounded-lg bg-[#0D0E11] text-white text-xs font-bold cursor-pointer"
                        >
                          {t('بدء التحضير', 'Start Preparing')}
                        </button>
                      )}

                      {ord.status === 'PREPARING' && (
                        <button
                          type="button"
                          onClick={() => handleOrderAction(ord.id, 'ready')}
                          className="px-4 py-2 rounded-lg bg-[#C59B27] text-[#0D0E11] text-xs font-bold cursor-pointer"
                        >
                          {t('جاهز للاستلام وتوجيه المندوب', 'Mark Ready & Dispatch Driver')}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* PRODUCTS TAB */}
        {tab === 'products' && storeData && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiRequest('/api/merchant/categories', {
                    method: 'POST',
                    body: { storeId: storeData.store?.id, nameAr: newCatNameAr, nameEn: newCatNameAr },
                  });
                  setNewCatNameAr('');
                  await loadMerchantWorkspace();
                }}
                className="p-5 bg-white rounded-xl border border-stone-200 space-y-3"
              >
                <h2 className="text-sm font-bold">{t('إضافة تصنيف قائمة', 'Add Menu Category')}</h2>
                <div className="flex gap-2">
                  <input
                    required
                    value={newCatNameAr}
                    onChange={(e) => setNewCatNameAr(e.target.value)}
                    placeholder={t('اسم التصنيف', 'Category Name')}
                    className="flex-1 px-3 py-2 border border-stone-300 rounded-lg text-xs"
                  />
                  <button type="submit" className="px-4 py-2 rounded-lg bg-[#0D0E11] text-white text-xs font-semibold cursor-pointer">
                    {t('إضافة', 'Add')}
                  </button>
                </div>
              </form>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setErrorMsg('');
                  try {
                    await apiRequest('/api/merchant/products', {
                      method: 'POST',
                      body: {
                        storeId: storeData.store?.id,
                        categoryId: newProduct.categoryId ? Number(newProduct.categoryId) : undefined,
                        nameAr: newProduct.nameAr,
                        nameEn: newProduct.nameEn || newProduct.nameAr,
                        descriptionAr: newProduct.descriptionAr,
                        price: Number(newProduct.price),
                        stockQty: Number(newProduct.stockQty),
                      },
                    });
                    setNewProduct({ nameAr: '', nameEn: '', descriptionAr: '', price: '', stockQty: '40', categoryId: '' });
                    setSuccessMsg(t('تمت إضافة المنتج بنجاح', 'Product added'));
                    await loadMerchantWorkspace();
                  } catch (err) {
                    setErrorMsg((err as Error).message);
                  }
                }}
                className="p-5 bg-white rounded-xl border border-stone-200 space-y-3"
              >
                <h2 className="text-base font-bold flex items-center gap-2">
                  <Plus className="w-4 h-4" />
                  <span>{t('إضافة منتج جديد', 'Add New Product')}</span>
                </h2>
                <input
                  required
                  value={newProduct.nameAr}
                  onChange={(e) => setNewProduct({ ...newProduct, nameAr: e.target.value })}
                  placeholder={t('اسم المنتج بالعربية', 'Product Name (AR)')}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
                />
                <input
                  value={newProduct.nameEn}
                  onChange={(e) => setNewProduct({ ...newProduct, nameEn: e.target.value })}
                  placeholder={t('اسم المنتج بالإنجليزية', 'Product Name (EN)')}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
                />
                <select
                  value={newProduct.categoryId}
                  onChange={(e) => setNewProduct({ ...newProduct, categoryId: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
                >
                  <option value="">{t('اختر التصنيف (تلقائي)', 'Select Category (Auto)')}</option>
                  {storeData.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {isAr ? c.nameAr : c.nameEn}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    type="number"
                    step="0.5"
                    min="1"
                    value={newProduct.price}
                    onChange={(e) => setNewProduct({ ...newProduct, price: e.target.value })}
                    placeholder={t('السعر (ر.س)', 'Price (SAR)')}
                    className="px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono"
                  />
                  <input
                    required
                    type="number"
                    min="0"
                    value={newProduct.stockQty}
                    onChange={(e) => setNewProduct({ ...newProduct, stockQty: e.target.value })}
                    placeholder={t('المخزون', 'Stock Qty')}
                    className="px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono"
                  />
                </div>
                <textarea
                  value={newProduct.descriptionAr}
                  onChange={(e) => setNewProduct({ ...newProduct, descriptionAr: e.target.value })}
                  placeholder={t('وصف المنتج', 'Product description')}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs"
                />
                <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold text-sm cursor-pointer">
                  {t('حفظ المنتج في المتجر', 'Save Product')}
                </button>
              </form>
            </div>

            <div className="lg:col-span-7 space-y-3">
              <h2 className="text-base font-bold">{t('قائمة المنتجات الحالية', 'Current Store Products')}</h2>
              {storeData.products.map((prod) => (
                <div key={prod.id} className="p-4 bg-white rounded-xl border border-stone-200 flex items-center justify-between gap-4">
                  <div>
                    <div className="font-bold text-sm">{isAr ? prod.nameAr : prod.nameEn}</div>
                    <div className="text-xs text-stone-500 font-mono tabular-nums">
                      {prod.price} {t('ر.س', 'SAR')} · {t('المخزون', 'Stock')}: {prod.stockQty} · {prod.isAvailable ? t('متاح', 'Available') : t('موقوف', 'Hidden')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/merchant/products/${prod.id}`, {
                          method: 'PATCH',
                          body: { isAvailable: !prod.isAvailable },
                        });
                        await loadMerchantWorkspace();
                      }}
                      className="px-3 py-1.5 rounded-lg border border-stone-300 text-xs font-semibold cursor-pointer"
                    >
                      {prod.isAvailable ? t('إيقاف', 'Disable') : t('تفعيل', 'Enable')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/merchant/products/${prod.id}`, { method: 'DELETE' });
                        await loadMerchantWorkspace();
                      }}
                      aria-label="Delete product"
                      className="p-1.5 text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* COUPONS TAB */}
        {tab === 'coupons' && storeData && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiRequest('/api/merchant/coupons', {
                  method: 'POST',
                  body: {
                    storeId: storeData.store?.id,
                    code: newCoupon.code,
                    discountType: newCoupon.discountType,
                    discountValue: Number(newCoupon.discountValue),
                    minOrderAmount: Number(newCoupon.minOrderAmount),
                  },
                });
                setNewCoupon({ code: '', discountType: 'PERCENT', discountValue: '15', minOrderAmount: '30' });
                await loadMerchantWorkspace();
              }}
              className="lg:col-span-5 p-5 bg-white rounded-xl border border-stone-200 space-y-3 h-fit"
            >
              <h2 className="text-base font-bold">{t('إنشاء كوبون خاص بالمتجر', 'Create Store Coupon')}</h2>
              <input
                required
                value={newCoupon.code}
                onChange={(e) => setNewCoupon({ ...newCoupon, code: e.target.value })}
                placeholder="STORE15"
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono uppercase"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newCoupon.discountType}
                  onChange={(e) => setNewCoupon({ ...newCoupon, discountType: e.target.value })}
                  className="px-3 py-2 border border-stone-300 rounded-lg text-sm"
                >
                  <option value="PERCENT">{t('نسبة %', 'Percent %')}</option>
                  <option value="FIXED">{t('مبلغ ثابت', 'Fixed SAR')}</option>
                </select>
                <input
                  required
                  type="number"
                  value={newCoupon.discountValue}
                  onChange={(e) => setNewCoupon({ ...newCoupon, discountValue: e.target.value })}
                  className="px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono"
                />
              </div>
              <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold text-xs cursor-pointer">
                {t('حفظ الكوبون', 'Create Coupon')}
              </button>
            </form>

            <div className="lg:col-span-7 space-y-3">
              {storeData.coupons.map((c) => (
                <div key={c.id} className="p-4 bg-white rounded-xl border border-stone-200 flex items-center justify-between text-sm">
                  <div>
                    <span className="font-mono font-bold">{c.code}</span>
                    <span className="mx-2 text-stone-400">·</span>
                    <span>
                      {c.discountValue} {c.discountType === 'PERCENT' ? '%' : 'SAR'}
                    </span>
                  </div>
                  <span className="text-xs text-stone-500 font-mono tabular-nums">
                    {t('مرات الاستخدام', 'Used')}: {c.usedCount}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* STAFF TAB */}
        {tab === 'staff' && storeData && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiRequest('/api/merchant/staff', {
                  method: 'POST',
                  body: { ...newStaff, storeId: storeData.store?.id },
                });
                setNewStaff({ fullName: '', email: '', password: '', staffRole: 'CASHIER' });
                await loadMerchantWorkspace();
              }}
              className="lg:col-span-5 p-5 bg-white rounded-xl border border-stone-200 space-y-3 h-fit"
            >
              <h2 className="text-base font-bold">{t('إضافة موظف للمتجر', 'Add Store Staff')}</h2>
              <input
                required
                value={newStaff.fullName}
                onChange={(e) => setNewStaff({ ...newStaff, fullName: e.target.value })}
                placeholder={t('اسم الموظف', 'Staff Name')}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
              />
              <input
                required
                type="email"
                value={newStaff.email}
                onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })}
                placeholder={t('البريد الإلكتروني', 'Email')}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
              />
              <input
                required
                type="password"
                minLength={6}
                value={newStaff.password}
                onChange={(e) => setNewStaff({ ...newStaff, password: e.target.value })}
                placeholder={t('كلمة المرور', 'Password')}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
              />
              <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0D0E11] text-white font-bold text-xs cursor-pointer">
                {t('إضافة الموظف', 'Add Staff')}
              </button>
            </form>

            <div className="lg:col-span-7 space-y-3">
              {storeData.staff.map((s) => (
                <div key={s.id} className="p-4 bg-white rounded-xl border border-stone-200 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-bold">{s.fullName}</div>
                    <div className="text-xs text-stone-500">{s.email}</div>
                  </div>
                  <span className="text-xs font-mono">{s.staffRole}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SETTINGS TAB */}
        {tab === 'settings' && storeData?.store && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiRequest('/api/merchant/store', {
                method: 'PATCH',
                body: {
                  storeId: storeData.store?.id,
                  workingHours: storeEdit.workingHours,
                  deliveryFee: Number(storeEdit.deliveryFee),
                  minOrderAmount: Number(storeEdit.minOrderAmount),
                  deliveryRadiusKm: Number(storeEdit.deliveryRadiusKm),
                  isOpen: storeEdit.isOpen,
                },
              });
              setSuccessMsg(t('تم تحديث إعدادات المتجر', 'Store settings saved'));
              await loadMerchantWorkspace();
            }}
            className="max-w-xl p-6 bg-white rounded-xl border border-stone-200 space-y-4"
          >
            <h2 className="text-lg font-bold">{t('إعدادات ساعات العمل والتوصيل', 'Store Hours & Delivery Settings')}</h2>
            <label className="block text-xs space-y-1">
              <span>{t('ساعات العمل', 'Working Hours')}</span>
              <input
                value={storeEdit.workingHours}
                onChange={(e) => setStoreEdit({ ...storeEdit, workingHours: e.target.value })}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
              />
            </label>
            <div className="grid grid-cols-3 gap-3">
              <label className="text-xs space-y-1">
                <span>{t('رسوم التوصيل', 'Delivery Fee')}</span>
                <input
                  type="number"
                  value={storeEdit.deliveryFee}
                  onChange={(e) => setStoreEdit({ ...storeEdit, deliveryFee: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono"
                />
              </label>
              <label className="text-xs space-y-1">
                <span>{t('الحد الأدنى', 'Min Order')}</span>
                <input
                  type="number"
                  value={storeEdit.minOrderAmount}
                  onChange={(e) => setStoreEdit({ ...storeEdit, minOrderAmount: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono"
                />
              </label>
              <label className="text-xs space-y-1">
                <span>{t('نطاق التوصيل كم', 'Radius KM')}</span>
                <input
                  type="number"
                  value={storeEdit.deliveryRadiusKm}
                  onChange={(e) => setStoreEdit({ ...storeEdit, deliveryRadiusKm: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={storeEdit.isOpen}
                onChange={(e) => setStoreEdit({ ...storeEdit, isOpen: e.target.checked })}
              />
              <span>{t('المتجر مفتوح ويستقبل الطلبات', 'Store is open and accepting orders')}</span>
            </label>
            <button type="submit" className="px-6 py-2.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold text-sm cursor-pointer">
              {t('حفظ الإعدادات', 'Save Changes')}
            </button>
          </form>
        )}

        {/* REPORTS TAB */}
        {tab === 'reports' && storeData?.stats && (
          <div className="p-6 bg-white rounded-xl border border-stone-200 space-y-4">
            <h2 className="text-lg font-bold">{t('تقرير المبيعات والعمولات الفعلي', 'Real-Time Sales & Commission Ledger')}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
              <div className="p-4 rounded-lg bg-stone-50 border border-stone-200">
                <div className="text-xs text-stone-500">{t('إجمالي مبيعات الطلبات المسلمة', 'Delivered Gross Sales')}</div>
                <div className="text-xl font-bold font-mono tabular-nums mt-1">{storeData.stats.grossSales} SAR</div>
              </div>
              <div className="p-4 rounded-lg bg-stone-50 border border-stone-200">
                <div className="text-xs text-stone-500">{t('عمولة المنصة', 'Platform Commission')}</div>
                <div className="text-xl font-bold font-mono tabular-nums mt-1">{storeData.stats.totalCommission} SAR</div>
              </div>
              <div className="p-4 rounded-lg bg-stone-50 border border-stone-200">
                <div className="text-xs text-stone-500">{t('صافي التاجر المستحق', 'Net Merchant Payout')}</div>
                <div className="text-xl font-bold font-mono tabular-nums mt-1">{storeData.stats.netEarnings} SAR</div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
