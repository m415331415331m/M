import React, { useCallback, useEffect, useState } from 'react';

declare global {
  interface Window {
    mawasilDesktop?: {
      getConfig: () => Promise<{ serverUrl: string }>;
      setServerUrl: (url: string) => Promise<{ serverUrl: string }>;
    };
  }
}

export default function DesktopApp() {
  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  const [serverUrl, setServerUrl] = useState('http://localhost:3000');
  const [token, setToken] = useState<string | null>(null);
  const [tab, setTab] = useState<'overview' | 'orders' | 'approvals' | 'zones' | 'audit'>('overview');

  const [email, setEmail] = useState('saeed.mamri2017@gmail.com');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const [dashboard, setDashboard] = useState<{
    kpis: { totalOrders: number; activeOrders: number; totalRevenue: number; totalCommission: number; onlineDrivers: number; totalDrivers: number };
    orders: Array<{ id: number; orderNumber: string; status: string; totalAmount: string; driverId: number | null; deliveryAddressText: string }>;
    merchants: Array<{ id: number; nameAr: string; nameEn: string; verificationStatus: string }>;
    drivers: Array<{ id: number; fullName: string; vehicleType: string; plateNumber: string; verificationStatus: string; isOnline: boolean }>;
    zones: Array<{ id: number; nameAr: string; nameEn: string; city: string; radiusKm: number; baseFee: string }>;
    auditLogs: Array<{ id: number; action: string; entityType: string; entityId: string; createdAt: string }>;
  } | null>(null);

  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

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

  const refreshDashboard = useCallback(async () => {
    if (!token) return;
    const data = await apiCall<NonNullable<typeof dashboard>>('/api/admin/dashboard');
    setDashboard(data);
  }, [apiCall, token]);

  useEffect(() => {
    refreshDashboard().catch(() => {});
  }, [refreshDashboard]);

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
      setStatusMsg(t('تم الاتصال بنظام مواصل المركزي', 'Connected to MAWASIL Central Server'));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: '#0D0E11', color: '#FAF9F7' }}>
      <header style={{ padding: '14px 24px', borderBottom: '1px solid #262932', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontWeight: 700, fontSize: 18, color: '#D4AF37' }}>
          MAWASIL DESKTOP · {t('نظام العمليات والإدارة المكتبي', 'Windows Operations Console')}
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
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
          <p style={{ margin: '0 0 20px', fontSize: 12, color: '#9CA3AF' }}>{t('اتصال مباشر بواجهة الخادم المركزية وقاعدة بيانات PostgreSQL', 'Direct connection to central API & PostgreSQL ledger')}</p>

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
          <aside style={{ width: 220, borderInlineEnd: '1px solid #262932', padding: 16, display: 'grid', gap: 8, alignContent: 'start' }}>
            {[
              { id: 'overview', ar: 'نظرة عامة', en: 'Overview' },
              { id: 'orders', ar: 'الطلبات والتوجيه', en: 'Orders & Dispatch' },
              { id: 'approvals', ar: 'الاعتمادات', en: 'Approvals' },
              { id: 'zones', ar: 'مناطق التوصيل', en: 'Zones' },
              { id: 'audit', ar: 'سجل التدقيق', en: 'Audit Logs' },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => setTab(item.id as typeof tab)}
                style={{
                  textAlign: 'start',
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: 'none',
                  cursor: 'pointer',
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
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 14 }}>
              <button
                onClick={() => {
                  setError('');
                  refreshDashboard().catch((err) => setError((err as Error).message));
                }}
                style={{ padding: '6px 12px', background: '#1F2937', color: '#FAF9F7', border: '1px solid #374151', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
              >
                {t('تحديث البيانات', 'Refresh Live Data')}
              </button>
            </div>

            {dashboard && tab === 'overview' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 14 }}>
                <div style={{ background: '#16181D', border: '1px solid #2A2D37', borderRadius: 10, padding: 16 }}>
                  <div style={{ fontSize: 12, color: '#9CA3AF' }}>{t('إجمالي الطلبات', 'Total Orders')}</div>
                  <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{dashboard.kpis.totalOrders}</div>
                </div>
                <div style={{ background: '#16181D', border: '1px solid #2A2D37', borderRadius: 10, padding: 16 }}>
                  <div style={{ fontSize: 12, color: '#9CA3AF' }}>{t('طلبات نشطة', 'Active Orders')}</div>
                  <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{dashboard.kpis.activeOrders}</div>
                </div>
                <div style={{ background: '#16181D', border: '1px solid #2A2D37', borderRadius: 10, padding: 16 }}>
                  <div style={{ fontSize: 12, color: '#9CA3AF' }}>{t('الإيرادات المحققة', 'Delivered Revenue')}</div>
                  <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6, color: '#D4AF37' }}>{dashboard.kpis.totalRevenue} SAR</div>
                </div>
                <div style={{ background: '#16181D', border: '1px solid #2A2D37', borderRadius: 10, padding: 16 }}>
                  <div style={{ fontSize: 12, color: '#9CA3AF' }}>{t('المندوبون المتصلون', 'Online Drivers')}</div>
                  <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{dashboard.kpis.onlineDrivers} / {dashboard.kpis.totalDrivers}</div>
                </div>
              </div>
            )}

            {dashboard && tab === 'orders' && (
              <div style={{ display: 'grid', gap: 10 }}>
                {dashboard.orders.map((ord) => (
                  <div key={ord.id} style={{ background: '#16181D', border: '1px solid #2A2D37', borderRadius: 10, padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 700 }}>{ord.orderNumber} · {ord.status}</div>
                      <div style={{ fontSize: 12, color: '#9CA3AF' }}>{ord.deliveryAddressText} · {ord.totalAmount} SAR</div>
                    </div>
                    <button
                      onClick={async () => {
                        setError('');
                        try {
                          await apiCall(`/api/admin/orders/${ord.id}/reassign`, 'POST', {});
                          setStatusMsg(t(`تم تشغيل إعادة التوجيه للطلب ${ord.orderNumber}`, `Re-dispatched ${ord.orderNumber}`));
                          await refreshDashboard();
                        } catch (err) {
                          setError((err as Error).message);
                        }
                      }}
                      style={{ padding: '8px 14px', background: '#C59B27', color: '#0D0E11', border: 'none', borderRadius: 8, fontWeight: 700, cursor: 'pointer' }}
                    >
                      {t('توجيه تلقائي', 'Auto Dispatch')}
                    </button>
                  </div>
                ))}
              </div>
            )}

            {dashboard && tab === 'approvals' && (
              <div style={{ display: 'grid', gap: 16 }}>
                <h3>{t('اعتماد المتاجر', 'Merchant Approvals')}</h3>
                {dashboard.merchants.map((m) => (
                  <div key={m.id} style={{ background: '#16181D', border: '1px solid #2A2D37', borderRadius: 10, padding: 14, display: 'flex', justifyContent: 'space-between' }}>
                    <span>{isAr ? m.nameAr : m.nameEn} ({m.verificationStatus})</span>
                    <button
                      onClick={async () => {
                        setError('');
                        try {
                          await apiCall(`/api/admin/merchants/${m.id}/verify`, 'POST', { status: 'APPROVED' });
                          await refreshDashboard();
                        } catch (err) {
                          setError((err as Error).message);
                        }
                      }}
                      style={{ padding: '6px 12px', background: '#15803D', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' }}
                    >
                      {t('اعتماد', 'Approve')}
                    </button>
                  </div>
                ))}

                <h3>{t('اعتماد المندوبين', 'Driver Approvals')}</h3>
                {dashboard.drivers.map((d) => (
                  <div key={d.id} style={{ background: '#16181D', border: '1px solid #2A2D37', borderRadius: 10, padding: 14, display: 'flex', justifyContent: 'space-between' }}>
                    <span>{d.fullName} — {d.plateNumber} ({d.verificationStatus})</span>
                    <button
                      onClick={async () => {
                        setError('');
                        try {
                          await apiCall(`/api/admin/drivers/${d.id}/verify`, 'POST', { status: 'APPROVED' });
                          await refreshDashboard();
                        } catch (err) {
                          setError((err as Error).message);
                        }
                      }}
                      style={{ padding: '6px 12px', background: '#15803D', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' }}
                    >
                      {t('اعتماد', 'Approve')}
                    </button>
                  </div>
                ))}
              </div>
            )}

            {dashboard && tab === 'zones' && (
              <div style={{ display: 'grid', gap: 10 }}>
                {dashboard.zones.map((z) => (
                  <div key={z.id} style={{ background: '#16181D', border: '1px solid #2A2D37', borderRadius: 10, padding: 14 }}>
                    <strong>{isAr ? z.nameAr : z.nameEn}</strong> — {z.city} · {z.radiusKm} km · {z.baseFee} SAR
                  </div>
                ))}
              </div>
            )}

            {dashboard && tab === 'audit' && (
              <div style={{ display: 'grid', gap: 8 }}>
                {dashboard.auditLogs.map((l) => (
                  <div key={l.id} style={{ background: '#16181D', border: '1px solid #2A2D37', borderRadius: 8, padding: 12, fontSize: 12 }}>
                    <strong>{l.action}</strong> · {l.entityType} #{l.entityId} · {new Date(l.createdAt).toLocaleString()}
                  </div>
                ))}
              </div>
            )}
          </main>
        </div>
      )}
    </div>
  );
}
