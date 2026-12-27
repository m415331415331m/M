import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Headphones, Lock, Moon, PhoneCall, Server, Shield, Sun, Unlock } from 'lucide-react';
import { AdminWorkspace } from './components/AdminWorkspace';
import { AuthPanel } from './components/AuthPanel';
import { MerchantWorkspace } from './components/MerchantWorkspace';
import { SysAdminWorkspace } from './components/SysAdminWorkspace';
import {
  DESKTOP_THEMES,
  DesktopAuthUser,
  Lang,
  MAMARI_SUPPORT,
  openDesktopExternal,
  SiteConfigDto,
  ThemeMode,
} from './types';

const STORAGE_AUTH_KEY = 'wesal_desktop_auth';
const STORAGE_LANG_KEY = 'wesal_desktop_lang';
const STORAGE_LANG_CHOSEN_KEY = 'wesal_desktop_lang_chosen';
const STORAGE_THEME_KEY = 'wesal_desktop_theme';
const STORAGE_LOCK_ENABLED_KEY = 'wesal_desktop_lock_enabled';
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function resolveDefaultServerUrl(): string {
  if (typeof window !== 'undefined') {
    if (window.location.protocol === 'file:') {
      return 'https://mawasil-ultimate-enterprise-ecosystem.ai.studio';
    }
    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      return 'http://localhost:3000';
    }
  }
  return 'https://mawasil-ultimate-enterprise-ecosystem.ai.studio';
}

interface StoredAuth {
  token: string;
  user: DesktopAuthUser;
  savedAt: number;
}

