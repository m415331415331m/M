import { useState } from 'react';
import { Bell, Heart, MapPin, PackageCheck, Star } from 'lucide-react';
import { t, translations, type AppLang } from '../core/i18n';
import { ORDER_STATUS_LABELS } from '../core/orderEngine';
import { authFetch } from '../lib/firebase';
import { LiveMap } from './LiveMap';
import type { AuthSessionState, CatalogPayload, LiveOverviewPayload, OrderRecord } from '../types/ecosystem';

interface CustomerMobileWorkspaceProps {
  lang: AppLang;
  catalog: CatalogPayload | null;
  overview: LiveOverviewPayload | null;
  session: AuthSessionState | null;
  favorites: number[];
  onOpenCart: () => void;
  onRefreshData: () => void;
}

export function CustomerMobileWorkspace({
  lang,
  catalog,
  overview,
  session,
  favorites,
  onOpenCart,
  onRefreshData,
}: CustomerMobileWorkspaceProps) {
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(
    overview?.orders[0] ?? null,
  );
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [reviewMsg, setReviewMsg] = useState<string | null>(null);

  const currency = t(translations.brand.currency, lang);
  const orders = overview?.orders ?? [];
  const activeOrder = selectedOrder ?? orders[0] ?? null;
  const activeCourier = activeOrder?.courierId
    ? overview?.couriers.find((c) => c.id === activeOrder.courierId)
    : null;
  const activeBranch = activeOrder
    ? overview?.branches.find((b) => b.id === activeOrder.branchId)
    : null;

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder || !session) return;
    const res = await authFetch(`/api/customer/orders/${activeOrder.id}/review`, {
      method: 'POST',
      body: JSON.stringify({ merchantRating: rating, courierRating: rating, comment }),
    });
    if (res.ok) {
      setReviewMsg(lang === 'ar' ? 'تم حفظ تقييمك بنجاح' : 'Review saved to database');
      setComment('');
      onRefreshData();
    }
  };

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
      {/* Mobile Device Companion Preview */}
      <div className="lg:col-span-5 flex justify-center">
        <div className="w-full max-w-[390px] rounded-[2rem] border-4 border-stone-900 bg-[#FAF9F6] p-4 shadow-xl space-y-4">
          <div className="flex items-center justify-between border-b border-stone-200 pb-3">
            <div>
              <p className="text-xs text-stone-500">{t(translations.nav.customerApp, lang)}</p>
              <p className="text-sm font-bold text-stone-900">
                {session?.fullName || (lang === 'ar' ? 'عميل مواصل' : 'MAWASIL Customer')}
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenCart}
              className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white"
            >
              {t(translations.cart.title, lang)}
            </button>
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-3 text-xs space-y-1">
            <p className="flex items-center gap-1.5 font-semibold text-stone-900">
              <MapPin className="h-3.5 w-3.5 text-teal-700" />
              <span>{lang === 'ar' ? 'حي العليا، طريق التحلية' : 'Al Olaya, Tahlia Street'}</span>
            </p>
            <p className="text-stone-500">
              {lang === 'ar' ? 'التوصيل السريع · الرياض' : 'Express Zone · Riyadh'}
            </p>
          </div>

          {activeOrder && (
            <div className="rounded-xl border border-stone-200 bg-white p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-stone-900">
                  {activeOrder.orderNumber}
                </span>
                <span className="text-xs font-semibold text-amber-700">
                  {t(ORDER_STATUS_LABELS[activeOrder.status], lang)}
                </span>
              </div>
              <LiveMap
                center={[activeOrder.deliveryLat, activeOrder.deliveryLng]}
                zoom={13}
                heightClass="h-44"
                lang={lang}
                markers={[
                  ...(activeBranch
                    ? [
                        {
                          id: 'b',
                          lat: activeBranch.lat,
                          lng: activeBranch.lng,
                          label: lang === 'ar' ? activeBranch.nameAr : activeBranch.nameEn,
                          kind: 'branch' as const,
                        },
                      ]
                    : []),
                  ...(activeCourier?.currentLat && activeCourier?.currentLng
                    ? [
                        {
                          id: 'c',
                          lat: activeCourier.currentLat,
                          lng: activeCourier.currentLng,
                          label: activeCourier.fullName,
                          kind: 'courier' as const,
                        },
                      ]
                    : []),
                  {
                    id: 'u',
                    lat: activeOrder.deliveryLat,
                    lng: activeOrder.deliveryLng,
                    label: lang === 'ar' ? 'عنواني' : 'Home',
                    kind: 'customer',
                  },
                ]}
              />
            </div>
          )}

          {/* Favorites */}
          <div className="space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-bold text-stone-800">
              <Heart className="h-3.5 w-3.5 text-rose-600" />
              <span>{t(translations.store.favorite, lang)} ({favorites.length})</span>
            </p>
            <div className="space-y-1.5">
              {(catalog?.merchants ?? [])
                .filter((m) => favorites.includes(m.id))
                .map((m) => (
                  <div key={m.id} className="rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-800">
                    {lang === 'ar' ? m.nameAr : m.nameEn}
                  </div>
                ))}
            </div>
          </div>
        </div>
      </div>

      {/* Order History, Notifications & Reviews */}
      <div className="lg:col-span-7 space-y-6">
        <div className="rounded-2xl border border-stone-200 bg-white p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900">
              <PackageCheck className="h-5 w-5 text-amber-700" />
              <span>{lang === 'ar' ? 'سجل الطلبات والتتبع' : 'Order History & Live Status'}</span>
            </h2>
          </div>

          <div className="space-y-3">
            {orders.map((ord) => {
              const merchant = overview?.merchants.find((m) => m.id === ord.merchantId);
              return (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => setSelectedOrder(ord)}
                  className={`w-full rounded-xl border p-4 text-start transition-colors ${
                    activeOrder?.id === ord.id
                      ? 'border-stone-900 bg-stone-50'
                      : 'border-stone-200 bg-white hover:bg-stone-50'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-sm font-bold text-stone-900">{ord.orderNumber}</span>
                    <span className="text-xs font-semibold text-amber-700">
                      {t(ORDER_STATUS_LABELS[ord.status], lang)}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center justify-between text-xs text-stone-600">
                    <span>{merchant ? (lang === 'ar' ? merchant.nameAr : merchant.nameEn) : ''}</span>
                    <span className="font-mono tabular-nums font-semibold">
                      {ord.totalAmount} {currency} · {ord.paymentMethod}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Review Form */}
        {activeOrder && (
          <form onSubmit={handleReviewSubmit} className="rounded-2xl border border-stone-200 bg-white p-6 space-y-3">
            <h3 className="flex items-center gap-2 text-base font-bold text-stone-900">
              <Star className="h-4 w-4 text-amber-600" />
              <span>{t(translations.orders.rateOrder, lang)} ({activeOrder.orderNumber})</span>
            </h3>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  className={`rounded-md border px-3 py-1 font-mono text-xs font-semibold ${
                    rating >= star ? 'border-amber-600 bg-amber-600 text-white' : 'border-stone-200 text-stone-600'
                  }`}
                >
                  {star} ★
                </button>
              ))}
            </div>
            <input
              type="text"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={lang === 'ar' ? 'اكتب تقييمك للخدمة والمندوب...' : 'Write your review...'}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={!session}
              className="rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-50"
            >
              {t(translations.orders.submitReview, lang)}
            </button>
            {reviewMsg && <p className="text-xs font-semibold text-teal-700">{reviewMsg}</p>}
          </form>
        )}

        {/* Notifications */}
        <div className="rounded-2xl border border-stone-200 bg-white p-6 space-y-3">
          <h3 className="flex items-center gap-2 text-base font-bold text-stone-900">
            <Bell className="h-4 w-4 text-stone-700" />
            <span>{lang === 'ar' ? 'التنبيهات الفورية' : 'Notifications'}</span>
          </h3>
          {session?.notifications && session.notifications.length > 0 ? (
            session.notifications.map((n) => (
              <div key={n.id} className="rounded-lg border border-stone-100 bg-stone-50 p-3 text-xs">
                <p className="font-bold text-stone-900">{lang === 'ar' ? n.titleAr : n.titleEn}</p>
                <p className="text-stone-600">{lang === 'ar' ? n.bodyAr : n.bodyEn}</p>
              </div>
            ))
          ) : (
            <p className="text-xs text-stone-500">
              {lang === 'ar' ? 'تظهر التنبيهات الحية عند تغير حالة الطلبات.' : 'Live order notifications appear here.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
