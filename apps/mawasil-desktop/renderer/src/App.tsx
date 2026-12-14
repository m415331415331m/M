import React, { useCallback, useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    mawasilDesktop?: {
      getConfig: () => Promise<{ serverUrl: string }>;
      setServerUrl: (url: string) => Promise<{ serverUrl: string }>;
      saveExport: (filename: string, content: string) => Promise<{ saved: boolean; filePath?: string }>;
      notify: (title: string, body: string) => Promise<{ ok: boolean }>;
      print: () => Promise<{ ok: boolean }>;
    };
  }
}

type DesktopTab =
  | 'overview'
  | 'live-ops'
  | 'orders'
  | 'approvals'
  | 'customers'
  | 'tickets'
  | 'finance'
  | 'zones'
  | 'audit'
  | 'sysadmin';

export default function DesktopApp() {
  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  const [serverUrl, setServerUrl] = useState(() =>
    typeof window !== 'undefined' && window.location.protocol === 'file:'
      ? 'https://ais-pre-bns6clqru4gurcnhxua6zd-627808762809.europe-west3.run.app'
      : 'http://localhost:3000',
  );
  const [token, setToken] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [tab, setTab] = useState<DesktopTab>('overview');

  const [email, setEmail] = useState('saeed.mamri2017@gmail.com');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const [currencyCode, setCurrencyCode] = useState('YER');
  const [defaultCity, setDefaultCity] = useState('صنعاء');
  const [defaultLat, setDefaultLat] = useState(15.3694);
  const [defaultLng, setDefaultLng] = useState(44.191);

  const [dashboard, setDashboard] = useState<{
    kpis: {
      totalOrders: number;
      activeOrders: number;
      totalRevenue: number;
      totalCommission: number;
      onlineDrivers: number;
      totalDrivers: number;
      pendingMerchants?: number;
      pendingDrivers?: number;
    };
    orders: Array<{
      id: number;
      orderNumber: string;
      status: string;
      currencyCode?: string;
      totalAmount: string;
      driverId: number | null;
      deliveryAddressText: string;
    }>;
    merchants: Array<{ id: number; nameAr: string; nameEn: string; verificationStatus: string }>;
    drivers: Array<{
      id: number;
      fullName: string;
      vehicleType: string;
      plateNumber: string;
      verificationStatus: string;
      isOnline: boolean;
      currentLat?: number | null;
      currentLng?: number | null;
    }>;
    zones: Array<{
      id: number;
      nameAr: string;
      nameEn: string;
      city: string;
      currencyCode?: string;
      radiusKm: number;
      baseFee: string;
    }>;
    auditLogs: Array<{ id: number; action: string; entityType: string; entityId: string; createdAt: string }>;
  } | null>(null);

  const [liveOps, setLiveOps] = useState<{
    activeOrders: Array<{ id: number; orderNumber: string; status: string; deliveryAddressText: string }>;
    onlineDrivers: Array<{ id: number; fullName: string; plateNumber: string; currentLat: number | null; currentLng: number | null; lastLocationAt: string | null }>;
  } | null>(null);
  const [documents, setDocuments] = useState<Array<{ id: number; entityType: string; entityId: number; docType: string; fileUrl: string; status: string; ownerName: string }>>([]);
  const [customers, setCustomers] = useState<Array<{ id: number; userId: number; fullName: string; email: string; phone: string; ordersCount: number; totalSpent: number; loyaltyPoints: number }>>([]);
  const [tickets, setTickets] = useState<Array<{ id: number; subject: string; message: string; status: string; contactName: string; contactEmail: string; adminReply?: string }>>([]);
  const [finance, setFinance] = useState<{
    payments: Array<{ id: number; orderId: number; method: string; amount: string; status: string }>;
    settlements: Array<{ id: number; entityType: string; entityId: number; netPayout: string; status: string }>;
    refunds: Array<{ id: number; orderId: number; amount: string; reason: string; status: string }>;
  } | null>(null);
  const [sysOverview, setSysOverview] = useState<{
    server: { wsClients: number; rssMb: number; uptimeSeconds: number; nodeVersion?: string };
    database: { connected: boolean; latencyMs: number; tables: { users: number; stores: number; orders: number; drivers: number } };
    security: { activeSessions: number; failedLogins24h: number };
    maintenanceMode: { enabled: boolean; messageAr?: string };
    backups: Array<{
      id: number;
      checksum: string;
      summaryJson?: { orders?: number; stores?: number; products?: number; sizeBytes?: number };
      createdAt: string;
    }>;
  } | null>(null);

  const [walletAdjust, setWalletAdjust] = useState({ userId: '', amount: '', note: '' });
  const [ticketReplyMap, setTicketReplyMap] = useState<Record<number, string>>({});
  const [zoneForm, setZoneForm] = useState({ nameAr: '', nameEn: '', city: 'صنعاء', baseFee: '1000', perKmFee: '300', radiusKm: '18' });

  const wsRef = useRef<WebSocket | null>(null);
  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  const fmt = useCallback(
    (amount: number | string | null | undefined, curr = currencyCode) => {
      const n = Number(amount ?? 0);
      const code = (curr || currencyCode).toUpperCase();
      const dec = code === 'YER' ? 0 : 2;
      const lbl = code === 'YER' ? (isAr ? 'ر.ي' : 'YER') : code;
      return `${(Number.isFinite(n) ? n : 0).toFixed(dec)} ${lbl}`;
    },
    [currencyCode, isAr],
  );

  useEffect(() => {
    document.documentElement.dir = isAr ? 'rtl' : 'ltr';
    window.mawasilDesktop?.getConfig().then((c) => setServerUrl(c.serverUrl)).catch(() => {});
  }, [isAr]);

  const apiCall = useCallback(
    async <T,>(path: string, method = 'GET', body?: unknown): Promise<T> => {
      const headers: Record<string, string> = {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${serverUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const json = (await res.json().catch(() => ({}))) as T & { error?: string; errorAr?: string };
      if (!res.ok) throw new Error(json.errorAr || json.error || `HTTP ${res.status}`);
      return json;
    },
    [serverUrl, token],
  );

  useEffect(() => {
    fetch(`${serverUrl}/api/public/site-config`)
      .then((r) => r.json())
      .then((cfg) => {
        if (cfg?.deliveryDefaults?.currencyCode) setCurrencyCode(cfg.deliveryDefaults.currencyCode);
        if (cfg?.deliveryDefaults?.defaultCity) {
          setDefaultCity(cfg.deliveryDefaults.defaultCity);
          setZoneForm((z) => ({ ...z, city: cfg.deliveryDefaults.defaultCity }));
        }
        if (cfg?.deliveryDefaults?.defaultLat) setDefaultLat(Number(cfg.deliveryDefaults.defaultLat));
        if (cfg?.deliveryDefaults?.defaultLng) setDefaultLng(Number(cfg.deliveryDefaults.defaultLng));
      })
      .catch(() => {});
  }, [serverUrl]);

  const refreshDashboard = useCallback(async () => {
    if (!token) return;
    const [dashRes, liveRes, docsRes, custRes, tkRes, finRes, sysRes] = await Promise.all([
      apiCall<NonNullable<typeof dashboard>>('/api/admin/dashboard'),
      apiCall<NonNullable<typeof liveOps>>('/api/admin/live-ops').catch(() => null),
      apiCall<{ documents: typeof documents }>('/api/admin/documents').catch(() => ({ documents: [] })),
      apiCall<{ customers: typeof customers }>('/api/admin/customers').catch(() => ({ customers: [] })),
      apiCall<{ tickets: typeof tickets }>('/api/admin/tickets').catch(() => ({ tickets: [] })),
      apiCall<NonNullable<typeof finance>>('/api/admin/finance').catch(() => null),
      apiCall<NonNullable<typeof sysOverview>>('/api/sysadmin/overview').catch(() => null),
    ]);
    setDashboard(dashRes);
    if (liveRes) setLiveOps(liveRes);
    setDocuments(docsRes.documents ?? []);
    setCustomers(custRes.customers ?? []);
    setTickets(tkRes.tickets ?? []);
    if (finRes) setFinance(finRes);
    if (sysRes) setSysOverview(sysRes);
  }, [apiCall, token]);

  useEffect(() => {
    refreshDashboard().catch(() => {});
  }, [refreshDashboard]);

  // Real-Time WebSocket connection for instant order alerts and live ops updates
  useEffect(() => {
    if (!token) {
      wsRef.current?.close();
      wsRef.current = null;
      setWsConnected(false);
      return;
    }

    const wsBase = serverUrl.replace(/^http/i, 'ws');
    const ws = new WebSocket(`${wsBase}/ws?token=${encodeURIComponent(token)}`);
    wsRef.current = ws;

    ws.onopen = () => setWsConnected(true);
    ws.onclose = () => setWsConnected(false);
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data) as { event?: string; payload?: Record<string, unknown> };
        if (msg.event === 'order:created') {
          window.mawasilDesktop?.notify(
            t('طلب جديد في مواصل', 'New MAWASIL Order'),
            String(msg.payload?.orderNumber || ''),
          );
          refreshDashboard().catch(() => {});
        } else if (
          msg.event === 'order:status_changed' ||
          msg.event === 'driver:location_updated' ||
          msg.event === 'order:reassigned'
        ) {
          refreshDashboard().catch(() => {});
        }
      } catch {
        // ignore malformed WS frame
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [token, serverUrl, t, refreshDashboard]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiCall<{ token: string }>('/api/auth/login', 'POST', {
        email,
        password,
        expectedPortal: 'ADMIN',
      });
      setToken(res.token);
      setStatusMsg(t('تم الاتصال بنظام مواصل المركزي بنجاح', 'Connected to MAWASIL Central Server'));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleExportCsv = async () => {
    if (!token) return;
    setError('');
    try {
      const res = await fetch(`${serverUrl}/api/admin/reports/export`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const csvText = await res.text();
      if (window.mawasilDesktop?.saveExport) {
        const result = await window.mawasilDesktop.saveExport('mawasil-operations-report.csv', csvText);
        if (result.saved) {
          setStatusMsg(t(`تم حفظ التقرير في ${result.filePath}`, `Report exported to ${result.filePath}`));
        }
      } else {
        const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'mawasil-operations-report.csv';
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const cardStyle: React.CSSProperties = {
    background: '#16181D',
    border: '1px solid #2A2D37',
    borderRadius: 10,
    padding: 16,
  };

  const navItems: Array<{ id: DesktopTab; ar: string; en: string }> = [
    { id: 'overview', ar: 'نظرة عامة', en: 'Overview' },
    { id: 'live-ops', ar: 'العمليات الحية و GPS', en: 'Live Ops & GPS' },
    { id: 'orders', ar: 'الطلبات والتوجيه', en: 'Orders & Dispatch' },
    { id: 'approvals', ar: 'الاعتمادات والوثائق KYC', en: 'Approvals & KYC' },
    { id: 'customers', ar: 'العملاء والمحافظ', en: 'Customers & Wallets' },
    { id: 'tickets', ar: 'تذاكر الدعم', en: 'Support Tickets' },
    { id: 'finance', ar: 'المالية والتصدير CSV', en: 'Finance & Exports' },
    { id: 'zones', ar: 'مناطق التغطية', en: 'Delivery Zones' },
    { id: 'audit', ar: 'سجل التدقيق', en: 'Audit Logs' },
    { id: 'sysadmin', ar: 'صحة النظام والنسخ', en: 'System Health & Backups' },
  ];

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: '#0D0E11', color: '#FAF9F7' }}>
      <header style={{ padding: '14px 24px', borderBottom: '1px solid #262932', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontWeight: 700, fontSize: 17, color: '#D4AF37' }}>
          MAWASIL DESKTOP · {t('وحدة العمليات والإدارة المكتبية', 'Windows Operations Console')}
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {token && (
            <span style={{ fontSize: 11, padding: '4px 10px', borderRadius: 6, background: wsConnected ? '#064E3B' : '#374151', color: '#FAF9F7' }}>
              {wsConnected ? t('متصل لحظياً (WS)', 'Live WS Connected') : t('اتصال متقطع', 'WS Reconnecting')}
            </span>
          )}
          <button
            onClick={() => setLang(isAr ? 'en' : 'ar')}
            style={{ padding: '6px 12px', background: 'transparent', border: '1px solid #3A3D45', color: '#FAF9F7', borderRadius: 6, cursor: 'pointer' }}
          >
            {isAr ? 'English' : 'العربية'}
          </button>
          {token && (
            <button
              onClick={() => {
                setToken(null);
                setDashboard(null);
              }}
              style={{ padding: '6px 12px', background: '#262932', border: 'none', color: '#FAF9F7', borderRadius: 6, cursor: 'pointer' }}
            >
              {t('خروج', 'Sign Out')}
            </button>
          )}
        </div>
      </header>

      {!token ? (
        <main style={{ maxWidth: 440, margin: '64px auto', background: '#16181D', border: '1px solid #2A2D37', borderRadius: 14, padding: 28, width: '100%' }}>
          <h1 style={{ margin: '0 0 8px', fontSize: 20 }}>{t('تسجيل دخول وحدة التحكم المكتبية', 'Desktop Console Sign In')}</h1>
          <p style={{ margin: '0 0 20px', fontSize: 12, color: '#9CA3AF' }}>
            {t('اتصال مباشر بالخادم المركزي وقاعدة بيانات PostgreSQL', 'Direct connection to central API & PostgreSQL ledger')}
          </p>

          {error && <div style={{ padding: 10, background: '#7F1D1D', borderRadius: 8, fontSize: 12, marginBottom: 12 }}>{error}</div>}

          <form onSubmit={handleLogin} style={{ display: 'grid', gap: 12 }}>
            <label style={{ fontSize: 12 }}>
              {t('عنوان الخادم المركزي', 'Central Server URL')}
              <input
                value={serverUrl}
                onChange={(e) => {
                  setServerUrl(e.target.value);
                  window.mawasilDesktop?.setServerUrl(e.target.value);
                }}
                style={{ width: '100%', padding: 10, marginTop: 4, borderRadius: 8, border: '1px solid #374151', background: '#0D0E11', color: '#FAF9F7', boxSizing: 'border-box' }}
              />
            </label>
            <label style={{ fontSize: 12 }}>
              {t('بريد الإدارة', 'Admin Email')}
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{ width: '100%', padding: 10, marginTop: 4, borderRadius: 8, border: '1px solid #374151', background: '#0D0E11', color: '#FAF9F7', boxSizing: 'border-box' }}
              />
            </label>
            <label style={{ fontSize: 12 }}>
              {t('كلمة المرور', 'Password')}
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{ width: '100%', padding: 10, marginTop: 4, borderRadius: 8, border: '1px solid #374151', background: '#0D0E11', color: '#FAF9F7', boxSizing: 'border-box' }}
              />
            </label>
            <button type="submit" style={{ padding: 12, borderRadius: 8, background: '#C59B27', color: '#0D0E11', fontWeight: 700, border: 'none', cursor: 'pointer' }}>
              {t('دخول لوحة العمليات', 'Connect & Sign In')}
            </button>
          </form>
        </main>
      ) : (
        <div style={{ flex: 1, display: 'flex' }}>
          <aside style={{ width: 235, borderInlineEnd: '1px solid #262932', padding: 16, display: 'grid', gap: 6, alignContent: 'start' }}>
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                style={{
                  textAlign: 'start',
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 13,
                  background: tab === item.id ? '#C59B27' : 'transparent',
                  color: tab === item.id ? '#0D0E11' : '#D1D5DB',
                  fontWeight: tab === item.id ? 700 : 500,
                }}
              >
                {isAr ? item.ar : item.en}
              </button>
            ))}
          </aside>

          <main style={{ flex: 1, padding: 24, overflowY: 'auto' }}>
            {error && <div style={{ marginBottom: 12, padding: 10, borderRadius: 8, background: '#7F1D1D', fontSize: 12 }}>{error}</div>}
            {statusMsg && <div style={{ marginBottom: 12, padding: 10, borderRadius: 8, background: '#1E293B', fontSize: 12 }}>{statusMsg}</div>}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div style={{ fontSize: 12, color: '#9CA3AF' }}>
                {defaultCity} · {currencyCode}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  onClick={handleExportCsv}
                  style={{ padding: '6px 12px', background: '#1F2937', color: '#D4AF37', border: '1px solid #374151', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
                >
                  {t('تصدير CSV', 'Export CSV')}
                </button>
                <button
                  onClick={() => (window.mawasilDesktop?.print ? window.mawasilDesktop.print() : window.print())}
                  style={{ padding: '6px 12px', background: '#1F2937', color: '#FAF9F7', border: '1px solid #374151', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
                >
                  {t('طباعة', 'Print')}
                </button>
                <button
                  onClick={() => {
                    setError('');
                    refreshDashboard().catch((err) => setError((err as Error).message));
                  }}
                  style={{ padding: '6px 12px', background: '#C59B27', color: '#0D0E11', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
                >
                  {t('تحديث البيانات', 'Refresh Live Data')}
                </button>
              </div>
            </div>

            {dashboard && tab === 'overview' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 14 }}>
                <div style={cardStyle}>
                  <div style={{ fontSize: 12, color: '#9CA3AF' }}>{t('إجمالي الطلبات', 'Total Orders')}</div>
                  <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{dashboard.kpis.totalOrders}</div>
                </div>
                <div style={cardStyle}>
                  <div style={{ fontSize: 12, color: '#9CA3AF' }}>{t('طلبات نشطة الآن', 'Active Orders')}</div>
                  <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{dashboard.kpis.activeOrders}</div>
                </div>
                <div style={cardStyle}>
                  <div style={{ fontSize: 12, color: '#9CA3AF' }}>{t('الإيرادات المحققة', 'Delivered Revenue')}</div>
                  <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6, color: '#D4AF37' }}>{fmt(dashboard.kpis.totalRevenue)}</div>
                </div>
                <div style={cardStyle}>
                  <div style={{ fontSize: 12, color: '#9CA3AF' }}>{t('المندوبون المتصلون', 'Online Drivers')}</div>
                  <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{dashboard.kpis.onlineDrivers} / {dashboard.kpis.totalDrivers}</div>
                </div>
              </div>
            )}

            {tab === 'live-ops' && (
              <div style={{ display: 'grid', gap: 16 }}>
                <div style={cardStyle}>
                  <h3 style={{ marginTop: 0 }}>{t('الطلبات النشطة حالياً', 'Active Orders Monitor')} ({liveOps?.activeOrders.length ?? 0})</h3>
                  {liveOps?.activeOrders.length ? (
                    <div style={{ display: 'grid', gap: 8 }}>
                      {liveOps.activeOrders.map((o) => (
                        <div key={o.id} style={{ padding: 10, borderRadius: 8, background: '#0D0E11', border: '1px solid #262932', fontSize: 12 }}>
                          <strong>{o.orderNumber}</strong> · {o.status} · {o.deliveryAddressText}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p style={{ fontSize: 12, color: '#9CA3AF' }}>{t('لا توجد طلبات نشطة حالياً.', 'No active orders right now.')}</p>
                  )}
                </div>

                <div style={cardStyle}>
                  <h3 style={{ marginTop: 0 }}>{t('إحداثيات المندوبين الحقيقية (GPS)', 'Live Driver Telemetry (Real GPS Only)')} ({liveOps?.onlineDrivers.length ?? 0})</h3>
                  {liveOps?.onlineDrivers.length ? (
                    <div style={{ display: 'grid', gap: 8 }}>
                      {liveOps.onlineDrivers.map((d) => (
                        <div key={d.id} style={{ padding: 10, borderRadius: 8, background: '#0D0E11', border: '1px solid #262932', fontSize: 12 }}>
                          <strong>{d.fullName}</strong> ({d.plateNumber}) —{' '}
                          {d.currentLat !== null && d.currentLng !== null
                            ? `Lat: ${d.currentLat}, Lng: ${d.currentLng}`
                            : t('بانتظار إرسال GPS الفعلي', 'Waiting for real GPS ping')}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p style={{ fontSize: 12, color: '#9CA3AF' }}>{t('لا يوجد مندوبون متصلون الآن.', 'No drivers currently online.')}</p>
                  )}
                </div>
              </div>
            )}

            {dashboard && tab === 'orders' && (
              <div style={{ display: 'grid', gap: 10 }}>
                {dashboard.orders.length === 0 ? (
                  <div style={cardStyle}>{t('لا توجد طلبات مسجلة.', 'No orders recorded.')}</div>
                ) : (
                  dashboard.orders.map((ord) => (
                    <div key={ord.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 700 }}>{ord.orderNumber} · {ord.status}</div>
                        <div style={{ fontSize: 12, color: '#9CA3AF' }}>{ord.deliveryAddressText} · {fmt(ord.totalAmount, ord.currencyCode)}</div>
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          onClick={async () => {
                            await apiCall(`/api/admin/orders/${ord.id}/reassign`, 'POST', {});
                            setStatusMsg(t(`تم تشغيل إعادة التوجيه للطلب ${ord.orderNumber}`, `Re-dispatched ${ord.orderNumber}`));
                            await refreshDashboard();
                          }}
                          style={{ padding: '8px 12px', background: '#C59B27', color: '#0D0E11', border: 'none', borderRadius: 8, fontWeight: 700, cursor: 'pointer', fontSize: 12 }}
                        >
                          {t('توجيه', 'Dispatch')}
                        </button>
                        {!['DELIVERED', 'CANCELLED'].includes(ord.status) && (
                          <button
                            onClick={async () => {
                              await apiCall(`/api/admin/orders/${ord.id}/override-status`, 'POST', {
                                status: 'CANCELLED',
                                reason: 'Cancelled via Desktop Ops Console',
                              });
                              setStatusMsg(t(`تم إلغاء الطلب ${ord.orderNumber}`, `Cancelled ${ord.orderNumber}`));
                              await refreshDashboard();
                            }}
                            style={{ padding: '8px 12px', background: '#991B1B', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 12 }}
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

            {dashboard && tab === 'approvals' && (
              <div style={{ display: 'grid', gap: 16 }}>
                <h3>{t('اعتماد المتاجر', 'Merchant Approvals')}</h3>
                {dashboard.merchants.map((m) => (
                  <div key={m.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>{isAr ? m.nameAr : m.nameEn} ({m.verificationStatus})</span>
                    <button
                      onClick={async () => {
                        await apiCall(`/api/admin/merchants/${m.id}/verify`, 'POST', { status: 'APPROVED' });
                        await refreshDashboard();
                      }}
                      style={{ padding: '6px 12px', background: '#15803D', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' }}
                    >
                      {t('اعتماد', 'Approve')}
                    </button>
                  </div>
                ))}

                <h3>{t('اعتماد المندوبين', 'Driver Approvals')}</h3>
                {dashboard.drivers.map((d) => (
                  <div key={d.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>{d.fullName} — {d.plateNumber} ({d.verificationStatus})</span>
                    <button
                      onClick={async () => {
                        await apiCall(`/api/admin/drivers/${d.id}/verify`, 'POST', { status: 'APPROVED' });
                        await refreshDashboard();
                      }}
                      style={{ padding: '6px 12px', background: '#15803D', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' }}
                    >
                      {t('اعتماد', 'Approve')}
                    </button>
                  </div>
                ))}

                <h3>{t('طابور مراجعة وثائق التوثيق (KYC)', 'KYC Verification Documents Queue')}</h3>
                {documents.map((doc) => (
                  <div key={doc.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontSize: 12 }}>
                      <strong>{doc.entityType} #{doc.entityId}</strong> · {doc.docType} · {doc.ownerName} ({doc.status})
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        onClick={async () => {
                          await apiCall(`/api/admin/documents/${doc.id}/review`, 'POST', { status: 'APPROVED' });
                          await refreshDashboard();
                        }}
                        style={{ padding: '5px 10px', background: '#15803D', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11 }}
                      >
                        {t('قبول', 'Approve')}
                      </button>
                      <button
                        onClick={async () => {
                          await apiCall(`/api/admin/documents/${doc.id}/review`, 'POST', { status: 'REJECTED' });
                          await refreshDashboard();
                        }}
                        style={{ padding: '5px 10px', background: '#991B1B', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11 }}
                      >
                        {t('رفض', 'Reject')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === 'customers' && (
              <div style={{ display: 'grid', gap: 16 }}>
                <div style={cardStyle}>
                  <h3 style={{ marginTop: 0 }}>{t('تعديل رصيد محفظة مستخدم', 'Adjust User Wallet Balance')}</h3>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await apiCall('/api/admin/wallets/credit', 'POST', {
                        userId: Number(walletAdjust.userId),
                        amount: Number(walletAdjust.amount),
                        note: walletAdjust.note,
                      });
                      setWalletAdjust({ userId: '', amount: '', note: '' });
                      setStatusMsg(t('تم تحديث رصيد المحفظة', 'Wallet updated'));
                    }}
                    style={{ display: 'flex', gap: 8 }}
                  >
                    <input
                      required
                      type="number"
                      placeholder={t('رقم المستخدم UserID', 'User ID')}
                      value={walletAdjust.userId}
                      onChange={(e) => setWalletAdjust({ ...walletAdjust, userId: e.target.value })}
                      style={{ padding: 8, borderRadius: 6, background: '#0D0E11', color: '#fff', border: '1px solid #374151', width: 140 }}
                    />
                    <input
                      required
                      type="number"
                      placeholder={t(`المبلغ (${currencyCode})`, `Amount (${currencyCode})`)}
                      value={walletAdjust.amount}
                      onChange={(e) => setWalletAdjust({ ...walletAdjust, amount: e.target.value })}
                      style={{ padding: 8, borderRadius: 6, background: '#0D0E11', color: '#fff', border: '1px solid #374151', width: 160 }}
                    />
                    <input
                      required
                      placeholder={t('السبب / الملاحظة', 'Adjustment note')}
                      value={walletAdjust.note}
                      onChange={(e) => setWalletAdjust({ ...walletAdjust, note: e.target.value })}
                      style={{ flex: 1, padding: 8, borderRadius: 6, background: '#0D0E11', color: '#fff', border: '1px solid #374151' }}
                    />
                    <button type="submit" style={{ padding: '8px 14px', background: '#C59B27', color: '#0D0E11', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer' }}>
                      {t('تطبيق', 'Apply')}
                    </button>
                  </form>
                </div>

                {customers.map((c) => (
                  <div key={c.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <div>
                      <strong>#{c.userId} {c.fullName}</strong> · {c.email} · {c.phone}
                    </div>
                    <div>
                      {t('الطلبات:', 'Orders:')} {c.ordersCount} · {fmt(c.totalSpent)} · {t('نقاط:', 'Pts:')} {c.loyaltyPoints}
                    </div>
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
                    <div style={{ fontSize: 11, color: '#9CA3AF', marginTop: 4 }}>{tk.contactName} ({tk.contactEmail})</div>
                    <p style={{ fontSize: 12, marginTop: 8 }}>{tk.message}</p>
                    {tk.adminReply && <div style={{ fontSize: 12, color: '#D4AF37', marginBottom: 8 }}>{t('الرد:', 'Reply:')} {tk.adminReply}</div>}
                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                      <input
                        value={ticketReplyMap[tk.id] ?? ''}
                        onChange={(e) => setTicketReplyMap({ ...ticketReplyMap, [tk.id]: e.target.value })}
                        placeholder={t('اكتب رد الإدارة...', 'Write official reply...')}
                        style={{ flex: 1, padding: 8, borderRadius: 6, background: '#0D0E11', color: '#fff', border: '1px solid #374151', fontSize: 12 }}
                      />
                      <button
                        onClick={async () => {
                          const reply = ticketReplyMap[tk.id]?.trim();
                          if (!reply) return;
                          await apiCall(`/api/admin/tickets/${tk.id}/reply`, 'POST', { reply, status: 'RESOLVED' });
                          setTicketReplyMap({ ...ticketReplyMap, [tk.id]: '' });
                          await refreshDashboard();
                        }}
                        style={{ padding: '8px 14px', background: '#C59B27', color: '#0D0E11', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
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
                  <div style={cardStyle}>
                    <div style={{ fontSize: 12, color: '#9CA3AF' }}>{t('المدفوعات المسجلة', 'Payments')}</div>
                    <div style={{ fontSize: 22, fontWeight: 700 }}>{finance?.payments.length ?? 0}</div>
                  </div>
                  <div style={cardStyle}>
                    <div style={{ fontSize: 12, color: '#9CA3AF' }}>{t('التسويات المالية', 'Settlements')}</div>
                    <div style={{ fontSize: 22, fontWeight: 700 }}>{finance?.settlements.length ?? 0}</div>
                  </div>
                  <div style={cardStyle}>
                    <div style={{ fontSize: 12, color: '#9CA3AF' }}>{t('المرتجعات', 'Refunds')}</div>
                    <div style={{ fontSize: 22, fontWeight: 700 }}>{finance?.refunds.length ?? 0}</div>
                  </div>
                </div>
                {(finance?.settlements ?? []).map((s) => (
                  <div key={s.id} style={cardStyle}>
                    {s.entityType} #{s.entityId} · {fmt(s.netPayout)} · {s.status}
                  </div>
                ))}
              </div>
            )}

            {dashboard && tab === 'zones' && (
              <div style={{ display: 'grid', gap: 12 }}>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await apiCall('/api/admin/zones', 'POST', {
                      ...zoneForm,
                      currencyCode,
                      centerLat: defaultLat,
                      centerLng: defaultLng,
                      baseFee: Number(zoneForm.baseFee),
                      perKmFee: Number(zoneForm.perKmFee),
                      radiusKm: Number(zoneForm.radiusKm),
                    });
                    setZoneForm({ nameAr: '', nameEn: '', city: defaultCity, baseFee: '1000', perKmFee: '300', radiusKm: '18' });
                    await refreshDashboard();
                  }}
                  style={{ ...cardStyle, display: 'flex', gap: 8, flexWrap: 'wrap' }}
                >
                  <input required placeholder={t('اسم النطاق بالعربية', 'Zone Name (AR)')} value={zoneForm.nameAr} onChange={(e) => setZoneForm({ ...zoneForm, nameAr: e.target.value })} style={{ padding: 8, borderRadius: 6, background: '#0D0E11', color: '#fff', border: '1px solid #374151' }} />
                  <input required placeholder={t('الاسم بالإنجليزية', 'Zone Name (EN)')} value={zoneForm.nameEn} onChange={(e) => setZoneForm({ ...zoneForm, nameEn: e.target.value })} style={{ padding: 8, borderRadius: 6, background: '#0D0E11', color: '#fff', border: '1px solid #374151' }} />
                  <input required placeholder={t('المدينة', 'City')} value={zoneForm.city} onChange={(e) => setZoneForm({ ...zoneForm, city: e.target.value })} style={{ padding: 8, borderRadius: 6, background: '#0D0E11', color: '#fff', border: '1px solid #374151', width: 120 }} />
                  <input required type="number" placeholder={t('الرسوم الأساسية', 'Base Fee')} value={zoneForm.baseFee} onChange={(e) => setZoneForm({ ...zoneForm, baseFee: e.target.value })} style={{ padding: 8, borderRadius: 6, background: '#0D0E11', color: '#fff', border: '1px solid #374151', width: 120 }} />
                  <button type="submit" style={{ padding: '8px 14px', background: '#C59B27', color: '#0D0E11', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer' }}>
                    {t('إضافة نطاق', 'Add Zone')}
                  </button>
                </form>

                {dashboard.zones.map((z) => (
                  <div key={z.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <strong>{isAr ? z.nameAr : z.nameEn}</strong> — {z.city} · {z.radiusKm} km · {fmt(z.baseFee, z.currencyCode || currencyCode)}
                    </div>
                    <button
                      onClick={async () => {
                        await apiCall(`/api/admin/zones/${z.id}`, 'DELETE');
                        await refreshDashboard();
                      }}
                      style={{ padding: '5px 10px', background: '#7F1D1D', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11 }}
                    >
                      {t('حذف', 'Delete')}
                    </button>
                  </div>
                ))}
              </div>
            )}

            {dashboard && tab === 'audit' && (
              <div style={{ display: 'grid', gap: 8 }}>
                {dashboard.auditLogs.map((l) => (
                  <div key={l.id} style={{ ...cardStyle, fontSize: 12 }}>
                    <strong>{l.action}</strong> · {l.entityType} #{l.entityId} · {new Date(l.createdAt).toLocaleString()}
                  </div>
                ))}
              </div>
            )}

            {tab === 'sysadmin' && (
              <div style={{ display: 'grid', gap: 14 }}>
                {sysOverview ? (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
                      <div style={cardStyle}>
                        <div style={{ fontSize: 11, color: '#9CA3AF' }}>{t('قاعدة البيانات', 'DB Latency')}</div>
                        <div style={{ fontSize: 20, fontWeight: 700 }}>
                          {sysOverview.database.connected ? `${sysOverview.database.latencyMs} ms` : t('غير متصل', 'Offline')}
                        </div>
                      </div>
                      <div style={cardStyle}>
                        <div style={{ fontSize: 11, color: '#9CA3AF' }}>{t('عملاء WS', 'WS Clients')}</div>
                        <div style={{ fontSize: 20, fontWeight: 700 }}>{sysOverview.server.wsClients}</div>
                      </div>
                      <div style={cardStyle}>
                        <div style={{ fontSize: 11, color: '#9CA3AF' }}>{t('الذاكرة', 'Memory RSS')}</div>
                        <div style={{ fontSize: 20, fontWeight: 700 }}>{sysOverview.server.rssMb} MB</div>
                      </div>
                      <div style={cardStyle}>
                        <div style={{ fontSize: 11, color: '#9CA3AF' }}>{t('وضع الصيانة', 'Maintenance')}</div>
                        <button
                          onClick={async () => {
                            await apiCall('/api/sysadmin/maintenance', 'POST', { enabled: !sysOverview.maintenanceMode.enabled });
                            await refreshDashboard();
                          }}
                          style={{ marginTop: 6, padding: '6px 10px', borderRadius: 6, border: 'none', cursor: 'pointer', background: sysOverview.maintenanceMode.enabled ? '#DC2626' : '#15803D', color: '#fff', fontSize: 12, fontWeight: 700 }}
                        >
                          {sysOverview.maintenanceMode.enabled ? t('مفعّل (انقر للتعطيل)', 'Enabled (Disable)') : t('معطّل (تفعيل)', 'Disabled (Enable)')}
                        </button>
                      </div>
                    </div>
                    <div style={cardStyle}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                        <strong>{t('النسخ الاحتياطية المشفرة (SHA-256)', 'SHA-256 Verified Backups')}</strong>
                        <button
                          onClick={async () => {
                            await apiCall('/api/sysadmin/backups/create', 'POST', {});
                            await refreshDashboard();
                            setStatusMsg(t('تم إنشاء نسخة احتياطية جديدة', 'Backup snapshot created'));
                          }}
                          style={{ padding: '6px 12px', background: '#C59B27', color: '#0D0E11', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
                        >
                          {t('إنشاء نسخة احتياطية', 'Create Backup')}
                        </button>
                      </div>
                      {sysOverview.backups.map((b) => (
                        <div key={b.id} style={{ padding: 8, borderBottom: '1px solid #262932', fontSize: 12 }}>
                          #{b.id} · {new Date(b.createdAt).toLocaleString()} · {b.summaryJson?.orders ?? 0} {t('طلب', 'orders')} ·{' '}
                          {b.summaryJson?.stores ?? 0} {t('متجر', 'stores')} · SHA256: {b.checksum.slice(0, 16)}...
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div style={cardStyle}>{t('يتطلب هذا القسم صلاحية SUPER_ADMIN.', 'SUPER_ADMIN privileges required.')}</div>
                )}
              </div>
            )}
          </main>
        </div>
      )}
    </div>
  );
}
