import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  CheckCircle2,
  ClipboardList,
  DollarSign,
  FileText,
  LayoutDashboard,
  MapPin,
  Menu,
  MessageSquare,
  Navigation,
  Settings,
  TicketPercent,
  Truck,
  Users,
} from 'lucide-react';
import { ApiCallFn, DesktopTheme, exportDesktopCsv, formatMoneyDesktop, Lang, SiteConfigDto } from '../types';
import { buildAdminPendingQueueSummary, sortDriversForReview } from '../../../../../src/core/verificationWorkflow';
import { DesktopDrawerLayout } from './DesktopDrawerLayout';
import { DesktopDispatchCenter } from './DesktopDispatchCenter';

type AdminTab =
  | 'overview'
  | 'dispatch'
  | 'live-ops'
  | 'orders'
  | 'approvals'
  | 'drivers'
  | 'customers'
  | 'coupons'
  | 'tickets'
  | 'finance'
  | 'zones'
  | 'settings'
  | 'audit';

interface AdminWorkspaceProps {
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

export function AdminWorkspace({
  lang,
  theme,
  siteConfig,
  apiCall,
  serverUrl,
  token,
  wsTick,
  onStatus,
  onError,
}: AdminWorkspaceProps) {
  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);
  const currency = siteConfig?.deliveryDefaults.currencyCode || 'YER';
  const defaultCity = siteConfig?.deliveryDefaults.defaultCity || 'صنعاء';
  const defaultLat = siteConfig?.deliveryDefaults.defaultLat ?? 15.3694;
  const defaultLng = siteConfig?.deliveryDefaults.defaultLng ?? 44.191;

