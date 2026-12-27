import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Navigation,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  Truck,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../lib/apiClient';
import { formatMoney } from '../core/i18n';

export interface DispatchConfigDto {
  mode: 'AUTO' | 'MANUAL';
  driverOfferTimeoutSec: number;
  maxLocationAgeMins: number;
  retryCooldownSec: number;
  maxAutoRetries: number;
}

export interface DispatchOrderItemDto {
  id: number;
  orderNumber: string;
  status: string;
  storeId: number | null;
  storeNameAr: string;
  storeNameEn: string;
  totalAmount: string;
  currencyCode: string;
  paymentMethod: string;
  deliveryAddressText: string;
  driverId: number | null;
  driverName: string | null;
  driverPhone: string | null;
  activeOffer: {
    id: number;
    driverId: number;
    driverName: string;
    distanceKm: number;
    createdAt?: string;
    expiresAt: string;
    elapsedSec?: number;
    remainingSec?: number;
    isSlow?: boolean;
  } | null;
}

export interface DispatchDriverPoolDto {
  id: number;
  userId: number;
  fullName: string;
  phone: string;
  vehicleType: string;
  verificationStatus: string;
  isOnline: boolean;
  currentLat: number | null;
  currentLng: number | null;
  lastLocationAt: string | null;
  locationAgeMinutes: number | null;
  gpsFresh: boolean;
  activeOrderCount: number;
  totalDeliveries: number;
  ratingAvg: string;
  focusEvaluation: {
    eligible: boolean;
    reasonCode: string | null;
    distanceKm: number | null;
    etaMinutes: number | null;
  } | null;
}

export interface DispatchOverviewDto {
  config: DispatchConfigDto;
  focusOrderId: number | null;
  queues: {
    waiting: DispatchOrderItemDto[];
    offered: DispatchOrderItemDto[];
    accepted: DispatchOrderItemDto[];
    declinedOrExpired: Array<{
      id: number;
      orderId: number;
      driverId: number;
      driverName: string;
      status: string;
      distanceKm: number;
      createdAt: string;
    }>;
  };
  driversPool: DispatchDriverPoolDto[];
  recentLogs: Array<{
    id: number;
    action: string;
    entityId: string;
    metadataJson: Record<string, unknown>;
    createdAt: string;
  }>;
}

interface DispatchControlCenterProps {
  lang: 'ar' | 'en';
  currency: string;
  wsTick?: number;
  onStatus?: (msg: string) => void;
  onError?: (msg: string) => void;
}

const EXCLUSION_LABELS: Record<string, { ar: string; en: string }> = {
  PREVIOUSLY_DECLINED_OR_EXPIRED: { ar: 'رفض/انتهى سابقاً', en: 'Declined / Expired' },
  OFFLINE: { ar: 'غير متصل', en: 'Offline' },
  NOT_VERIFIED: { ar: 'غير معتمد', en: 'Not Approved' },
  MAX_ACTIVE_TASKS: { ar: 'مشغول بمهام حالية', en: 'At Max Load' },
  WRONG_ZONE: { ar: 'خارج المنطقة', en: 'Wrong Zone' },
  MISSING_GPS: { ar: 'لا توجد إحداثيات', en: 'No GPS' },
  NO_RECENT_GPS: { ar: 'بلا توقيت GPS', en: 'No GPS Timestamp' },
  STALE_GPS: { ar: 'GPS قديم', en: 'Stale GPS' },
  OUT_OF_RADIUS: { ar: 'خارج النطاق', en: 'Out of Radius' },
};

