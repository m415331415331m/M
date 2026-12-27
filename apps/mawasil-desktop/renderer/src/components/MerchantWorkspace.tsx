import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  ChefHat,
  ClipboardList,
  DollarSign,
  FileCheck2,
  Lock,
  Menu,
  MessageSquare,
  Package,
  Plus,
  Printer,
  Settings,
  Tag,
  TicketPercent,
  Users,
} from 'lucide-react';
import { ApiCallFn, DesktopTheme, exportDesktopCsv, formatMoneyDesktop, Lang, SiteConfigDto } from '../types';
import { DesktopDrawerLayout } from './DesktopDrawerLayout';

type MerchantTab = 'orders' | 'kds' | 'catalog' | 'coupons' | 'staff' | 'finance' | 'settings';

interface MerchantWorkspaceProps {
  lang: Lang;
  theme: DesktopTheme;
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
  theme,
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
  const [categories, setCategories] = useState<Array<{ id: number; nameAr: string; nameEn: string; isActive?: boolean }>>([]);
  const [products, setProducts] = useState<Array<Record<string, any>>>([]);
  const [coupons, setCoupons] = useState<Array<Record<string, any>>>([]);
  const [staff, setStaff] = useState<Array<Record<string, any>>>([]);
  const [activity, setActivity] = useState<Array<Record<string, any>>>([]);
  const [docs, setDocs] = useState<Array<{ id: number; docType: string; status: string; reviewNote?: string; createdAt: string }>>([]);
  const [previewDoc, setPreviewDoc] = useState<{ id: number; docType: string; status: string } | null>(null);
  const [finance, setFinance] = useState<{
    grossRevenue: number;
    commissionPaid: number;
    netRevenue: number;
    ordersCount: number;
    availableBalance: number;
    settlements: Array<{ id: number; netPayout?: string; status: string; createdAt: string }>;
  } | null>(null);
  const [payoutForm, setPayoutForm] = useState({ amount: '', method: 'BANK_TRANSFER', accountInfo: '' });
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [notifications, setNotifications] = useState<Array<{
    id: number;
    titleAr: string;
    titleEn: string;
    bodyAr: string;
    bodyEn: string;
    category?: string;
    severity?: string;
    orderId?: number | null;
    targetRoute?: string | null;
    isRead: boolean;
  }>>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifCategory, setNotifCategory] = useState<'ALL' | 'ORDER' | 'DELAY' | 'MESSAGE' | 'FINANCE'>('ALL');
  const [showNotifPrefs, setShowNotifPrefs] = useState(false);
  const [notifPrefs, setNotifPrefs] = useState<Record<string, boolean>>({
    ordersEnabled: true,
    delaysEnabled: true,
    chatEnabled: true,
    walletEnabled: true,
    supportEnabled: true,
    promotionsEnabled: true,
    pushEnabled: true,
    soundEnabled: true,
  });

  const [prepMinMap, setPrepMinMap] = useState<Record<number, string>>({});
  const [discountDrafts, setDiscountDrafts] = useState<Record<number, string>>({});
  const [discountBusyId, setDiscountBusyId] = useState<number | null>(null);

  const [chatOrder, setChatOrder] = useState<Record<string, any> | null>(null);
  const [chatMessages, setChatMessages] = useState<Array<{ id: number; senderName: string; senderRole: string; message: string }>>([]);
  const [chatInput, setChatInput] = useState('');

  const [newCatForm, setNewCatForm] = useState({ nameAr: '', nameEn: '' });
  const [editingCatId, setEditingCatId] = useState<number | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const emptyProductForm = {
    id: 0,
    categoryId: '',
    nameAr: '',
    nameEn: '',
    descriptionAr: '',
    price: '',
    compareAtPrice: '',
    stockQty: '50',
    imageUrl: '',
    isAvailable: true,
  };
  const [productForm, setProductForm] = useState(emptyProductForm);
  const [productImageBusy, setProductImageBusy] = useState(false);
  const [catalogBusy, setCatalogBusy] = useState(false);
  const resolveMediaUrl = useCallback(
    (rawUrl?: string | null) => {
      const url = String(rawUrl || '').trim();
      if (!url) return '';
      if (/^https?:\/\//i.test(url)) return url;
      if (url.startsWith('/') && !url.startsWith('//')) {
        return `${serverUrl.replace(/\/+$/, '')}${url}`;
      }
      return '';
    },
    [serverUrl],
  );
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
      const [myStoreRes, ordRes, kdsRes, couponRes, actRes, docRes, finRes, notifRes, prefRes] = await Promise.all([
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
        apiCall<{
          orders?: Array<Record<string, any>>;
          settlements?: Array<{ id: number; netPayout?: string; status: string; createdAt: string }>;
          availableBalance?: number;
        }>(`/api/merchant/finance${storeQuery}`).catch(() => null),
        apiCall<{ notifications: typeof notifications }>('/api/notifications').catch(() => ({ notifications: [] })),
        apiCall<{ preferences?: Record<string, boolean> }>('/api/notifications/preferences').catch(() => ({ preferences: undefined })),
      ]);
      if (prefRes?.preferences) {
        setNotifPrefs((prev) => ({ ...prev, ...prefRes.preferences }));
      }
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
      setNotifications(notifRes.notifications ?? []);
      if (finRes) {
        const finOrders = Array.isArray(finRes.orders) ? finRes.orders : [];
        const delivered = finOrders.filter((o) => o.status === 'DELIVERED');
        const grossRevenue = delivered.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
        const commissionPaid = delivered.reduce((sum, o) => sum + Number(o.commissionAmount || 0), 0);
        const netRevenue = delivered.reduce((sum, o) => sum + Number(o.merchantNetAmount || 0), 0);
        setFinance({
          ordersCount: delivered.length,
          grossRevenue,
          commissionPaid,
          netRevenue,
          availableBalance: Number(finRes.availableBalance ?? 0),
          settlements: Array.isArray(finRes.settlements) ? finRes.settlements : [],
        });
      }

      if (myStoreRes.store) {
        const resolvedStoreId = myStoreRes.store.id;
        setSelectedStoreId((prev) => prev || resolvedStoreId);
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
  }, [apiCall, onError, storeQuery]);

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

  const handleOneTimeDiscount = async (product: Record<string, any>) => {
    const pct = Number(discountDrafts[product.id] ?? '');
    if (!Number.isFinite(pct) || pct <= 0 || pct > 80) {
      onError(t('أدخل نسبة خصم صحيحة بين 1% و 80%', 'Enter a valid discount percentage between 1% and 80%'));
      return;
    }
    setDiscountBusyId(product.id);
    try {
      await apiCall(`/api/merchant/products/${product.id}/one-time-discount`, 'POST', {
        discountPercent: pct,
      });
      onStatus(
        t(
          `تم تطبيق الخصم الاستثنائي (${pct}%) على "${product.nameAr}" وقفله بنجاح`,
          `Applied one-time ${pct}% discount to "${product.nameEn}" and locked`,
        ),
      );
      await loadMerchantData();
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setDiscountBusyId(null);
    }
  };

  const handleExportFinanceCsv = async () => {
    try {
      const res = await fetch(`${serverUrl}/api/merchant/finance?storeId=${storeInfo?.id ?? ''}&format=csv`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const saved = await exportDesktopCsv(`wesal-merchant-finance-${storeInfo?.id ?? 'store'}.csv`, text);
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

  const handleProductImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProductImageBusy(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const s = String(reader.result || '');
          resolve(s.includes(',') ? s.split(',')[1] : s);
        };
        reader.onerror = () => reject(new Error(t('تعذر قراءة ملف الصورة', 'Could not read image file')));
        reader.readAsDataURL(file);
      });
      const up = await apiCall<{ fileUrl: string }>('/api/uploads', 'POST', {
        filename: file.name,
        dataBase64: base64,
        entityType: 'PRODUCT',
        entityId: productForm.id || storeInfo?.id || undefined,
      });
      setProductForm((prev) => ({ ...prev, imageUrl: up.fileUrl }));
      onStatus(t('تم رفع صورة الوجبة بنجاح — اضغط حفظ لتثبيتها', 'Product image uploaded — click Save to apply'));
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setProductImageBusy(false);
      e.target.value = '';
    }
  };

  const cardStyle: React.CSSProperties = {
    background: theme.surface,
    border: `1px solid ${theme.border}`,
    borderRadius: 10,
    padding: 16,
  };
  const inputStyle: React.CSSProperties = {
    padding: '8px 10px',
    borderRadius: 6,
    background: theme.bg,
    color: theme.text,
    border: `1px solid ${theme.border}`,
    fontSize: 12,
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const navItems: Array<{ id: MerchantTab; ar: string; en: string; Icon: typeof ClipboardList }> = [
    { id: 'orders', ar: 'إدارة الطلبات', en: 'Orders Queue', Icon: ClipboardList },
    { id: 'kds', ar: 'شاشة المطبخ (KDS)', en: 'Kitchen Display', Icon: ChefHat },
    { id: 'catalog', ar: 'المنتجات والخصومات', en: 'Menu & Discounts', Icon: Package },
    { id: 'coupons', ar: 'كوبونات المتجر', en: 'Store Coupons', Icon: TicketPercent },
    { id: 'staff', ar: 'الموظفون والنشاط', en: 'Staff & Activity', Icon: Users },
    { id: 'finance', ar: 'المالية والتصدير', en: 'Finance & CSV', Icon: DollarSign },
    { id: 'settings', ar: 'إعدادات المتجر و KYC', en: 'Store & KYC', Icon: Settings },
  ];

  const sidebarContent = (
    <>
      <div>
        <div style={{ fontSize: 11, color: theme.textMuted, marginBottom: 4 }}>{t('الفرع النشط', 'Active Branch')}</div>
        <select
          value={selectedStoreId ?? ''}
          onChange={(e) => {
            setSelectedStoreId(Number(e.target.value));
            setProductForm(emptyProductForm);
          }}
          style={{ ...inputStyle, width: '100%' }}
        >
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {isAr ? b.nameAr : b.nameEn} ({b.city})
            </option>
          ))}
        </select>
        {(!storeInfo?.id || merchantInfo?.verificationStatus === 'APPROVED') && (
          <button
            type="button"
            onClick={() => setShowBranchForm((v) => !v)}
            style={{ marginTop: 6, width: '100%', padding: '6px 8px', background: theme.surfaceAlt, color: theme.accent, border: `1px solid ${theme.border}`, borderRadius: 6, fontSize: 11, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}
          >
            <Plus size={12} />
            <span>{t('إضافة فرع جديد', 'Add New Branch')}</span>
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={() => setShowNotifications((v) => !v)}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 12px',
          borderRadius: 8,
          border: `1px solid ${theme.border}`,
          background: showNotifications ? theme.accentSoft : theme.surfaceAlt,
          color: theme.text,
          fontSize: 12,
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Bell size={14} color={theme.accent} />
          {t('الإشعارات', 'Notifications')}
        </span>
        {unreadCount > 0 && (
          <span style={{ padding: '2px 7px', borderRadius: 99, background: theme.accentHover, color: theme.accentText, fontSize: 11, fontWeight: 800 }}>
            {unreadCount}
          </span>
        )}
      </button>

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
                background: active ? theme.accentHover : 'transparent',
                color: active ? theme.accentText : theme.text,
                fontWeight: active ? 700 : 500,
              }}
            >
              <IconComp size={15} />
              <span>{isAr ? it.ar : it.en}</span>
            </button>
          );
        })}
      </div>
    </>
  );

  return (
    <>
    <DesktopDrawerLayout
      isAr={isAr}
      theme={theme}
      sidebarContent={sidebarContent}
      topSubtitle={`${storeInfo ? (isAr ? storeInfo.nameAr : storeInfo.nameEn) : ''} · ${currency}`}
    >
        {showNotifications && (
          <div style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
              <strong>{t('إشعارات وِصَال للتاجر', 'WESAL Merchant Notifications')} ({unreadCount})</strong>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      await apiCall('/api/notifications/read-all', 'POST', {}).catch(() => {});
                      await loadMerchantData();
                    }}
                    style={{ padding: '4px 8px', background: theme.accentSoft, color: theme.accent, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}
                  >
                    {t('تعليم الكل كمقروء', 'Mark all read')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowNotifPrefs((v) => !v)}
                  style={{ padding: '4px 8px', background: showNotifPrefs ? theme.accentHover : theme.surfaceAlt, color: showNotifPrefs ? theme.accentText : theme.text, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}
                >
                  {showNotifPrefs ? t('القائمة', 'List') : t('التفضيلات', 'Preferences')}
                </button>
                <button type="button" onClick={() => setShowNotifications(false)} style={{ background: 'transparent', border: 'none', color: theme.textMuted, cursor: 'pointer' }}>✕</button>
              </div>
            </div>
            {showNotifPrefs ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
                {[
                  { key: 'ordersEnabled', ar: 'تحديثات الطلبات', en: 'Order updates' },
                  { key: 'delaysEnabled', ar: 'تنبيهات التأخير', en: 'Delay alerts' },
                  { key: 'chatEnabled', ar: 'رسائل المحادثة', en: 'Order chats' },
                  { key: 'walletEnabled', ar: 'المالية والتسويات', en: 'Wallet & payouts' },
                  { key: 'pushEnabled', ar: 'دفع الإشعارات', en: 'Push alerts' },
                  { key: 'soundEnabled', ar: 'الصوت التنبيهي', en: 'Alert sound' },
                ].map((item) => (
                  <label key={item.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 8, borderRadius: 6, background: theme.bg, border: `1px solid ${theme.border}`, fontSize: 11, cursor: 'pointer' }}>
                    <span>{t(item.ar, item.en)}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(notifPrefs[item.key])}
                      onChange={async () => {
                        const next = !notifPrefs[item.key];
                        setNotifPrefs((prev) => ({ ...prev, [item.key]: next }));
                        await apiCall('/api/notifications/preferences', 'PUT', { [item.key]: next }).catch(() => {});
                      }}
                    />
                  </label>
                ))}
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
                  {(['ALL', 'ORDER', 'DELAY', 'MESSAGE', 'FINANCE'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setNotifCategory(cat)}
                      style={{
                        padding: '4px 9px',
                        borderRadius: 6,
                        border: `1px solid ${theme.border}`,
                        background: notifCategory === cat ? theme.accentHover : theme.bg,
                        color: notifCategory === cat ? theme.accentText : theme.textMuted,
                        fontSize: 11,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {cat === 'ALL'
                        ? t('الكل', 'All')
                        : cat === 'ORDER'
                          ? t('الطلبات', 'Orders')
                          : cat === 'DELAY'
                            ? t('التأخير', 'Delays')
                            : cat === 'MESSAGE'
                              ? t('المحادثات', 'Chats')
                              : t('المالية والتوثيق', 'Finance/KYC')}
                    </button>
                  ))}
                </div>
                {notifications.length === 0 ? (
                  <div style={{ fontSize: 12, color: theme.textMuted }}>{t('لا توجد إشعارات جديدة.', 'No notifications yet.')}</div>
                ) : (
                  <div style={{ display: 'grid', gap: 8 }}>
                    {notifications
                      .filter((n) => {
                        if (notifCategory === 'ALL') return true;
                        const cat = String(n.category || '').toUpperCase();
                        if (notifCategory === 'ORDER') return ['ORDER', 'DELIVERY', 'DISPATCH'].includes(cat);
                        if (notifCategory === 'DELAY') return cat === 'DELAY';
                        if (notifCategory === 'MESSAGE') return cat === 'MESSAGE';
                        return ['FINANCE', 'WALLET', 'KYC', 'SUPPORT', 'SECURITY', 'SYSTEM'].includes(cat);
                      })
                      .slice(0, 12)
                      .map((n) => (
                        <div
                          key={n.id}
                          onClick={async () => {
                            if (!n.isRead) {
                              await apiCall(`/api/notifications/${n.id}/read`, 'POST', {}).catch(() => {});
                              await loadMerchantData();
                            }
                            const route = String(n.targetRoute || '').toLowerCase();
                            if (route.includes('kds')) setTab('kds');
                            else if (route.includes('document') || route.includes('kyc')) setTab('settings');
                            else if (route.includes('finance') || route.includes('settlement')) setTab('finance');
                            else if (n.orderId) setTab('orders');
                          }}
                          style={{ padding: 10, borderRadius: 8, background: n.isRead ? theme.bg : theme.accentSoft, border: `1px solid ${theme.border}`, fontSize: 12, cursor: 'pointer' }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                            <span style={{ fontWeight: 700 }}>{isAr ? n.titleAr : n.titleEn}</span>
                            {n.severity && n.severity !== 'INFO' && (
                              <span style={{ padding: '1px 6px', borderRadius: 4, background: '#991B1B', color: '#fff', fontSize: 10, fontWeight: 700 }}>{n.severity}</span>
                            )}
                          </div>
                          <div style={{ color: theme.textMuted, marginTop: 2 }}>{isAr ? n.bodyAr : n.bodyEn}</div>
                        </div>
                      ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {merchantInfo && merchantInfo.verificationStatus !== 'APPROVED' && (
          <div style={{ padding: 12, borderRadius: 10, background: theme.accentSoft, border: `1px solid ${theme.accent}`, color: theme.accent, fontSize: 12 }}>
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
              try {
                const res = await apiCall<{ store?: { id?: number } }>('/api/merchant/stores', 'POST', branchForm);
                setShowBranchForm(false);
                setBranchForm({ nameAr: '', nameEn: '', city: 'صنعاء', addressText: '', type: 'restaurant' });
                if (res?.store?.id) {
                  setSelectedStoreId(res.store.id);
                  setProductForm(emptyProductForm);
                }
                await loadMerchantData();
                onStatus(t('تم إنشاء الفرع الجديد بنجاح', 'New branch created'));
              } catch (err) {
                onError((err as Error).message);
              }
            }}
            style={{ ...cardStyle, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}
          >
            <input required placeholder={t('اسم الفرع (عربي)', 'Branch Name AR')} value={branchForm.nameAr} onChange={(e) => setBranchForm({ ...branchForm, nameAr: e.target.value })} style={inputStyle} />
            <input placeholder={t('اسم الفرع (إنجليزي)', 'Branch Name EN')} value={branchForm.nameEn} onChange={(e) => setBranchForm({ ...branchForm, nameEn: e.target.value })} style={inputStyle} />
            <input required placeholder={t('المدينة', 'City')} value={branchForm.city} onChange={(e) => setBranchForm({ ...branchForm, city: e.target.value })} style={inputStyle} />
            <input required placeholder={t('العنوان', 'Address')} value={branchForm.addressText} onChange={(e) => setBranchForm({ ...branchForm, addressText: e.target.value })} style={{ ...inputStyle, gridColumn: 'span 2' }} />
            <button type="submit" style={{ padding: '8px 12px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer' }}>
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
                      <strong style={{ fontSize: 15, color: theme.accent }}>{ord.orderNumber}</strong> · {ord.status} · {ord.paymentMethod}
                    </div>
                    <div style={{ fontWeight: 700 }}>{formatMoneyDesktop(ord.totalAmount, lang, ord.currencyCode || currency)}</div>
                  </div>
                  <div style={{ fontSize: 12, color: theme.textMuted, marginBottom: 10 }}>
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
                      <button type="button" onClick={() => handleOrderAction(ord.id, 'preparing')} style={{ padding: '7px 14px', background: theme.accentHover, color: theme.accentText, border: 'none', borderRadius: 6, fontWeight: 700, cursor: 'pointer', fontSize: 12 }}>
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
                        try {
                          const res = await apiCall<{ messages: typeof chatMessages }>(`/api/orders/${ord.id}/messages`);
                          setChatMessages(res.messages ?? []);
                        } catch (err) {
                          onError((err as Error).message);
                        }
                      }}
                      style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '7px 12px', background: theme.surfaceAlt, color: theme.text, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
                    >
                      <MessageSquare size={13} />
                      <span>{t('محادثة', 'Chat')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => ((window.wesalDesktop || window.mawasilDesktop)?.print ? (window.wesalDesktop || window.mawasilDesktop)!.print() : window.print())}
                      style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '7px 12px', background: theme.surfaceAlt, color: theme.text, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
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
                    <div key={ko.id} style={{ ...cardStyle, borderColor: elapsedMin > 20 ? '#EF4444' : theme.accent }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                        <strong style={{ color: theme.accent }}>{ko.orderNumber}</strong>
                        <span style={{ fontSize: 12, color: elapsedMin > 20 ? '#EF4444' : theme.textMuted }}>{elapsedMin} min</span>
                      </div>
                      <div style={{ fontSize: 12, marginBottom: 10 }}>{ko.status}</div>
                      {ko.notes && <div style={{ fontSize: 12, color: theme.accent, marginBottom: 10 }}>{ko.notes}</div>}
                      <div style={{ display: 'flex', gap: 8 }}>
                        {ko.status === 'ACCEPTED' && (
                          <button type="button" onClick={() => handleOrderAction(ko.id, 'preparing')} style={{ flex: 1, padding: '8px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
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
            <div style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, fontSize: 12 }}>
              <div>
                <strong>{storeInfo ? (isAr ? storeInfo.nameAr : storeInfo.nameEn) : '-'}</strong>{' '}
                {storeInfo?.id ? <span style={{ color: theme.textMuted }}>#{storeInfo.id} · {storeInfo.slug}</span> : null}
              </div>
              <div style={{ display: 'flex', gap: 12, color: theme.textMuted }}>
                <span>{t('التصنيفات:', 'Categories:')} <strong style={{ color: theme.text }}>{categories.length}</strong></span>
                <span>{t('الوجبات/المنتجات:', 'Items:')} <strong style={{ color: products.length === 0 ? '#F59E0B' : theme.accent }}>{products.length}</strong></span>
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!storeInfo?.id) {
                  onError(t('لا يوجد متجر نشط لإضافة التصنيف إليه', 'No active store selected'));
                  return;
                }
                try {
                  await apiCall('/api/merchant/categories', 'POST', { storeId: storeInfo.id, ...newCatForm });
                  setNewCatForm({ nameAr: '', nameEn: '' });
                  await loadMerchantData();
                  onStatus(t('تمت إضافة التصنيف بنجاح', 'Category created'));
                } catch (err) {
                  onError((err as Error).message);
                }
              }}
              style={{ ...cardStyle, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}
            >
              <strong>{t('إضافة تصنيف:', 'Add Category:')}</strong>
              <input required value={newCatForm.nameAr} onChange={(e) => setNewCatForm({ ...newCatForm, nameAr: e.target.value })} placeholder={t('الاسم (عربي)', 'Name AR')} style={inputStyle} />
              <input value={newCatForm.nameEn} onChange={(e) => setNewCatForm({ ...newCatForm, nameEn: e.target.value })} placeholder={t('الاسم (إنجليزي)', 'Name EN')} style={inputStyle} />
              <button type="submit" style={{ padding: '8px 14px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                {t('حفظ التصنيف', 'Add Category')}
              </button>
              {categories.length > 0 && (
                <div style={{ width: '100%', display: 'grid', gap: 6, paddingTop: 8, borderTop: `1px solid ${theme.border}` }}>
                  {categories.map((cat) => (
                    <div key={cat.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                      {editingCatId === cat.id ? (
                        <>
                          <input
                            value={editingCatName}
                            onChange={(e) => setEditingCatName(e.target.value)}
                            style={{ ...inputStyle, flex: 1, padding: '4px 8px' }}
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiCall(`/api/merchant/categories/${cat.id}`, 'PATCH', {
                                  nameAr: editingCatName.trim(),
                                  nameEn: editingCatName.trim(),
                                });
                                setEditingCatId(null);
                                setEditingCatName('');
                                await loadMerchantData();
                                onStatus(t('تم تعديل التصنيف بنجاح', 'Category updated'));
                              } catch (err) {
                                onError((err as Error).message);
                              }
                            }}
                            style={{ padding: '4px 10px', background: '#15803D', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11 }}
                          >
                            {t('حفظ', 'Save')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCatId(null);
                              setEditingCatName('');
                            }}
                            style={{ padding: '4px 8px', background: theme.surfaceAlt, color: theme.text, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 11 }}
                          >
                            {t('إلغاء', 'Cancel')}
                          </button>
                        </>
                      ) : (
                        <>
                          <span style={{ flex: 1, textDecoration: cat.isActive === false ? 'line-through' : 'none', opacity: cat.isActive === false ? 0.6 : 1 }}>
                            {isAr ? cat.nameAr : cat.nameEn}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCatId(cat.id);
                              setEditingCatName(String(cat.nameAr || ''));
                            }}
                            style={{ padding: '4px 8px', background: theme.surfaceAlt, color: theme.text, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 11 }}
                          >
                            {t('تعديل', 'Edit')}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiCall(`/api/merchant/categories/${cat.id}`, 'PATCH', {
                                  isActive: cat.isActive === false,
                                });
                                await loadMerchantData();
                                onStatus(cat.isActive === false ? t('تم إظهار التصنيف للعملاء', 'Category shown') : t('تم إخفاء التصنيف عن العملاء', 'Category hidden'));
                              } catch (err) {
                                onError((err as Error).message);
                              }
                            }}
                            style={{ padding: '4px 8px', background: theme.surfaceAlt, color: theme.text, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 11 }}
                          >
                            {cat.isActive === false ? t('إظهار', 'Show') : t('إخفاء', 'Hide')}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiCall(`/api/merchant/categories/${cat.id}`, 'DELETE');
                                await loadMerchantData();
                                onStatus(t('تم حذف التصنيف الفارغ', 'Empty category deleted'));
                              } catch (err) {
                                onError((err as Error).message);
                              }
                            }}
                            style={{ padding: '4px 8px', background: 'transparent', color: '#EF4444', border: '1px solid #EF4444', borderRadius: 6, cursor: 'pointer', fontSize: 11 }}
                          >
                            {t('حذف', 'Delete')}
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (catalogBusy) return;
                if (!storeInfo?.id) {
                  onError(t('لا يوجد متجر نشط لحفظ المنتج فيه', 'No active store selected'));
                  return;
                }
                const priceNum = Number(productForm.price);
                if (!productForm.nameAr.trim() || !Number.isFinite(priceNum) || priceNum <= 0) {
                  onError(t('يرجى إدخال اسم المنتج وسعر موجب صحيح', 'Please enter a product name and positive price'));
                  return;
                }
                setCatalogBusy(true);
                try {
                  const payload = {
                    storeId: storeInfo.id,
                    categoryId: productForm.categoryId ? Number(productForm.categoryId) : undefined,
                    nameAr: productForm.nameAr.trim(),
                    nameEn: (productForm.nameEn || productForm.nameAr).trim(),
                    descriptionAr: productForm.descriptionAr.trim(),
                    price: priceNum,
                    compareAtPrice: productForm.compareAtPrice ? Number(productForm.compareAtPrice) : null,
                    stockQty: Math.max(0, Math.round(Number(productForm.stockQty) || 0)),
                    imageUrl: productForm.imageUrl.trim(),
                    isAvailable: productForm.isAvailable,
                  };
                  if (productForm.id) {
                    await apiCall(`/api/merchant/products/${productForm.id}`, 'PATCH', payload);
                    onStatus(t(`تم تحديث "${payload.nameAr}" في قاعدة البيانات ومزامنته`, `Updated "${payload.nameEn}" and synced live`));
                  } else {
                    await apiCall('/api/merchant/products', 'POST', payload);
                    onStatus(t(`تمت إضافة "${payload.nameAr}" ونشره مباشرة للعملاء`, `Added "${payload.nameEn}" and published live`));
                  }
                  setProductForm(emptyProductForm);
                  await loadMerchantData();
                } catch (err) {
                  onError((err as Error).message);
                } finally {
                  setCatalogBusy(false);
                }
              }}
              style={{ ...cardStyle, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}
            >
              <div style={{ gridColumn: 'span 3', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>
                  {productForm.id ? t(`تعديل منتج #${productForm.id}`, `Edit Product #${productForm.id}`) : t('إضافة منتج/وجبة جديدة', 'Add New Product / Meal')}
                </strong>
                {productForm.id > 0 && (
                  <button
                    type="button"
                    onClick={() => setProductForm(emptyProductForm)}
                    style={{ padding: '4px 10px', background: 'transparent', color: theme.textMuted, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 11 }}
                  >
                    {t('إلغاء التعديل', 'Cancel Edit')}
                  </button>
                )}
              </div>
              <select value={productForm.categoryId} onChange={(e) => setProductForm({ ...productForm, categoryId: e.target.value })} style={inputStyle}>
                <option value="">{t('التصنيف الافتراضي', 'Default Category')}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{isAr ? c.nameAr : c.nameEn}</option>
                ))}
              </select>
              <input required value={productForm.nameAr} onChange={(e) => setProductForm({ ...productForm, nameAr: e.target.value })} placeholder={t('اسم المنتج (عربي)', 'Name AR')} style={inputStyle} />
              <input value={productForm.nameEn} onChange={(e) => setProductForm({ ...productForm, nameEn: e.target.value })} placeholder={t('اسم المنتج (إنجليزي)', 'Name EN')} style={inputStyle} />
              <input required type="number" min="1" step="0.01" value={productForm.price} onChange={(e) => setProductForm({ ...productForm, price: e.target.value })} placeholder={t(`السعر النهائي (${currency})`, `Final Price (${currency})`)} style={inputStyle} />
              <input type="number" min="0" step="0.01" value={productForm.compareAtPrice} onChange={(e) => setProductForm({ ...productForm, compareAtPrice: e.target.value })} placeholder={t('السعر قبل الخصم (اختياري)', 'Original Price Before Discount')} style={inputStyle} />
              <input type="number" min="0" value={productForm.stockQty} onChange={(e) => setProductForm({ ...productForm, stockQty: e.target.value })} placeholder={t('المخزون', 'Stock Qty')} style={inputStyle} />
              <input value={productForm.descriptionAr} onChange={(e) => setProductForm({ ...productForm, descriptionAr: e.target.value })} placeholder={t('الوصف', 'Description')} style={{ ...inputStyle, gridColumn: 'span 2' }} />
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '6px 8px', borderRadius: 6, background: theme.bg, border: `1px solid ${theme.border}` }}>
                <input
                  type="checkbox"
                  checked={productForm.isAvailable}
                  onChange={(e) => setProductForm({ ...productForm, isAvailable: e.target.checked })}
                />
                <span>{t('متاح للطلب الآن', 'Available Now')}</span>
              </label>
              <div style={{ gridColumn: 'span 3', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <label style={{ padding: '7px 12px', background: theme.surfaceAlt, borderRadius: 6, fontSize: 12, cursor: 'pointer', border: `1px solid ${theme.border}`, fontWeight: 600 }}>
                  {productImageBusy ? t('جاري رفع الصورة...', 'Uploading...') : t('رفع صورة الوجبة (PNG/JPG/WEBP)', 'Upload Product Image')}
                  <input type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} disabled={productImageBusy} onChange={handleProductImageUpload} />
                </label>
                <input
                  value={productForm.imageUrl}
                  onChange={(e) => setProductForm({ ...productForm, imageUrl: e.target.value })}
                  placeholder={t('أو أدخل رابط الصورة (/api/uploads/... أو https://...)', 'Or paste image URL')}
                  style={{ ...inputStyle, flex: 1, minWidth: 200 }}
                />
                {productForm.imageUrl && (
                  <>
                    <img
                      src={resolveMediaUrl(productForm.imageUrl)}
                      alt={productForm.nameAr || 'preview'}
                      style={{ width: 42, height: 42, borderRadius: 6, objectFit: 'cover', border: `1px solid ${theme.border}` }}
                    />
                    <button
                      type="button"
                      onClick={() => setProductForm((prev) => ({ ...prev, imageUrl: '' }))}
                      style={{ padding: '5px 8px', background: 'transparent', color: theme.textMuted, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 11 }}
                    >
                      {t('إزالة', 'Clear')}
                    </button>
                  </>
                )}
              </div>
              <button
                type="submit"
                disabled={catalogBusy || productImageBusy}
                style={{ gridColumn: 'span 3', padding: '10px 14px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12, opacity: catalogBusy || productImageBusy ? 0.6 : 1 }}
              >
                {catalogBusy
                  ? t('جاري الحفظ والمزامنة...', 'Saving & syncing...')
                  : productForm.id
                    ? t('حفظ التعديلات ومزامنتها', 'Update & Sync Product')
                    : t('إضافة الوجبة للقائمة ونشرها', 'Add & Publish Product')}
              </button>
            </form>

            <div style={{ display: 'grid', gap: 10 }}>
              {products.length === 0 && (
                <div style={{ ...cardStyle, borderColor: '#F59E0B', background: theme.accentSoft, color: theme.text, fontSize: 12 }}>
                  <strong>{t('لا توجد وجبات مضافة في هذا المتجر بعد (0 منتجات).', 'No menu items published in this store yet (0 items).')}</strong>
                  <div style={{ color: theme.textMuted, marginTop: 4 }}>
                    {t('استخدم النموذج أعلاه لإضافة أول وجبة مع السعر والصورة ليظهر المحتوى فوراً في الموقع وتطبيق العميل.', 'Use the form above to add your first item with price and image so it appears live on Web and Customer app.')}
                  </div>
                </div>
              )}
              {products.map((p) => {
                const origPrice = Number(p.compareAtPrice || 0);
                const curPrice = Number(p.price || 0);
                const hasPromo = origPrice > curPrice && curPrice > 0;
                const promoPct = hasPromo ? Math.round(((origPrice - curPrice) / origPrice) * 100) : 0;
                const locked = Boolean(p.oneTimeDiscountLocked);
                const thumbUrl = resolveMediaUrl(p.imageUrl);
                return (
                  <div key={p.id} style={{ ...cardStyle, display: 'grid', gap: 10, fontSize: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        {thumbUrl ? (
                          <img src={thumbUrl} alt={p.nameAr} style={{ width: 48, height: 48, borderRadius: 8, objectFit: 'cover', border: `1px solid ${theme.border}` }} />
                        ) : null}
                        <div>
                          <strong style={{ fontSize: 14 }}>{isAr ? p.nameAr : p.nameEn}</strong>{' '}
                          <span style={{ color: theme.textMuted }}>#{p.id}</span>
                          <div style={{ color: theme.textMuted }}>
                            {t('المخزون:', 'Stock:')} {p.stockQty} ·{' '}
                            <strong style={{ color: p.isAvailable ? '#10B981' : '#EF4444' }}>
                              {p.isAvailable ? t('متاح', 'Available') : t('معطل', 'Unavailable')}
                            </strong>
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
                              imageUrl: p.imageUrl || '',
                              isAvailable: Boolean(p.isAvailable),
                            })
                          }
                          style={{ padding: '5px 10px', background: theme.surfaceAlt, color: theme.text, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer' }}
                        >
                          {t('تعديل', 'Edit')}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiCall(`/api/merchant/products/${p.id}`, 'PATCH', { isAvailable: !p.isAvailable });
                              await loadMerchantData();
                              onStatus(
                                p.isAvailable
                                  ? t(`تم إيقاف توفر "${p.nameAr}"`, `Disabled "${p.nameEn}"`)
                                  : t(`تم تفعيل توفر "${p.nameAr}"`, `Enabled "${p.nameEn}"`),
                              );
                            } catch (err) {
                              onError((err as Error).message);
                            }
                          }}
                          style={{ padding: '5px 10px', background: p.isAvailable ? theme.surfaceAlt : '#065F46', color: p.isAvailable ? theme.text : '#fff', border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer' }}
                        >
                          {p.isAvailable ? t('إيقاف مؤقت', 'Disable') : t('تفعيل', 'Enable')}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiCall(`/api/merchant/products/${p.id}`, 'DELETE');
                              if (productForm.id === p.id) setProductForm(emptyProductForm);
                              await loadMerchantData();
                              onStatus(t(`تم حذف "${p.nameAr}" من القائمة`, `Deleted "${p.nameEn}"`));
                            } catch (err) {
                              onError((err as Error).message);
                            }
                          }}
                          style={{ padding: '5px 10px', background: '#7F1D1D', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' }}
                        >
                          {t('حذف', 'Delete')}
                        </button>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, padding: 10, borderRadius: 8, background: theme.bg }}>
                      <div>
                        <div style={{ fontSize: 11, color: theme.textMuted }}>{t('السعر الأصلي', 'Original Price')}</div>
                        <div style={{ fontWeight: 700, textDecoration: hasPromo ? 'line-through' : 'none', color: hasPromo ? theme.textMuted : theme.text }}>
                          {formatMoneyDesktop(hasPromo ? origPrice : curPrice, lang, currency)}
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: 11, color: theme.textMuted }}>{t('نسبة الخصم', 'Discount %')}</div>
                        <div style={{ fontWeight: 700, color: promoPct > 0 ? '#10B981' : theme.textMuted }}>
                          {promoPct > 0 ? `-${promoPct}%` : t('بدون خصم', 'None')}
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: 11, color: theme.textMuted }}>{t('السعر بعد الخصم', 'Final Price')}</div>
                        <div style={{ fontWeight: 800, color: theme.accent }}>{formatMoneyDesktop(curPrice, lang, currency)}</div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      {locked ? (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 10px', borderRadius: 6, background: theme.accentSoft, border: `1px solid ${theme.accent}`, color: theme.accent, fontWeight: 700 }}>
                          <Lock size={13} />
                          <span>
                            {t(
                              `تم استنفاد الخصم الاستثنائي لمرة واحدة (${p.oneTimeDiscountPercent ?? promoPct}%)`,
                              `One-time exceptional discount used (${p.oneTimeDiscountPercent ?? promoPct}%)`,
                            )}
                          </span>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: theme.textMuted }}>
                            <Tag size={13} color={theme.accent} />
                            {t('تطبيق خصم استثنائي (مرة واحدة فقط):', 'One-time exceptional discount (%):')}
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={80}
                            placeholder="1-80%"
                            value={discountDrafts[p.id] ?? ''}
                            onChange={(e) => setDiscountDrafts({ ...discountDrafts, [p.id]: e.target.value })}
                            style={{ ...inputStyle, width: 85 }}
                          />
                          <button
                            type="button"
                            disabled={discountBusyId === p.id}
                            onClick={() => handleOneTimeDiscount(p)}
                            style={{
                              padding: '6px 12px',
                              background: theme.accentHover,
                              color: theme.accentText,
                              fontWeight: 700,
                              border: 'none',
                              borderRadius: 6,
                              cursor: 'pointer',
                              fontSize: 12,
                            }}
                          >
                            {discountBusyId === p.id ? t('جاري التطبيق...', 'Applying...') : t('تطبيق الخصم الاستثنائي', 'Apply 1-Time Discount')}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'coupons' && (
          <div style={{ display: 'grid', gap: 14 }}>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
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
                } catch (err) {
                  onError((err as Error).message);
                }
              }}
              style={{ ...cardStyle, display: 'flex', gap: 8, flexWrap: 'wrap' }}
            >
              <input required value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value.toUpperCase() })} placeholder="WESAL2026" style={inputStyle} />
              <select value={couponForm.discountType} onChange={(e) => setCouponForm({ ...couponForm, discountType: e.target.value })} style={inputStyle}>
                <option value="PERCENT">PERCENT (%)</option>
                <option value="FIXED">FIXED ({currency})</option>
              </select>
              <input required type="number" value={couponForm.discountValue} onChange={(e) => setCouponForm({ ...couponForm, discountValue: e.target.value })} placeholder="Value" style={{ ...inputStyle, width: 90 }} />
              <input type="number" value={couponForm.minOrderAmount} onChange={(e) => setCouponForm({ ...couponForm, minOrderAmount: e.target.value })} placeholder="Min Order" style={{ ...inputStyle, width: 110 }} />
              <input type="number" value={couponForm.maxDiscount} onChange={(e) => setCouponForm({ ...couponForm, maxDiscount: e.target.value })} placeholder="Max Discount" style={{ ...inputStyle, width: 110 }} />
              <button type="submit" style={{ padding: '8px 14px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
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
                try {
                  await apiCall('/api/merchant/staff', 'POST', { storeId: storeInfo?.id, ...staffForm });
                  setStaffForm({ email: '', fullName: '', phone: '', password: '', staffRole: 'CASHIER' });
                  await loadMerchantData();
                  onStatus(t('تمت إضافة الموظف للفرع', 'Staff member added'));
                } catch (err) {
                  onError((err as Error).message);
                }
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
              <button type="submit" style={{ padding: '8px 14px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                {t('إضافة موظف', 'Add Staff')}
              </button>
            </form>
            {staff.map((st) => (
              <div key={st.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                <span><strong>{st.fullName}</strong> ({st.email}) · {st.staffRole} · {st.isActive ? t('نشط', 'Active') : t('معطل', 'Inactive')}</span>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiCall(`/api/merchant/staff/${st.id}`, 'PATCH', { isActive: !st.isActive });
                      await loadMerchantData();
                    } catch (err) {
                      onError((err as Error).message);
                    }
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
                <div key={a.id} style={{ fontSize: 11, color: theme.textMuted, padding: '4px 0' }}>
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
              <button type="button" onClick={handleExportFinanceCsv} style={{ padding: '8px 14px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                {t('تصدير كشف CSV', 'Export CSV Statement')}
              </button>
            </div>
            {finance && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
                  <div style={cardStyle}><div style={{ fontSize: 11, color: theme.textMuted }}>{t('الطلبات المسلمة', 'Delivered Orders')}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{finance.ordersCount}</div></div>
                  <div style={cardStyle}><div style={{ fontSize: 11, color: theme.textMuted }}>{t('إجمالي المبيعات', 'Gross Sales')}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{formatMoneyDesktop(finance.grossRevenue, lang, currency)}</div></div>
                  <div style={cardStyle}><div style={{ fontSize: 11, color: theme.textMuted }}>{t('عمولة المنصة', 'Platform Commission')}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{formatMoneyDesktop(finance.commissionPaid, lang, currency)}</div></div>
                  <div style={cardStyle}>
                    <div style={{ fontSize: 11, color: theme.textMuted }}>{t('المتاح للسحب الآن', 'Available for Payout')}</div>
                    <div style={{ fontSize: 22, fontWeight: 700, color: theme.accent }}>{formatMoneyDesktop(finance.availableBalance, lang, currency)}</div>
                    <div style={{ fontSize: 10, color: theme.textMuted }}>{t('الإجمالي المكتسب:', 'Total Net:')} {formatMoneyDesktop(finance.netRevenue, lang, currency)}</div>
                  </div>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (payoutBusy) return;
                    const amount = Number(payoutForm.amount);
                    if (!Number.isFinite(amount) || amount <= 0) {
                      onError(t('يرجى إدخال مبلغ سحب صحيح', 'Please enter a valid positive payout amount'));
                      return;
                    }
                    setPayoutBusy(true);
                    try {
                      await apiCall('/api/merchant/payout-request', 'POST', {
                        storeId: storeInfo?.id,
                        amount,
                        method: payoutForm.method,
                        accountInfo: payoutForm.accountInfo,
                      });
                      setPayoutForm({ amount: '', method: 'BANK_TRANSFER', accountInfo: '' });
                      await loadMerchantData();
                      onStatus(t('تم إرسال طلب صرف المستحقات للإدارة بنجاح', 'Merchant payout request submitted to Admin'));
                    } catch (err) {
                      onError((err as Error).message);
                    } finally {
                      setPayoutBusy(false);
                    }
                  }}
                  style={{ ...cardStyle, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, alignItems: 'end' }}
                >
                  <div>
                    <div style={{ fontSize: 11, color: theme.textMuted, marginBottom: 4 }}>{t(`مبلغ السحب (${currency})`, `Payout Amount (${currency})`)}</div>
                    <input
                      type="number"
                      min="1"
                      required
                      value={payoutForm.amount}
                      onChange={(e) => setPayoutForm((p) => ({ ...p, amount: e.target.value }))}
                      placeholder={String(finance.availableBalance || 1000)}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: `1px solid ${theme.border}`, background: theme.bg, color: theme.text, fontSize: 12 }}
                    />
                  </div>
                  <div>
                    <div style={{ fontSize: 11, color: theme.textMuted, marginBottom: 4 }}>{t('طريقة التحويل', 'Transfer Method')}</div>
                    <select
                      value={payoutForm.method}
                      onChange={(e) => setPayoutForm((p) => ({ ...p, method: e.target.value }))}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: `1px solid ${theme.border}`, background: theme.bg, color: theme.text, fontSize: 12 }}
                    >
                      <option value="BANK_TRANSFER">{t('تحويل بنكي / الكريمي', 'Bank / Kuraimi Transfer')}</option>
                      <option value="WALLET_TRANSFER">{t('حوالة محفظة إلكترونية', 'E-Wallet Transfer')}</option>
                    </select>
                  </div>
                  <div>
                    <div style={{ fontSize: 11, color: theme.textMuted, marginBottom: 4 }}>{t('رقم الحساب / ملاحظة', 'Account / Reference')}</div>
                    <input
                      value={payoutForm.accountInfo}
                      onChange={(e) => setPayoutForm((p) => ({ ...p, accountInfo: e.target.value }))}
                      placeholder={t('رقم الحساب أو الجوال', 'Account number')}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: `1px solid ${theme.border}`, background: theme.bg, color: theme.text, fontSize: 12 }}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={payoutBusy || finance.availableBalance <= 0}
                    style={{ padding: '9px 14px', borderRadius: 6, background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', cursor: 'pointer', fontSize: 12, opacity: payoutBusy || finance.availableBalance <= 0 ? 0.5 : 1 }}
                  >
                    {payoutBusy ? t('جاري الإرسال...', 'Submitting...') : t('طلب سحب المستحقات', 'Request Payout')}
                  </button>
                </form>

                {finance.settlements.length > 0 && (
                  <div style={cardStyle}>
                    <h4 style={{ marginTop: 0, marginBottom: 8 }}>{t('سجل التسويات وطلبات السحب', 'Settlements & Payout Requests')}</h4>
                    <div style={{ display: 'grid', gap: 6 }}>
                      {finance.settlements.map((st) => (
                        <div key={st.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '6px 0', borderBottom: `1px solid ${theme.border}` }}>
                          <span>#{st.id} · {new Date(st.createdAt).toLocaleDateString()}</span>
                          <span style={{ fontWeight: 700 }}>{formatMoneyDesktop(st.netPayout ?? 0, lang, currency)} · {st.status}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'settings' && (
          <div style={{ display: 'grid', gap: 16 }}>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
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
                } catch (err) {
                  onError((err as Error).message);
                }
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
              <button type="submit" style={{ gridColumn: 'span 2', padding: '10px 16px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer' }}>
                {t('حفظ الإعدادات', 'Save Store Settings')}
              </button>
            </form>

            <div style={cardStyle}>
              <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                <FileCheck2 size={16} color={theme.accent} />
                {t('رفع مستندات التاجر (السجل التجاري / الترخيص)', 'Merchant KYC Verification Documents')}
              </h3>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
                <label style={{ padding: '8px 12px', background: theme.surfaceAlt, borderRadius: 6, fontSize: 12, cursor: 'pointer', border: `1px solid ${theme.border}` }}>
                  {t('رفع السجل التجاري', 'Upload Commercial Reg')}
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => handleKycUpload(e, 'COMMERCIAL_REG')} />
                </label>
                <label style={{ padding: '8px 12px', background: theme.surfaceAlt, borderRadius: 6, fontSize: 12, cursor: 'pointer', border: `1px solid ${theme.border}` }}>
                  {t('رفع هوية المالك / الترخيص', 'Upload Owner ID / License')}
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => handleKycUpload(e, 'OWNER_ID')} />
                </label>
              </div>
              {docs.map((d) => (
                <div key={d.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, color: theme.textMuted, marginTop: 6, padding: '6px 8px', background: theme.bg, borderRadius: 6 }}>
                  <span>
                    • {d.docType} — <strong>[{d.status}]</strong> {d.reviewNote ? `(${d.reviewNote})` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewDoc(d)}
                    style={{ padding: '4px 10px', background: theme.surfaceAlt, color: theme.accent, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}
                  >
                    {t('معاينة', 'Preview')}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
    </DesktopDrawerLayout>

      {chatOrder && (
        <div
          onClick={() => setChatOrder(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, zIndex: 70 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: 460, background: theme.surface, border: `1px solid ${theme.border}`, borderRadius: 14, padding: 20, display: 'grid', gap: 10 }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>{t('محادثة الطلب', 'Order Chat')} #{chatOrder.orderNumber}</strong>
              <button type="button" onClick={() => setChatOrder(null)} style={{ background: 'transparent', border: 'none', color: theme.textMuted, cursor: 'pointer', fontSize: 16 }}>✕</button>
            </div>
            <div style={{ maxHeight: 240, overflowY: 'auto', display: 'grid', gap: 6 }}>
              {chatMessages.map((m) => (
                <div key={m.id} style={{ padding: 8, background: theme.bg, borderRadius: 8, fontSize: 12 }}>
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
                  try {
                    const res = await apiCall<{ message: typeof chatMessages[number] }>(`/api/orders/${chatOrder.id}/messages`, 'POST', { message: chatInput.trim() });
                    setChatMessages((p) => [...p, res.message]);
                    setChatInput('');
                  } catch (err) {
                    onError((err as Error).message);
                  }
                }}
                style={{ padding: '8px 14px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
              >
                {t('إرسال', 'Send')}
              </button>
            </div>
          </div>
        </div>
      )}
      {previewDoc && (
        <div
          onClick={() => setPreviewDoc(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, zIndex: 80 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: 680, background: theme.surface, border: `1px solid ${theme.border}`, borderRadius: 14, padding: 20, display: 'grid', gap: 10 }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>{previewDoc.docType} ({previewDoc.status})</strong>
              <button type="button" onClick={() => setPreviewDoc(null)} style={{ background: 'transparent', border: 'none', color: theme.textMuted, cursor: 'pointer', fontSize: 16 }}>✕</button>
            </div>
            <iframe
              title={`merchant-doc-${previewDoc.id}`}
              src={`${serverUrl}/api/documents/${previewDoc.id}/content?token=${encodeURIComponent(token)}`}
              style={{ width: '100%', height: 400, border: `1px solid ${theme.border}`, borderRadius: 8, background: '#fff' }}
            />
          </div>
        </div>
      )}
    </>
  );
}