  const [tab, setTab] = useState<AdminTab>(() => {
    try {
      const saved = window.localStorage.getItem('wesal_desktop_admin_tab') as AdminTab | null;
      return saved || 'overview';
    } catch {
      return 'overview';
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('wesal_desktop_admin_tab', tab);
    } catch {
      // ignore
    }
  }, [tab]);
  const [resetPwBusyId, setResetPwBusyId] = useState<number | null>(null);
  const [resetPwResult, setResetPwResult] = useState<{ userId: number; email: string; tempPassword: string } | null>(null);
  const [driverFilter, setDriverFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'NEEDS_MORE_INFO' | 'SUSPENDED' | 'REJECTED'>('ALL');
  const [orderStatusFilter, setOrderStatusFilter] = useState('ALL');
  const [dashboard, setDashboard] = useState<Record<string, any> | null>(null);
  const [liveOps, setLiveOps] = useState<{
    activeOrders: Array<{ id: number; orderNumber: string; status: string; deliveryAddressText: string }>;
    onlineDrivers: Array<{ id: number; fullName: string; plateNumber: string; currentLat: number | null; currentLng: number | null; wsConnected?: boolean }>;
    livePresence?: {
      uniqueUsers: number;
      customers: number;
      drivers: number;
      connectedCustomers?: Array<{ userId: number; fullName: string; email: string; phone: string; portal: string; connectedAt: string }>;
      connectedDrivers?: Array<{ userId: number; fullName: string; email: string; phone: string; portal: string; connectedAt: string }>;
    };
  } | null>(null);
  const [documents, setDocuments] = useState<Array<Record<string, any>>>([]);
  const [docNoteMap, setDocNoteMap] = useState<Record<number, string>>({});
  const [driverNoteMap, setDriverNoteMap] = useState<Record<number, string>>({});
  const [merchantFilter, setMerchantFilter] = useState<'PENDING' | 'APPROVED' | 'ALL'>('PENDING');
  const [crModalMerchant, setCrModalMerchant] = useState<Record<string, any> | null>(null);
  const [crModalProducts, setCrModalProducts] = useState<Array<Record<string, any>>>([]);
  const [crModalCatalogLoading, setCrModalCatalogLoading] = useState(false);
  const [crModalCatalogError, setCrModalCatalogError] = useState('');
  const [previewDoc, setPreviewDoc] = useState<Record<string, any> | null>(null);
  const [previewImgFailed, setPreviewImgFailed] = useState(false);
  const [remediatingCatalog, setRemediatingCatalog] = useState(false);
  const [ownershipAudit, setOwnershipAudit] = useState<{
    merchant: { id: number; nameAr: string; nameEn: string; crNumber: string; verificationStatus: string; ownerUserId: number | null };
    owner: { id: number; email: string; fullName: string; phone: string; isActive: boolean; roleCode: string } | null;
    stores: Array<{ id: number; nameAr: string; slug: string; city: string; categoriesCount: number; productsCount: number; ordersCount: number }>;
    documentsCount: number;
    conflictFlags: string[];
  } | null>(null);
  const [relinkEmail, setRelinkEmail] = useState('');
  const [relinkReason, setRelinkReason] = useState('');

  useEffect(() => {
    setPreviewImgFailed(false);
  }, [previewDoc]);

  useEffect(() => {
    const firstStoreId = crModalMerchant?.stores?.[0]?.id;
    if (!firstStoreId) {
      setCrModalProducts([]);
      setCrModalCatalogError('');
      return;
    }
    let active = true;
    setCrModalCatalogLoading(true);
    setCrModalCatalogError('');
    apiCall<{ products: Array<Record<string, any>> }>(`/api/admin/stores/${firstStoreId}/catalog`)
      .then((res) => {
        if (active) setCrModalProducts(res.products ?? []);
      })
      .catch((err) => {
        if (active) setCrModalCatalogError((err as Error).message);
      })
      .finally(() => {
        if (active) setCrModalCatalogLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiCall, crModalMerchant]);
  const [customers, setCustomers] = useState<Array<Record<string, any>>>([]);
  const [usersList, setUsersList] = useState<Array<Record<string, any>>>([]);
  const [coupons, setCoupons] = useState<Array<Record<string, any>>>([]);
  const [tickets, setTickets] = useState<Array<Record<string, any>>>([]);
  const [finance, setFinance] = useState<{
    payments: Array<Record<string, any>>;
    settlements: Array<Record<string, any>>;
    refunds: Array<Record<string, any>>;
  } | null>(null);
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
  const [notifHealth, setNotifHealth] = useState<{
    outbox: { pending: number; sent: number; failed: number; blockedNoProvider: number };
    providers: { fcmConfigured: boolean; apnsConfigured: boolean };
    activePushTokens: number;
  } | null>(null);

  const [walletAdjust, setWalletAdjust] = useState({ userId: '', amount: '', note: '' });
  const [ticketReplyMap, setTicketReplyMap] = useState<Record<number, string>>({});
  const [zoneForm, setZoneForm] = useState({ nameAr: '', nameEn: '', city: defaultCity, baseFee: '1000', perKmFee: '300', radiusKm: '18' });
  const [couponForm, setCouponForm] = useState({ code: '', discountType: 'PERCENT', discountValue: '15', minOrderAmount: '2000', maxDiscount: '5000' });
  const [settlementForm, setSettlementForm] = useState({ entityType: 'MERCHANT', entityId: '', grossAmount: '', commissionAmount: '0', netPayout: '' });
  const [refundForm, setRefundForm] = useState({ orderId: '', amount: '', reason: '' });
  const [settingsForm, setSettingsForm] = useState({
    defaultCity,
    currencyCode: currency,
    baseDeliveryFee: String(siteConfig?.deliveryDefaults.baseDeliveryFee ?? 1000),
    extraPerKmFee: String(siteConfig?.deliveryDefaults.extraPerKmFee ?? 300),
    defaultCommissionBps: String(siteConfig?.deliveryDefaults.defaultCommissionBps ?? 1500),
    officialEmail: siteConfig?.companyProfile?.officialEmail || '',
    officialPhone: siteConfig?.companyProfile?.officialPhone || '',
    hqAddressAr: siteConfig?.companyProfile?.hqAddressAr || '',
  });

  const loadAdmin = useCallback(async () => {
    try {
      const [dash, live, docs, cust, usrs, cpns, tks, fin, notifRes, prefRes, notifHealthRes] = await Promise.all([
        apiCall<Record<string, any>>('/api/admin/dashboard'),
        apiCall<NonNullable<typeof liveOps>>('/api/admin/live-ops').catch(() => null),
        apiCall<{ documents: typeof documents }>('/api/admin/documents').catch(() => ({ documents: [] })),
        apiCall<{ customers: typeof customers }>('/api/admin/customers').catch(() => ({ customers: [] })),
        apiCall<{ users: typeof usersList }>('/api/admin/users').catch(() => ({ users: [] })),
        apiCall<{ coupons: typeof coupons }>('/api/admin/coupons').catch(() => ({ coupons: [] })),
        apiCall<{ tickets: typeof tickets }>('/api/admin/tickets').catch(() => ({ tickets: [] })),
        apiCall<NonNullable<typeof finance>>('/api/admin/finance').catch(() => null),
        apiCall<{ notifications: typeof notifications }>('/api/notifications').catch(() => ({ notifications: [] })),
        apiCall<{ preferences?: Record<string, boolean> }>('/api/notifications/preferences').catch(() => ({ preferences: undefined })),
        apiCall<NonNullable<typeof notifHealth>>('/api/admin/notifications/health').catch(() => null),
      ]);
      setDashboard(dash);
      if (live) setLiveOps(live);
      setDocuments(docs.documents ?? []);
      setCustomers(cust.customers ?? []);
      setUsersList(usrs.users ?? []);
      setCoupons(cpns.coupons ?? []);
      setTickets(tks.tickets ?? []);
      if (fin) setFinance(fin);
      setNotifications(notifRes.notifications ?? []);
      if (prefRes?.preferences) setNotifPrefs((prev) => ({ ...prev, ...prefRes.preferences }));
      if (notifHealthRes) setNotifHealth(notifHealthRes);
    } catch (err) {
      onError((err as Error).message);
    }
  }, [apiCall, onError]);

  useEffect(() => {
    loadAdmin();
  }, [loadAdmin, wsTick]);

  const handleVerifyMerchant = async (merchantId: number, status: 'APPROVED' | 'REJECTED') => {
    try {
      await apiCall(`/api/admin/merchants/${merchantId}/verify`, 'POST', { status });
      setDashboard((prev) =>
        prev
          ? {
              ...prev,
              merchants: prev.merchants.map((item: Record<string, any>) =>
                item.id === merchantId ? { ...item, verificationStatus: status, isOpen: status === 'APPROVED' } : item,
              ),
            }
          : prev,
      );
      setCrModalMerchant(null);
      onStatus(
        status === 'APPROVED'
          ? t('تم اعتماد المتجر وتفعيله فوراً في الموقع والتطبيقات', 'Merchant approved and activated live')
          : t('تم رفض طلب المتجر', 'Merchant rejected'),
      );
      await loadAdmin();
    } catch (err) {
      onError((err as Error).message);
    }
  };

  const handleReviewDocument = async (docId: number, status: 'APPROVED' | 'NEEDS_INFO' | 'REJECTED') => {
    try {
      const note = docNoteMap[docId]?.trim() || '';
      const res = await apiCall<{
        document?: { id: number; entityType?: string; entityId?: number; status?: string };
        entityUpdated?: boolean;
      }>(`/api/admin/documents/${docId}/review`, 'POST', { status, note });
      setDocuments((prev) =>
        prev.map((d) => (d.id === docId ? { ...d, status, reviewNote: note } : d)),
      );
      const reviewedType = String(res?.document?.entityType || '').toUpperCase();
      const reviewedId = Number(res?.document?.entityId || 0);
      const autoApprovedMerchant = Boolean(res?.entityUpdated && reviewedType === 'MERCHANT' && reviewedId > 0);
      setDashboard((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          merchants: prev.merchants.map((item: Record<string, any>) => {
            const nextDocs = (item.documents ?? []).map((d: Record<string, any>) =>
              d.id === docId ? { ...d, status, reviewNote: note } : d,
            );
            if (autoApprovedMerchant && item.id === reviewedId) {
              return {
                ...item,
                verificationStatus: status === 'APPROVED' ? 'APPROVED' : status === 'REJECTED' ? 'REJECTED' : 'PENDING',
                isOpen: status === 'APPROVED' ? true : item.isOpen,
                documents: nextDocs,
              };
            }
            return { ...item, documents: nextDocs };
          }),
        };
      });
      setCrModalMerchant((prev) => {
        if (!prev) return null;
        if (autoApprovedMerchant && prev.id === reviewedId && status === 'APPROVED') return null;
        const nextDocs = (prev.documents ?? []).map((d: Record<string, any>) =>
          d.id === docId ? { ...d, status, reviewNote: note } : d,
        );
        return {
          ...prev,
          ...(autoApprovedMerchant && prev.id === reviewedId
            ? { verificationStatus: status === 'REJECTED' ? 'REJECTED' : 'PENDING' }
            : {}),
          documents: nextDocs,
        };
      });
      setDocNoteMap((prev) => {
        const next = { ...prev };
        delete next[docId];
        return next;
      });
      setPreviewDoc(null);
      const autoApprovedDriver = Boolean(res?.entityUpdated && reviewedType === 'DRIVER' && reviewedId > 0);
      onStatus(
        autoApprovedMerchant && status === 'APPROVED'
          ? t(`تم اعتماد المستند #${docId} وتفعيل المتجر فوراً`, `Document #${docId} approved & merchant activated live`)
          : autoApprovedDriver && status === 'APPROVED'
            ? t(`تم اعتماد المستند #${docId} واعتماد حساب المندوب تلقائياً`, `Document #${docId} approved & driver auto-activated`)
            : t(`تم تحديث حالة الوثيقة #${docId} إلى ${status}`, `Document #${docId} marked ${status}`),
      );
      await loadAdmin();
    } catch (err) {
      onError((err as Error).message);
    }
  };

  const handleVerifyDriver = async (
    driverId: number,
    status: 'APPROVED' | 'NEEDS_MORE_INFO' | 'SUSPENDED' | 'REJECTED',
  ) => {
    try {
      const reason = driverNoteMap[driverId]?.trim() || '';
      await apiCall(`/api/admin/drivers/${driverId}/verify`, 'POST', { status, reason });
      setDriverNoteMap((prev) => {
        const next = { ...prev };
        delete next[driverId];
        return next;
      });
      onStatus(
        status === 'APPROVED'
          ? t('تم اعتماد المندوب بنجاح وإرسال التحديث اللحظي إلى تطبيقه', 'Driver approved and real-time sync sent')
          : status === 'SUSPENDED'
            ? t('تم تعليق حساب المندوب وإيقاف اتصاله فوراً', 'Driver suspended and taken offline')
            : t(`تم تحديث حالة المندوب إلى ${status}`, `Driver status updated to ${status}`),
      );
      await loadAdmin();
    } catch (err) {
      onError((err as Error).message);
    }
  };

  const handleExportCsv = async () => {
    try {
      const res = await fetch(`${serverUrl}/api/admin/reports/export`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const saved = await exportDesktopCsv('wesal-operations-report.csv', text);
      if (saved.saved) onStatus(t('تم تصدير تقرير العمليات بنجاح', 'Operations CSV exported'));
    } catch (err) {
      onError((err as Error).message);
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

  const pendingDocs = documents.filter((d) => d.status === 'PENDING' || !d.status);
  const reviewedDocs = documents.filter((d) => d.status && d.status !== 'PENDING');
  const queueSummary = buildAdminPendingQueueSummary({
    merchants: dashboard?.merchants ?? [],
    drivers: dashboard?.drivers ?? [],
    documents,
  });

  const navItems: Array<{ id: AdminTab; ar: string; en: string; Icon: typeof LayoutDashboard }> = [
    { id: 'overview', ar: 'نظرة عامة', en: 'Overview', Icon: LayoutDashboard },
    { id: 'dispatch', ar: 'مركز التوجيه الذكي', en: 'Dispatch Control', Icon: Navigation },
    { id: 'live-ops', ar: 'العمليات الحية والخريطة', en: 'Live Ops & Map', Icon: Activity },
    { id: 'orders', ar: 'الطلبات والتوجيه', en: 'Orders & Dispatch', Icon: ClipboardList },
    { id: 'approvals', ar: 'الاعتمادات ووثائق KYC', en: 'Approvals & KYC', Icon: CheckCircle2 },
    { id: 'drivers', ar: 'المندوبون والأسطول', en: 'Drivers & Fleet', Icon: Truck },
    { id: 'customers', ar: 'العملاء والمحافظ والحسابات', en: 'Users & Wallets', Icon: Users },
    { id: 'coupons', ar: 'كوبونات المنصة', en: 'Platform Coupons', Icon: TicketPercent },
    { id: 'tickets', ar: 'تذاكر الدعم', en: 'Support Tickets', Icon: MessageSquare },
    { id: 'finance', ar: 'المالية والتسويات', en: 'Finance & Payouts', Icon: DollarSign },
    { id: 'zones', ar: 'مناطق التغطية', en: 'Delivery Zones', Icon: MapPin },
    { id: 'settings', ar: 'إعدادات المنصة والعملة', en: 'Platform Settings', Icon: Settings },
    { id: 'audit', ar: 'سجل التدقيق', en: 'Audit Logs', Icon: FileText },
  ];

  const unreadNotifCount = notifications.filter((n) => !n.isRead).length;

  const sidebarBody = (
    <>
      <div style={{ fontSize: 11, fontWeight: 700, color: theme.accent, padding: '4px 8px', textTransform: 'uppercase' }}>
        {t('إدارة العمليات — وِصَال', 'WESAL Operations Admin')}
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
          fontWeight: 700,
          cursor: 'pointer',
          marginBottom: 4,
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Bell size={14} color={theme.accent} />
          {t('إشعارات العمليات', 'Operations Alerts')}
        </span>
        {unreadNotifCount > 0 && (
          <span style={{ padding: '1px 7px', borderRadius: 99, background: theme.accentHover, color: theme.accentText, fontSize: 11, fontWeight: 800 }}>
            {unreadNotifCount}
          </span>
        )}
      </button>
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
              justifyContent: 'space-between',
              gap: 8,
              textAlign: 'start',
              padding: '9px 12px',
              borderRadius: 8,
              border: 'none',
              cursor: 'pointer',
              fontSize: 13,
              background: active ? theme.accentHover : 'transparent',
              color: active ? theme.accentText : theme.text,
              fontWeight: active ? 700 : 500,
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <IconComp size={15} />
              <span>{isAr ? it.ar : it.en}</span>
            </span>
            {it.id === 'approvals' && queueSummary.totalPendingActions > 0 && (
              <span style={{ padding: '1px 6px', borderRadius: 99, background: active ? theme.bg : theme.accentHover, color: active ? theme.text : theme.accentText, fontSize: 11, fontWeight: 800 }}>
                {queueSummary.totalPendingActions}
              </span>
            )}
            {it.id === 'drivers' && queueSummary.pendingDrivers > 0 && (
              <span style={{ padding: '1px 6px', borderRadius: 99, background: active ? theme.bg : '#B45309', color: active ? theme.text : '#FFFFFF', fontSize: 11, fontWeight: 800 }}>
                {queueSummary.pendingDrivers}
              </span>
            )}
          </button>
        );
      })}
    </>
  );

  return (
    <>
      <DesktopDrawerLayout
      isAr={isAr}
      theme={theme}
      sidebarContent={sidebarBody}
      topSubtitle={`${defaultCity} · ${currency}`}
      topRightActions={
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" onClick={handleExportCsv} style={{ padding: '7px 12px', background: theme.surfaceAlt, color: theme.accent, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
            {t('تصدير CSV', 'Export CSV')}
          </button>
          <button type="button" onClick={() => ((window.wesalDesktop || window.mawasilDesktop)?.print ? (window.wesalDesktop || window.mawasilDesktop)!.print() : window.print())} style={{ padding: '7px 12px', background: theme.surfaceAlt, color: theme.text, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
            {t('طباعة', 'Print')}
          </button>
          <button type="button" onClick={() => loadAdmin()} style={{ padding: '7px 12px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
            {t('تحديث', 'Refresh')}
          </button>
        </div>
      }
    >
      {showNotifications && (
        <div style={{ ...cardStyle, marginBottom: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
            <strong>{t('إشعارات الإدارة والنظام', 'Admin & Security Notifications')} ({unreadNotifCount})</strong>
            <div style={{ display: 'flex', gap: 6 }}>
              {unreadNotifCount > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await apiCall('/api/notifications/read-all', 'POST', {}).catch(() => {});
                    await loadAdmin();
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
                { key: 'delaysEnabled', ar: 'تنبيهات التأخير وSLA', en: 'Delay & SLA alerts' },
                { key: 'supportEnabled', ar: 'تذاكر الدعم الفني', en: 'Support tickets' },
                { key: 'walletEnabled', ar: 'التسويات والمالية', en: 'Finance & payouts' },
                { key: 'pushEnabled', ar: 'دفع الإشعارات', en: 'Push alerts' },
                { key: 'soundEnabled', ar: 'التنبيه الصوتي', en: 'Alert sound' },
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
          ) : notifications.length === 0 ? (
            <div style={{ fontSize: 12, color: theme.textMuted }}>{t('لا توجد إشعارات جديدة.', 'No notifications yet.')}</div>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {notifications.slice(0, 12).map((n) => (
                <div
                  key={n.id}
                  onClick={async () => {
                    if (!n.isRead) {
                      await apiCall(`/api/notifications/${n.id}/read`, 'POST', {}).catch(() => {});
                      await loadAdmin();
                    }
                    const route = String(n.targetRoute || '').toLowerCase();
                    if (route.includes('dispatch')) setTab('dispatch');
                    else if (route.includes('driver')) {
                      setDriverFilter('PENDING');
                      setTab('drivers');
                    } else if (route.includes('merchant')) {
                      setMerchantFilter('PENDING');
                      setTab('approvals');
                    } else if (route.includes('document') || route.includes('kyc')) setTab('approvals');
                    else if (route.includes('ticket') || route.includes('support')) setTab('tickets');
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
        </div>
      )}

      {tab === 'dispatch' && (
        <DesktopDispatchCenter
          lang={lang}
          theme={theme}
          currency={currency}
          apiCall={apiCall}
          wsTick={wsTick}
          onStatus={onStatus}
          onError={onError}
        />
      )}

        {dashboard && tab === 'overview' && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 14 }}>
              <div style={cardStyle}><div style={{ fontSize: 12, color: theme.textMuted }}>{t('إجمالي الطلبات', 'Total Orders')}</div><div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{dashboard.kpis.totalOrders}</div></div>
              <div style={cardStyle}><div style={{ fontSize: 12, color: theme.textMuted }}>{t('طلبات نشطة الآن', 'Active Orders')}</div><div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{dashboard.kpis.activeOrders}</div></div>
              <div style={cardStyle}><div style={{ fontSize: 12, color: theme.textMuted }}>{t('الإيرادات المحققة', 'Delivered Revenue')}</div><div style={{ fontSize: 24, fontWeight: 700, marginTop: 6, color: theme.accent }}>{formatMoneyDesktop(dashboard.kpis.totalRevenue, lang, currency)}</div></div>
              <div style={cardStyle}><div style={{ fontSize: 12, color: theme.textMuted }}>{t('المندوبون المتصلون', 'Online Drivers')}</div><div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{dashboard.kpis.onlineDrivers} / {dashboard.kpis.totalDrivers}</div></div>
            </div>
            {queueSummary.totalPendingActions > 0 && (
              <div style={{ ...cardStyle, border: '1px solid #D97706', background: 'rgba(245, 158, 11, 0.12)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ fontSize: 12 }}>
                  <strong>{t('طلبات اعتماد جديدة بانتظار المراجعة', 'Pending Onboarding Approvals')}</strong>
                  <div style={{ color: theme.textMuted, marginTop: 3 }}>
                    {t(
                      `مندوبون معلقون: ${queueSummary.pendingDrivers} · تجار معلقون: ${queueSummary.pendingMerchants} · وثائق KYC: ${queueSummary.pendingDocs}`,
                      `Pending Drivers: ${queueSummary.pendingDrivers} · Pending Merchants: ${queueSummary.pendingMerchants} · Pending Docs: ${queueSummary.pendingDocs}`,
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {queueSummary.pendingDrivers > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setDriverFilter('PENDING');
                        setTab('drivers');
                      }}
                      style={{ padding: '7px 12px', background: theme.accentHover, color: theme.accentText, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12, fontWeight: 700 }}
                    >
                      {t(`مراجعة المندوبين (${queueSummary.pendingDrivers})`, `Review Drivers (${queueSummary.pendingDrivers})`)}
                    </button>
                  )}
                  {(queueSummary.pendingMerchants > 0 || queueSummary.pendingDocs > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setMerchantFilter('PENDING');
                        setTab('approvals');
                      }}
                      style={{ padding: '7px 12px', background: theme.surfaceAlt, color: theme.text, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 12, fontWeight: 700 }}
                    >
                      {t(`الاعتمادات والوثائق (${queueSummary.pendingMerchants + queueSummary.pendingDocs})`, `Approvals (${queueSummary.pendingMerchants + queueSummary.pendingDocs})`)}
                    </button>
                  )}
                </div>
              </div>
            )}
            {notifHealth && (
              <div style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, fontSize: 12 }}>
                <strong>{t('صحة محرك الإشعارات والـ Outbox', 'Notification Engine & Outbox Health')}</strong>
                <span>
                  Sent: {notifHealth.outbox.sent} · Pending: {notifHealth.outbox.pending} · Blocked (No Key): {notifHealth.outbox.blockedNoProvider} · Failed: {notifHealth.outbox.failed} · Push Tokens: {notifHealth.activePushTokens}
                </span>
              </div>
            )}
            <div style={cardStyle}>
              <h3 style={{ marginTop: 0 }}>
                {t('المتصلون الآن بالمنظومة', 'Live Connected Users')} ({dashboard.livePresence?.uniqueUsers ?? 0})
              </h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, fontSize: 12 }}>
                <div>
                  <strong>{t('العملاء المتصلون', 'Connected Customers')} ({dashboard.livePresence?.connectedCustomers?.length ?? 0})</strong>
                  {(dashboard.livePresence?.connectedCustomers ?? []).length === 0 ? (
                    <div style={{ color: theme.textMuted, marginTop: 6 }}>{t('لا يوجد عملاء متصلون الآن.', 'No customers online right now.')}</div>
                  ) : (
                    <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
                      {(dashboard.livePresence?.connectedCustomers ?? []).map((cu: Record<string, any>) => (
                        <div key={`dk-c-${cu.userId}`} style={{ padding: 8, borderRadius: 8, background: theme.bg, border: `1px solid ${theme.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <span>{cu.fullName || cu.email} · {cu.portal}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiCall(`/api/admin/users/${cu.userId}`, 'PATCH', { isActive: false });
                                onStatus(t('تم إيقاف العميل وفصل جلسته فوراً', 'Customer suspended and disconnected'));
                                await loadAdmin();
                              } catch (err) {
                                onError((err as Error).message);
                              }
                            }}
                            style={{ padding: '4px 8px', background: '#991B1B', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11 }}
                          >
                            {t('إيقاف مؤقت', 'Suspend')}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <strong>{t('المندوبون المتصلون', 'Connected Drivers')} ({dashboard.livePresence?.connectedDrivers?.length ?? 0})</strong>
                  {(dashboard.livePresence?.connectedDrivers ?? []).length === 0 ? (
                    <div style={{ color: theme.textMuted, marginTop: 6 }}>{t('لا يوجد مندوبون متصلون الآن.', 'No drivers online right now.')}</div>
                  ) : (
                    <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
                      {(dashboard.livePresence?.connectedDrivers ?? []).map((dr: Record<string, any>) => (
                        <div key={`dk-d-${dr.userId}`} style={{ padding: 8, borderRadius: 8, background: theme.bg, border: `1px solid ${theme.border}` }}>
                          {dr.fullName || dr.email} · {dr.portal}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'live-ops' && (
          <div style={{ display: 'grid', gap: 16 }}>
            <div style={cardStyle}>
              <h3 style={{ marginTop: 0 }}>
                {t('المتصلون الآن بالمنظومة', 'Live Connected Users')} ({liveOps?.livePresence?.uniqueUsers ?? 0})
              </h3>
              <div style={{ fontSize: 12, color: theme.textMuted }}>
                {t(
                  `عملاء متصلون: ${liveOps?.livePresence?.customers ?? 0} · مندوبون متصلون: ${liveOps?.livePresence?.drivers ?? 0}`,
                  `Customers Online: ${liveOps?.livePresence?.customers ?? 0} · Drivers Online: ${liveOps?.livePresence?.drivers ?? 0}`,
                )}
              </div>
            </div>
            <div style={cardStyle}>
              <h3 style={{ marginTop: 0 }}>{t('الطلبات النشطة حالياً', 'Active Orders Monitor')} ({liveOps?.activeOrders.length ?? 0})</h3>
              {liveOps?.activeOrders.length ? (
                <div style={{ display: 'grid', gap: 8 }}>
                  {liveOps.activeOrders.map((o) => (
                    <div key={o.id} style={{ padding: 10, borderRadius: 8, background: theme.bg, border: `1px solid ${theme.border}`, fontSize: 12 }}>
                      <strong>{o.orderNumber}</strong> · {o.status} · {o.deliveryAddressText}
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ fontSize: 12, color: theme.textMuted }}>{t('لا توجد طلبات نشطة حالياً.', 'No active orders right now.')}</p>
              )}
            </div>

            <div style={cardStyle}>
              <h3 style={{ marginTop: 0 }}>{t('إحداثيات المندوبين الحقيقية (GPS)', 'Live Driver Telemetry (Real GPS)')} ({liveOps?.onlineDrivers.length ?? 0})</h3>
              {liveOps?.onlineDrivers.length ? (
                <div style={{ display: 'grid', gap: 8 }}>
                  {liveOps.onlineDrivers.map((d) => (
                    <div key={d.id} style={{ padding: 10, borderRadius: 8, background: theme.bg, border: `1px solid ${theme.border}`, fontSize: 12 }}>
                      <strong>{d.fullName}</strong> ({d.plateNumber}) —{' '}
                      {d.currentLat !== null && d.currentLng !== null
                        ? `Lat: ${d.currentLat.toFixed(5)}, Lng: ${d.currentLng.toFixed(5)}`
                        : t('بانتظار إرسال GPS الفعلي', 'Waiting for real GPS ping')}
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ fontSize: 12, color: theme.textMuted }}>{t('لا يوجد مندوبون متصلون الآن.', 'No drivers online right now.')}</p>
              )}
            </div>
          </div>
        )}

        {dashboard && tab === 'orders' && (
          <div style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {['ALL', 'PENDING', 'PREPARING', 'READY_FOR_PICKUP', 'COURIER_ASSIGNED', 'ON_THE_WAY', 'DELIVERED', 'CANCELLED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setOrderStatusFilter(st)}
                  style={{
                    padding: '6px 10px',
                    borderRadius: 6,
                    border: `1px solid ${theme.border}`,
                    background: orderStatusFilter === st ? theme.accentHover : theme.surface,
                    color: orderStatusFilter === st ? theme.accentText : theme.text,
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {st}
                </button>
              ))}
            </div>
            {dashboard.orders.filter((o: Record<string, any>) => orderStatusFilter === 'ALL' || o.status === orderStatusFilter).length === 0 ? (
              <div style={cardStyle}>{t('لا توجد طلبات مسجلة في هذا التصنيف.', 'No orders recorded in this filter.')}</div>
            ) : (
              dashboard.orders
                .filter((o: Record<string, any>) => orderStatusFilter === 'ALL' || o.status === orderStatusFilter)
                .map((ord: Record<string, any>) => (
                <div key={ord.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <div>
                    <div style={{ fontWeight: 700 }}>{ord.orderNumber} · {ord.status}</div>
                    <div style={{ fontSize: 12, color: theme.textMuted }}>{ord.deliveryAddressText} · {formatMoneyDesktop(ord.totalAmount, lang, ord.currencyCode || currency)}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiCall(`/api/admin/orders/${ord.id}/reassign`, 'POST', {});
                          onStatus(t(`تم تشغيل إعادة التوجيه للطلب ${ord.orderNumber}`, `Re-dispatched ${ord.orderNumber}`));
                          await loadAdmin();
                        } catch (err) {
                          onError((err as Error).message);
                        }
                      }}
                      style={{ padding: '7px 12px', background: theme.accentHover, color: theme.accentText, border: 'none', borderRadius: 8, fontWeight: 700, cursor: 'pointer', fontSize: 12 }}
                    >
                      {t('توجيه', 'Dispatch')}
                    </button>
                    {!['DELIVERED', 'CANCELLED'].includes(ord.status) && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiCall(`/api/admin/orders/${ord.id}/override-status`, 'POST', {
                              status: 'CANCELLED',
                              reason: 'Cancelled via WESAL Desktop Operations Console',
                            });
                            onStatus(t(`تم إلغاء الطلب ${ord.orderNumber}`, `Cancelled ${ord.orderNumber}`));
                            await loadAdmin();
                          } catch (err) {
                            onError((err as Error).message);
                          }
                        }}
                        style={{ padding: '7px 12px', background: '#991B1B', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 12 }}
                      >
                        {t('إلغاء إداري', 'Override Cancel')}
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {dashboard && tab === 'approvals' && (() => {
          const allM = (dashboard.merchants || []) as Array<Record<string, any>>;
          const pendingM = allM.filter((m) => m.verificationStatus !== 'APPROVED' && m.verificationStatus !== 'REJECTED');
          const approvedM = allM.filter((m) => m.verificationStatus === 'APPROVED');
          const visibleM = merchantFilter === 'ALL' ? allM : merchantFilter === 'APPROVED' ? approvedM : pendingM;
          return (
          <div style={{ display: 'grid', gap: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h3 style={{ margin: 0 }}>{t('اعتماد المتاجر والمطاعم', 'Merchant & Restaurant Approvals')}</h3>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  disabled={remediatingCatalog}
                  onClick={async () => {
                    setRemediatingCatalog(true);
                    try {
                      const res = await apiCall<{ storesChecked: number; remediatedCount: number }>(
                        '/api/admin/catalog/remediate',
                        'POST',
                        {},
                      );
                      onStatus(
                        t(
                          `تم فحص ${res.storesChecked} متجر وإصلاح ${res.remediatedCount} حالة تلقائياً`,
                          `Checked ${res.storesChecked} stores, remediated ${res.remediatedCount}`,
                        ),
                      );
                      await loadAdmin();
                    } catch (err) {
                      onError((err as Error).message);
                    } finally {
                      setRemediatingCatalog(false);
                    }
                  }}
                  style={{
                    padding: '6px 10px',
                    borderRadius: 6,
                    border: `1px solid ${theme.accent}`,
                    background: theme.surfaceAlt,
                    color: theme.accent,
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {remediatingCatalog ? t('جاري الفحص...', 'Checking...') : t('فحص وإصلاح الكتالوج', 'Verify & Fix Catalogs')}
                </button>
                {[
                  { id: 'PENDING' as const, ar: `معلقة (${pendingM.length})`, en: `Pending (${pendingM.length})` },
                  { id: 'APPROVED' as const, ar: `معتمدة (${approvedM.length})`, en: `Approved (${approvedM.length})` },
                  { id: 'ALL' as const, ar: `الكل (${allM.length})`, en: `All (${allM.length})` },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setMerchantFilter(f.id)}
                    style={{
                      padding: '6px 10px',
                      borderRadius: 6,
                      border: `1px solid ${theme.border}`,
                      background: merchantFilter === f.id ? theme.accentHover : theme.surface,
                      color: merchantFilter === f.id ? theme.accentText : theme.text,
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {isAr ? f.ar : f.en}
                  </button>
                ))}
              </div>
            </div>

            {visibleM.length === 0 ? (
              <div style={{ ...cardStyle, fontSize: 12, color: theme.textMuted }}>
                {t('لا توجد متاجر في هذا التصنيف حالياً.', 'No merchants in this filter.')}
              </div>
            ) : visibleM.map((m) => (
              <div key={m.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ display: 'grid', gap: 4 }}>
                  <strong>{isAr ? m.nameAr : m.nameEn} <span style={{ fontSize: 11, color: theme.textMuted }}>({m.verificationStatus})</span></strong>
                  <span style={{ fontSize: 11, color: theme.textMuted }}>
                    CR: {m.crNumber || '-'} · {m.ownerName || ''} {m.ownerPhone ? `· ${m.ownerPhone}` : ''} · {t('المستندات:', 'Docs:')} {m.documents?.length ?? 0} ·{' '}
                    <strong style={{ color: (m.productsCount ?? 0) === 0 ? '#F59E0B' : '#10B981' }}>
                      {(m.productsCount ?? 0) === 0
                        ? t('قائمة فارغة (0 وجبات)', 'Empty menu (0 items)')
                        : t(`${m.productsCount} وجبات/منتجات`, `${m.productsCount} items`)}
                    </strong>
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button type="button" onClick={() => setCrModalMerchant(m)} style={{ padding: '6px 10px', background: theme.surfaceAlt, color: theme.accent, border: `1px solid ${theme.accent}`, borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>{t('عرض السجل التجاري', 'View CR')}</button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const data = await apiCall<NonNullable<typeof ownershipAudit>>(`/api/admin/merchants/${m.id}/ownership-audit`);
                        setOwnershipAudit(data);
                        setRelinkEmail(data.owner?.email || '');
                        setRelinkReason('');
                      } catch (err) {
                        onError((err as Error).message);
                      }
                    }}
                    style={{ padding: '6px 10px', background: theme.surfaceAlt, color: '#38BDF8', border: '1px solid #0284C7', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}
                  >
                    {t('فحص الملكية', 'Audit Owner')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (m.documents?.length === 1) setPreviewDoc(m.documents[0]);
                      else setCrModalMerchant(m);
                    }}
                    style={{ padding: '6px 10px', background: theme.surfaceAlt, color: theme.text, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 600 }}
                  >
                    {t(`فتح المستندات (${m.documents?.length ?? 0})`, `Documents (${m.documents?.length ?? 0})`)}
                  </button>
                  {m.verificationStatus !== 'APPROVED' && (
                    <button type="button" onClick={() => void handleVerifyMerchant(m.id, 'APPROVED')} style={{ padding: '6px 12px', background: '#15803D', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>{t('اعتماد وتفعيل فوري', 'Approve & Activate')}</button>
                  )}
                  {m.verificationStatus !== 'REJECTED' && (
                    <button type="button" onClick={() => void handleVerifyMerchant(m.id, 'REJECTED')} style={{ padding: '6px 12px', background: '#991B1B', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>{t('رفض', 'Reject')}</button>
                  )}
                </div>
              </div>
            ))}

            <h3 style={{ margin: 0 }}>{t(`اعتماد المندوبين (${queueSummary.pendingDrivers} بانتظار الاعتماد)`, `Driver Approvals (${queueSummary.pendingDrivers} pending)`)}</h3>
            {sortDriversForReview(dashboard.drivers ?? []).map((d: Record<string, any>) => {
              const drvDocCount = (d.documents ?? documents.filter((doc) => doc.entityType === 'DRIVER' && Number(doc.entityId) === d.id)).length;
              return (
                <div key={d.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span>{d.fullName} — {d.plateNumber} ({d.verificationStatus})</span>
                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: 6,
                        fontSize: 11,
                        fontWeight: 700,
                        background: drvDocCount === 0 ? 'rgba(245,158,11,0.18)' : 'rgba(16,185,129,0.15)',
                        color: drvDocCount === 0 ? '#B45309' : '#047857',
                      }}
                    >
                      {drvDocCount === 0 ? t('تنبيه: 0 وثائق مرفوعة', 'Warning: 0 Docs') : t(`${drvDocCount} وثائق`, `${drvDocCount} docs`)}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <input
                      type="text"
                      value={driverNoteMap[d.id] || ''}
                      onChange={(e) => setDriverNoteMap((prev) => ({ ...prev, [d.id]: e.target.value }))}
                      placeholder={t('سبب / ملاحظة (اختياري)', 'Reason / note (optional)')}
                      style={{ padding: '5px 8px', fontSize: 11, borderRadius: 6, border: `1px solid ${theme.border}`, background: theme.surfaceAlt, color: theme.text, minWidth: 150 }}
                    />
                    <button type="button" onClick={() => void handleVerifyDriver(d.id, 'APPROVED')} style={{ padding: '6px 12px', background: '#15803D', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>{t('اعتماد', 'Approve')}</button>
                    <button type="button" onClick={() => void handleVerifyDriver(d.id, 'NEEDS_MORE_INFO')} style={{ padding: '6px 12px', background: '#B45309', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>{t('استكمال وثائق', 'Request Info')}</button>
                    <button type="button" onClick={() => void handleVerifyDriver(d.id, 'SUSPENDED')} style={{ padding: '6px 12px', background: '#4B5563', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>{t('تعليق', 'Suspend')}</button>
                    <button type="button" onClick={() => void handleVerifyDriver(d.id, 'REJECTED')} style={{ padding: '6px 12px', background: '#991B1B', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>{t('رفض', 'Reject')}</button>
                  </div>
                </div>
              );
            })}

            <h3 style={{ margin: 0 }}>{t(`طابور مراجعة وثائق التوثيق المعلقة (${pendingDocs.length})`, `Pending KYC Documents Queue (${pendingDocs.length})`)}</h3>
            {pendingDocs.length === 0 ? (
              <div style={{ ...cardStyle, color: theme.textMuted, fontSize: 12 }}>
                {t('لا توجد وثائق معلقة بانتظار المراجعة حالياً.', 'No pending KYC documents in queue.')}
              </div>
            ) : (
              pendingDocs.map((doc) => (
                <div key={doc.id} style={{ ...cardStyle, display: 'grid', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, flexWrap: 'wrap', gap: 8 }}>
                    <div>
                      <strong>{doc.entityNameAr || `${doc.entityType} #${doc.entityId}`}</strong> · {doc.docType} {doc.crNumber ? `· CR: ${doc.crNumber}` : ''} · {doc.ownerName}
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewDoc(doc)}
                      style={{ padding: '6px 12px', background: theme.accentHover, color: theme.accentText, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}
                    >
                      {t('فتح المستند', 'Open Document')}
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <input
                      value={docNoteMap[doc.id] ?? ''}
                      onChange={(e) => setDocNoteMap({ ...docNoteMap, [doc.id]: e.target.value })}
                      placeholder={t('ملاحظة المراجع (اختياري / سبب الرفض أو الاستكمال)', 'Reviewer note (optional)')}
                      style={{ ...inputStyle, flex: 1, minWidth: 200 }}
                    />
                    <button type="button" onClick={() => handleReviewDocument(doc.id, 'APPROVED')} style={{ padding: '6px 12px', background: '#15803D', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>{t('اعتماد وتفعيل', 'Approve & Activate')}</button>
                    <button type="button" onClick={() => handleReviewDocument(doc.id, 'NEEDS_INFO')} style={{ padding: '6px 12px', background: '#B45309', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>{t('استكمال', 'Needs Info')}</button>
                    <button type="button" onClick={() => handleReviewDocument(doc.id, 'REJECTED')} style={{ padding: '6px 12px', background: '#991B1B', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>{t('رفض', 'Reject')}</button>
                  </div>
                </div>
              ))
            )}

            {reviewedDocs.length > 0 && (
              <>
                <h4 style={{ margin: '8px 0 0', color: theme.textMuted }}>{t(`الوثائق المراجعة (${reviewedDocs.length})`, `Reviewed KYC Documents (${reviewedDocs.length})`)}</h4>
                {reviewedDocs.slice(0, 12).map((doc) => (
                  <div key={doc.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: theme.textMuted, gap: 8, flexWrap: 'wrap' }}>
                    <span>{doc.entityNameAr || `${doc.entityType} #${doc.entityId}`} · {doc.docType} · {doc.ownerName} {doc.reviewNote ? `— ${doc.reviewNote}` : ''}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <button type="button" onClick={() => setPreviewDoc(doc)} style={{ padding: '4px 10px', background: theme.surfaceAlt, color: theme.text, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 11 }}>{t('فتح', 'Open')}</button>
                      <strong style={{ color: doc.status === 'APPROVED' ? '#10B981' : doc.status === 'NEEDS_INFO' ? '#F59E0B' : '#EF4444' }}>{doc.status}</strong>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
          );
        })()}

        {tab === 'drivers' && dashboard && (() => {
          const allDrivers: Array<Record<string, any>> = sortDriversForReview(dashboard.drivers ?? []);
          const countDrv = (st: string) =>
            allDrivers.filter((d) => String(d.verificationStatus || 'PENDING').toUpperCase() === st).length;
          const filteredDrivers = driverFilter === 'ALL'
            ? allDrivers
            : allDrivers.filter((d) => String(d.verificationStatus || 'PENDING').toUpperCase() === driverFilter);
          return (
            <div style={{ display: 'grid', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <h2 style={{ margin: 0 }}>{t(`المندوبون والأسطول (${allDrivers.length})`, `Drivers & Fleet (${allDrivers.length})`)}</h2>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {(
                    [
                      { id: 'ALL', ar: `الكل (${allDrivers.length})`, en: `All (${allDrivers.length})` },
                      { id: 'PENDING', ar: `بانتظار الاعتماد (${countDrv('PENDING')})`, en: `Pending (${countDrv('PENDING')})` },
                      { id: 'APPROVED', ar: `معتمدون (${countDrv('APPROVED')})`, en: `Approved (${countDrv('APPROVED')})` },
                      { id: 'NEEDS_MORE_INFO', ar: `استكمال (${countDrv('NEEDS_MORE_INFO')})`, en: `Needs Info (${countDrv('NEEDS_MORE_INFO')})` },
                      { id: 'SUSPENDED', ar: `معلّق (${countDrv('SUSPENDED')})`, en: `Suspended (${countDrv('SUSPENDED')})` },
                      { id: 'REJECTED', ar: `مرفوض (${countDrv('REJECTED')})`, en: `Rejected (${countDrv('REJECTED')})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setDriverFilter(f.id)}
                      style={{
                        padding: '5px 10px',
                        borderRadius: 6,
                        cursor: 'pointer',
                        fontSize: 12,
                        fontWeight: 700,
                        border: `1px solid ${driverFilter === f.id ? theme.accent : theme.border}`,
                        background: driverFilter === f.id ? theme.accentHover : theme.surfaceAlt,
                        color: driverFilter === f.id ? theme.accentText : theme.text,
                      }}
                    >
                      {isAr ? f.ar : f.en}
                    </button>
                  ))}
                </div>
              </div>
              {filteredDrivers.length === 0 ? (
                <div style={{ ...cardStyle, color: theme.textMuted, fontSize: 13 }}>
                  {t('لا يوجد مندوبون في هذا التصنيف حالياً.', 'No drivers registered in this category yet.')}
                </div>
              ) : (
                filteredDrivers.map((d) => {
                  const drvDocs: Array<Record<string, any>> = d.documents ?? documents.filter((doc) => doc.entityType === 'DRIVER' && Number(doc.entityId) === d.id);
                  return (
                    <div key={d.id} style={{ ...cardStyle, display: 'grid', gap: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <strong>{d.fullName}</strong>
                            <span style={{ padding: '2px 8px', borderRadius: 6, background: theme.accentSoft, color: theme.accent, fontSize: 11, fontWeight: 700 }}>
                              {d.verificationStatus}
                            </span>
                            <span style={{ fontSize: 11, color: d.wsConnected ? '#10B981' : theme.textMuted }}>
                              {d.wsConnected ? t('متصل لحظياً WS', 'Live WS') : d.isOnline ? t('نشط', 'Online') : t('غير متصل', 'Offline')}
                            </span>
                            <span
                              style={{
                                padding: '2px 8px',
                                borderRadius: 6,
                                fontSize: 11,
                                fontWeight: 700,
                                background: drvDocs.length === 0 ? 'rgba(245,158,11,0.18)' : 'rgba(16,185,129,0.15)',
                                color: drvDocs.length === 0 ? '#B45309' : '#047857',
                              }}
                            >
                              {drvDocs.length === 0 ? t('تنبيه: 0 وثائق', 'Warning: 0 Docs') : t(`${drvDocs.length} وثائق`, `${drvDocs.length} docs`)}
                            </span>
                          </div>
                          <div style={{ fontSize: 12, color: theme.textMuted, marginTop: 4 }}>
                            {d.email} {d.phone ? `· ${d.phone}` : ''} · {d.vehicleType} {d.plateNumber ? `(${d.plateNumber})` : ''} {d.nationalId ? `· ID: ${d.nationalId}` : ''}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <input
                            type="text"
                            value={driverNoteMap[d.id] || ''}
                            onChange={(e) => setDriverNoteMap((prev) => ({ ...prev, [d.id]: e.target.value }))}
                            placeholder={t('سبب / ملاحظة (اختياري)', 'Reason / note')}
                            style={{ padding: '5px 8px', fontSize: 11, borderRadius: 6, border: `1px solid ${theme.border}`, background: theme.surfaceAlt, color: theme.text, minWidth: 140 }}
                          />
                          <button type="button" onClick={() => void handleVerifyDriver(d.id, 'APPROVED')} style={{ padding: '6px 12px', background: '#15803D', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>{t('اعتماد', 'Approve')}</button>
                          <button type="button" onClick={() => void handleVerifyDriver(d.id, 'NEEDS_MORE_INFO')} style={{ padding: '6px 12px', background: '#B45309', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>{t('استكمال وثائق', 'Request Info')}</button>
                          <button type="button" onClick={() => void handleVerifyDriver(d.id, 'SUSPENDED')} style={{ padding: '6px 12px', background: '#4B5563', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>{t('تعليق', 'Suspend')}</button>
                          <button type="button" onClick={() => void handleVerifyDriver(d.id, 'REJECTED')} style={{ padding: '6px 12px', background: '#991B1B', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>{t('رفض', 'Reject')}</button>
                        </div>
                      </div>
                      {drvDocs.length > 0 && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 11 }}>
                          {drvDocs.map((doc) => (
                            <button key={doc.id} type="button" onClick={() => setPreviewDoc(doc)} style={{ padding: '4px 8px', background: theme.surfaceAlt, color: theme.text, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer' }}>
                              {doc.docType} ({doc.status})
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          );
        })()}

        {tab === 'customers' && (
          <div style={{ display: 'grid', gap: 16 }}>
            <div style={cardStyle}>
              <h3 style={{ marginTop: 0 }}>{t('تعديل رصيد محفظة مستخدم', 'Adjust User Wallet Balance')}</h3>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await apiCall('/api/admin/wallets/credit', 'POST', {
                      userId: Number(walletAdjust.userId),
                      amount: Number(walletAdjust.amount),
                      note: walletAdjust.note,
                    });
                    setWalletAdjust({ userId: '', amount: '', note: '' });
                    onStatus(t('تم تحديث رصيد المحفظة', 'Wallet updated'));
                  } catch (err) {
                    onError((err as Error).message);
                  }
                }}
                style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
              >
                <input required type="number" placeholder="User ID" value={walletAdjust.userId} onChange={(e) => setWalletAdjust({ ...walletAdjust, userId: e.target.value })} style={{ ...inputStyle, width: 120 }} />
                <input required type="number" placeholder={t(`المبلغ (${currency})`, `Amount (${currency})`)} value={walletAdjust.amount} onChange={(e) => setWalletAdjust({ ...walletAdjust, amount: e.target.value })} style={{ ...inputStyle, width: 150 }} />
                <input required placeholder={t('السبب / الملاحظة', 'Note')} value={walletAdjust.note} onChange={(e) => setWalletAdjust({ ...walletAdjust, note: e.target.value })} style={{ ...inputStyle, flex: 1 }} />
                <button type="submit" style={{ padding: '8px 14px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer' }}>{t('تطبيق', 'Apply')}</button>
              </form>
            </div>

            <h3 style={{ margin: 0 }}>{t('العملاء المسجلون', 'Customers')} ({customers.length})</h3>
            {customers.map((c) => {
              const isActive = c.isActive !== false;
              return (
                <div key={c.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, gap: 10, flexWrap: 'wrap' }}>
                  <div>
                    <strong>#{c.userId} {c.fullName}</strong> · {c.email} · {c.phone}{' '}
                    <span style={{ color: c.wsConnected ? '#10B981' : theme.textMuted, fontWeight: 700 }}>
                      {c.wsConnected ? t('· متصل الآن', '· Online') : t('· غير متصل', '· Offline')}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span>{t('الطلبات:', 'Orders:')} {c.ordersCount} · {formatMoneyDesktop(c.totalSpent, lang, currency)} · Pts {c.loyaltyPoints}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiCall(`/api/admin/users/${c.userId}`, 'PATCH', { isActive: !isActive });
                          onStatus(isActive ? t('تم إيقاف العميل وفصل جلسته فوراً', 'Customer suspended and disconnected') : t('تم تفعيل العميل', 'Customer activated'));
                          await loadAdmin();
                        } catch (err) {
                          onError((err as Error).message);
                        }
                      }}
                      style={{ padding: '5px 10px', background: isActive ? '#7F1D1D' : '#15803D', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11 }}
                    >
                      {isActive ? t('إيقاف مؤقت', 'Suspend') : t('تفعيل', 'Activate')}
                    </button>
                  </div>
                </div>
              );
            })}

            <h3 style={{ margin: 0 }}>{t('حسابات المستخدمين والأدوار', 'Platform User Accounts')} ({usersList.length})</h3>
            {resetPwResult && (
              <div style={{ ...cardStyle, borderColor: '#D4AF37', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, fontSize: 12 }}>
                <div>
                  <strong>{t('كلمة المرور المؤقتة للحساب', 'Temporary Password for')} {resetPwResult.email}:</strong>{' '}
                  <code style={{ padding: '2px 8px', borderRadius: 4, background: theme.bg, color: theme.accent, fontWeight: 800 }}>
                    {resetPwResult.tempPassword}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => setResetPwResult(null)}
                  style={{ padding: '4px 8px', borderRadius: 4, border: `1px solid ${theme.border}`, background: 'transparent', color: theme.textMuted, cursor: 'pointer', fontSize: 11 }}
                >
                  {t('إغلاق', 'Dismiss')}
                </button>
              </div>
            )}
            {usersList.map((u) => (
              <div key={u.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, gap: 8 }}>
                <span><strong>#{u.id} {u.fullName}</strong> ({u.email}) · {u.roleCode} · {u.isActive ? t('نشط', 'Active') : t('معطل', 'Suspended')}</span>
                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    disabled={resetPwBusyId === u.id}
                    onClick={async () => {
                      setResetPwBusyId(u.id);
                      try {
                        const res = await apiCall<{ temporaryPassword?: string }>(`/api/admin/users/${u.id}/reset-password`, 'POST', {});
                        if (res.temporaryPassword) {
                          setResetPwResult({ userId: u.id, email: u.email, tempPassword: res.temporaryPassword });
                        }
                        onStatus(t(`تم تعيين كلمة مرور مؤقتة للحساب #${u.id}`, `Temporary password issued for #${u.id}`));
                      } catch (err) {
                        onError((err as Error).message);
                      } finally {
                        setResetPwBusyId(null);
                      }
                    }}
                    style={{ padding: '5px 10px', background: theme.surfaceAlt, color: theme.accent, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}
                  >
                    {resetPwBusyId === u.id ? '...' : t('تعيين كلمة مرور', 'Reset Password')}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiCall(`/api/admin/users/${u.id}`, 'PATCH', { isActive: !u.isActive });
                        await loadAdmin();
                      } catch (err) {
                        onError((err as Error).message);
                      }
                    }}
                    style={{ padding: '5px 10px', background: u.isActive ? '#7F1D1D' : '#15803D', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11 }}
                  >
                    {u.isActive ? t('تعطيل', 'Suspend') : t('تفعيل', 'Activate')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'coupons' && (
          <div style={{ display: 'grid', gap: 14 }}>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiCall('/api/admin/coupons', 'POST', {
                    code: couponForm.code,
                    discountType: couponForm.discountType,
                    discountValue: Number(couponForm.discountValue),
                    minOrderAmount: Number(couponForm.minOrderAmount),
                    maxDiscount: Number(couponForm.maxDiscount),
                  });
                  setCouponForm({ code: '', discountType: 'PERCENT', discountValue: '15', minOrderAmount: '2000', maxDiscount: '5000' });
                  await loadAdmin();
                  onStatus(t('تم إنشاء كوبون المنصة', 'Platform coupon created'));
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
                {t('إضافة كوبون عام', 'Create Platform Coupon')}
              </button>
            </form>
            {coupons.map((cp) => (
              <div key={cp.id} style={cardStyle}>
                <strong>{cp.code}</strong> · {cp.discountType} ({cp.discountValue}) · Max {formatMoneyDesktop(cp.maxDiscount, lang, currency)} · Used {cp.usedCount}
              </div>
            ))}
          </div>
        )}

        {tab === 'tickets' && (
          <div style={{ display: 'grid', gap: 12 }}>
            {tickets.map((tk) => (
              <div key={tk.id} style={cardStyle}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 700 }}>
                  <span>#{tk.id} {tk.subject}</span>
                  <span>{tk.status}</span>
                </div>
                <div style={{ fontSize: 11, color: theme.textMuted, marginTop: 4 }}>{tk.contactName} ({tk.contactEmail})</div>
                <p style={{ fontSize: 12, marginTop: 8 }}>{tk.message}</p>
                {tk.adminReply && <div style={{ fontSize: 12, color: theme.accent, marginBottom: 8 }}>{t('الرد:', 'Reply:')} {tk.adminReply}</div>}
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <input value={ticketReplyMap[tk.id] ?? ''} onChange={(e) => setTicketReplyMap({ ...ticketReplyMap, [tk.id]: e.target.value })} placeholder={t('اكتب رد الإدارة...', 'Write reply...')} style={{ ...inputStyle, flex: 1 }} />
                  <button
                    type="button"
                    onClick={async () => {
                      const reply = ticketReplyMap[tk.id]?.trim();
                      if (!reply) return;
                      try {
                        await apiCall(`/api/admin/tickets/${tk.id}/reply`, 'POST', { reply, status: 'RESOLVED' });
                        setTicketReplyMap({ ...ticketReplyMap, [tk.id]: '' });
                        await loadAdmin();
                      } catch (err) {
                        onError((err as Error).message);
                      }
                    }}
                    style={{ padding: '8px 14px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
                  >
                    {t('إرسال الرد', 'Send Reply')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'finance' && (
          <div style={{ display: 'grid', gap: 16 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
              <div style={cardStyle}><div style={{ fontSize: 12, color: theme.textMuted }}>{t('المدفوعات', 'Payments')}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{finance?.payments.length ?? 0}</div></div>
              <div style={cardStyle}><div style={{ fontSize: 12, color: theme.textMuted }}>{t('التسويات المالية', 'Settlements')}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{finance?.settlements.length ?? 0}</div></div>
              <div style={cardStyle}><div style={{ fontSize: 12, color: theme.textMuted }}>{t('المرتجعات', 'Refunds')}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{finance?.refunds.length ?? 0}</div></div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiCall('/api/admin/finance/settlements', 'POST', {
                    entityType: settlementForm.entityType,
                    entityId: Number(settlementForm.entityId),
                    grossAmount: Number(settlementForm.grossAmount),
                    commissionAmount: Number(settlementForm.commissionAmount),
                    netPayout: Number(settlementForm.netPayout),
                  });
                  setSettlementForm({ entityType: 'MERCHANT', entityId: '', grossAmount: '', commissionAmount: '0', netPayout: '' });
                  await loadAdmin();
                  onStatus(t('تم تسجيل التسوية المالية', 'Settlement recorded'));
                } catch (err) {
                  onError((err as Error).message);
                }
              }}
              style={{ ...cardStyle, display: 'flex', gap: 8, flexWrap: 'wrap' }}
            >
              <select value={settlementForm.entityType} onChange={(e) => setSettlementForm({ ...settlementForm, entityType: e.target.value })} style={inputStyle}>
                <option value="MERCHANT">MERCHANT</option>
                <option value="DRIVER">DRIVER</option>
              </select>
              <input required type="number" placeholder="Entity ID" value={settlementForm.entityId} onChange={(e) => setSettlementForm({ ...settlementForm, entityId: e.target.value })} style={{ ...inputStyle, width: 100 }} />
              <input required type="number" placeholder="Gross" value={settlementForm.grossAmount} onChange={(e) => setSettlementForm({ ...settlementForm, grossAmount: e.target.value })} style={{ ...inputStyle, width: 110 }} />
              <input required type="number" placeholder="Net Payout" value={settlementForm.netPayout} onChange={(e) => setSettlementForm({ ...settlementForm, netPayout: e.target.value })} style={{ ...inputStyle, width: 110 }} />
              <button type="submit" style={{ padding: '8px 14px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                {t('تسجيل تسوية', 'Create Settlement')}
              </button>
            </form>

            <div style={cardStyle}>
              <h3 style={{ marginTop: 0, marginBottom: 10 }}>{t('طلبات السحب والتسويات المالية', 'Payout Requests & Settlements')}</h3>
              {(finance?.settlements?.length ?? 0) === 0 ? (
                <p style={{ fontSize: 12, color: theme.textMuted }}>{t('لا توجد تسويات أو طلبات سحب حتى الآن.', 'No settlement records yet.')}</p>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {finance!.settlements.map((s) => (
                    <div
                      key={s.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 10,
                        flexWrap: 'wrap',
                        padding: 10,
                        borderRadius: 8,
                        background: theme.bg,
                        border: `1px solid ${theme.border}`,
                        fontSize: 12,
                      }}
                    >
                      <div>
                        <strong>
                          #{s.id} · {s.entityType || 'MERCHANT'} #{s.entityId ?? s.merchantId}
                        </strong>
                        <div style={{ fontSize: 11, color: theme.textMuted }}>
                          {t('صافي الصرف:', 'Net Payout:')} {formatMoneyDesktop(s.netPayout, lang, currency)} ·{' '}
                          {new Date(s.createdAt).toLocaleString(isAr ? 'ar-YE' : 'en-US')}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span
                          style={{
                            padding: '3px 8px',
                            borderRadius: 6,
                            fontWeight: 700,
                            fontSize: 11,
                            background: s.status === 'PAID' ? '#14532D' : s.status === 'REJECTED' ? '#7F1D1D' : theme.surfaceAlt,
                            color: s.status === 'PAID' ? '#86EFAC' : s.status === 'REJECTED' ? '#FCA5A5' : theme.accent,
                          }}
                        >
                          {s.status}
                        </span>
                        {s.status === 'PENDING' && (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await apiCall(`/api/admin/finance/settlements/${s.id}`, 'PATCH', { status: 'PAID' });
                                  await loadAdmin();
                                  onStatus(t(`تم اعتماد وصرف التسوية #${s.id}`, `Settlement #${s.id} paid`));
                                } catch (err) {
                                  onError((err as Error).message);
                                }
                              }}
                              style={{ padding: '5px 10px', background: '#15803D', color: '#fff', border: 'none', borderRadius: 6, fontWeight: 700, cursor: 'pointer', fontSize: 11 }}
                            >
                              {t('اعتماد وصرف', 'Approve & Pay')}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await apiCall(`/api/admin/finance/settlements/${s.id}`, 'PATCH', { status: 'REJECTED' });
                                  await loadAdmin();
                                  onStatus(t(`تم رفض التسوية #${s.id}`, `Settlement #${s.id} rejected`));
                                } catch (err) {
                                  onError((err as Error).message);
                                }
                              }}
                              style={{ padding: '5px 10px', background: '#991B1B', color: '#fff', border: 'none', borderRadius: 6, fontWeight: 700, cursor: 'pointer', fontSize: 11 }}
                            >
                              {t('رفض', 'Reject')}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiCall('/api/admin/finance/refunds', 'POST', {
                    orderId: Number(refundForm.orderId),
                    amount: Number(refundForm.amount),
                    reason: refundForm.reason,
                  });
                  setRefundForm({ orderId: '', amount: '', reason: '' });
                  await loadAdmin();
                  onStatus(t('تم تنفيذ الاسترداد المالي', 'Refund processed'));
                } catch (err) {
                  onError((err as Error).message);
                }
              }}
              style={{ ...cardStyle, display: 'flex', gap: 8, flexWrap: 'wrap' }}
            >
              <input required type="number" placeholder="Order ID" value={refundForm.orderId} onChange={(e) => setRefundForm({ ...refundForm, orderId: e.target.value })} style={{ ...inputStyle, width: 100 }} />
              <input required type="number" placeholder="Amount" value={refundForm.amount} onChange={(e) => setRefundForm({ ...refundForm, amount: e.target.value })} style={{ ...inputStyle, width: 110 }} />
              <input required placeholder={t('سبب الاسترداد', 'Refund Reason')} value={refundForm.reason} onChange={(e) => setRefundForm({ ...refundForm, reason: e.target.value })} style={{ ...inputStyle, flex: 1 }} />
              <button type="submit" style={{ padding: '8px 14px', background: '#991B1B', color: '#fff', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
                {t('إصدار استرداد', 'Issue Refund')}
              </button>
            </form>
          </div>
        )}

        {dashboard && tab === 'zones' && (
          <div style={{ display: 'grid', gap: 12 }}>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiCall('/api/admin/zones', 'POST', {
                    ...zoneForm,
                    currencyCode: currency,
                    centerLat: defaultLat,
                    centerLng: defaultLng,
                    baseFee: Number(zoneForm.baseFee),
                    perKmFee: Number(zoneForm.perKmFee),
                    radiusKm: Number(zoneForm.radiusKm),
                  });
                  setZoneForm({ nameAr: '', nameEn: '', city: defaultCity, baseFee: '1000', perKmFee: '300', radiusKm: '18' });
                  await loadAdmin();
                } catch (err) {
                  onError((err as Error).message);
                }
              }}
              style={{ ...cardStyle, display: 'flex', gap: 8, flexWrap: 'wrap' }}
            >
              <input required placeholder={t('اسم النطاق (عربي)', 'Zone AR')} value={zoneForm.nameAr} onChange={(e) => setZoneForm({ ...zoneForm, nameAr: e.target.value })} style={inputStyle} />
              <input required placeholder={t('الاسم (إنجليزي)', 'Zone EN')} value={zoneForm.nameEn} onChange={(e) => setZoneForm({ ...zoneForm, nameEn: e.target.value })} style={inputStyle} />
              <input required placeholder={t('المدينة', 'City')} value={zoneForm.city} onChange={(e) => setZoneForm({ ...zoneForm, city: e.target.value })} style={{ ...inputStyle, width: 120 }} />
              <input required type="number" placeholder={t('الرسوم الأساسية', 'Base Fee')} value={zoneForm.baseFee} onChange={(e) => setZoneForm({ ...zoneForm, baseFee: e.target.value })} style={{ ...inputStyle, width: 110 }} />
              <button type="submit" style={{ padding: '8px 14px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>{t('إضافة نطاق', 'Add Zone')}</button>
            </form>

            {dashboard.zones.map((z: Record<string, any>) => (
              <div key={z.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div><strong>{isAr ? z.nameAr : z.nameEn}</strong> — {z.city} · {z.radiusKm} km · {formatMoneyDesktop(z.baseFee, lang, z.currencyCode || currency)}</div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiCall(`/api/admin/zones/${z.id}`, 'DELETE');
                      await loadAdmin();
                    } catch (err) {
                      onError((err as Error).message);
                    }
                  }}
                  style={{ padding: '5px 10px', background: '#7F1D1D', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11 }}
                >
                  {t('حذف', 'Delete')}
                </button>
              </div>
            ))}
          </div>
        )}

        {tab === 'settings' && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiCall('/api/admin/settings', 'PUT', {
                  deliveryDefaults: {
                    defaultCity: settingsForm.defaultCity,
                    currencyCode: settingsForm.currencyCode,
                    baseDeliveryFee: Number(settingsForm.baseDeliveryFee),
                    extraPerKmFee: Number(settingsForm.extraPerKmFee),
                    defaultCommissionBps: Number(settingsForm.defaultCommissionBps),
                  },
                  companyProfile: {
                    officialEmail: settingsForm.officialEmail,
                    officialPhone: settingsForm.officialPhone,
                    hqAddressAr: settingsForm.hqAddressAr,
                  },
                });
                onStatus(t('تم حفظ إعدادات المنصة المركزية', 'Platform settings updated'));
              } catch (err) {
                onError((err as Error).message);
              }
            }}
            style={{ ...cardStyle, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}
          >
            <h3 style={{ gridColumn: 'span 2', margin: 0 }}>{t('إعدادات المنصة والعملة والمقر', 'Regional, Currency & Company Settings')}</h3>
            <input value={settingsForm.defaultCity} onChange={(e) => setSettingsForm({ ...settingsForm, defaultCity: e.target.value })} placeholder={t('المدينة الافتراضية', 'Default City')} style={inputStyle} />
            <input value={settingsForm.currencyCode} onChange={(e) => setSettingsForm({ ...settingsForm, currencyCode: e.target.value.toUpperCase() })} placeholder="YER" style={inputStyle} />
            <input type="number" value={settingsForm.baseDeliveryFee} onChange={(e) => setSettingsForm({ ...settingsForm, baseDeliveryFee: e.target.value })} placeholder="Base Fee" style={inputStyle} />
            <input type="number" value={settingsForm.extraPerKmFee} onChange={(e) => setSettingsForm({ ...settingsForm, extraPerKmFee: e.target.value })} placeholder="Per KM Fee" style={inputStyle} />
            <input type="number" value={settingsForm.defaultCommissionBps} onChange={(e) => setSettingsForm({ ...settingsForm, defaultCommissionBps: e.target.value })} placeholder="Commission BPS" style={inputStyle} />
            <input value={settingsForm.officialEmail} onChange={(e) => setSettingsForm({ ...settingsForm, officialEmail: e.target.value })} placeholder={t('البريد الرسمي', 'Official Email')} style={inputStyle} />
            <input value={settingsForm.officialPhone} onChange={(e) => setSettingsForm({ ...settingsForm, officialPhone: e.target.value })} placeholder={t('الهاتف الرسمي', 'Official Phone')} style={inputStyle} />
            <input value={settingsForm.hqAddressAr} onChange={(e) => setSettingsForm({ ...settingsForm, hqAddressAr: e.target.value })} placeholder={t('عنوان المقر الرئيسي', 'HQ Address')} style={inputStyle} />
            <button type="submit" style={{ gridColumn: 'span 2', padding: '10px 16px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer' }}>
              {t('حفظ الإعدادات', 'Save Platform Settings')}
            </button>
          </form>
        )}

        {dashboard && tab === 'audit' && (
          <div style={{ display: 'grid', gap: 8 }}>
            {dashboard.auditLogs.map((l: Record<string, any>) => (
              <div key={l.id} style={{ ...cardStyle, fontSize: 12 }}>
                <strong>{l.action}</strong> · {l.entityType} #{l.entityId} · {new Date(l.createdAt).toLocaleString()}
              </div>
            ))}
          </div>
        )}
    </DesktopDrawerLayout>

      {crModalMerchant && (
        <div
          onClick={() => setCrModalMerchant(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.68)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, zIndex: 75 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: 680, maxHeight: '88vh', overflowY: 'auto', background: theme.surface, border: `1px solid ${theme.border}`, borderRadius: 14, padding: 22, display: 'grid', gap: 14 }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 16 }}>{t('السجل التجاري وبيانات المتجر', 'Commercial Registry & Store Details')} — {isAr ? crModalMerchant.nameAr : crModalMerchant.nameEn}</strong>
              <button type="button" onClick={() => setCrModalMerchant(null)} style={{ background: 'transparent', border: 'none', color: theme.textMuted, cursor: 'pointer', fontSize: 18 }}>✕</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, fontSize: 12 }}>
              <div style={{ padding: 10, background: theme.bg, borderRadius: 8, border: `1px solid ${theme.border}` }}>
                <div style={{ color: theme.textMuted }}>{t('رقم السجل التجاري', 'CR Number')}</div>
                <div style={{ fontWeight: 700, marginTop: 4 }}>{crModalMerchant.crNumber || '-'}</div>
              </div>
              <div style={{ padding: 10, background: theme.bg, borderRadius: 8, border: `1px solid ${theme.border}` }}>
                <div style={{ color: theme.textMuted }}>{t('المالك والهاتف', 'Owner')}</div>
                <div style={{ fontWeight: 700, marginTop: 4 }}>{crModalMerchant.ownerName || '-'} {crModalMerchant.ownerPhone ? `· ${crModalMerchant.ownerPhone}` : ''}</div>
              </div>
              <div style={{ padding: 10, background: theme.bg, borderRadius: 8, border: `1px solid ${theme.border}` }}>
                <div style={{ color: theme.textMuted }}>{t('العمولة / المنتجات', 'Fee / Items')}</div>
                <div style={{ fontWeight: 700, marginTop: 4 }}>{(Number(crModalMerchant.commissionRateBps || 0) / 100).toFixed(1)}% · {crModalMerchant.productsCount ?? 0}</div>
              </div>
            </div>
            <div style={{ display: 'grid', gap: 6, fontSize: 12 }}>
              <strong>{t('المستندات المرفقة:', 'Attached Documents:')}</strong>
              {(crModalMerchant.documents?.length ?? 0) === 0 ? (
                <div style={{ color: theme.textMuted }}>{t('لا توجد مستندات مرفوعة بعد.', 'No documents uploaded yet.')}</div>
              ) : (
                crModalMerchant.documents.map((d: Record<string, any>) => (
                  <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 8, background: theme.bg, borderRadius: 8, border: `1px solid ${theme.border}` }}>
                    <span>{d.docType} · <strong>{d.status}</strong></span>
                    <button type="button" onClick={() => setPreviewDoc(d)} style={{ padding: '4px 10px', background: theme.accentHover, color: theme.accentText, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>{t('فتح المستند', 'Open')}</button>
                  </div>
                ))
              )}
            </div>
            <div style={{ display: 'grid', gap: 6, fontSize: 12 }}>
              <strong>{t(`قائمة الوجبات والمنتجات المباشرة (${crModalProducts.length})`, `Live Store Menu (${crModalProducts.length})`)}</strong>
              {crModalCatalogLoading ? (
                <div style={{ color: theme.textMuted }}>{t('جاري جلب القائمة من قاعدة البيانات...', 'Loading menu from database...')}</div>
              ) : crModalCatalogError ? (
                <div style={{ color: '#EF4444' }}>{crModalCatalogError}</div>
              ) : crModalProducts.length === 0 ? (
                <div style={{ padding: 10, borderRadius: 8, background: theme.accentSoft, border: '1px solid #F59E0B', color: theme.text }}>
                  {t(
                    'تحذير: لا توجد وجبات مضافة لهذا المتجر بعد (0 منتجات). اعتماده سيظهر قائمة فارغة للعملاء.',
                    'Warning: 0 menu items found in database — approving this store will show an empty menu.',
                  )}
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, maxHeight: 200, overflowY: 'auto' }}>
                  {crModalProducts.map((prod) => {
                    const imgSrc = prod.imageUrl
                      ? /^https?:\/\//i.test(String(prod.imageUrl))
                        ? String(prod.imageUrl)
                        : String(prod.imageUrl).startsWith('/')
                          ? `${serverUrl.replace(/\/+$/, '')}${prod.imageUrl}`
                          : ''
                      : '';
                    return (
                      <div key={prod.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 8, borderRadius: 8, background: theme.bg, border: `1px solid ${theme.border}` }}>
                        {imgSrc && <img src={imgSrc} alt={prod.nameAr} style={{ width: 38, height: 38, borderRadius: 6, objectFit: 'cover' }} />}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700 }}>{isAr ? prod.nameAr : prod.nameEn}</div>
                          <div style={{ fontSize: 11, color: theme.textMuted }}>
                            {formatMoneyDesktop(prod.price, lang, currency)} · {prod.isAvailable ? t('متاح', 'Available') : t('معطل', 'Off')} · #{prod.id}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => void handleVerifyMerchant(crModalMerchant.id, 'REJECTED')} style={{ padding: '8px 14px', background: '#991B1B', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 12 }}>{t('رفض', 'Reject')}</button>
              <button type="button" onClick={() => void handleVerifyMerchant(crModalMerchant.id, 'APPROVED')} style={{ padding: '8px 14px', background: '#15803D', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>{t('اعتماد وتفعيل فوري', 'Approve & Activate')}</button>
            </div>
          </div>
        </div>
      )}

      {ownershipAudit && (
        <div
          onClick={() => setOwnershipAudit(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, zIndex: 86 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: 640, background: theme.surface, border: `1px solid ${theme.border}`, borderRadius: 12, padding: 18, display: 'grid', gap: 12, fontSize: 12 }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 15 }}>{t(`فحص ملكية التاجر: ${ownershipAudit.merchant.nameAr} (#${ownershipAudit.merchant.id})`, `Ownership Audit: ${ownershipAudit.merchant.nameEn} (#${ownershipAudit.merchant.id})`)}</strong>
              <button type="button" onClick={() => setOwnershipAudit(null)} style={{ padding: '4px 10px', background: theme.surfaceAlt, color: theme.text, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer' }}>{t('إغلاق', 'Close')}</button>
            </div>
            <div style={{ display: 'grid', gap: 4, padding: 10, borderRadius: 8, background: theme.bg, border: `1px solid ${theme.border}` }}>
              <div><strong>{t('المالك:', 'Owner:')}</strong> {ownershipAudit.owner ? `${ownershipAudit.owner.fullName} (${ownershipAudit.owner.roleCode})` : t('غير مرتبط', 'Unlinked')}</div>
              <div dir="ltr">{ownershipAudit.owner?.email || '-'} · {ownershipAudit.owner?.phone || '-'} · {ownershipAudit.owner?.isActive ? t('نشط', 'Active') : t('موقوف', 'Inactive')}</div>
              <div><strong>CR:</strong> {ownershipAudit.merchant.crNumber || '-'} · <strong>{t('المستندات:', 'Docs:')}</strong> {ownershipAudit.documentsCount}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                {ownershipAudit.conflictFlags.length === 0 ? (
                  <span style={{ padding: '2px 8px', borderRadius: 6, background: '#15803D', color: '#fff', fontWeight: 700 }}>{t('لا توجد تعارضات', 'No conflicts')}</span>
                ) : (
                  ownershipAudit.conflictFlags.map((flag) => (
                    <span key={flag} style={{ padding: '2px 8px', borderRadius: 6, background: '#B45309', color: '#fff', fontWeight: 700 }}>{flag}</span>
                  ))
                )}
              </div>
            </div>
            <div style={{ display: 'grid', gap: 6 }}>
              {ownershipAudit.stores.map((st) => (
                <div key={st.id} style={{ padding: 8, borderRadius: 8, background: theme.bg, border: `1px solid ${theme.border}`, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                  <span><strong>{st.nameAr}</strong> (#{st.id}) · {st.city}</span>
                  <span style={{ color: theme.textMuted }}>{t(`أقسام: ${st.categoriesCount} · وجبات: ${st.productsCount} · طلبات: ${st.ordersCount}`, `Cats: ${st.categoriesCount} · Items: ${st.productsCount} · Orders: ${st.ordersCount}`)}</span>
                </div>
              ))}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiCall(`/api/admin/merchants/${ownershipAudit.merchant.id}/link-owner`, 'POST', {
                    ownerEmail: relinkEmail.trim(),
                    reason: relinkReason.trim(),
                  });
                  onStatus(t('تم تحديث ربط المالك وتوثيقه بنجاح', 'Owner relinked and audited'));
                  const fresh = await apiCall<NonNullable<typeof ownershipAudit>>(`/api/admin/merchants/${ownershipAudit.merchant.id}/ownership-audit`);
                  setOwnershipAudit(fresh);
                  setRelinkReason('');
                  await loadAdmin();
                } catch (err) {
                  onError((err as Error).message);
                }
              }}
              style={{ display: 'grid', gap: 8, padding: 10, borderRadius: 8, border: '1px solid #0284C7' }}
            >
              <strong>{t('إعادة ربط المالك بالبريد الدقيق (للمدير الأعلى SUPER_ADMIN فقط)', 'Relink Owner by Exact Email (SUPER_ADMIN only)')}</strong>
              <input required type="email" dir="ltr" value={relinkEmail} onChange={(e) => setRelinkEmail(e.target.value)} placeholder="owner@example.com" style={{ padding: 8, borderRadius: 6, background: theme.bg, color: theme.text, border: `1px solid ${theme.border}` }} />
              <input required minLength={5} value={relinkReason} onChange={(e) => setRelinkReason(e.target.value)} placeholder={t('سبب التدقيق (5 أحرف على الأقل)', 'Audit reason (min 5 chars)')} style={{ padding: 8, borderRadius: 6, background: theme.bg, color: theme.text, border: `1px solid ${theme.border}` }} />
              <button type="submit" style={{ padding: '6px 12px', background: '#0369A1', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 700 }}>{t('ربط المالك وتوثيقه', 'Relink & Audit')}</button>
            </form>
          </div>
        </div>
      )}

      {previewDoc && (
        <div
          onClick={() => setPreviewDoc(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, zIndex: 85 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: 760, maxHeight: '90vh', overflowY: 'auto', background: theme.surface, border: `1px solid ${theme.border}`, borderRadius: 14, padding: 20, display: 'grid', gap: 12 }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div>
                <strong>{previewDoc.docType} — {previewDoc.entityNameAr || `${previewDoc.entityType} #${previewDoc.entityId}`} ({previewDoc.status})</strong>
                <div style={{ fontSize: 11, color: theme.textMuted }}>
                  {previewDoc.ownerName || ''} {previewDoc.ownerEmail ? `· ${previewDoc.ownerEmail}` : ''} {previewDoc.crNumber ? `· CR/ID: ${previewDoc.crNumber}` : ''}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <a
                  href={`${serverUrl}/api/documents/${previewDoc.id}/content?token=${encodeURIComponent(token)}`}
                  download={`wesal-doc-${previewDoc.id}`}
                  style={{ padding: '4px 10px', borderRadius: 6, border: `1px solid ${theme.border}`, fontSize: 11, color: theme.text, textDecoration: 'none' }}
                >
                  {t('تنزيل', 'Download')}
                </a>
                <button type="button" onClick={() => setPreviewDoc(null)} style={{ background: 'transparent', border: 'none', color: theme.textMuted, cursor: 'pointer', fontSize: 18 }}>✕</button>
              </div>
            </div>
            {(() => {
              const docUrl = `${serverUrl}/api/documents/${previewDoc.id}/content?token=${encodeURIComponent(token)}`;
              const isPdf = String(previewDoc.mimeType || '').toLowerCase().includes('pdf') || String(previewDoc.fileUrl || '').toLowerCase().endsWith('.pdf');
              return !isPdf && !previewImgFailed ? (
                <div style={{ background: theme.bg, border: `1px solid ${theme.border}`, borderRadius: 8, padding: 8, display: 'flex', justifyContent: 'center' }}>
                  <img
                    src={docUrl}
                    alt={`${previewDoc.docType} #${previewDoc.id}`}
                    onError={() => setPreviewImgFailed(true)}
                    style={{ maxWidth: '100%', maxHeight: 420, objectFit: 'contain', borderRadius: 6 }}
                  />
                </div>
              ) : (
                <iframe
                  title={`desktop-doc-${previewDoc.id}`}
                  src={docUrl}
                  style={{ width: '100%', height: 420, border: `1px solid ${theme.border}`, borderRadius: 8, background: '#fff' }}
                />
              );
            })()}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => void handleReviewDocument(previewDoc.id, 'REJECTED')} style={{ padding: '8px 14px', background: '#991B1B', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 12 }}>{t('رفض', 'Reject')}</button>
              <button type="button" onClick={() => void handleReviewDocument(previewDoc.id, 'NEEDS_INFO')} style={{ padding: '8px 14px', background: '#B45309', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 12 }}>{t('طلب استكمال', 'Needs Info')}</button>
              <button type="button" onClick={() => void handleReviewDocument(previewDoc.id, 'APPROVED')} style={{ padding: '8px 14px', background: '#15803D', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>{t('اعتماد وتفعيل', 'Approve & Activate')}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