export default function DesktopApp() {
  const [lang, setLang] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_LANG_KEY);
      return saved === 'en' ? 'en' : 'ar';
    } catch {
      return 'ar';
    }
  });
  const [showLangWizard, setShowLangWizard] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_LANG_CHOSEN_KEY) !== '1';
    } catch {
      return false;
    }
  });
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      return localStorage.getItem(STORAGE_THEME_KEY) === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const [serverUrl, setServerUrl] = useState<string>(resolveDefaultServerUrl);
  const [token, setToken] = useState<string | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_AUTH_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as StoredAuth;
      if (parsed?.token && parsed?.user && Date.now() - (parsed.savedAt || 0) < SESSION_MAX_AGE_MS) {
        return parsed.token;
      }
      localStorage.removeItem(STORAGE_AUTH_KEY);
    } catch {
      // ignore invalid stored JSON
    }
    return null;
  });
  const [user, setUser] = useState<DesktopAuthUser | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_AUTH_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as StoredAuth;
      if (parsed?.token && parsed?.user && Date.now() - (parsed.savedAt || 0) < SESSION_MAX_AGE_MS) {
        return parsed.user;
      }
    } catch {
      // ignore
    }
    return null;
  });

  const [lockEnabled, setLockEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_LOCK_ENABLED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [isLocked, setIsLocked] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(STORAGE_AUTH_KEY)) && localStorage.getItem(STORAGE_LOCK_ENABLED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);

  const [siteConfig, setSiteConfig] = useState<SiteConfigDto | null>(null);
  const [adminViewMode, setAdminViewMode] = useState<'admin' | 'sysadmin'>('admin');
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsTick, setWsTick] = useState(0);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [supportModalOpen, setSupportModalOpen] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const isAr = lang === 'ar';
  const theme = DESKTOP_THEMES[themeMode];
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = isAr ? 'rtl' : 'ltr';
    try {
      localStorage.setItem(STORAGE_LANG_KEY, lang);
    } catch {
      // ignore
    }
  }, [isAr, lang]);

  useEffect(() => {
    document.body.style.background = theme.bg;
    document.body.style.color = theme.text;
    try {
      localStorage.setItem(STORAGE_THEME_KEY, themeMode);
    } catch {
      // ignore
    }
  }, [theme.bg, theme.text, themeMode]);

  useEffect(() => {
    const bridge = window.wesalDesktop || window.mawasilDesktop;
    bridge
      ?.getConfig()
      .then((c) => {
        if (c?.serverUrl) setServerUrl(c.serverUrl);
      })
      .catch(() => {});
  }, []);

  // Auto-dismiss status / error banners after 4.5s
  useEffect(() => {
    if (!statusMsg && !error) return;
    const timer = setTimeout(() => {
      setStatusMsg('');
      setError('');
    }, 4500);
    return () => clearTimeout(timer);
  }, [statusMsg, error]);

  const clearSessionState = useCallback(() => {
    setToken(null);
    setUser(null);
    setAdminViewMode('admin');
    setIsLocked(false);
    try {
      localStorage.removeItem(STORAGE_AUTH_KEY);
    } catch {
      // ignore
    }
  }, []);

  const apiCall = useCallback(
    async <T,>(path: string, method = 'GET', body?: unknown): Promise<T> => {
      const headers: Record<string, string> = {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const controller = new AbortController();
      const timeoutTimer = setTimeout(() => controller.abort(), 15_000);
      let res: Response;
      try {
        res = await fetch(`${serverUrl}${path}`, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          throw new Error(t('انتهت مهلة الاتصال بالخادم، يرجى المحاولة مجدداً.', 'Server request timed out. Please try again.'));
        }
        throw err;
      } finally {
        clearTimeout(timeoutTimer);
      }
      const isAuthSubmit =
        path.startsWith('/api/auth/login') ||
        path.startsWith('/api/auth/register') ||
        path.startsWith('/api/auth/admin/claim');
      if (res.status === 401 && token && !isAuthSubmit) {
        clearSessionState();
        throw new Error(t('انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً', 'Session expired, please sign in again'));
      }
      const json = (await res.json().catch(() => ({}))) as T & { error?: string; errorAr?: string };
      if (!res.ok) {
        const fallbackMsg =
          res.status >= 500
            ? t('حدث خلل مؤقت في الخادم، يرجى المحاولة بعد لحظات.', 'Temporary server issue. Please try again shortly.')
            : res.status === 429
              ? t('تم تجاوز عدد المحاولات المسموح، يرجى الانتظار قليلاً.', 'Too many requests. Please wait a moment.')
              : res.status === 403
                ? t('ليست لديك صلاحية لتنفيذ هذا الإجراء.', 'You do not have permission for this action.')
                : res.status === 404
                  ? t('العنصر المطلوب غير موجود أو تم حذفه.', 'Requested item was not found.')
                  : t('تعذر إتمام الطلب، يرجى التحقق من البيانات والمحاولة مجدداً.', 'Request could not be completed. Please try again.');
        throw new Error((isAr ? json.errorAr || json.error : json.error || json.errorAr) || fallbackMsg);
      }
      return json;
    },
    [clearSessionState, isAr, serverUrl, t, token],
  );

  useEffect(() => {
    fetch(`${serverUrl}/api/public/site-config`)
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => {
        if (cfg) setSiteConfig(cfg);
      })
      .catch(() => {});
  }, [serverUrl]);

  // Real-Time WebSocket connection for instant dispatch, KDS, KYC, and catalog updates
  useEffect(() => {
    if (!token) {
      wsRef.current?.close();
      wsRef.current = null;
      setWsConnected(false);
      return;
    }

    const wsBase = serverUrl.replace(/^http/i, 'ws');
    let closed = false;
    let socket: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let hasConnectedOnce = false;
    let attempt = 0;
    const seenEventIds = new Set<string>();

    const connect = () => {
      if (closed) return;
      let ws: WebSocket;
      try {
        ws = new WebSocket(`${wsBase}/ws?token=${encodeURIComponent(token)}&portal=desktop-console`);
      } catch {
        const delay = Math.min(15_000, 1500 * Math.pow(2, attempt));
        attempt += 1;
        retryTimer = setTimeout(connect, delay);
        return;
      }
      socket = ws;
      wsRef.current = ws;

      ws.onopen = () => {
        if (closed || socket !== ws) return;
        attempt = 0;
        setWsConnected(true);
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25_000);
        if (hasConnectedOnce) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'resync' }));
          }
          setWsTick((n) => n + 1);
        }
        hasConnectedOnce = true;
      };
      ws.onerror = () => {
        if (!closed && socket === ws) {
          setWsConnected(false);
        }
      };
      ws.onclose = (ev) => {
        if (socket !== ws) return;
        socket = null;
        if (wsRef.current === ws) wsRef.current = null;
        setWsConnected(false);
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (ev?.code === 4001) {
          clearSessionState();
          setError(t('انتهت صلاحية الجلسة أو تم إلغاؤها، يرجى تسجيل الدخول مجدداً.', 'Session expired or revoked. Please sign in again.'));
          return;
        }
        if (!closed) {
          const delay = Math.min(15_000, 1500 * Math.pow(2, attempt));
          attempt += 1;
          retryTimer = setTimeout(connect, delay);
        }
      };
      ws.onmessage = (evt) => {
        if (closed || socket !== ws) return;
        try {
          const msg = JSON.parse(evt.data) as { event?: string; eventId?: string; payload?: Record<string, unknown> };
          if (!msg.event || msg.event === 'connected' || msg.event === 'pong' || msg.event === 'resync:ack') return;
          if (msg.eventId) {
            if (seenEventIds.has(msg.eventId)) return;
            seenEventIds.add(msg.eventId);
            if (seenEventIds.size > 250) {
              const first = seenEventIds.values().next().value;
              if (first) seenEventIds.delete(first);
            }
          }
          const bridge = window.wesalDesktop || window.mawasilDesktop;
          if (msg.event === 'order:created') {
            bridge?.notify(t('طلب جديد في وِصَال', 'New WESAL Order'), String(msg.payload?.orderNumber || ''));
            setWsTick((n) => n + 1);
          } else if (msg.event === 'order:delay_alarm' || msg.event === 'order:delay_alert') {
            const title = isAr
              ? String(msg.payload?.titleAr || 'تنبيه تأخير في الطلب')
              : String(msg.payload?.titleEn || 'Order Delay Alert');
            const body = isAr
              ? String(msg.payload?.bodyAr || msg.payload?.messageAr || '')
              : String(msg.payload?.bodyEn || msg.payload?.messageEn || '');
            bridge?.notify(title, body);
            setWsTick((n) => n + 1);
          } else if (msg.event === 'notification:created') {
            const severity = String(msg.payload?.severity || '').toUpperCase();
            if (severity === 'URGENT' || severity === 'CRITICAL') {
              const title = isAr
                ? String(msg.payload?.titleAr || 'تنبيه وِصَال')
                : String(msg.payload?.titleEn || 'WESAL Alert');
              const body = isAr
                ? String(msg.payload?.bodyAr || '')
                : String(msg.payload?.bodyEn || '');
              bridge?.notify(title, body);
            }
            setWsTick((n) => n + 1);
          } else if (msg.event === 'session:revoked' || (msg.event === 'user:updated' && msg.payload?.isActive === false && Number(msg.payload?.userId) === user?.id)) {
            clearSessionState();
            setError(t('تم إيقاف حسابك مؤقتاً من قبل الإدارة.', 'Your account was suspended by an administrator.'));
          } else if (msg.event === 'user:logged_in') {
            const name = String(msg.payload?.fullName || msg.payload?.email || '');
            const role = String(msg.payload?.roleCode || '').toUpperCase();
            if (role === 'CUSTOMER' || role === 'DRIVER' || role === 'MERCHANT') {
              setStatusMsg(isAr ? `دخل ${role === 'DRIVER' ? 'مندوب' : role === 'MERCHANT' ? 'تاجر' : 'عميل'} الآن: ${name}` : `${role} signed in: ${name}`);
            }
            setWsTick((n) => n + 1);
          } else if (
            msg.event === 'order:status_changed' ||
            msg.event === 'driver:location_updated' ||
            msg.event === 'order:reassigned' ||
            msg.event === 'order:message_created' ||
            msg.event === 'kyc:updated' ||
            msg.event === 'catalog:updated' ||
            msg.event === 'presence:updated' ||
            msg.event === 'user:registered' ||
            msg.event === 'user:updated' ||
            msg.event === 'notification:read' ||
            msg.event === 'notification:preferences_updated'
          ) {
            setWsTick((n) => n + 1);
          }
        } catch {
          // Ignore malformed WS frame
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (pingTimer) clearInterval(pingTimer);
      socket?.close();
      wsRef.current = null;
    };
  }, [token, serverUrl, t, isAr, user?.id, clearSessionState]);

  const handleSignOut = async () => {
    if (token) {
      await apiCall('/api/auth/logout', 'POST', {}).catch(() => {});
    }
    clearSessionState();
    setStatusMsg('');
    setError('');
  };

  const handleToggleLockSetting = () => {
    const next = !lockEnabled;
    setLockEnabled(next);
    try {
      localStorage.setItem(STORAGE_LOCK_ENABLED_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
    setStatusMsg(
      next
        ? t('تم تفعيل قفل الأمان عند تشغيل البرنامج', 'Security unlock gate enabled on launch')
        : t('تم إيقاف قفل الأمان التلقائي', 'Launch security lock disabled'),
    );
  };

  const handleUnlockWithPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !unlockPassword) return;
    setUnlockBusy(true);
    setError('');
    try {
      const res = await apiCall<{ token: string; user: DesktopAuthUser }>('/api/auth/login', 'POST', {
        email: user.email,
        password: unlockPassword,
        expectedPortal: 'DESKTOP',
      });
      setToken(res.token);
      setUser(res.user);
      setIsLocked(false);
      setUnlockPassword('');
      localStorage.setItem(
        STORAGE_AUTH_KEY,
        JSON.stringify({ token: res.token, user: res.user, savedAt: Date.now() }),
      );
      setStatusMsg(t('تم فتح الجلسة بنجاح', 'Workspace unlocked'));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUnlockBusy(false);
    }
  };

  const selectLanguageWizard = (chosen: Lang) => {
    setLang(chosen);
    setShowLangWizard(false);
    try {
      localStorage.setItem(STORAGE_LANG_KEY, chosen);
      localStorage.setItem(STORAGE_LANG_CHOSEN_KEY, '1');
    } catch {
      // ignore
    }
  };

  const isMerchantRole = user?.roleCode === 'MERCHANT' || user?.roleCode === 'MERCHANT_STAFF';
  const isSuperAdmin = user?.roleCode === 'SUPER_ADMIN';

  return (
    <div
      style={{
        minHeight: '100vh',
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        background: theme.bg,
        color: theme.text,
      }}
    >
      <header
        style={{
          padding: '12px 24px',
          borderBottom: `1px solid ${theme.border}`,
          background: theme.surface,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexShrink: 0,
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 16, color: theme.accent }}>
            <span>وِصَال | WESAL Desktop</span>
            <span style={{ fontWeight: 500, fontSize: 13, color: theme.textMuted }}>
              ·{' '}
              {!user
                ? t('وحدة التحكم والإدارة المكتبية', 'Management Console')
                : isMerchantRole
                  ? t('بوابة التاجر والمطبخ (KDS)', 'Merchant & Kitchen Console')
                  : adminViewMode === 'sysadmin' && isSuperAdmin
                    ? t('إدارة النظام والبنية التحتية', 'System Administration')
                    : t('إدارة العمليات المركزية', 'Operations Admin Console')}
            </span>
          </div>

          {user && !isLocked && isSuperAdmin && (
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
                  border: `1px solid ${theme.border}`,
                  background: adminViewMode === 'admin' ? theme.accent : theme.surfaceAlt,
                  color: adminViewMode === 'admin' ? theme.accentText : theme.text,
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
                  border: `1px solid ${theme.border}`,
                  background: adminViewMode === 'sysadmin' ? theme.accent : theme.surfaceAlt,
                  color: adminViewMode === 'sysadmin' ? theme.accentText : theme.text,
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

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {user && (
            <span style={{ fontSize: 12, color: theme.textMuted }} title={serverUrl}>
              {user.fullName} ({user.roleCode}) · {wsConnected ? '● Live' : '○ Sync'} ·{' '}
              <strong
                style={{
                  color: serverUrl.includes('mawasil-ultimate-enterprise-ecosystem.ai.studio')
                    ? '#10B981'
                    : '#F59E0B',
                }}
              >
                {serverUrl.includes('mawasil-ultimate-enterprise-ecosystem.ai.studio')
                  ? t('الإنتاج', 'PROD')
                  : serverUrl.replace(/^https?:\/\//i, '').slice(0, 26)}
              </strong>
            </span>
          )}
          <button
            type="button"
            onClick={() => setSupportModalOpen(true)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              padding: '6px 10px',
              background: theme.surfaceAlt,
              border: `1px solid ${theme.border}`,
              color: theme.accent,
              borderRadius: 6,
              cursor: 'pointer',
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            <Headphones size={13} />
            <span>{t('الدعم الفني', 'Support')}</span>
          </button>
          {user && (
            <button
              type="button"
              onClick={handleToggleLockSetting}
              title={t('قفل/فتح تلقائي عند التشغيل', 'Toggle launch lock')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                padding: '6px 10px',
                background: lockEnabled ? theme.accentSoft : theme.surfaceAlt,
                border: `1px solid ${lockEnabled ? theme.accent : theme.border}`,
                color: lockEnabled ? theme.accent : theme.text,
                borderRadius: 6,
                cursor: 'pointer',
                fontSize: 12,
              }}
            >
              {lockEnabled ? <Lock size={13} /> : <Unlock size={13} />}
              <span>{lockEnabled ? t('القفل مفعّل', 'Lock On') : t('قفل الأمان', 'Quick Lock')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setThemeMode(themeMode === 'dark' ? 'light' : 'dark')}
            aria-label={t('تبديل المظهر', 'Toggle theme')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              padding: '6px 10px',
              background: theme.surfaceAlt,
              border: `1px solid ${theme.border}`,
              color: theme.text,
              borderRadius: 6,
              cursor: 'pointer',
              fontSize: 12,
            }}
          >
            {themeMode === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
            <span>{themeMode === 'dark' ? t('نهاري', 'Light') : t('ليلي', 'Dark')}</span>
          </button>
          <button
            type="button"
            onClick={() => setLang(isAr ? 'en' : 'ar')}
            style={{
              padding: '6px 12px',
              background: 'transparent',
              border: `1px solid ${theme.border}`,
              color: theme.text,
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
                background: theme.dangerBg,
                border: 'none',
                color: theme.dangerText,
                borderRadius: 6,
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              {t('تسجيل الخروج', 'Sign Out')}
            </button>
          )}
        </div>
      </header>

      {(error || statusMsg) && (
        <div
          style={{
            padding: '9px 24px',
            background: error ? theme.dangerBg : theme.successBg,
            color: error ? theme.dangerText : theme.successText,
            fontSize: 12,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontWeight: 600,
          }}
        >
          <span>{error || statusMsg}</span>
          <button
            type="button"
            onClick={() => {
              setError('');
              setStatusMsg('');
            }}
            style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: 14 }}
          >
            ✕
          </button>
        </div>
      )}

      {!token || !user ? (
        <AuthPanel
          lang={lang}
          theme={theme}
          apiCall={apiCall}
          onAuthenticated={(tok, usr, rememberMe) => {
            setError('');
            setToken(tok);
            setUser(usr);
            setAdminViewMode('admin');
            setIsLocked(false);
            setSessionEpoch((n) => n + 1);
            try {
              if (rememberMe) {
                localStorage.setItem(
                  STORAGE_AUTH_KEY,
                  JSON.stringify({ token: tok, user: usr, savedAt: Date.now() }),
                );
              } else {
                localStorage.removeItem(STORAGE_AUTH_KEY);
              }
            } catch {
              // ignore
            }
            setStatusMsg(t('تم تسجيل الدخول إلى وِصَال بنجاح', 'Signed in to WESAL successfully'));
          }}
        />
      ) : isLocked ? (
        <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <form
            onSubmit={handleUnlockWithPassword}
            style={{
              width: '100%',
              maxWidth: 420,
              background: theme.surface,
              border: `1px solid ${theme.border}`,
              borderRadius: 16,
              padding: 28,
              display: 'grid',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Lock size={22} color={theme.accent} />
              <div>
                <h2 style={{ margin: 0, fontSize: 18 }}>{t('جلسة وِصَال مقفلة', 'WESAL Session Locked')}</h2>
                <div style={{ fontSize: 12, color: theme.textMuted }}>{user.fullName} ({user.email})</div>
              </div>
            </div>
            <input
              type="password"
              required
              value={unlockPassword}
              onChange={(e) => setUnlockPassword(e.target.value)}
              placeholder={t('أدخل كلمة المرور لفتح الجلسة', 'Enter your password to unlock')}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 8,
                border: `1px solid ${theme.border}`,
                background: theme.bg,
                color: theme.text,
                fontSize: 13,
                boxSizing: 'border-box',
              }}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="submit"
                disabled={unlockBusy}
                style={{
                  flex: 1,
                  padding: '11px 16px',
                  borderRadius: 8,
                  background: theme.accentHover,
                  color: theme.accentText,
                  fontWeight: 700,
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                {unlockBusy ? t('جاري التحقق...', 'Unlocking...') : t('فتح الجلسة', 'Unlock')}
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                style={{
                  padding: '11px 14px',
                  borderRadius: 8,
                  background: theme.surfaceAlt,
                  color: theme.text,
                  border: `1px solid ${theme.border}`,
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                {t('تبديل الحساب', 'Switch Account')}
              </button>
            </div>
          </form>
        </main>
      ) : isMerchantRole ? (
        <MerchantWorkspace
          key={`merchant-${sessionEpoch}`}
          lang={lang}
          theme={theme}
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
          key={`sysadmin-${sessionEpoch}`}
          lang={lang}
          theme={theme}
          apiCall={apiCall}
          onStatus={(m) => {
            setError('');
            setStatusMsg(m);
          }}
          onError={setError}
        />
      ) : (
        <AdminWorkspace
          key={`admin-${sessionEpoch}`}
          lang={lang}
          theme={theme}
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

      {showLangWizard && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.68)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            zIndex: 60,
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 420,
              background: theme.surface,
              border: `1px solid ${theme.accent}`,
              borderRadius: 16,
              padding: 24,
              display: 'grid',
              gap: 14,
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: 18, fontWeight: 800, color: theme.accent }}>وِصَال | WESAL Desktop</div>
            <div style={{ fontSize: 14, fontWeight: 600 }}>اختر لغة الواجهة المفضلة / Choose Interface Language</div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                onClick={() => selectLanguageWizard('ar')}
                style={{
                  flex: 1,
                  padding: '12px 14px',
                  borderRadius: 10,
                  background: theme.accentHover,
                  color: theme.accentText,
                  fontWeight: 800,
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 14,
                }}
              >
                العربية (RTL)
              </button>
              <button
                type="button"
                onClick={() => selectLanguageWizard('en')}
                style={{
                  flex: 1,
                  padding: '12px 14px',
                  borderRadius: 10,
                  background: theme.surfaceAlt,
                  color: theme.text,
                  fontWeight: 700,
                  border: `1px solid ${theme.border}`,
                  cursor: 'pointer',
                  fontSize: 14,
                }}
              >
                English (LTR)
              </button>
            </div>
          </div>
        </div>
      )}

      {supportModalOpen && (
        <div
          onClick={() => setSupportModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.62)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            zIndex: 55,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 460,
              background: theme.surface,
              border: `1px solid ${theme.border}`,
              borderRadius: 16,
              padding: 22,
              display: 'grid',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 16, color: theme.accent }}>
                {t('الدعم الفني لمنظومة وِصَال', 'WESAL Technical Support')}
              </strong>
              <button
                type="button"
                onClick={() => setSupportModalOpen(false)}
                style={{ background: 'transparent', border: 'none', color: theme.textMuted, cursor: 'pointer', fontSize: 16 }}
              >
                ✕
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.7 }}>
              {isAr ? MAMARI_SUPPORT.creditAr : MAMARI_SUPPORT.creditEn}
            </p>
            <div
              style={{
                padding: 12,
                borderRadius: 10,
                background: theme.surfaceAlt,
                border: `1px solid ${theme.border}`,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span style={{ fontSize: 13, fontWeight: 700 }} dir="ltr">{MAMARI_SUPPORT.phoneDisplay}</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => openDesktopExternal(MAMARI_SUPPORT.telUrl)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '7px 12px',
                    borderRadius: 8,
                    background: theme.accentHover,
                    color: theme.accentText,
                    fontWeight: 700,
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 12,
                  }}
                >
                  <PhoneCall size={13} />
                  <span>{t('اتصال', 'Call')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openDesktopExternal(MAMARI_SUPPORT.whatsappUrl)}
                  style={{
                    padding: '7px 12px',
                    borderRadius: 8,
                    background: '#15803D',
                    color: '#FFFFFF',
                    fontWeight: 700,
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 12,
                  }}
                >
                  WhatsApp
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
