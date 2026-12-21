import React, { useCallback, useEffect, useState } from 'react';
import { ApiCallFn, DesktopTheme, formatMoneyDesktop, Lang } from '../types';

interface DesktopDispatchCenterProps {
  lang: Lang;
  theme: DesktopTheme;
  currency: string;
  apiCall: ApiCallFn;
  wsTick: number;
  onStatus: (msg: string) => void;
  onError: (msg: string) => void;
}

const EXCLUSION_LABELS: Record<string, { ar: string; en: string }> = {
  PREVIOUSLY_DECLINED_OR_EXPIRED: { ar: 'رفض/انتهى سابقاً', en: 'Declined / Expired' },
  OFFLINE: { ar: 'غير متصل', en: 'Offline' },
  NOT_VERIFIED: { ar: 'غير معتمد', en: 'Not Approved' },
  MAX_ACTIVE_TASKS: { ar: 'مشغول بمهام', en: 'Max Load' },
  WRONG_ZONE: { ar: 'خارج المنطقة', en: 'Wrong Zone' },
  MISSING_GPS: { ar: 'بلا إحداثيات', en: 'No GPS' },
  NO_RECENT_GPS: { ar: 'بلا توقيت GPS', en: 'No GPS Time' },
  STALE_GPS: { ar: 'GPS قديم', en: 'Stale GPS' },
  OUT_OF_RADIUS: { ar: 'خارج النطاق', en: 'Out of Radius' },
};

