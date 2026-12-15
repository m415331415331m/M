import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Server, Shield } from 'lucide-react';
import { AdminWorkspace } from './components/AdminWorkspace';
import { AuthPanel } from './components/AuthPanel';
import { MerchantWorkspace } from './components/MerchantWorkspace';
import { SysAdminWorkspace } from './components/SysAdminWorkspace';
import { DesktopAuthUser, Lang, SiteConfigDto } from './types';

function resolveDefaultServerUrl(): string {
  if (typeof window !== 'undefined') {
    if (window.location.protocol === 'file:') {
      return 'https://ais-pre-bns6clqru4gurcnhxua6zd-627808762809.europe-west3.run.app';
    }
    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      return 'http://localhost:3000';
    }
  }
  return 'https://ais-pre-bns6clqru4gurcnhxua6zd-627808762809.europe-west3.run.app';
}

export default function DesktopApp() {
  const [lang, setLang] = useState<Lang>('ar');
  const [serverUrl, setServerUrl] = useState<string>(resolveDefaultServerUrl);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<DesktopAuthUser | null>(null);
  const [siteConfig, setSiteConfig] = useState<SiteConfigDto | null>(null);
  const [adminViewMode, setAdminViewMode] = useState<'admin' | 'sysadmin'>('admin');
  const [wsConnected, setWsConnected] = useState(false);
  const [wsTick, setWsTick] = useState(0);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = isAr ? 'rtl' : 'ltr';
    window.mawasilDesktop
      ?.getConfig()
      .then((c) => {
        if (c?.serverUrl) setServerUrl(c.serverUrl);
      })
      .catch(() => {});
  }, [isAr, lang]);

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
      .then((cfg) => setSiteConfig(cfg))
      .catch(() => {});
  }, [serverUrl]);

  // Real-Time WebSocket connection for instant dispatch, KDS, and ops alerts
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
          setWsTick((n) => n + 1);
        } else if (
          msg.event === 'order:status_changed' ||
          msg.event === 'driver:location_updated' ||
          msg.event === 'order:reassigned' ||
          msg.event === 'order:message_created'
        ) {
          setWsTick((n) => n + 1);
        }
      } catch {
        // Ignore malformed WS frame
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [token, serverUrl, t]);

  const handleSignOut = async () => {
    if (token) {
      await apiCall('/api/auth/logout', 'POST', {}).catch(() => {});
    }
    setToken(null);
    setUser(null);
    setAdminViewMode('admin');
    setStatusMsg('');
    setError('');
  };

  const isMerchantRole = user?.roleCode === 'MERCHANT' || user?.roleCode === 'MERCHANT_STAFF';
  const isSuperAdmin = user?.roleCode === 'SUPER_ADMIN';

  return (
    <div style={{ minHeight: '100vh', height: '100vh', display: 'flex', flexDirection: 'column', background: '#0D0E11', color: '#FAF9F7' }}>
      <header
        style={{
          padding: '12px 24px',
          borderBottom: '1px solid #262932',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ fontWeight: 700, fontSize: 16, color: '#D4AF37' }}>
            MAWASIL DESKTOP ·{' '}
            {!user
              ? t('وحدة التحكم والإدارة المكتبية', 'Management Console')
              : isMerchantRole
                ? t('بوابة التاجر والمطبخ (KDS)', 'Merchant & Kitchen Console')
                : adminViewMode === 'sysadmin' && isSuperAdmin
                  ? t('إدارة النظام والبنية التحتية', 'System Administration')
                  : t('إدارة العمليات المركزية', 'Operations Admin Console')}
          </div>

          {user && isSuperAdmin && (
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                onClick={() => setAdminViewMode('admin')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: '1px solid #374151',
                  background: adminViewMode === 'admin' ? '#C59B27' : '#16181D',
                  color: adminViewMode === 'admin' ? '#0D0E11' : '#D1D5DB',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Shield size={13} />
                <span>{t('إدارة العمليات', 'Operations Admin')}</span>
              </button>
              <button
                type="button"
                onClick={() => setAdminViewMode('sysadmin')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: '1px solid #374151',
                  background: adminViewMode === 'sysadmin' ? '#C59B27' : '#16181D',
                  color: adminViewMode === 'sysadmin' ? '#0D0E11' : '#D1D5DB',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Server size={13} />
                <span>{t('إدارة النظام', 'System Admin')}</span>
              </button>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {user && (
            <>
              <span style={{ fontSize: 12, color: '#9CA3AF' }}>
                {user.fullName} ({user.roleCode})
              </span>
              <span
                style={{
                  fontSize: 11,
                  padding: '4px 10px',
                  borderRadius: 6,
                  background: wsConnected ? '#064E3B' : '#374151',
                  color: '#FAF9F7',
                }}
              >
                {wsConnected ? t('متصل لحظياً', 'Live WS') : t('إعادة اتصال', 'Reconnecting')}
              </span>
            </>
          )}
          <button
            type="button"
            onClick={() => setLang(isAr ? 'en' : 'ar')}
            style={{
              padding: '6px 12px',
              background: 'transparent',
              border: '1px solid #3A3D45',
              color: '#FAF9F7',
              borderRadius: 6,
              cursor: 'pointer',
              fontSize: 12,
            }}
          >
            {isAr ? 'English' : 'العربية'}
          </button>
          {user && (
            <button
              type="button"
              onClick={handleSignOut}
              style={{
                padding: '6px 12px',
                background: '#262932',
                border: 'none',
                color: '#FAF9F7',
                borderRadius: 6,
                cursor: 'pointer',
                fontSize: 12,
              }}
            >
              {t('تسجيل الخروج', 'Sign Out')}
            </button>
          )}
        </div>
      </header>

      {(error || statusMsg) && (
        <div style={{ padding: '8px 24px', background: error ? '#7F1D1D' : '#1E293B', fontSize: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{error || statusMsg}</span>
          <button
            type="button"
            onClick={() => {
              setError('');
              setStatusMsg('');
            }}
            style={{ background: 'transparent', border: 'none', color: '#FAF9F7', cursor: 'pointer' }}
          >
            ✕
          </button>
        </div>
      )}

      {!token || !user ? (
        <AuthPanel
          lang={lang}
          apiCall={apiCall}
          onAuthenticated={(tok, usr) => {
            setError('');
            setToken(tok);
            setUser(usr);
            setStatusMsg(t('تم الاتصال بمنظومة مواصل بنجاح', 'Connected to MAWASIL Central Server'));
          }}
        />
      ) : isMerchantRole ? (
        <MerchantWorkspace
          lang={lang}
          siteConfig={siteConfig}
          apiCall={apiCall}
          serverUrl={serverUrl}
          token={token}
          wsTick={wsTick}
          onStatus={(m) => {
            setError('');
            setStatusMsg(m);
          }}
          onError={setError}
        />
      ) : adminViewMode === 'sysadmin' && isSuperAdmin ? (
        <SysAdminWorkspace
          lang={lang}
          apiCall={apiCall}
          onStatus={(m) => {
            setError('');
            setStatusMsg(m);
          }}
          onError={setError}
        />
      ) : (
        <AdminWorkspace
          lang={lang}
          siteConfig={siteConfig}
          apiCall={apiCall}
          serverUrl={serverUrl}
          token={token}
          wsTick={wsTick}
          onStatus={(m) => {
            setError('');
            setStatusMsg(m);
          }}
          onError={setError}
        />
      )}
    </div>
  );
}
