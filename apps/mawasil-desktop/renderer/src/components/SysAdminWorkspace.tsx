import React, { useCallback, useEffect, useState } from 'react';
import { Activity, AlertTriangle, HardDriveDownload, KeyRound, Play, Server, ShieldAlert, Smartphone } from 'lucide-react';
import { ApiCallFn, DesktopTheme, Lang } from '../types';

type SysTab = 'health' | 'sessions' | 'security' | 'errors' | 'backups' | 'providers';

interface SysAdminWorkspaceProps {
  lang: Lang;
  theme: DesktopTheme;
  apiCall: ApiCallFn;
  onStatus: (msg: string) => void;
  onError: (msg: string) => void;
}

export function SysAdminWorkspace({ lang, theme, apiCall, onStatus, onError }: SysAdminWorkspaceProps) {
  const isAr = lang === 'ar';
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [tab, setTab] = useState<SysTab>('health');
  const [overview, setOverview] = useState<{
    server: { nodeVersion: string; platform: string; uptimeSeconds: number; rssMb: number; heapUsedMb: number; wsClients: number };
    database: { connected: boolean; latencyMs: number; tables: { users: number; stores: number; orders: number; drivers: number } };
    security: { activeSessions: number; failedLogins24h: number };
    errorsCount: number;
    jobs: Array<{ id: number; jobName: string; lastRunAt: string | null; status: string }>;
    backups: Array<{ id: number; checksum: string; summaryJson?: { orders?: number; stores?: number; sizeBytes?: number }; createdAt: string }>;
    maintenanceMode: { enabled: boolean; messageAr?: string; messageEn?: string };
    appVersions: {
      customerAndroid?: { version?: string; buildCode?: number; downloadUrl?: string };
      driverAndroid?: { version?: string; buildCode?: number; downloadUrl?: string };
      mobileAndroid?: { version?: string; buildCode?: number; downloadUrl?: string };
      desktopWindows?: { version?: string; build?: number; downloadUrl?: string };
      webPortal?: { version?: string };
    };
  } | null>(null);

  const [sessions, setSessions] = useState<Array<{ id: number; email: string; fullName: string; portal: string; ipAddress: string; createdAt: string; revokedAt: string | null }>>([]);
  const [attempts, setAttempts] = useState<Array<{ id: number; email: string; ipAddress: string; success: boolean; reason: string; createdAt: string }>>([]);
  const [errorsList, setErrorsList] = useState<Array<{ id: number; method: string; route: string; statusCode: number; message: string; createdAt: string }>>([]);
  const [providers, setProviders] = useState<{
    smsOtp: { configured: boolean; providerName: string; senderId: string };
    maps: { configured: boolean; providerName: string; googleMapsConfigured: boolean };
    paymentGateway: { configured: boolean; providerName: string };
    emailSmtp: { configured: boolean; fromAddress: string };
    firebasePush: { configured: boolean };
  } | null>(null);

  const [maintForm, setMaintForm] = useState({ enabled: false, messageAr: '', messageEn: '' });
  const [providerForm, setProviderForm] = useState({
    smsProviderName: '',
    smsSenderId: '',
    mapsProviderName: 'OpenStreetMap + Leaflet',
    paymentProviderName: 'COD + Internal Wallet',
    smtpFrom: '',
  });
  const [versionsForm, setVersionsForm] = useState({
    customerVersion: '2.4.0',
    customerBuildCode: '5',
    customerUrl: '',
    driverVersion: '2.4.0',
    driverBuildCode: '5',
    driverUrl: '',
    desktopVersion: '2.4.0',
    desktopBuild: '5',
    desktopUrl: '',
  });
  const [verifyBackupInput, setVerifyBackupInput] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [ov, sess, att, errs, prov] = await Promise.all([
        apiCall<NonNullable<typeof overview>>('/api/sysadmin/overview'),
        apiCall<{ sessions: typeof sessions }>('/api/sysadmin/sessions'),
        apiCall<{ attempts: typeof attempts }>('/api/sysadmin/login-attempts'),
        apiCall<{ errors: typeof errorsList }>('/api/sysadmin/errors'),
        apiCall<{ providers: NonNullable<typeof providers> }>('/api/sysadmin/providers'),
      ]);
      setOverview(ov);
      setSessions(sess.sessions ?? []);
      setAttempts(att.attempts ?? []);
      setErrorsList(errs.errors ?? []);
      setProviders(prov.providers);
      setMaintForm({
        enabled: Boolean(ov.maintenanceMode?.enabled),
        messageAr: ov.maintenanceMode?.messageAr || '',
        messageEn: ov.maintenanceMode?.messageEn || '',
      });
      setProviderForm({
        smsProviderName: prov.providers.smsOtp.providerName,
        smsSenderId: prov.providers.smsOtp.senderId,
        mapsProviderName: prov.providers.maps.providerName,
        paymentProviderName: prov.providers.paymentGateway.providerName,
        smtpFrom: prov.providers.emailSmtp.fromAddress,
      });
      const vRaw = ov.appVersions as Record<string, any> | undefined;
      const c = vRaw?.customerAndroid || vRaw?.mobileAndroid || {};
      const dr = vRaw?.driverAndroid || vRaw?.mobileAndroid || {};
      const d = vRaw?.desktopWindows || vRaw?.windowsDesktop || {};
      setVersionsForm({
        customerVersion: c.version || '2.4.0',
        customerBuildCode: String(c.buildCode || c.build || 5),
        customerUrl: c.downloadUrl || c.apkUrl || '',
        driverVersion: dr.version || '2.4.0',
        driverBuildCode: String(dr.buildCode || dr.build || 5),
        driverUrl: dr.downloadUrl || dr.apkUrl || '',
        desktopVersion: d.version || '2.4.0',
        desktopBuild: String(d.build || 5),
        desktopUrl: d.downloadUrl || d.installerUrl || '',
      });
    } catch (err) {
      onError((err as Error).message);
    }
  }, [apiCall, onError]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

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

  const navItems: Array<{ id: SysTab; ar: string; en: string; Icon: typeof Server }> = [
    { id: 'health', ar: 'صحة الخادم والصيانة', en: 'Health & Maintenance', Icon: Server },
    { id: 'sessions', ar: 'الجلسات النشطة', en: 'Active Sessions', Icon: KeyRound },
    { id: 'security', ar: 'محاولات الدخول', en: 'Login Attempts', Icon: ShieldAlert },
    { id: 'errors', ar: 'سجل أخطاء الخادم', en: 'System Error Logs', Icon: AlertTriangle },
    { id: 'backups', ar: 'النسخ الاحتياطي والمهام', en: 'Backups & Jobs', Icon: HardDriveDownload },
    { id: 'providers', ar: 'المزودون والإصدارات', en: 'Providers & Versions', Icon: Smartphone },
  ];

  return (
    <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
      <aside style={{ width: 235, borderInlineEnd: `1px solid ${theme.border}`, padding: 16, display: 'grid', gap: 6, alignContent: 'start', background: theme.surface }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: theme.accent, padding: '4px 8px', textTransform: 'uppercase' }}>
          {t('إدارة البنية التحتية — وِصَال', 'WESAL Infrastructure Control')}
        </div>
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
      </aside>

      <main style={{ flex: 1, padding: 24, overflowY: 'auto', display: 'grid', gap: 16, alignContent: 'start' }}>
        {tab === 'health' && overview && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
              <div style={cardStyle}>
                <div style={{ fontSize: 11, color: theme.textMuted }}>{t('استجابة قاعدة البيانات', 'DB Latency')}</div>
                <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: overview.database.connected ? '#10B981' : '#EF4444' }}>
                  {overview.database.connected ? `${overview.database.latencyMs} ms` : t('غير متصل', 'Offline')}
                </div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: 11, color: theme.textMuted }}>{t('عملاء WebSocket', 'WS Clients')}</div>
                <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>{overview.server.wsClients}</div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: 11, color: theme.textMuted }}>{t('استهلاك الذاكرة', 'Memory RSS')}</div>
                <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>{overview.server.rssMb} MB</div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: 11, color: theme.textMuted }}>{t('الجلسات النشطة / محاولات فاشلة', 'Sessions / Failed Logins')}</div>
                <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>
                  {overview.security.activeSessions} / {overview.security.failedLogins24h}
                </div>
              </div>
            </div>

            <div style={cardStyle}>
              <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Activity size={16} color={theme.accent} />
                {t('وضع الصيانة المجدولة للنظام', 'Scheduled Maintenance Mode')}
              </h3>
              <div style={{ display: 'grid', gap: 10 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={maintForm.enabled}
                    onChange={(e) => setMaintForm({ ...maintForm, enabled: e.target.checked })}
                  />
                  <span>{t('تفعيل وضع الصيانة (يمنع الطلبات الجديدة مؤقتاً)', 'Enable Maintenance Mode (pauses new customer orders)')}</span>
                </label>
                <input
                  value={maintForm.messageAr}
                  onChange={(e) => setMaintForm({ ...maintForm, messageAr: e.target.value })}
                  placeholder={t('رسالة الصيانة بالعربية', 'Maintenance Message (AR)')}
                  style={inputStyle}
                />
                <input
                  value={maintForm.messageEn}
                  onChange={(e) => setMaintForm({ ...maintForm, messageEn: e.target.value })}
                  placeholder={t('رسالة الصيانة بالإنجليزية', 'Maintenance Message (EN)')}
                  style={inputStyle}
                />
                <button
                  type="button"
                  onClick={async () => {
                    await apiCall('/api/sysadmin/maintenance', 'POST', maintForm);
                    await loadAll();
                    onStatus(t('تم تحديث حالة وضع الصيانة', 'Maintenance mode updated'));
                  }}
                  style={{ width: 'fit-content', padding: '9px 16px', background: maintForm.enabled ? '#DC2626' : '#15803D', color: '#fff', fontWeight: 700, border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 12 }}
                >
                  {t('حفظ وتطبيق حالة الصيانة', 'Save Maintenance State')}
                </button>
              </div>
            </div>
          </>
        )}

        {tab === 'sessions' && (
          <div style={{ display: 'grid', gap: 10 }}>
            <h3 style={{ margin: 0 }}>{t('الجلسات النشطة والمسجلة', 'Active & Recorded Sessions')} ({sessions.length})</h3>
            {sessions.map((s) => (
              <div key={s.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                <div>
                  <strong>{s.fullName}</strong> ({s.email}) · {s.portal} · IP: {s.ipAddress || '—'} ·{' '}
                  {s.revokedAt ? <span style={{ color: '#EF4444' }}>{t('ملغاة', 'Revoked')}</span> : <span style={{ color: '#10B981' }}>{t('نشطة', 'Active')}</span>}
                </div>
                {!s.revokedAt && (
                  <button
                    type="button"
                    onClick={async () => {
                      await apiCall(`/api/sysadmin/sessions/${s.id}/revoke`, 'POST', {});
                      await loadAll();
                      onStatus(t(`تم إنهاء الجلسة #${s.id}`, `Revoked session #${s.id}`));
                    }}
                    style={{ padding: '6px 12px', background: '#991B1B', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11 }}
                  >
                    {t('إنهاء فوري', 'Revoke')}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'security' && (
          <div style={{ display: 'grid', gap: 8 }}>
            <h3 style={{ margin: 0 }}>{t('سجل محاولات الدخول والأمان', 'Login Attempts & Brute-Force Audit')}</h3>
            {attempts.map((a) => (
              <div key={a.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span>
                  <strong>{a.email}</strong> · IP: {a.ipAddress || '—'} · {a.reason}
                </span>
                <span style={{ color: a.success ? '#10B981' : '#EF4444', fontWeight: 700 }}>
                  {a.success ? 'SUCCESS' : 'FAILED'}
                </span>
              </div>
            ))}
          </div>
        )}

        {tab === 'errors' && (
          <div style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>{t('سجل أخطاء الخادم', 'System Error Logs')} ({errorsList.length})</h3>
              <button
                type="button"
                onClick={async () => {
                  await apiCall('/api/sysadmin/errors/clear', 'POST', {});
                  await loadAll();
                  onStatus(t('تم مسح سجل الأخطاء', 'Error logs cleared'));
                }}
                style={{ padding: '7px 14px', background: theme.surfaceAlt, color: theme.text, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
              >
                {t('تنظيف السجل', 'Clear Error Logs')}
              </button>
            </div>
            {errorsList.length === 0 ? (
              <div style={cardStyle}>{t('لا توجد أخطاء مسجلة حالياً.', 'No error logs recorded.')}</div>
            ) : (
              errorsList.map((e) => (
                <div key={e.id} style={cardStyle}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#EF4444' }}>
                    [{e.statusCode}] {e.method} {e.route}
                  </div>
                  <div style={{ fontSize: 12, marginTop: 4 }}>{e.message}</div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'backups' && overview && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={cardStyle}>
              <h3 style={{ marginTop: 0 }}>{t('المهام المجدولة للنظام', 'Scheduled System Jobs')}</h3>
              <div style={{ display: 'grid', gap: 8 }}>
                {overview.jobs.map((job) => (
                  <div key={job.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 10, background: theme.bg, borderRadius: 8, fontSize: 12 }}>
                    <div>
                      <strong>{job.jobName}</strong> · {job.status} · {job.lastRunAt ? new Date(job.lastRunAt).toLocaleString() : t('لم يعمل بعد', 'Never run')}
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiCall(`/api/sysadmin/jobs/${job.jobName}/run`, 'POST', {});
                        await loadAll();
                        onStatus(t(`تم تشغيل المهمة ${job.jobName}`, `Executed job ${job.jobName}`));
                      }}
                      style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer' }}
                    >
                      <Play size={13} />
                      <span>{t('تشغيل الآن', 'Run Now')}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h3 style={{ margin: 0 }}>{t('النسخ الاحتياطية المشفرة (SHA-256)', 'SHA-256 Verified Backups')}</h3>
                <button
                  type="button"
                  onClick={async () => {
                    await apiCall('/api/sysadmin/backups/create', 'POST', {});
                    await loadAll();
                    onStatus(t('تم إنشاء نسخة احتياطية جديدة', 'Backup snapshot created'));
                  }}
                  style={{ padding: '8px 14px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
                >
                  {t('إنشاء نسخة احتياطية الآن', 'Create Snapshot')}
                </button>
              </div>
              {overview.backups.map((b) => (
                <div key={b.id} style={{ padding: 10, borderBottom: `1px solid ${theme.border}`, fontSize: 12 }}>
                  #{b.id} · {new Date(b.createdAt).toLocaleString()} · {b.summaryJson?.orders ?? 0} {t('طلب', 'orders')} ·{' '}
                  {b.summaryJson?.stores ?? 0} {t('متجر', 'stores')} · SHA256: <code>{b.checksum}</code>
                </div>
              ))}
              <div style={{ marginTop: 12, display: 'grid', gap: 8 }}>
                <textarea
                  value={verifyBackupInput}
                  onChange={(e) => setVerifyBackupInput(e.target.value)}
                  placeholder={t('الصق JSON النسخة الاحتياطية مع حقل checksum للتحقق من سلامتها...', 'Paste backup JSON with checksum field to verify integrity...')}
                  rows={3}
                  style={{ ...inputStyle, width: '100%', boxSizing: 'border-box' }}
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const parsed = JSON.parse(verifyBackupInput);
                      const res = await apiCall<{ valid: boolean }>('/api/sysadmin/backups/verify', 'POST', parsed);
                      onStatus(res.valid ? t('تطابق التوقيع الرقمي للنسخة الاحتياطية ✓', 'Backup checksum verified valid ✓') : t('فشل التحقق من التوقيع ✕', 'Checksum mismatch ✕'));
                    } catch (err) {
                      onError((err as Error).message);
                    }
                  }}
                  style={{ width: 'fit-content', padding: '7px 14px', background: theme.surfaceAlt, color: theme.text, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
                >
                  {t('تحقق من سلامة النسخة (SHA-256)', 'Verify Snapshot Integrity')}
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'providers' && (
          <div style={{ display: 'grid', gap: 16 }}>
            <div style={cardStyle}>
              <h3 style={{ marginTop: 0 }}>{t('تكامل المزودين الخارجيين', 'External Service Providers')}</h3>
              {providers && (
                <div style={{ fontSize: 12, color: theme.textMuted, marginBottom: 10 }}>
                  SMS: {providers.smsOtp.providerName} · Maps: {providers.maps.providerName} · Payment: {providers.paymentGateway.providerName}
                </div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <input value={providerForm.smsProviderName} onChange={(e) => setProviderForm({ ...providerForm, smsProviderName: e.target.value })} placeholder="SMS OTP Provider" style={inputStyle} />
                <input value={providerForm.smsSenderId} onChange={(e) => setProviderForm({ ...providerForm, smsSenderId: e.target.value })} placeholder="SMS Sender ID" style={inputStyle} />
                <input value={providerForm.mapsProviderName} onChange={(e) => setProviderForm({ ...providerForm, mapsProviderName: e.target.value })} placeholder="Maps Provider" style={inputStyle} />
                <input value={providerForm.paymentProviderName} onChange={(e) => setProviderForm({ ...providerForm, paymentProviderName: e.target.value })} placeholder="Payment Gateway" style={inputStyle} />
                <input value={providerForm.smtpFrom} onChange={(e) => setProviderForm({ ...providerForm, smtpFrom: e.target.value })} placeholder="SMTP From Email" style={inputStyle} />
              </div>
              <button
                type="button"
                onClick={async () => {
                  await apiCall('/api/sysadmin/providers', 'POST', providerForm);
                  await loadAll();
                  onStatus(t('تم حفظ إعدادات المزودين', 'Providers saved'));
                }}
                style={{ marginTop: 10, padding: '8px 14px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
              >
                {t('حفظ إعدادات المزودين', 'Save Providers')}
              </button>
            </div>

            <div style={cardStyle}>
              <h3 style={{ marginTop: 0 }}>{t('إدارة إصدارات تطبيقات وِصَال وروابط التحميل', 'WESAL App Versions & Download Links')}</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: 10 }}>
                <input value={versionsForm.customerVersion} onChange={(e) => setVersionsForm({ ...versionsForm, customerVersion: e.target.value })} placeholder="Customer Version" style={inputStyle} />
                <input value={versionsForm.customerBuildCode} onChange={(e) => setVersionsForm({ ...versionsForm, customerBuildCode: e.target.value })} placeholder="Customer Build Code" style={inputStyle} />
                <input value={versionsForm.customerUrl} onChange={(e) => setVersionsForm({ ...versionsForm, customerUrl: e.target.value })} placeholder="WESAL-Customer.apk URL" style={inputStyle} />
                <input value={versionsForm.driverVersion} onChange={(e) => setVersionsForm({ ...versionsForm, driverVersion: e.target.value })} placeholder="Driver Version" style={inputStyle} />
                <input value={versionsForm.driverBuildCode} onChange={(e) => setVersionsForm({ ...versionsForm, driverBuildCode: e.target.value })} placeholder="Driver Build Code" style={inputStyle} />
                <input value={versionsForm.driverUrl} onChange={(e) => setVersionsForm({ ...versionsForm, driverUrl: e.target.value })} placeholder="WESAL-Driver.apk URL" style={inputStyle} />
                <input value={versionsForm.desktopVersion} onChange={(e) => setVersionsForm({ ...versionsForm, desktopVersion: e.target.value })} placeholder="Desktop Version" style={inputStyle} />
                <input value={versionsForm.desktopBuild} onChange={(e) => setVersionsForm({ ...versionsForm, desktopBuild: e.target.value })} placeholder="Desktop Build" style={inputStyle} />
                <input value={versionsForm.desktopUrl} onChange={(e) => setVersionsForm({ ...versionsForm, desktopUrl: e.target.value })} placeholder="WESAL-Desktop-Setup.exe URL" style={inputStyle} />
              </div>
              <button
                type="button"
                onClick={async () => {
                  await apiCall('/api/sysadmin/versions', 'PUT', {
                    customerAndroid: {
                      version: versionsForm.customerVersion,
                      buildCode: Number(versionsForm.customerBuildCode) || 5,
                      packageId: 'com.wesal.customer',
                      downloadUrl: versionsForm.customerUrl.trim() || undefined,
                    },
                    driverAndroid: {
                      version: versionsForm.driverVersion,
                      buildCode: Number(versionsForm.driverBuildCode) || 5,
                      packageId: 'com.wesal.driver',
                      downloadUrl: versionsForm.driverUrl.trim() || undefined,
                    },
                    desktopWindows: {
                      version: versionsForm.desktopVersion,
                      build: Number(versionsForm.desktopBuild) || 5,
                      packageId: 'com.wesal.desktop',
                      downloadUrl: versionsForm.desktopUrl.trim() || undefined,
                    },
                  });
                  await loadAll();
                  onStatus(t('تم تحديث إصدارات تطبيقات وِصَال بنجاح', 'WESAL app versions updated'));
                }}
                style={{ marginTop: 10, padding: '8px 14px', background: theme.accentHover, color: theme.accentText, fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
              >
                {t('تحديث الإصدارات', 'Update App Versions')}
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