export function DispatchControlCenter({
  lang,
  currency,
  wsTick = 0,
  onStatus,
  onError,
}: DispatchControlCenterProps) {
  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  const [overview, setOverview] = useState<DispatchOverviewDto | null>(null);
  const [focusOrderId, setFocusOrderId] = useState<number | null>(null);
  const [selectedDriverMap, setSelectedDriverMap] = useState<Record<number, string>>({});
  const [savingConfig, setSavingConfig] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<number | null>(null);
  const [configDraft, setConfigDraft] = useState<DispatchConfigDto>({
    mode: 'AUTO',
    driverOfferTimeoutSec: 90,
    maxLocationAgeMins: 15,
    retryCooldownSec: 20,
    maxAutoRetries: 3,
  });

  const onStatusRef = useRef(onStatus);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onStatusRef.current = onStatus;
    onErrorRef.current = onError;
  }, [onStatus, onError]);

  const loadOverview = useCallback(async (orderIdParam?: number | null) => {
    try {
      const q = orderIdParam ? `?orderId=${orderIdParam}` : '';
      const data = await apiRequest<DispatchOverviewDto>(`/api/admin/dispatch/overview${q}`);
      setOverview(data);
      setConfigDraft(data.config);
      if (!orderIdParam && data.focusOrderId) {
        setFocusOrderId(data.focusOrderId);
      }
    } catch (err) {
      onErrorRef.current?.((err as Error).message);
    }
  }, []);

  useEffect(() => {
    loadOverview(focusOrderId);
  }, [loadOverview, focusOrderId, wsTick]);

  const handleSaveMode = async (nextMode: 'AUTO' | 'MANUAL') => {
    setSavingConfig(true);
    try {
      const res = await apiRequest<{ config: DispatchConfigDto }>('/api/admin/dispatch/mode', {
        method: 'POST',
        body: { ...configDraft, mode: nextMode },
      });
      setConfigDraft(res.config);
      onStatus?.(
        nextMode === 'AUTO'
          ? t('تم تفعيل التوجيه التلقائي الذكي للمنظومة', 'Smart AUTO Dispatch Enabled')
          : t('تم التحويل إلى التوجيه اليدوي الكامل', 'Switched to MANUAL Dispatch Mode'),
      );
      await loadOverview(focusOrderId);
    } catch (err) {
      onError?.((err as Error).message);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveThresholds = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await apiRequest<{ config: DispatchConfigDto }>('/api/admin/dispatch/mode', {
        method: 'POST',
        body: configDraft,
      });
      setConfigDraft(res.config);
      onStatus?.(t('تم حفظ إعدادات التوجيه وصلاحية GPS بنجاح', 'Dispatch thresholds saved'));
      await loadOverview(focusOrderId);
    } catch (err) {
      onError?.((err as Error).message);
    } finally {
      setSavingConfig(false);
    }
  };

  const triggerDispatch = async (orderId: number, driverId?: number, directAssign = false) => {
    setBusyOrderId(orderId);
    try {
      const res = await apiRequest<{ dispatched: boolean }>(`/api/admin/dispatch/orders/${orderId}/trigger`, {
        method: 'POST',
        body: { driverId: driverId || undefined, directAssign },
      });
      if (res.dispatched) {
        onStatus?.(
          directAssign
            ? t(`تم إسناد الطلب #${orderId} مباشرة للمندوب`, `Order #${orderId} directly assigned`)
            : t(`تم توجيه الطلب #${orderId} للمندوب بنجاح`, `Dispatch offer sent for order #${orderId}`),
        );
      } else {
        onError?.(t('لا يوجد مندوب مؤهل متصل ومحدّث GPS حالياً لهذا الطلب', 'No eligible online driver with fresh GPS available'));
      }
      await loadOverview(focusOrderId);
    } catch (err) {
      onError?.((err as Error).message);
    } finally {
      setBusyOrderId(null);
    }
  };

  const sweepExpired = async () => {
    try {
      const res = await apiRequest<{ expiredOrderIds: number[]; cascadedCount: number }>('/api/admin/dispatch/sweep-expired', {
        method: 'POST',
      });
      onStatus?.(
        t(
          `تم فحص العروض المنتهية (${res.expiredOrderIds.length}) وإعادة توجيه ${res.cascadedCount}`,
          `Swept ${res.expiredOrderIds.length} expired offer(s), cascaded ${res.cascadedCount}`,
        ),
      );
      await loadOverview(focusOrderId);
    } catch (err) {
      onError?.((err as Error).message);
    }
  };

  if (!overview) {
    return (
      <div className="p-6 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] text-xs text-stone-500">
        {t('جاري تحميل مركز التوجيه الذكي...', 'Loading Smart Dispatch Control Center...')}
      </div>
    );
  }

  const eligibleCount = overview.driversPool.filter((d) => d.isOnline && d.verificationStatus === 'APPROVED' && d.gpsFresh).length;
  const approvedDrivers = overview.driversPool.filter((d) => d.verificationStatus === 'APPROVED');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Navigation className="w-5 h-5 text-[#D4AF37]" />
            <span>{t('مركز إدارة التوجيه الذكي واليدوي للطلبات', 'Smart & Manual Dispatch Control Center')}</span>
          </h1>
          <p className="text-xs text-stone-500 mt-1">
            {t(
              'التحكم الفوري في وضع التوجيه التلقائي واليدوي، متابعة صلاحية GPS للمندوبين، وحساب المسافة ووقت الوصول (ETA).',
              'Control AUTO/MANUAL dispatch mode, live GPS freshness, distance & ETA evaluation, and order assignment queues.',
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={sweepExpired}
            className="px-3 py-2 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#1C2128] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>{t('فحص المنتهية وتمريرها', 'Sweep Expired')}</span>
          </button>
          <button
            type="button"
            onClick={() => loadOverview(focusOrderId)}
            className="px-3 py-2 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t('تحديث حي', 'Refresh Live')}</span>
          </button>
        </div>
      </div>

      {/* Mode Switch + Thresholds */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold flex items-center gap-2">
              <Zap className="w-4 h-4 text-[#D4AF37]" />
              {t('وضع التوجيه النشط للمنصة', 'Active Platform Dispatch Mode')}
            </span>
            <span
              className={`px-2.5 py-1 rounded text-[11px] font-bold ${
                overview.config.mode === 'AUTO'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
              }`}
            >
              {overview.config.mode === 'AUTO' ? t('تلقائي ذكي AUTO', 'SMART AUTO') : t('يدوي بالكامل MANUAL', 'MANUAL OVERRIDE')}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => handleSaveMode('AUTO')}
              className={`p-3 rounded-xl border text-start cursor-pointer transition-colors ${
                overview.config.mode === 'AUTO'
                  ? 'border-[#D4AF37] bg-[#0D0E11] text-[#F8FAFC]'
                  : 'border-stone-200 dark:border-[#2A313C] hover:border-[#D4AF37]/60'
              }`}
            >
              <div className="text-xs font-bold text-[#D4AF37]">{t('التوجيه التلقائي الذكي (AUTO)', 'Smart Auto Dispatch')}</div>
              <div className="text-[11px] opacity-80 mt-1">
                {t('يختار أقرب مندوب متصل ومحدّث GPS تلقائياً عند جاهزية الطلب.', 'Automatically selects nearest eligible driver on Ready.')}
              </div>
            </button>

            <button
              type="button"
              disabled={savingConfig}
              onClick={() => handleSaveMode('MANUAL')}
              className={`p-3 rounded-xl border text-start cursor-pointer transition-colors ${
                overview.config.mode === 'MANUAL'
                  ? 'border-[#D4AF37] bg-[#0D0E11] text-[#F8FAFC]'
                  : 'border-stone-200 dark:border-[#2A313C] hover:border-[#D4AF37]/60'
              }`}
            >
              <div className="text-xs font-bold text-[#D4AF37]">{t('التوجيه اليدوي (MANUAL)', 'Manual Admin Dispatch')}</div>
              <div className="text-[11px] opacity-80 mt-1">
                {t('تبقى الطلبات الجاهزة بانتظار قرار المدير لاختيار المندوب دون تعارض.', 'Holds ready orders for explicit admin driver assignment.')}
              </div>
            </button>
          </div>
        </div>

        <form onSubmit={handleSaveThresholds} className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3">
          <div className="text-sm font-bold flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-[#D4AF37]" />
            <span>{t('معايير الجاهزية وصلاحية GPS', 'Dispatch & GPS Freshness Policy')}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-[11px] text-stone-500">{t('مهلة العرض (ث)', 'Offer TTL (s)')}</span>
              <input
                type="number"
                min={15}
                max={600}
                value={configDraft.driverOfferTimeoutSec}
                onChange={(e) => setConfigDraft({ ...configDraft, driverOfferTimeoutSec: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-transparent font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-stone-500">{t('أقصى عمر GPS (د)', 'Max GPS Age (m)')}</span>
              <input
                type="number"
                min={1}
                max={1440}
                value={configDraft.maxLocationAgeMins}
                onChange={(e) => setConfigDraft({ ...configDraft, maxLocationAgeMins: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-transparent font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-stone-500">{t('تأخير إعادة المحاولة (ث)', 'Retry Delay (s)')}</span>
              <input
                type="number"
                min={5}
                max={300}
                value={configDraft.retryCooldownSec}
                onChange={(e) => setConfigDraft({ ...configDraft, retryCooldownSec: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-transparent font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-stone-500">{t('محاولات إعادة التلقائي', 'Max Auto Retries')}</span>
              <input
                type="number"
                min={0}
                max={10}
                value={configDraft.maxAutoRetries}
                onChange={(e) => setConfigDraft({ ...configDraft, maxAutoRetries: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-transparent font-mono"
              />
            </label>
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-stone-500">
              {t(`المندوبون الجاهزون الآن (متصل + معتمد + GPS حديث): ${eligibleCount}`, `Ready drivers now (Online + Approved + Fresh GPS): ${eligibleCount}`)}
            </span>
            <button
              type="submit"
              disabled={savingConfig}
              className="px-4 py-1.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-xs font-bold cursor-pointer"
            >
              {t('حفظ المعايير', 'Save Policy')}
            </button>
          </div>
        </form>
      </div>

      {/* Live Queue Counters */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C]">
          <div className="text-stone-500">{t('بانتظار التوجيه', 'Waiting Dispatch')}</div>
          <div className="text-2xl font-bold font-mono mt-1 text-amber-600">{overview.queues.waiting.length}</div>
        </div>
        <div className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C]">
          <div className="text-stone-500">{t('عروض مرسلة للمندوبين', 'Active Offers Sent')}</div>
          <div className="text-2xl font-bold font-mono mt-1 text-[#A67812]">{overview.queues.offered.length}</div>
        </div>
        <div className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C]">
          <div className="text-stone-500">{t('مقبولة وقيد التوصيل', 'Accepted / En Route')}</div>
          <div className="text-2xl font-bold font-mono mt-1 text-emerald-600">{overview.queues.accepted.length}</div>
        </div>
        <div className="p-4 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C]">
          <div className="text-stone-500">{t('مرفوضة / منتهية المهلة', 'Rejected / Expired')}</div>
          <div className="text-2xl font-bold font-mono mt-1 text-red-600">{overview.queues.declinedOrExpired.length}</div>
        </div>
      </div>

      {/* Queue: Waiting + Offered + Accepted */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Waiting & Offered Queue */}
        <div className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3">
          <h2 className="text-sm font-bold">{t('طابور الطلبات الجاهزة للتوجيه والعروض الجارية', 'Ready Orders & Active Offers Queue')}</h2>
          {overview.queues.waiting.length === 0 && overview.queues.offered.length === 0 ? (
            <p className="text-xs text-stone-500">{t('لا توجد طلبات جاهزة بانتظار التوجيه حالياً.', 'No ready orders waiting for dispatch.')}</p>
          ) : (
            <div className="space-y-3">
              {[...overview.queues.waiting, ...overview.queues.offered].map((ord) => {
                const chosenDrvId = selectedDriverMap[ord.id] ? Number(selectedDriverMap[ord.id]) : undefined;
                return (
                  <div
                    key={ord.id}
                    className={`p-3.5 rounded-xl border text-xs space-y-2.5 ${
                      focusOrderId === ord.id
                        ? 'border-[#D4AF37] bg-[#D4AF37]/5'
                        : 'border-stone-200 dark:border-[#2A313C]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setFocusOrderId(ord.id)}
                        className="font-mono font-bold text-sm hover:text-[#A67812] cursor-pointer"
                      >
                        #{ord.orderNumber} · {isAr ? ord.storeNameAr : ord.storeNameEn}
                      </button>
                      <span
                        className={`px-2 py-0.5 rounded font-semibold text-[10px] ${
                          ord.activeOffer
                            ? ord.activeOffer.isSlow
                              ? 'bg-red-600 text-white animate-pulse'
                              : 'bg-amber-100 text-amber-800'
                            : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {ord.activeOffer
                          ? ord.activeOffer.isSlow
                            ? t(
                                `تأخر في القبول · ${ord.activeOffer.driverName} (${ord.activeOffer.remainingSec ?? 0}ث)`,
                                `Slow accept · ${ord.activeOffer.driverName} (${ord.activeOffer.remainingSec ?? 0}s)`,
                              )
                            : t(
                                `معروض على ${ord.activeOffer.driverName} (${ord.activeOffer.distanceKm.toFixed(1)} كم)`,
                                `Offered to ${ord.activeOffer.driverName}`,
                              )
                          : t('بانتظار مندوب', 'Needs Driver')}
                      </span>
                    </div>
                    <div className="text-stone-500">
                      {ord.deliveryAddressText} · {formatMoney(ord.totalAmount, lang, ord.currencyCode || currency)} ({ord.paymentMethod})
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedDriverMap[ord.id] ?? ''}
                        onChange={(e) => setSelectedDriverMap({ ...selectedDriverMap, [ord.id]: e.target.value })}
                        className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216]"
                      >
                        <option value="">{t('— اختر التوجيه الذكي لأقرب مندوب —', '— Smart Auto Select Nearest —')}</option>
                        {approvedDrivers.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.fullName} ({d.isOnline ? t('متصل', 'Online') : t('غير متصل', 'Offline')} · {d.gpsFresh ? 'GPS OK' : 'GPS Stale'})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busyOrderId === ord.id}
                        onClick={() => triggerDispatch(ord.id, chosenDrvId, false)}
                        className="px-3 py-1.5 rounded-lg bg-[#0D0E11] text-[#D4AF37] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Send className="w-3 h-3" />
                        <span>{chosenDrvId ? t('إرسال عرض', 'Send Offer') : t('توجيه ذكي', 'Smart Auto')}</span>
                      </button>
                      {chosenDrvId && (
                        <button
                          type="button"
                          disabled={busyOrderId === ord.id}
                          onClick={() => triggerDispatch(ord.id, chosenDrvId, true)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-bold cursor-pointer"
                        >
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

        {/* Accepted / En-route Queue */}
        <div className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3">
          <h2 className="text-sm font-bold">{t('طلبات مقبولة ومسندة حالياً للمندوبين', 'Accepted & Active Courier Orders')}</h2>
          {overview.queues.accepted.length === 0 ? (
            <p className="text-xs text-stone-500">{t('لا توجد مهام توصيل جارية حالياً.', 'No active assigned orders right now.')}</p>
          ) : (
            <div className="space-y-2.5 max-h-96 overflow-y-auto">
              {overview.queues.accepted.map((ord) => {
                const chosenDrvId = selectedDriverMap[ord.id] ? Number(selectedDriverMap[ord.id]) : undefined;
                return (
                  <div key={ord.id} className="p-3 rounded-xl border border-stone-200 dark:border-[#2A313C] text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold">#{ord.orderNumber} · {isAr ? ord.storeNameAr : ord.storeNameEn}</span>
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold">{ord.status}</span>
                    </div>
                    <div className="text-stone-500">
                      {t('المندوب:', 'Courier:')} <strong>{ord.driverName || `#${ord.driverId}`}</strong> ({ord.driverPhone || '-'})
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedDriverMap[ord.id] ?? ''}
                        onChange={(e) => setSelectedDriverMap({ ...selectedDriverMap, [ord.id]: e.target.value })}
                        className="flex-1 min-w-[140px] px-2.5 py-1 rounded border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216]"
                      >
                        <option value="">{t('إعادة إسناد لمندوب آخر...', 'Reassign courier...')}</option>
                        {approvedDrivers
                          .filter((d) => d.id !== ord.driverId)
                          .map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.fullName}
                            </option>
                          ))}
                      </select>
                      {chosenDrvId && (
                        <button
                          type="button"
                          onClick={() => triggerDispatch(ord.id, chosenDrvId, true)}
                          className="px-3 py-1 rounded bg-[#0D0E11] text-[#D4AF37] font-bold cursor-pointer"
                        >
                          {t('تحويل فوري', 'Reassign')}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Live Driver Pool & GPS Freshness Diagnostics */}
      <div className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold flex items-center gap-2">
            <Truck className="w-4 h-4 text-[#D4AF37]" />
            <span>{t('تحليل أهلية المندوبين وحداثة GPS الفعلي', 'Driver Eligibility Pool & Live GPS Freshness')}</span>
          </h2>
          {focusOrderId && (
            <span className="text-[11px] font-mono text-stone-500">
              {t(`القياس نسبةً للطلب المحدد #${focusOrderId}`, `Evaluated against focused order #${focusOrderId}`)}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-start">
            <thead>
              <tr className="border-b border-stone-200 dark:border-[#2A313C] text-stone-500">
                <th className="py-2 text-start">{t('المندوب', 'Driver')}</th>
                <th className="py-2 text-start">{t('الحالة والاعتماد', 'Status / KYC')}</th>
                <th className="py-2 text-start">{t('GPS الفعلي', 'Real GPS')}</th>
                <th className="py-2 text-start">{t('المسافة / ETA', 'Dist / ETA')}</th>
                <th className="py-2 text-start">{t('المهام', 'Tasks')}</th>
                <th className="py-2 text-start">{t('نتيجة الأهلية', 'Eligibility')}</th>
                <th className="py-2 text-start">{t('إجراء', 'Action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-[#2A313C]">
              {overview.driversPool.map((d) => {
                const reasonLabel = d.focusEvaluation?.reasonCode
                  ? EXCLUSION_LABELS[d.focusEvaluation.reasonCode]?.[lang] ?? d.focusEvaluation.reasonCode
                  : null;
                return (
                  <tr key={d.id}>
                    <td className="py-2.5">
                      <div className="font-bold">{d.fullName}</div>
                      <div className="text-[11px] text-stone-500">{d.vehicleType} · ★ {d.ratingAvg}</div>
                    </td>
                    <td className="py-2.5">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${d.isOnline ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-700'}`}>
                        {d.isOnline ? t('متصل', 'Online') : t('غير متصل', 'Offline')}
                      </span>{' '}
                      <span className="text-[10px] text-stone-500">{d.verificationStatus}</span>
                    </td>
                    <td className="py-2.5 font-mono text-[11px]">
                      {d.currentLat != null && d.currentLng != null ? (
                        <div>
                          <div>{d.currentLat.toFixed(4)}, {d.currentLng.toFixed(4)}</div>
                          <div className={d.gpsFresh ? 'text-emerald-600' : 'text-amber-600'}>
                            {d.locationAgeMinutes === null
                              ? t('بلا توقيت', 'No timestamp')
                              : t(`منذ ${d.locationAgeMinutes} د`, `${d.locationAgeMinutes}m ago`)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-red-500">{t('غير متوفر', 'Missing')}</span>
                      )}
                    </td>
                    <td className="py-2.5 font-mono">
                      {d.focusEvaluation?.distanceKm != null ? (
                        <span>
                          {d.focusEvaluation.distanceKm.toFixed(1)} كم / ~{d.focusEvaluation.etaMinutes ?? '—'} د
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2.5 font-mono">{d.activeOrderCount}</td>
                    <td className="py-2.5">
                      {d.focusEvaluation?.eligible ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 font-bold">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {t('مؤهل للتوجيه', 'Eligible')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {reasonLabel || t('غير متاح', 'Unavailable')}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5">
                      {focusOrderId && d.verificationStatus === 'APPROVED' && (
                        <button
                          type="button"
                          onClick={() => triggerDispatch(focusOrderId, d.id, true)}
                          className="px-2.5 py-1 rounded bg-[#0D0E11] text-[#D4AF37] font-bold text-[11px] cursor-pointer"
                        >
                          {t('إسناد', 'Assign')}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Dispatch Logs + Declined/Expired History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        <div className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-2.5">
          <h3 className="text-sm font-bold">{t('سجل محاولات التوجيه وأسباب التعثر', 'Dispatch Attempts & Failure Diagnostics')}</h3>
          {overview.recentLogs.length === 0 ? (
            <p className="text-stone-500">{t('لا توجد أحداث توجيه مسجلة بعد.', 'No dispatch logs yet.')}</p>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto font-mono text-[11px]">
              {overview.recentLogs.map((log) => (
                <div key={log.id} className="p-2 rounded bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C]">
                  <span className="font-bold text-[#A67812]">{log.action}</span> · #{log.entityId} ·{' '}
                  <span className="text-stone-500">{JSON.stringify(log.metadataJson)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-5 bg-white dark:bg-[#171B21] rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-2.5">
          <h3 className="text-sm font-bold">{t('العروض المرفوضة أو المنتهية مهلتها', 'Declined & Expired Driver Offers')}</h3>
          {overview.queues.declinedOrExpired.length === 0 ? (
            <p className="text-stone-500">{t('لا توجد عروض مرفوضة أو منتهية حديثاً.', 'No recent declined or expired offers.')}</p>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {overview.queues.declinedOrExpired.map((item) => (
                <div key={item.id} className="p-2 rounded bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C] flex justify-between">
                  <span>
                    Order #{item.orderId} · {item.driverName} ({item.distanceKm.toFixed(1)} km)
                  </span>
                  <span className="font-bold text-red-600">{item.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
