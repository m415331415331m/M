import React, { useCallback, useEffect, useState } from 'react';
import {
  ChefHat,
  ClipboardList,
  DollarSign,
  FileCheck2,
  MessageSquare,
  Package,
  Plus,
  Printer,
  Settings,
  TicketPercent,
  Users,
} from 'lucide-react';
import { ApiCallFn, exportDesktopCsv, formatMoneyDesktop, Lang, SiteConfigDto } from '../types';

type MerchantTab = 'orders' | 'kds' | 'catalog' | 'coupons' | 'staff' | 'finance' | 'settings';

interface MerchantWorkspaceProps {
  lang: Lang;
  siteConfig: SiteConfigDto | null;
  apiCall: ApiCallFn;
  serverUrl: string;
  token: string;
  wsTick: number;
  onStatus: (msg: string) => void;
  onError: (msg: string) => void;
}

export function MerchantWorkspace({
  lang,
  siteConfig,
  apiCall,
  serverUrl,
  token,
  wsTick,
  onStatus,
  onError,
}: MerchantWorkspaceProps) {
  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);
  const currency = siteConfig?.deliveryDefaults.currencyCode || 'YER';

  const [tab, setTab] = useState<MerchantTab>('orders');
  const [selectedStoreId, setSelectedStoreId] = useState<number | null>(null);
  const [branches, setBranches] = useState<Array<{ id: number; nameAr: string; nameEn: string; city: string; isOpen: boolean }>>([]);
  const [storeInfo, setStoreInfo] = useState<Record<string, any> | null>(null);
  const [merchantInfo, setMerchantInfo] = useState<{ id: number; verificationStatus: string } | null>(null);

  const [orders, setOrders] = useState<Array<Record<string, any>>>([]);
  const [kdsOrders, setKdsOrders] = useState<Array<Record<string, any>>>([]);
  const [categories, setCategories] = useState<Array<{ id: number; nameAr: string; nameEn: string }>>([]);
  const [products, setProducts] = useState<Array<Record<string, any>>>([]);
  const [coupons, setCoupons] = useState<Array<Record<string, any>>>([]);
  const [staff, setStaff] = useState<Array<Record<string, any>>>([]);
  const [activity, setActivity] = useState<Array<Record<string, any>>>([]);
  const [docs, setDocs] = useState<Array<{ id: number; docType: string; status: string; createdAt: string }>>([]);
  const [finance, setFinance] = useState<{ grossRevenue: number; commissionPaid: number; netRevenue: number; ordersCount: number } | null>(null);

  const [prepMinMap, setPrepMinMap] = useState<Record<number, string>>({});
  const [chatOrder, setChatOrder] = useState<Record<string, any> | null>(null);
  const [chatMessages, setChatMessages] = useState<Array<{ id: number; senderName: string; senderRole: string; message: string }>>([]);
  const [chatInput, setChatInput] = useState('');

  const [newCatForm, setNewCatForm] = useState({ nameAr: '', nameEn: '' });
  const [productForm, setProductForm] = useState({
    id: 0,
    categoryId: '',
    nameAr: '',
    nameEn: '',
    descriptionAr: '',
    price: '',
    compareAtPrice: '',
    stockQty: '50',
    isAvailable: true,
  });
  const [couponForm, setCouponForm] = useState({ code: '', discountType: 'PERCENT', discountValue: '10', minOrderAmount: '2000', maxDiscount: '5000' });
  const [staffForm, setStaffForm] = useState({ email: '', fullName: '', phone: '', password: '', staffRole: 'CASHIER' });
  const [branchForm, setBranchForm] = useState({ nameAr: '', nameEn: '', city: 'صنعاء', addressText: '', type: 'restaurant' });
  const [showBranchForm, setShowBranchForm] = useState(false);

  const [storeForm, setStoreForm] = useState({
    nameAr: '',
    nameEn: '',
    city: '',
    addressText: '',
    deliveryFee: '1000',
    minOrderAmount: '1000',
    prepTimeMins: '20',
    serviceRadiusKm: '15',
    lat: '15.3694',
    lng: '44.191',
    isOpen: true,
    isTemporarilyClosed: false,
  });

  const storeQuery = selectedStoreId ? `?storeId=${selectedStoreId}` : '';

  const loadMerchantData = useCallback(async () => {
    try {
      const [myStoreRes, ordRes, kdsRes, couponRes, actRes, docRes, finRes] = await Promise.all([
        apiCall<{
          store: Record<string, any>;
          stores?: typeof branches;
          merchant: typeof merchantInfo;
          categories: typeof categories;
          products: typeof products;
          staff?: typeof staff;
        }>(`/api/merchant/my-store${storeQuery}`),
        apiCall<{ orders: typeof orders }>(`/api/merchant/orders${storeQuery}`),
        apiCall<{ orders: typeof kdsOrders }>(`/api/merchant/kds${storeQuery}`),
        apiCall<{ coupons: typeof coupons }>(`/api/merchant/coupons${storeQuery}`).catch(() => ({ coupons: [] })),
        apiCall<{ logs: typeof activity }>(`/api/merchant/activity${storeQuery}`).catch(() => ({ logs: [] })),
        apiCall<{ documents: typeof docs }>('/api/merchant/documents').catch(() => ({ documents: [] })),
        apiCall<NonNullable<typeof finance>>(`/api/merchant/finance${storeQuery}`).catch(() => null),
      ]);
      setBranches(myStoreRes.stores ?? (myStoreRes.store ? [myStoreRes.store as any] : []));
      setStoreInfo(myStoreRes.store);
      setMerchantInfo(myStoreRes.merchant);
      setCategories(myStoreRes.categories ?? []);
      setProducts(myStoreRes.products ?? []);
      setOrders(ordRes.orders ?? []);
      setKdsOrders(kdsRes.orders ?? []);
      setCoupons(couponRes.coupons ?? []);
      setStaff(myStoreRes.staff ?? []);
      setActivity(actRes.logs ?? []);
      setDocs(docRes.documents ?? []);
      if (finRes) setFinance(finRes);

      if (myStoreRes.store) {
        if (!selectedStoreId) setSelectedStoreId(myStoreRes.store.id);
        setStoreForm({
          nameAr: myStoreRes.store.nameAr || '',
          nameEn: myStoreRes.store.nameEn || '',
          city: myStoreRes.store.city || '',
          addressText: myStoreRes.store.addressText || '',
          deliveryFee: String(myStoreRes.store.deliveryFee ?? '1000'),
          minOrderAmount: String(myStoreRes.store.minOrderAmount ?? '1000'),
          prepTimeMins: String(myStoreRes.store.prepTimeMins ?? '20'),
          serviceRadiusKm: String(myStoreRes.store.serviceRadiusKm ?? '15'),
          lat: String(myStoreRes.store.lat ?? '15.3694'),
          lng: String(myStoreRes.store.lng ?? '44.191'),
          isOpen: Boolean(myStoreRes.store.isOpen),
          isTemporarilyClosed: Boolean(myStoreRes.store.isTemporarilyClosed),
        });
      }
    } catch (err) {
      onError((err as Error).message);
    }
  }, [apiCall, onError, selectedStoreId, storeQuery]);

  useEffect(() => {
    loadMerchantData();
  }, [loadMerchantData, wsTick]);

  const handleOrderAction = async (orderId: number, action: 'accept' | 'reject' | 'preparing' | 'ready') => {
    try {
      const body = action === 'accept' ? { prepMinutes: Number(prepMinMap[orderId] || storeForm.prepTimeMins || 20) } : {};
      await apiCall(`/api/merchant/orders/${orderId}/${action}`, 'POST', body);
      onStatus(t(`تم تنفيذ إجراء (${action}) على الطلب #${orderId}`, `Order #${orderId} -> ${action}`));
      await loadMerchantData();
    } catch (err) {
      onError((err as Error).message);
    }
  };

  const handleExportFinanceCsv = async () => {
    try {
      const res = await fetch(`${serverUrl}/api/merchant/finance?storeId=${storeInfo?.id ?? ''}&format=csv`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const saved = await exportDesktopCsv(`merchant-finance-${storeInfo?.id ?? 'store'}.csv`, text);
      if (saved.saved) onStatus(t('تم تصدير التقرير المالي بنجاح', 'Merchant finance CSV exported'));
    } catch (err) {
      onError((err as Error).message);
    }
  };

  const handleKycUpload = async (e: React.ChangeEvent<HTMLInputElement>, docType: string) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const s = String(reader.result || '');
          resolve(s.includes(',') ? s.split(',')[1] : s);
        };
        reader.onerror = () => reject(new Error('File read error'));
        reader.readAsDataURL(file);
      });
      const up = await apiCall<{ fileUrl: string }>('/api/uploads', 'POST', {
        filename: file.name,
        dataBase64: base64,
        entityType: 'MERCHANT_KYC',
      });
      await apiCall('/api/merchant/documents', 'POST', { docType, fileUrl: up.fileUrl });
      await loadMerchantData();
      onStatus(t('تم رفع وثيقة المتجر بنجاح للمراجعة', 'Merchant KYC document uploaded'));
    } catch (err) {
      onError((err as Error).message);
    }
  };

  const cardStyle: React.CSSProperties = {
    background: '#16181D',
    border: '1px solid #2A2D37',
    borderRadius: 10,
    padding: 16,
  };
  const inputStyle: React.CSSProperties = {
    padding: '8px 10px',
    borderRadius: 6,
    background: '#0D0E11',
    color: '#FAF9F7',
    border: '1px solid #374151',
    fontSize: 12,
  };

  const navItems: Array<{ id: MerchantTab; ar: string; en: string; Icon: typeof ClipboardList }> = [
    { id: 'orders', ar: 'إدارة الطلبات', en: 'Orders Queue', Icon: ClipboardList },
    { id: 'kds', ar: 'شاشة المطبخ (KDS)', en: 'Kitchen Display', Icon: ChefHat },
    { id: 'catalog', ar: 'المنتجات والأصناف', en: 'Menu & Catalog', Icon: Package },
    { id: 'coupons', ar: 'كوبونات المتجر', en: 'Store Coupons', Icon: TicketPercent },
    { id: 'staff', ar: 'الموظفون والنشاط', en: 'Staff & Activity', Icon: Users },
    { id: 'finance', ar: 'المالية والتصدير', en: 'Finance & CSV', Icon: DollarSign },
    { id: 'settings', ar: 'إعدادات المتجر و KYC', en: 'Store & KYC', Icon: Settings },
  ];

  return (
    <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
      <aside style={{ width: 245, borderInlineEnd: '1px solid #262932', padding: 16, display: 'grid', gap: 10, alignContent: 'start' }}>
        <div>
          <div style={{ fontSize: 11, color: '#9CA3AF', marginBottom: 4 }}>{t('الفرع النشط', 'Active Branch')}</div>
          <select
            value={selectedStoreId ?? ''}
            onChange={(e) => setSelectedStoreId(Number(e.target.value))}
            style={{ ...inputStyle, width: '100%' }}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {isAr ? b.nameAr : b.nameEn} ({b.city})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowBranchForm((v) => !v)}
            style={{ marginTop: 6, width: '100%', padding: '6px 8px', background: '#1F2937', color: '#D4AF37', border: '1px solid #374151', borderRadius: 6, fontSize: 11, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}
          >
            <Plus size={12} />
            <span>{t('إضافة فرع جديد', 'Add New Branch')}</span>
          </button>
        </div>

        <div style={{ display: 'grid', gap: 6 }}>
          {navItems.map((it) => {
            const IconComp = it.Icon;
            const active = tab === it.id;
            return (
              <button
                key={it.id}
                type="button"
                onClick={() => setTab(it.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  textAlign: 'start',
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 13,
                  background: active ? '#C59B27' : 'transparent',
                  color: active ? '#0D0E11' : '#D1D5DB',
                  fontWeight: active ? 700 : 500,
                }}
              >
                <IconComp size={15} />
                <span>{isAr ? it.ar : it.en}</span>
              </button>
            );
          })}
        </div>
      </aside>

      <main style={{ flex: 1, padding: 24, overflowY: 'auto', display: 'grid', gap: 16, alignContent: 'start' }}>
        {merchantInfo && merchantInfo.verificationStatus !== 'APPROVED' && (
          <div style={{ padding: 12, borderRadius: 10, background: '#1B1A14', border: '1px solid #C59B27', color: '#D4AF37', fontSize: 12 }}>
            {t(
              `حالة اعتماد التاجر: ${merchantInfo.verificationStatus} — يمكنك تجهيز الأصناف ورفع مستندات KYC في تبويب الإعدادات ليظهر متجرك للعملاء.`,
              `Merchant KYC Status: ${merchantInfo.verificationStatus} — set up your menu and upload KYC docs in Settings for storefront approval.`,
            )}
          </div>
        )}

        {showBranchForm && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall('/api/merchant/stores', 'POST', branchForm);
              setShowBranchForm(false);
              setBranchForm({ nameAr: '', nameEn: '', city: 'صنعاء', addressText: '', type: 'restaurant' });
              await loadMerchantData();
              onStatus(t('تم إنشاء الفرع الجديد بنجاح', 'New branch created'));
            }}
            style={{ ...cardStyle, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}
          >
            <input required placeholder={t('اسم الفرع (عربي)', 'Branch Name AR')} value={branchForm.nameAr} onChange={(e) => setBranchForm({ ...branchForm, nameAr: e.target.value })} style={inputStyle} />
            <input placeholder={t('اسم الفرع (إنجليزي)', 'Branch Name EN')} value={branchForm.nameEn} onChange={(e) => setBranchForm({ ...branchForm, nameEn: e.target.value })} style={inputStyle} />
            <input required placeholder={t('المدينة', 'City')} value={branchForm.city} onChange={(e) => setBranchForm({ ...branchForm, city: e.target.value })} style={inputStyle} />
            <input required placeholder={t('العنوان', 'Address')} value={branchForm.addressText} onChange={(e) => setBranchForm({ ...branchForm, addressText: e.target.value })} style={{ ...inputStyle, gridColumn: 'span 2' }} />
            <button type="submit" style={{ padding: '8px 12px', background: '#C59B27', color: '#0D0E11', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer' }}>
              {t('حفظ الفرع', 'Save Branch')}
            </button>
          </form>
        )}

        {tab === 'orders' && (
          <div style={{ display: 'grid', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{t('الطلبات الواردة والنشطة', 'Incoming & Active Store Orders')} ({orders.length})</h2>
            {orders.length === 0 ? (
              <div style={cardStyle}>{t('لا توجد طلبات واردة لهذا الفرع حالياً.', 'No orders for this branch yet.')}</div>
            ) : (
              orders.map((ord) => (
                <div key={ord.id} style={cardStyle}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <div>
                      <strong style={{ fontSize: 15, color: '#D4AF37' }}>{ord.orderNumber}</strong> · {ord.status} · {ord.paymentMethod}
                    </div>
                    <div style={{ fontWeight: 700 }}>{formatMoneyDesktop(ord.totalAmount, lang, ord.currencyCode || currency)}</div>
                  </div>
                  <div style={{ fontSize: 12, color: '#9CA3AF', marginBottom: 10 }}>
                    {ord.deliveryAddressText}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    {ord.status === 'PENDING' && (
                      <>
                        <input
                          value={prepMinMap[ord.id] ?? String(storeForm.prepTimeMins)}
                          onChange={(e) => setPrepMinMap({ ...prepMinMap, [ord.id]: e.target.value })}
                          style={{ ...inputStyle, width: 70 }}
                          title={t('مدة التحضير بالدقائق', 'Prep mins')}
                        />
                        <button type="button" onClick={() => handleOrderAction(ord.id, 'accept')} style={{ padding: '7px 14px', background: '#15803D', color: '#fff', border: 'none', borderRadius: 6, fontWeight: 700, cursor: 'pointer', fontSize: 12 }}>
                          {t('قبول وتأكيد التحضير', 'Accept Order')}
                        </button>
                        <button type="button" onClick={() => handleOrderAction(ord.id, 'reject')} style={{ padding: '7px 14px', background: '#991B1B', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                          {t('رفض الطلب', 'Reject')}
                        </button>
                      </>
                    )}
                    {ord.status === 'ACCEPTED' && (
                      <button type="button" onClick={() => handleOrderAction(ord.id, 'preparing')} style={{ padding: '7px 14px', background: '#C59B27', color: '#0D0E11', border: 'none', borderRadius: 6, fontWeight: 700, cursor: 'pointer', fontSize: 12 }}>
                        {t('بدء التحضير في المطبخ', 'Start Preparing')}
                      </button>
                    )}
                    {(ord.status === 'PREPARING' || ord.status === 'ACCEPTED') && (
                      <button type="button" onClick={() => handleOrderAction(ord.id, 'ready')} style={{ padding: '7px 14px', background: '#1D4ED8', color: '#fff', border: 'none', borderRadius: 6, fontWeight: 700, cursor: 'pointer', fontSize: 12 }}>
                        {t('جاهز للتسليم وإسناد المندوب', 'Mark Ready & Dispatch')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        setChatOrder(ord);
                        const res = await apiCall<{ messages: typeof chatMessages }>(`/api/orders/${ord.id}/messages`);
                        setChatMessages(res.messages ?? []);
                      }}
                      style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '7px 12px', background: '#1F2937', color: '#FAF9F7', border: '1px solid #374151', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
                    >
                      <MessageSquare size={13} />
                      <span>{t('محادثة', 'Chat')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => (window.mawasilDesktop?.print ? window.mawasilDesktop.print() : window.print())}
                      style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '7px 12px', background: '#1F2937', color: '#FAF9F7', border: '1px solid #374151', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
                    >
                      <Printer size={13} />
                      <span>{t('طباعة الفاتورة', 'Print')}</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'kds' && (
          <div style={{ display: 'grid', gap: 14 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{t('شاشة المطبخ المباشرة (KDS)', 'Kitchen Display System (KDS)')} ({kdsOrders.length})</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 12 }}>
              {kdsOrders.length === 0 ? (
                <div style={cardStyle}>{t('لا توجد تذاكر مطبخ قيد التحضير حالياً.', 'Kitchen queue is clear.')}</div>
              ) : (
                kdsOrders.map((ko) => {
                  const elapsedMin = Math.max(0, Math.floor((Date.now() - new Date(ko.createdAt).getTime()) / 60000));
                  return (
                    <div key={ko.id} style={{ ...cardStyle, borderColor: elapsedMin > 20 ? '#EF4444' : '#C59B27' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                        <strong style={{ color: '#D4AF37' }}>{ko.orderNumber}</strong>
                        <span style={{ fontSize: 12, color: elapsedMin > 20 ? '#FCA5A5' : '#9CA3AF' }}>{elapsedMin} min</span>
                      </div>
                      <div style={{ fontSize: 12, marginBottom: 10 }}>{ko.status}</div>
                      {ko.notes && <div style={{ fontSize: 12, color: '#FCD34D', marginBottom: 10 }}>{ko.notes}</div>}
                      <div style={{ display: 'flex', gap: 8 }}>
                        {ko.status === 'ACCEPTED' && (
                          <button type="button" onClick={() => handleOrderAction(ko.id, 'preparing')} style={{ flex: 1, padding: '8px', background: '#C59B27', color: '#0D0E11', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                            {t('تحضير', 'Prepare')}
                          </button>
                        )}
                        <button type="button" onClick={() => handleOrderAction(ko.id, 'ready')} style={{ flex: 1, padding: '8px', background: '#15803D', color: '#fff', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                          {t('جاهز للتسليم', 'Bump Ready')}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {tab === 'catalog' && (
          <div style={{ display: 'grid', gap: 16 }}>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiCall('/api/merchant/categories', 'POST', { storeId: storeInfo?.id, ...newCatForm });
                setNewCatForm({ nameAr: '', nameEn: '' });
                await loadMerchantData();
                onStatus(t('تمت إضافة التصنيف', 'Category created'));
              }}
              style={{ ...cardStyle, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}
            >
              <strong>{t('إضافة تصنيف:', 'Add Category:')}</strong>
              <input required value={newCatForm.nameAr} onChange={(e) => setNewCatForm({ ...newCatForm, nameAr: e.target.value })} placeholder={t('الاسم (عربي)', 'Name AR')} style={inputStyle} />
              <input value={newCatForm.nameEn} onChange={(e) => setNewCatForm({ ...newCatForm, nameEn: e.target.value })} placeholder={t('الاسم (إنجليزي)', 'Name EN')} style={inputStyle} />
              <button type="submit" style={{ padding: '8px 14px', background: '#C59B27', color: '#0D0E11', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                {t('حفظ التصنيف', 'Add Category')}
              </button>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const payload = {
                  storeId: storeInfo?.id,
                  categoryId: productForm.categoryId ? Number(productForm.categoryId) : undefined,
                  nameAr: productForm.nameAr,
                  nameEn: productForm.nameEn || productForm.nameAr,
                  descriptionAr: productForm.descriptionAr,
                  price: Number(productForm.price),
                  compareAtPrice: productForm.compareAtPrice ? Number(productForm.compareAtPrice) : null,
                  stockQty: Number(productForm.stockQty) || 50,
                  isAvailable: productForm.isAvailable,
                };
                if (productForm.id) {
                  await apiCall(`/api/merchant/products/${productForm.id}`, 'PATCH', payload);
                  onStatus(t('تم تحديث المنتج', 'Product updated'));
                } else {
                  await apiCall('/api/merchant/products', 'POST', payload);
                  onStatus(t('تمت إضافة المنتج', 'Product added'));
                }
                setProductForm({ id: 0, categoryId: '', nameAr: '', nameEn: '', descriptionAr: '', price: '', compareAtPrice: '', stockQty: '50', isAvailable: true });
                await loadMerchantData();
              }}
              style={{ ...cardStyle, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}
            >
              <strong style={{ gridColumn: 'span 3' }}>
                {productForm.id ? t(`تعديل منتج #${productForm.id}`, `Edit Product #${productForm.id}`) : t('إضافة منتج جديد', 'Add New Product')}
              </strong>
              <select value={productForm.categoryId} onChange={(e) => setProductForm({ ...productForm, categoryId: e.target.value })} style={inputStyle}>
                <option value="">{t('التصنيف الافتراضي', 'Default Category')}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{isAr ? c.nameAr : c.nameEn}</option>
                ))}
              </select>
              <input required value={productForm.nameAr} onChange={(e) => setProductForm({ ...productForm, nameAr: e.target.value })} placeholder={t('اسم المنتج (عربي)', 'Name AR')} style={inputStyle} />
              <input value={productForm.nameEn} onChange={(e) => setProductForm({ ...productForm, nameEn: e.target.value })} placeholder={t('اسم المنتج (إنجليزي)', 'Name EN')} style={inputStyle} />
              <input required type="number" step="0.01" value={productForm.price} onChange={(e) => setProductForm({ ...productForm, price: e.target.value })} placeholder={t(`السعر (${currency})`, `Price (${currency})`)} style={inputStyle} />
              <input type="number" step="0.01" value={productForm.compareAtPrice} onChange={(e) => setProductForm({ ...productForm, compareAtPrice: e.target.value })} placeholder={t('السعر قبل الخصم', 'Compare Price')} style={inputStyle} />
              <input type="number" value={productForm.stockQty} onChange={(e) => setProductForm({ ...productForm, stockQty: e.target.value })} placeholder={t('المخزون', 'Stock Qty')} style={inputStyle} />
              <input value={productForm.descriptionAr} onChange={(e) => setProductForm({ ...productForm, descriptionAr: e.target.value })} placeholder={t('الوصف', 'Description')} style={{ ...inputStyle, gridColumn: 'span 2' }} />
              <button type="submit" style={{ padding: '8px 14px', background: '#C59B27', color: '#0D0E11', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                {productForm.id ? t('حفظ التعديلات', 'Update Product') : t('إضافة للقائمة', 'Add Product')}
              </button>
            </form>

            <div style={{ display: 'grid', gap: 8 }}>
              {products.map((p) => (
                <div key={p.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                  <div>
                    <strong>{isAr ? p.nameAr : p.nameEn}</strong> · {formatMoneyDesktop(p.price, lang, currency)} ·{' '}
                    {t('المخزون:', 'Stock:')} {p.stockQty} · {p.isAvailable ? t('متاح', 'Available') : t('معطل', 'Unavailable')}
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      onClick={() =>
                        setProductForm({
                          id: p.id,
                          categoryId: String(p.categoryId || ''),
                          nameAr: p.nameAr || '',
                          nameEn: p.nameEn || '',
                          descriptionAr: p.descriptionAr || '',
                          price: String(p.price || ''),
                          compareAtPrice: p.compareAtPrice ? String(p.compareAtPrice) : '',
                          stockQty: String(p.stockQty ?? 50),
                          isAvailable: Boolean(p.isAvailable),
                        })
                      }
                      style={{ padding: '5px 10px', background: '#1F2937', color: '#FAF9F7', border: '1px solid #374151', borderRadius: 6, cursor: 'pointer' }}
                    >
                      {t('تعديل', 'Edit')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiCall(`/api/merchant/products/${p.id}`, 'DELETE');
                        await loadMerchantData();
                      }}
                      style={{ padding: '5px 10px', background: '#7F1D1D', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' }}
                    >
                      {t('حذف', 'Delete')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'coupons' && (
          <div style={{ display: 'grid', gap: 14 }}>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiCall('/api/merchant/coupons', 'POST', {
                  storeId: storeInfo?.id,
                  code: couponForm.code,
                  discountType: couponForm.discountType,
                  discountValue: Number(couponForm.discountValue),
                  minOrderAmount: Number(couponForm.minOrderAmount),
                  maxDiscount: Number(couponForm.maxDiscount),
                });
                setCouponForm({ code: '', discountType: 'PERCENT', discountValue: '10', minOrderAmount: '2000', maxDiscount: '5000' });
                await loadMerchantData();
                onStatus(t('تم إنشاء كوبون المتجر', 'Store coupon created'));
              }}
              style={{ ...cardStyle, display: 'flex', gap: 8, flexWrap: 'wrap' }}
            >
              <input required value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value.toUpperCase() })} placeholder="CODE2026" style={inputStyle} />
              <select value={couponForm.discountType} onChange={(e) => setCouponForm({ ...couponForm, discountType: e.target.value })} style={inputStyle}>
                <option value="PERCENT">PERCENT (%)</option>
                <option value="FIXED">FIXED ({currency})</option>
              </select>
              <input required type="number" value={couponForm.discountValue} onChange={(e) => setCouponForm({ ...couponForm, discountValue: e.target.value })} placeholder="Value" style={{ ...inputStyle, width: 90 }} />
              <input type="number" value={couponForm.minOrderAmount} onChange={(e) => setCouponForm({ ...couponForm, minOrderAmount: e.target.value })} placeholder="Min Order" style={{ ...inputStyle, width: 110 }} />
              <input type="number" value={couponForm.maxDiscount} onChange={(e) => setCouponForm({ ...couponForm, maxDiscount: e.target.value })} placeholder="Max Discount" style={{ ...inputStyle, width: 110 }} />
              <button type="submit" style={{ padding: '8px 14px', background: '#C59B27', color: '#0D0E11', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                {t('إضافة كوبون', 'Create Coupon')}
              </button>
            </form>
            {coupons.map((cp) => (
              <div key={cp.id} style={cardStyle}>
                <strong>{cp.code}</strong> · {cp.discountType} ({cp.discountValue}) · Min {formatMoneyDesktop(cp.minOrderAmount, lang, currency)} · Used {cp.usedCount}
              </div>
            ))}
          </div>
        )}

        {tab === 'staff' && (
          <div style={{ display: 'grid', gap: 14 }}>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiCall('/api/merchant/staff', 'POST', { storeId: storeInfo?.id, ...staffForm });
                setStaffForm({ email: '', fullName: '', phone: '', password: '', staffRole: 'CASHIER' });
                await loadMerchantData();
                onStatus(t('تمت إضافة الموظف للفرع', 'Staff member added'));
              }}
              style={{ ...cardStyle, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}
            >
              <input required value={staffForm.fullName} onChange={(e) => setStaffForm({ ...staffForm, fullName: e.target.value })} placeholder={t('اسم الموظف', 'Full Name')} style={inputStyle} />
              <input required type="email" value={staffForm.email} onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })} placeholder={t('البريد', 'Email')} style={inputStyle} />
              <input required value={staffForm.phone} onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })} placeholder="+967..." style={inputStyle} />
              <input required type="password" value={staffForm.password} onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })} placeholder={t('كلمة المرور', 'Password')} style={inputStyle} />
              <select value={staffForm.staffRole} onChange={(e) => setStaffForm({ ...staffForm, staffRole: e.target.value })} style={inputStyle}>
                <option value="MANAGER">MANAGER</option>
                <option value="CASHIER">CASHIER</option>
                <option value="KITCHEN">KITCHEN</option>
              </select>
              <button type="submit" style={{ padding: '8px 14px', background: '#C59B27', color: '#0D0E11', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                {t('إضافة موظف', 'Add Staff')}
              </button>
            </form>
            {staff.map((st) => (
              <div key={st.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                <span><strong>{st.fullName}</strong> ({st.email}) · {st.staffRole} · {st.isActive ? t('نشط', 'Active') : t('معطل', 'Inactive')}</span>
                <button
                  type="button"
                  onClick={async () => {
                    await apiCall(`/api/merchant/staff/${st.id}`, 'PATCH', { isActive: !st.isActive });
                    await loadMerchantData();
                  }}
                  style={{ padding: '5px 10px', background: st.isActive ? '#7F1D1D' : '#065F46', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' }}
                >
                  {st.isActive ? t('تعطيل', 'Disable') : t('تفعيل', 'Enable')}
                </button>
              </div>
            ))}
            <div style={cardStyle}>
              <h4 style={{ marginTop: 0 }}>{t('سجل نشاط الفرع', 'Branch Activity Log')}</h4>
              {activity.slice(0, 8).map((a) => (
                <div key={a.id} style={{ fontSize: 11, color: '#9CA3AF', padding: '4px 0' }}>
                  {a.action} · #{a.entityId} · {new Date(a.createdAt).toLocaleString()}
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'finance' && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>{t('المالية والتسويات للفرع', 'Branch Financials & Settlements')}</h2>
              <button type="button" onClick={handleExportFinanceCsv} style={{ padding: '8px 14px', background: '#C59B27', color: '#0D0E11', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                {t('تصدير كشف CSV', 'Export CSV Statement')}
              </button>
            </div>
            {finance && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
                <div style={cardStyle}><div style={{ fontSize: 11, color: '#9CA3AF' }}>{t('الطلبات المسلمة', 'Delivered Orders')}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{finance.ordersCount}</div></div>
                <div style={cardStyle}><div style={{ fontSize: 11, color: '#9CA3AF' }}>{t('إجمالي المبيعات', 'Gross Sales')}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{formatMoneyDesktop(finance.grossRevenue, lang, currency)}</div></div>
                <div style={cardStyle}><div style={{ fontSize: 11, color: '#9CA3AF' }}>{t('عمولة المنصة', 'Platform Commission')}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{formatMoneyDesktop(finance.commissionPaid, lang, currency)}</div></div>
                <div style={cardStyle}><div style={{ fontSize: 11, color: '#9CA3AF' }}>{t('صافي المستحقات', 'Net Revenue')}</div><div style={{ fontSize: 22, fontWeight: 700, color: '#D4AF37' }}>{formatMoneyDesktop(finance.netRevenue, lang, currency)}</div></div>
              </div>
            )}
          </div>
        )}

        {tab === 'settings' && (
          <div style={{ display: 'grid', gap: 16 }}>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiCall('/api/merchant/store', 'PATCH', {
                  storeId: storeInfo?.id,
                  ...storeForm,
                  deliveryFee: Number(storeForm.deliveryFee),
                  minOrderAmount: Number(storeForm.minOrderAmount),
                  prepTimeMins: Number(storeForm.prepTimeMins),
                  serviceRadiusKm: Number(storeForm.serviceRadiusKm),
                  lat: Number(storeForm.lat),
                  lng: Number(storeForm.lng),
                });
                await loadMerchantData();
                onStatus(t('تم حفظ إعدادات المتجر', 'Store settings updated'));
              }}
              style={{ ...cardStyle, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}
            >
              <h3 style={{ gridColumn: 'span 2', margin: 0 }}>{t('إعدادات الفرع والتشغيل', 'Branch & Operations Settings')}</h3>
              <input value={storeForm.nameAr} onChange={(e) => setStoreForm({ ...storeForm, nameAr: e.target.value })} placeholder={t('اسم المتجر (عربي)', 'Name AR')} style={inputStyle} />
              <input value={storeForm.nameEn} onChange={(e) => setStoreForm({ ...storeForm, nameEn: e.target.value })} placeholder={t('اسم المتجر (إنجليزي)', 'Name EN')} style={inputStyle} />
              <input value={storeForm.city} onChange={(e) => setStoreForm({ ...storeForm, city: e.target.value })} placeholder={t('المدينة', 'City')} style={inputStyle} />
              <input value={storeForm.addressText} onChange={(e) => setStoreForm({ ...storeForm, addressText: e.target.value })} placeholder={t('العنوان', 'Address')} style={inputStyle} />
              <input type="number" value={storeForm.deliveryFee} onChange={(e) => setStoreForm({ ...storeForm, deliveryFee: e.target.value })} placeholder={t('رسوم التوصيل', 'Delivery Fee')} style={inputStyle} />
              <input type="number" value={storeForm.minOrderAmount} onChange={(e) => setStoreForm({ ...storeForm, minOrderAmount: e.target.value })} placeholder={t('الحد الأدنى للطلب', 'Min Order')} style={inputStyle} />
              <input type="number" value={storeForm.prepTimeMins} onChange={(e) => setStoreForm({ ...storeForm, prepTimeMins: e.target.value })} placeholder={t('وقت التحضير (دقيقة)', 'Prep Time (mins)')} style={inputStyle} />
              <input type="number" value={storeForm.serviceRadiusKm} onChange={(e) => setStoreForm({ ...storeForm, serviceRadiusKm: e.target.value })} placeholder={t('نطاق التغطية (كم)', 'Radius (km)')} style={inputStyle} />
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                <input type="checkbox" checked={storeForm.isOpen} onChange={(e) => setStoreForm({ ...storeForm, isOpen: e.target.checked })} />
                <span>{t('المتجر مفتوح لاستقبال الطلبات', 'Store Open')}</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                <input type="checkbox" checked={storeForm.isTemporarilyClosed} onChange={(e) => setStoreForm({ ...storeForm, isTemporarilyClosed: e.target.checked })} />
                <span>{t('إغلاق مؤقت (Busy/Paused)', 'Temporarily Closed')}</span>
              </label>
              <button type="submit" style={{ gridColumn: 'span 2', padding: '10px 16px', background: '#C59B27', color: '#0D0E11', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer' }}>
                {t('حفظ الإعدادات', 'Save Store Settings')}
              </button>
            </form>

            <div style={cardStyle}>
              <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                <FileCheck2 size={16} color="#D4AF37" />
                {t('رفع مستندات التاجر (السجل التجاري / الترخيص)', 'Merchant KYC Verification Documents')}
              </h3>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
                <label style={{ padding: '8px 12px', background: '#1F2937', borderRadius: 6, fontSize: 12, cursor: 'pointer' }}>
                  {t('رفع السجل التجاري', 'Upload Commercial Reg')}
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => handleKycUpload(e, 'COMMERCIAL_REG')} />
                </label>
                <label style={{ padding: '8px 12px', background: '#1F2937', borderRadius: 6, fontSize: 12, cursor: 'pointer' }}>
                  {t('رفع هوية المالك / الترخيص', 'Upload Owner ID / License')}
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => handleKycUpload(e, 'OWNER_ID')} />
                </label>
              </div>
              {docs.map((d) => (
                <div key={d.id} style={{ fontSize: 12, color: '#9CA3AF' }}>• {d.docType} — [{d.status}]</div>
              ))}
            </div>
          </div>
        )}
      </main>

      {chatOrder && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div style={{ width: '100%', maxWidth: 460, background: '#16181D', border: '1px solid #374151', borderRadius: 14, padding: 20, display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>{t('محادثة الطلب', 'Order Chat')} #{chatOrder.orderNumber}</strong>
              <button type="button" onClick={() => setChatOrder(null)} style={{ background: 'transparent', border: 'none', color: '#9CA3AF', cursor: 'pointer', fontSize: 16 }}>✕</button>
            </div>
            <div style={{ maxHeight: 240, overflowY: 'auto', display: 'grid', gap: 6 }}>
              {chatMessages.map((m) => (
                <div key={m.id} style={{ padding: 8, background: '#0D0E11', borderRadius: 8, fontSize: 12 }}>
                  <strong>{m.senderName} ({m.senderRole}):</strong> {m.message}
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={chatInput} onChange={(e) => setChatInput(e.target.value)} placeholder={t('اكتب رسالة...', 'Message...')} style={{ ...inputStyle, flex: 1 }} />
              <button
                type="button"
                onClick={async () => {
                  if (!chatInput.trim()) return;
                  const res = await apiCall<{ message: typeof chatMessages[number] }>(`/api/orders/${chatOrder.id}/messages`, 'POST', { message: chatInput.trim() });
                  setChatMessages((p) => [...p, res.message]);
                  setChatInput('');
                }}
                style={{ padding: '8px 14px', background: '#C59B27', color: '#0D0E11', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
              >
                {t('إرسال', 'Send')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