export function DesktopDispatchCenter({
  lang,
  theme,
  currency,
  apiCall,
  wsTick,
  onStatus,
  onError,
}: DesktopDispatchCenterProps) {
  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  const [overview, setOverview] = useState<Record<string, any> | null>(null);
  const [focusOrderId, setFocusOrderId] = useState<number | null>(null);
  const [selectedDriverMap, setSelectedDriverMap] = useState<Record<number, string>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [configDraft, setConfigDraft] = useState({
    mode: 'AUTO' as 'AUTO' | 'MANUAL',
    driverOfferTimeoutSec: 90,
    maxLocationAgeMins: 15,
    retryCooldownSec: 20,
    maxAutoRetries: 3,
  });

  const loadOverview = useCallback(async (orderIdParam?: number | null) => {
    try {
      const q = orderIdParam ? `?orderId=${orderIdParam}` : '';
      const data = await apiCall<Record<string, any>>(`/api/admin/dispatch/overview${q}`);
      setOverview(data);
      if (data?.config) setConfigDraft(data.config);
      if (!orderIdParam && data?.focusOrderId) setFocusOrderId(data.focusOrderId);
    } catch (err) {
      onError((err as Error).message);
    }
  }, [apiCall, onError]);

  useEffect(() => {
    loadOverview(focusOrderId);
  }, [loadOverview, focusOrderId, wsTick]);

  useEffect(() => {
    const offeredCount = overview?.queues?.offered?.length ?? 0;
    if (offeredCount === 0) return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [overview?.queues?.offered?.length]);

  const cardStyle: React.CSSProperties = {
    background: theme.surface,
    border: `1px solid ${theme.border}`,
    borderRadius: 10,
    padding: 16,
  };
  const inputStyle: React.CSSProperties = {
    padding: '7px 9px',
    borderRadius: 6,
    background: theme.bg,
    color: theme.text,
    border: `1px solid ${theme.border}`,
    fontSize: 12,
  };

  if (!overview) {
    return <div style={cardStyle}>{t('جاري تحميل مركز التوجيه الذكي...', 'Loading Dispatch Center...')}</div>;
  }

  const switchMode = async (mode: 'AUTO' | 'MANUAL') => {
    try {
      const res = await apiCall<{ config: typeof configDraft }>('/api/admin/dispatch/mode', 'POST', {
        ...configDraft,
        mode,
      });
      setConfigDraft(res.config);
      onStatus(mode === 'AUTO' ? t('تم تفعيل التوجيه التلقائي الذكي', 'AUTO Dispatch Enabled') : t('تم التحويل إلى التوجيه اليدوي', 'MANUAL Dispatch Enabled'));
      await loadOverview(focusOrderId);
    } catch (err) {
      onError((err as Error).message);
    }
  };

  const triggerOrder = async (orderId: number, driverId?: number, directAssign = false) => {
    try {
      const res = await apiCall<{ dispatched: boolean }>(`/api/admin/dispatch/orders/${orderId}/trigger`, 'POST', {
        driverId: driverId || undefined,
        directAssign,
      });
      if (res.dispatched) {
        onStatus(t(`تم تنفيذ التوجيه للطلب #${orderId}`, `Dispatched order #${orderId}`));
      } else {
        onError(t('لا يوجد مندوب مؤهل متصل ومحدّث GPS حالياً', 'No eligible driver with fresh GPS available'));
      }
      await loadOverview(focusOrderId);
    } catch (err) {
      onError((err as Error).message);
    }
  };

  const approvedDrivers: Array<Record<string, any>> = (overview.driversPool || []).filter(
    (d: Record<string, any>) => d.verificationStatus === 'APPROVED',
  );

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <strong>{t('وضع التوجيه النشط', 'Active Dispatch Mode')}</strong>
            <span style={{ padding: '3px 8px', borderRadius: 6, background: theme.accentHover, color: theme.accentText, fontSize: 11, fontWeight: 700 }}>
              {overview.config.mode}
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <button
              type="button"
              onClick={() => switchMode('AUTO')}
              style={{
                padding: 12,
                borderRadius: 8,
                cursor: 'pointer',
                textAlign: 'start',
                background: overview.config.mode === 'AUTO' ? theme.accentHover : theme.bg,
                color: overview.config.mode === 'AUTO' ? theme.accentText : theme.text,
                border: `1px solid ${theme.border}`,
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 12 }}>{t('تلقائي ذكي (AUTO)', 'Smart AUTO')}</div>
              <div style={{ fontSize: 11, opacity: 0.85 }}>{t('توجيه فوري لأقرب مندوب مؤهل', 'Auto-selects best driver')}</div>
            </button>
            <button
              type="button"
              onClick={() => switchMode('MANUAL')}
              style={{
                padding: 12,
                borderRadius: 8,
                cursor: 'pointer',
                textAlign: 'start',
                background: overview.config.mode === 'MANUAL' ? theme.accentHover : theme.bg,
                color: overview.config.mode === 'MANUAL' ? theme.accentText : theme.text,
                border: `1px solid ${theme.border}`,
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 12 }}>{t('يدوي (MANUAL)', 'Manual Mode')}</div>
              <div style={{ fontSize: 11, opacity: 0.85 }}>{t('بانتظار اختيار المدير للمندوب', 'Holds ready orders for Admin')}</div>
            </button>
          </div>
        </div>

        <div style={cardStyle}>
          <strong style={{ display: 'block', marginBottom: 10 }}>{t('معايير الجاهزية و GPS', 'Dispatch & GPS Policy')}</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
            <label style={{ fontSize: 11 }}>
              {t('مهلة العرض (ث)', 'Offer (s)')}
              <input type="number" style={{ ...inputStyle, width: '100%', marginTop: 4 }} value={configDraft.driverOfferTimeoutSec} onChange={(e) => setConfigDraft({ ...configDraft, driverOfferTimeoutSec: Number(e.target.value) })} />
            </label>
            <label style={{ fontSize: 11 }}>
              {t('عمر GPS (د)', 'GPS Max (m)')}
              <input type="number" style={{ ...inputStyle, width: '100%', marginTop: 4 }} value={configDraft.maxLocationAgeMins} onChange={(e) => setConfigDraft({ ...configDraft, maxLocationAgeMins: Number(e.target.value) })} />
            </label>
            <label style={{ fontSize: 11 }}>
              {t('إعادة المحاولة (ث)', 'Retry (s)')}
              <input type="number" style={{ ...inputStyle, width: '100%', marginTop: 4 }} value={configDraft.retryCooldownSec} onChange={(e) => setConfigDraft({ ...configDraft, retryCooldownSec: Number(e.target.value) })} />
            </label>
            <label style={{ fontSize: 11 }}>
              {t('أقصى محاولات', 'Retries')}
              <input type="number" style={{ ...inputStyle, width: '100%', marginTop: 4 }} value={configDraft.maxAutoRetries} onChange={(e) => setConfigDraft({ ...configDraft, maxAutoRetries: Number(e.target.value) })} />
            </label>
          </div>
          <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" onClick={async () => { await apiCall('/api/admin/dispatch/sweep-expired', 'POST'); await loadOverview(focusOrderId); }} style={{ padding: '6px 12px', background: theme.surfaceAlt, color: theme.accent, border: `1px solid ${theme.border}`, borderRadius: 6, cursor: 'pointer', fontSize: 11 }}>
              {t('فحص المنتهية', 'Sweep Expired')}
            </button>
            <button type="button" onClick={() => switchMode(configDraft.mode)} style={{ padding: '6px 12px', background: theme.accentHover, color: theme.accentText, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>
              {t('حفظ السياسة', 'Save Policy')}
            </button>
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
        <div style={cardStyle}><div style={{ fontSize: 11, color: theme.textMuted }}>{t('بانتظار التوجيه', 'Waiting')}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{overview.queues.waiting.length}</div></div>
        <div style={cardStyle}><div style={{ fontSize: 11, color: theme.textMuted }}>{t('عروض مرسلة', 'Offered')}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{overview.queues.offered.length}</div></div>
        <div style={cardStyle}><div style={{ fontSize: 11, color: theme.textMuted }}>{t('مقبولة ومسندة', 'Accepted')}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{overview.queues.accepted.length}</div></div>
        <div style={cardStyle}><div style={{ fontSize: 11, color: theme.textMuted }}>{t('مرفوضة / منتهية', 'Rejected / Expired')}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{overview.queues.declinedOrExpired.length}</div></div>
      </div>

      <div style={cardStyle}>
        <h3 style={{ marginTop: 0 }}>{t('الطلبات الجاهزة والعروض الجارية', 'Ready Orders & Active Offers')}</h3>
        {overview.queues.waiting.length === 0 && overview.queues.offered.length === 0 ? (
          <p style={{ fontSize: 12, color: theme.textMuted }}>{t('لا توجد طلبات جاهزة بانتظار التوجيه.', 'No ready orders waiting.')}</p>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {[...overview.queues.waiting, ...overview.queues.offered].map((ord: Record<string, any>) => {
              const drvId = selectedDriverMap[ord.id] ? Number(selectedDriverMap[ord.id]) : undefined;
              return (
                <div key={ord.id} style={{ padding: 12, borderRadius: 8, background: theme.bg, border: `1px solid ${focusOrderId === ord.id ? theme.accent : theme.border}`, display: 'grid', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <button type="button" onClick={() => setFocusOrderId(ord.id)} style={{ background: 'none', border: 'none', color: theme.text, fontWeight: 700, cursor: 'pointer', fontSize: 13 }}>
                      #{ord.orderNumber} · {isAr ? ord.storeNameAr : ord.storeNameEn}
                    </button>
                    <span style={{ fontSize: 11, color: theme.accent }}>
                      {ord.activeOffer
                        ? (() => {
                            const secs = ord.activeOffer.expiresAt
                              ? Math.max(0, Math.round((new Date(ord.activeOffer.expiresAt).getTime() - nowMs) / 1000))
                              : null;
                            return t(
                              `معروض على ${ord.activeOffer.driverName}${secs !== null ? ` (⏱ ${secs}ث)` : ''}`,
                              `Offered: ${ord.activeOffer.driverName}${secs !== null ? ` (⏱ ${secs}s)` : ''}`,
                            );
                          })()
                        : t('بانتظار مندوب', 'Needs Driver')}
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: theme.textMuted }}>
                    {ord.deliveryAddressText} · {formatMoneyDesktop(ord.totalAmount, lang, ord.currencyCode || currency)}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <select value={selectedDriverMap[ord.id] ?? ''} onChange={(e) => setSelectedDriverMap({ ...selectedDriverMap, [ord.id]: e.target.value })} style={{ ...inputStyle, flex: 1 }}>
                      <option value="">{t('توجيه تلقائي ذكي', 'Smart Auto Select')}</option>
                      {approvedDrivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.fullName} ({d.isOnline ? 'Online' : 'Offline'} · {d.gpsFresh ? 'GPS OK' : 'Stale GPS'})
                        </option>
                      ))}
                    </select>
                    <button type="button" onClick={() => triggerOrder(ord.id, drvId, false)} style={{ padding: '7px 12px', background: theme.accentHover, color: theme.accentText, border: 'none', borderRadius: 6, fontWeight: 700, cursor: 'pointer', fontSize: 12 }}>
                      {drvId ? t('إرسال عرض', 'Send Offer') : t('توجيه ذكي', 'Smart Auto')}
                    </button>
                    {drvId && (
                      <button type="button" onClick={() => triggerOrder(ord.id, drvId, true)} style={{ padding: '7px 12px', background: '#15803D', color: '#fff', border: 'none', borderRadius: 6, fontWeight: 700, cursor: 'pointer', fontSize: 12 }}>
                        {t('إسناد مباشر', 'Direct Assign')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div style={cardStyle}>
        <h3 style={{ marginTop: 0 }}>{t('أهلية المندوبين وحداثة GPS الفعلي', 'Driver Eligibility & GPS Freshness')}</h3>
        <div style={{ display: 'grid', gap: 8 }}>
          {(overview.driversPool || []).map((d: Record<string, any>) => {
            const reason = d.focusEvaluation?.reasonCode
              ? EXCLUSION_LABELS[d.focusEvaluation.reasonCode]?.[lang] ?? d.focusEvaluation.reasonCode
              : null;
            return (
              <div key={d.id} style={{ padding: 10, borderRadius: 8, background: theme.bg, border: `1px solid ${theme.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
                <div>
                  <strong>{d.fullName}</strong> · {d.vehicleType} · {d.isOnline ? t('متصل', 'Online') : t('غير متصل', 'Offline')} · {d.verificationStatus}
                  <div style={{ fontSize: 11, color: theme.textMuted }}>
                    GPS: {d.currentLat != null ? `${Number(d.currentLat).toFixed(4)}, ${Number(d.currentLng).toFixed(4)} (${d.locationAgeMinutes ?? '—'}m)` : t('غير متوفر', 'Missing')}
                    {d.focusEvaluation?.distanceKm != null ? ` · ${d.focusEvaluation.distanceKm.toFixed(1)} km / ~${d.focusEvaluation.etaMinutes}m ETA` : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ color: d.focusEvaluation?.eligible ? '#22C55E' : '#F59E0B', fontWeight: 700 }}>
                    {d.focusEvaluation?.eligible ? t('مؤهل', 'Eligible') : reason || t('غير متاح', 'Unavailable')}
                  </span>
                  {focusOrderId && d.verificationStatus === 'APPROVED' && (
                    <button type="button" onClick={() => triggerOrder(focusOrderId, d.id, true)} style={{ padding: '5px 10px', background: theme.accentHover, color: theme.accentText, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>
                      {t('إسناد', 'Assign')}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
