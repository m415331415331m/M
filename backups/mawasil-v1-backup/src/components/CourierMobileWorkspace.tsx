import { useState } from 'react';
import { Navigation, Radio, Truck } from 'lucide-react';
import { t, translations, type AppLang } from '../core/i18n';
import { ORDER_STATUS_LABELS, type OrderStatus } from '../core/orderEngine';
import { authFetch } from '../lib/firebase';
import { LiveMap } from './LiveMap';
import type { AuthSessionState, LiveOverviewPayload } from '../types/ecosystem';

interface CourierMobileWorkspaceProps {
  lang: AppLang;
  overview: LiveOverviewPayload | null;
  session: AuthSessionState | null;
  onSignIn: () => void;
  onRefreshData: () => void;
}

export function CourierMobileWorkspace({
  lang,
  overview,
  session,
  onSignIn,
  onRefreshData,
}: CourierMobileWorkspaceProps) {
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const currency = t(translations.brand.currency, lang);
  const activeCourier = overview?.couriers[0] ?? null;
  const readyJobs = overview?.orders.filter((o) => o.status === 'READY_FOR_PICKUP') ?? [];
  const activeJobs =
    overview?.orders.filter((o) =>
      ['COURIER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'].includes(o.status),
    ) ?? [];
  const completedCount = overview?.orders.filter((o) => o.status === 'DELIVERED').length ?? 0;

  const handleToggleAvailability = async () => {
    if (!session) {
      onSignIn();
      return;
    }
    if (!activeCourier) return;
    setBusy(true);
    try {
      const res = await authFetch('/api/courier/availability', {
        method: 'POST',
        body: JSON.stringify({ courierId: activeCourier.id, isOnline: !activeCourier.isOnline }),
      });
      if (res.ok) {
        setActionMsg(lang === 'ar' ? 'تم تحديث حالة الاتصال بنجاح' : 'Availability updated');
        onRefreshData();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleBroadcastGps = async () => {
    if (!session) {
      onSignIn();
      return;
    }
    if (!activeCourier) return;
    setBusy(true);
    setActionMsg(null);

    const sendCoords = async (lat: number, lng: number) => {
      const res = await authFetch('/api/courier/location', {
        method: 'POST',
        body: JSON.stringify({
          courierId: activeCourier.id,
          orderId: activeJobs[0]?.id ?? null,
          lat,
          lng,
          speedKmh: 36,
        }),
      });
      if (res.ok) {
        setActionMsg(
          lang === 'ar'
            ? `تم بث الإحداثيات الحية (${lat.toFixed(4)}, ${lng.toFixed(4)})`
            : `Live GPS broadcast (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
        );
        onRefreshData();
      }
      setBusy(false);
    };

    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => void sendCoords(pos.coords.latitude, pos.coords.longitude),
        () => {
          const baseLat = (activeCourier.currentLat ?? 24.7068) + (Math.random() - 0.5) * 0.004;
          const baseLng = (activeCourier.currentLng ?? 46.6795) + (Math.random() - 0.5) * 0.004;
          void sendCoords(baseLat, baseLng);
        },
        { timeout: 4000 },
      );
    } else {
      await sendCoords((activeCourier.currentLat ?? 24.7068) + 0.002, (activeCourier.currentLng ?? 46.6795) + 0.002);
    }
  };

  const handleTransition = async (orderId: number, nextStatus: OrderStatus) => {
    if (!session) {
      onSignIn();
      return;
    }
    setBusy(true);
    try {
      const res = await authFetch(`/api/orders/${orderId}/transition`, {
        method: 'POST',
        body: JSON.stringify({ nextStatus, portalContext: 'COURIER' }),
      });
      const data = await res.json();
      if (res.ok) {
        setActionMsg(lang === 'ar' ? `تم تحديث حالة التوصيل إلى ${nextStatus}` : `Delivery updated to ${nextStatus}`);
        onRefreshData();
      } else {
        setActionMsg(data.error || 'Transition failed');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
      {/* Courier Android Device View */}
      <div className="lg:col-span-5 flex justify-center">
        <div className="w-full max-w-[390px] rounded-[2rem] border-4 border-stone-900 bg-[#FAF9F6] p-4 shadow-xl space-y-4">
          <div className="flex items-center justify-between border-b border-stone-200 pb-3">
            <div>
              <p className="text-xs text-stone-500">{t(translations.courier.title, lang)}</p>
              <p className="text-sm font-bold text-stone-900">{activeCourier?.fullName ?? 'Courier'}</p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleToggleAvailability}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white ${
                activeCourier?.isOnline ? 'bg-teal-700' : 'bg-stone-600'
              }`}
            >
              {activeCourier?.isOnline
                ? t(translations.courier.onlineStatus, lang)
                : t(translations.courier.offlineStatus, lang)}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-stone-200 bg-white p-3">
              <p className="text-[11px] text-stone-500">{t(translations.courier.earningsToday, lang)}</p>
              <p className="mt-1 font-mono text-lg font-bold text-stone-900 tabular-nums">
                {((activeCourier?.totalDeliveries ?? 0) * 8.5).toFixed(2)} {currency}
              </p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-white p-3">
              <p className="text-[11px] text-stone-500">{lang === 'ar' ? 'التقييم' : 'Rating'}</p>
              <p className="mt-1 font-mono text-lg font-bold text-amber-700 tabular-nums">
                {activeCourier?.ratingAvg ?? '4.9'} ★
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleBroadcastGps}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-stone-900 py-2.5 text-xs font-semibold text-white hover:bg-stone-800"
          >
            <Radio className="h-4 w-4 text-amber-400" />
            <span>{t(translations.courier.broadcastGps, lang)}</span>
          </button>

          {activeCourier && (
            <LiveMap
              center={[activeCourier.currentLat ?? 24.7136, activeCourier.currentLng ?? 46.6753]}
              zoom={13}
              heightClass="h-48"
              lang={lang}
              markers={[
                {
                  id: 'me',
                  lat: activeCourier.currentLat ?? 24.7136,
                  lng: activeCourier.currentLng ?? 46.6753,
                  label: activeCourier.fullName,
                  kind: 'courier',
                },
                ...activeJobs.map((j) => ({
                  id: `job-${j.id}`,
                  lat: j.deliveryLat,
                  lng: j.deliveryLng,
                  label: j.orderNumber,
                  kind: 'customer' as const,
                })),
              ]}
            />
          )}

          {actionMsg && <p className="text-xs font-semibold text-teal-700">{actionMsg}</p>}
        </div>
      </div>

      {/* Dispatch Queue & Active Deliveries */}
      <div className="lg:col-span-7 space-y-6">
        <div className="rounded-2xl border border-stone-200 bg-white p-6 space-y-4">
          <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900">
            <Truck className="h-5 w-5 text-amber-700" />
            <span>{t(translations.courier.availableJobs, lang)} ({readyJobs.length})</span>
          </h2>
          {readyJobs.length === 0 ? (
            <p className="text-xs text-stone-500">
              {lang === 'ar' ? 'لا توجد طلبات جاهزة بانتظار التعيين حالياً.' : 'No orders currently awaiting pickup.'}
            </p>
          ) : (
            readyJobs.map((job) => (
              <div key={job.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-stone-200 p-4">
                <div>
                  <p className="font-mono text-sm font-bold text-stone-900">{job.orderNumber}</p>
                  <p className="text-xs text-stone-600">{job.deliveryAddressText}</p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleTransition(job.id, 'COURIER_ASSIGNED')}
                  className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  {t(translations.courier.acceptJob, lang)}
                </button>
              </div>
            ))
          )}
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-6 space-y-4">
          <h3 className="flex items-center gap-2 text-lg font-bold text-stone-900">
            <Navigation className="h-5 w-5 text-teal-700" />
            <span>{t(translations.courier.activeDelivery, lang)} ({activeJobs.length})</span>
          </h3>

          {activeJobs.map((job) => (
            <div key={job.id} className="rounded-xl border border-stone-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-sm font-bold text-stone-900">{job.orderNumber}</span>
                <span className="text-xs font-semibold text-amber-700">
                  {t(ORDER_STATUS_LABELS[job.status], lang)}
                </span>
              </div>
              <p className="text-xs text-stone-600">{job.deliveryAddressText}</p>
              <div className="flex flex-wrap gap-2">
                {job.status === 'COURIER_ASSIGNED' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTransition(job.id, 'PICKED_UP')}
                    className="rounded-lg bg-stone-900 px-3.5 py-2 text-xs font-semibold text-white"
                  >
                    {t(translations.courier.confirmPickup, lang)}
                  </button>
                )}
                {job.status === 'PICKED_UP' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTransition(job.id, 'ON_THE_WAY')}
                    className="rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white"
                  >
                    {t(translations.courier.startTransit, lang)}
                  </button>
                )}
                {job.status === 'ON_THE_WAY' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTransition(job.id, 'DELIVERED')}
                    className="rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white"
                  >
                    {t(translations.courier.confirmDelivered, lang)}
                  </button>
                )}
              </div>
            </div>
          ))}

          <p className="text-xs text-stone-500 font-mono tabular-nums">
            {lang === 'ar' ? `إجمالي الطلبات المسلمة في المنظومة: ${completedCount}` : `Total platform deliveries completed: ${completedCount}`}
          </p>
        </div>
      </div>
    </div>
  );
}
