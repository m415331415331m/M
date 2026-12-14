import { useEffect, useState } from 'react';
import { Monitor, ShieldCheck } from 'lucide-react';
import { t, translations, type AppLang } from '../core/i18n';
import { ORDER_STATUS_LABELS } from '../core/orderEngine';
import { authFetch } from '../lib/firebase';
import { LiveMap } from './LiveMap';
import type { AuthSessionState, LiveOverviewPayload } from '../types/ecosystem';

interface AdminAndDesktopPortalProps {
  lang: AppLang;
  mode: 'admin' | 'desktop';
  overview: LiveOverviewPayload | null;
  session: AuthSessionState | null;
  onSignIn: () => void;
  onRefreshData: () => void;
}

interface AdminDetailedPayload {
  profiles: Array<{ id: number; email: string; fullName: string; roleId: number; isActive: boolean }>;
  roles: Array<{ id: number; code: string; nameAr: string; nameEn: string }>;
  coupons: Array<{ id: number; code: string; discountType: string; discountValue: string; usedCount: number }>;
  tickets: Array<{ id: number; contactName: string; subject: string; status: string; priority: string }>;
  auditLogs: Array<{ id: number; action: string; entityType: string; entityId: string; createdAt: string }>;
  payments: Array<{ id: number; orderId: number; method: string; amount: string; status: string }>;
  refunds: Array<{ id: number; orderId: number; amount: string; reason: string; status: string }>;
}

export function AdminAndDesktopPortal({
  lang,
  mode,
  overview,
  session,
  onSignIn,
  onRefreshData,
}: AdminAndDesktopPortalProps) {
  const [tab, setTab] = useState<'overview' | 'map' | 'entities' | 'finance' | 'audit'>('overview');
  const [adminData, setAdminData] = useState<AdminDetailedPayload | null>(null);
  const [couponForm, setCouponForm] = useState({ code: '', discountType: 'PERCENT', discountValue: '15' });
  const [refundForm, setRefundForm] = useState({ orderId: '', amount: '', reason: '' });
  const [msg, setMsg] = useState<string | null>(null);

  const currency = t(translations.brand.currency, lang);
  const isSuperAdmin = session?.roleCode === 'SUPER_ADMIN' || session?.roleCode === 'ADMIN';

  const loadAdminDetails = async () => {
    if (!session || !isSuperAdmin) return;
    try {
      const res = await authFetch('/api/admin/overview');
      if (res.ok) {
        const data = await res.json();
        setAdminData(data);
      }
    } catch {
      // Ignore unauthorized
    }
  };

  useEffect(() => {
    void loadAdminDetails();
  }, [session?.uid, session?.roleCode]);

  const totalGmv = (overview?.orders ?? []).reduce((s, o) => s + Number(o.totalAmount), 0);
  const totalCommission = (overview?.orders ?? []).reduce((s, o) => s + Number(o.commissionAmount), 0);

  const handleVerifyMerchant = async (id: number, status: 'APPROVED' | 'SUSPENDED') => {
    if (!session) return onSignIn();
    const res = await authFetch(`/api/admin/merchants/${id}/verify`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      setMsg(lang === 'ar' ? 'تم تحديث حالة اعتماد التاجر' : 'Merchant verification updated');
      onRefreshData();
      void loadAdminDetails();
    }
  };

  const handleVerifyCourier = async (id: number, status: 'APPROVED' | 'REJECTED') => {
    if (!session) return onSignIn();
    const res = await authFetch(`/api/admin/couriers/${id}/verify`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      setMsg(lang === 'ar' ? 'تم تحديث حالة اعتماد المندوب' : 'Courier verification updated');
      onRefreshData();
      void loadAdminDetails();
    }
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return onSignIn();
    const res = await authFetch('/api/admin/coupons', {
      method: 'POST',
      body: JSON.stringify({
        code: couponForm.code,
        discountType: couponForm.discountType,
        discountValue: Number(couponForm.discountValue),
      }),
    });
    if (res.ok) {
      setMsg(lang === 'ar' ? 'تم إنشاء كوبون الخصم في قاعدة البيانات' : 'Coupon saved');
      setCouponForm({ code: '', discountType: 'PERCENT', discountValue: '15' });
      void loadAdminDetails();
    }
  };

  const handleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return onSignIn();
    const res = await authFetch('/api/admin/refunds', {
      method: 'POST',
      body: JSON.stringify({
        orderId: Number(refundForm.orderId),
        amount: Number(refundForm.amount),
        reason: refundForm.reason,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setMsg(lang === 'ar' ? 'تم تنفيذ الاسترداد المالي وتوثيقه' : 'Refund processed & audited');
      setRefundForm({ orderId: '', amount: '', reason: '' });
      onRefreshData();
      void loadAdminDetails();
    } else {
      setMsg(data.error || 'Refund failed');
    }
  };

  return (
    <div
      className={
        mode === 'desktop'
          ? 'overflow-hidden rounded-2xl border-2 border-stone-900 bg-[#FAF9F6] shadow-2xl'
          : 'space-y-6'
      }
    >
      {mode === 'desktop' && (
        <div className="flex items-center justify-between bg-stone-900 px-5 py-3 text-white">
          <div className="flex items-center gap-2.5">
            <Monitor className="h-4 w-4 text-amber-400" />
            <span className="text-xs font-bold">
              {lang === 'ar' ? 'مواصل لسطح المكتب — وحدة التحكم التنفيذية (Windows 10/11)' : 'MAWASIL Desktop — Executive Operations Console (Windows 10/11)'}
            </span>
          </div>
          <span className="font-mono text-[11px] text-stone-300">Electron · Central API</span>
        </div>
      )}

      <div className={mode === 'desktop' ? 'p-6 space-y-6' : 'space-y-6'}>
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-6">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-bold text-stone-900">
              <ShieldCheck className="h-5 w-5 text-amber-700" />
              <span>{mode === 'desktop' ? t(translations.nav.desktopApp, lang) : t(translations.admin.title, lang)}</span>
            </h1>
            <p className="text-xs text-stone-500">
              {lang === 'ar'
                ? 'إدارة الطلبات والمندوبين والتجار والمدفوعات والتدقيق من خادم واحد'
                : 'Centralized real-time governance across orders, fleet, merchants, finance, and audit logs'}
            </p>
          </div>
          {!session && (
            <button
              type="button"
              onClick={onSignIn}
              className="rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800"
            >
              {t(translations.auth.googleSignIn, lang)}
            </button>
          )}
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-xl border border-stone-200 bg-white p-5">
            <p className="text-xs text-stone-500">{lang === 'ar' ? 'إجمالي المبيعات (GMV)' : 'Gross Order Volume'}</p>
            <p className="mt-1 font-mono text-2xl font-bold text-stone-900 tabular-nums">
              {totalGmv.toFixed(2)} {currency}
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white p-5">
            <p className="text-xs text-stone-500">{lang === 'ar' ? 'عائد العمولات' : 'Commission Revenue'}</p>
            <p className="mt-1 font-mono text-2xl font-bold text-teal-700 tabular-nums">
              {totalCommission.toFixed(2)} {currency}
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white p-5">
            <p className="text-xs text-stone-500">{lang === 'ar' ? 'المتاجر المسجلة' : 'Merchants'}</p>
            <p className="mt-1 font-mono text-2xl font-bold text-stone-900 tabular-nums">
              {overview?.merchants.length ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white p-5">
            <p className="text-xs text-stone-500">{lang === 'ar' ? 'المندوبون النشطون' : 'Fleet Couriers'}</p>
            <p className="mt-1 font-mono text-2xl font-bold text-amber-700 tabular-nums">
              {overview?.couriers.length ?? 0}
            </p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-stone-200 pb-3">
          {(
            [
              ['overview', translations.admin.overview],
              ['map', translations.admin.liveMap],
              ['entities', translations.admin.merchantsCouriers],
              ['finance', translations.admin.financeLedger],
              ['audit', translations.admin.ticketsAudit],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap ${
                tab === key ? 'bg-stone-900 text-white' : 'bg-white border border-stone-200 text-stone-700'
              }`}
            >
              {t(label, lang)}
            </button>
          ))}
        </div>

        {msg && (
          <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-800">
            {msg}
          </div>
        )}

        {/* TAB: OVERVIEW */}
        {tab === 'overview' && (
          <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white">
            <table className="w-full text-sm">
              <thead className="border-b border-stone-200 bg-stone-50 text-xs text-stone-600">
                <tr>
                  <th className="px-4 py-3 text-start">{t(translations.orders.orderNumber, lang)}</th>
                  <th className="px-4 py-3 text-start">{t(translations.common.status, lang)}</th>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الدفع' : 'Payment'}</th>
                  <th className="px-4 py-3 text-end">{lang === 'ar' ? 'الإجمالي' : 'Total'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {(overview?.orders ?? []).map((o) => (
                  <tr key={o.id} className="hover:bg-stone-50">
                    <td className="px-4 py-3 font-mono font-semibold text-stone-900">{o.orderNumber}</td>
                    <td className="px-4 py-3 text-xs font-semibold text-amber-700">
                      {t(ORDER_STATUS_LABELS[o.status], lang)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-stone-600">
                      {o.paymentMethod} · {o.paymentStatus}
                    </td>
                    <td className="px-4 py-3 text-end font-mono font-semibold tabular-nums">
                      {o.totalAmount} {currency}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB: LIVE OPERATIONS MAP */}
        {tab === 'map' && (
          <LiveMap
            center={[24.7136, 46.6753]}
            zoom={12}
            heightClass="h-[440px]"
            lang={lang}
            markers={[
              ...(overview?.branches ?? []).map((b) => ({
                id: `b-${b.id}`,
                lat: b.lat,
                lng: b.lng,
                label: lang === 'ar' ? b.nameAr : b.nameEn,
                kind: 'branch' as const,
              })),
              ...(overview?.couriers ?? [])
                .filter((c) => c.currentLat && c.currentLng)
                .map((c) => ({
                  id: `c-${c.id}`,
                  lat: c.currentLat!,
                  lng: c.currentLng!,
                  label: c.fullName,
                  kind: 'courier' as const,
                })),
            ]}
          />
        )}

        {/* TAB: MERCHANTS & COURIERS */}
        {tab === 'entities' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-6">
              <h3 className="font-bold text-stone-900">{lang === 'ar' ? 'التجار والمطاعم' : 'Merchants'}</h3>
              {(overview?.merchants ?? []).map((m) => (
                <div key={m.id} className="flex items-center justify-between border-b border-stone-100 pb-3">
                  <div>
                    <p className="text-sm font-semibold text-stone-900">{lang === 'ar' ? m.nameAr : m.nameEn}</p>
                    <p className="font-mono text-xs text-stone-500">{m.verificationStatus} · {m.commissionRateBps / 100}%</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleVerifyMerchant(m.id, 'APPROVED')}
                      className="rounded-md bg-teal-700 px-3 py-1 text-xs font-semibold text-white"
                    >
                      {t(translations.admin.approve, lang)}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleVerifyMerchant(m.id, 'SUSPENDED')}
                      className="rounded-md bg-rose-600 px-3 py-1 text-xs font-semibold text-white"
                    >
                      {t(translations.admin.suspend, lang)}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-6">
              <h3 className="font-bold text-stone-900">{lang === 'ar' ? 'المندوبون' : 'Couriers'}</h3>
              {(overview?.couriers ?? []).map((c) => (
                <div key={c.id} className="flex items-center justify-between border-b border-stone-100 pb-3">
                  <div>
                    <p className="text-sm font-semibold text-stone-900">{c.fullName}</p>
                    <p className="font-mono text-xs text-stone-500">
                      {c.vehicleType} · {c.plateNumber} · {c.verificationStatus}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleVerifyCourier(c.id, 'APPROVED')}
                      className="rounded-md bg-teal-700 px-3 py-1 text-xs font-semibold text-white"
                    >
                      {t(translations.admin.approve, lang)}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB: FINANCE, COUPONS & REFUNDS */}
        {tab === 'finance' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <form onSubmit={handleCreateCoupon} className="space-y-3 rounded-2xl border border-stone-200 bg-white p-6">
              <h3 className="font-bold text-stone-900">{t(translations.admin.couponsPromos, lang)}</h3>
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  type="text"
                  placeholder="CODE"
                  value={couponForm.code}
                  onChange={(e) => setCouponForm((c) => ({ ...c, code: e.target.value }))}
                  className="rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs uppercase"
                />
                <select
                  value={couponForm.discountType}
                  onChange={(e) => setCouponForm((c) => ({ ...c, discountType: e.target.value }))}
                  className="rounded-lg border border-stone-300 px-2 py-2 text-xs"
                >
                  <option value="PERCENT">PERCENT</option>
                  <option value="FIXED">FIXED</option>
                </select>
                <input
                  required
                  type="number"
                  min="1"
                  value={couponForm.discountValue}
                  onChange={(e) => setCouponForm((c) => ({ ...c, discountValue: e.target.value }))}
                  className="rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              <button type="submit" className="rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-white">
                {t(translations.common.save, lang)}
              </button>
              {adminData?.coupons && (
                <div className="pt-2 space-y-1 text-xs font-mono text-stone-600">
                  {adminData.coupons.map((c) => (
                    <p key={c.id}>
                      {c.code} · {c.discountType} {c.discountValue} · used {c.usedCount}
                    </p>
                  ))}
                </div>
              )}
            </form>

            <form onSubmit={handleRefund} className="space-y-3 rounded-2xl border border-stone-200 bg-white p-6">
              <h3 className="font-bold text-stone-900">{t(translations.admin.refund, lang)}</h3>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  type="number"
                  placeholder={lang === 'ar' ? 'معرف الطلب (ID)' : 'Order ID'}
                  value={refundForm.orderId}
                  onChange={(e) => setRefundForm((r) => ({ ...r, orderId: e.target.value }))}
                  className="rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs"
                />
                <input
                  required
                  type="number"
                  step="0.5"
                  placeholder={lang === 'ar' ? 'المبلغ' : 'Amount'}
                  value={refundForm.amount}
                  onChange={(e) => setRefundForm((r) => ({ ...r, amount: e.target.value }))}
                  className="rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              <input
                required
                type="text"
                placeholder={lang === 'ar' ? 'سبب الاسترداد' : 'Refund Reason'}
                value={refundForm.reason}
                onChange={(e) => setRefundForm((r) => ({ ...r, reason: e.target.value }))}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
              />
              <button type="submit" className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white">
                {t(translations.admin.refund, lang)}
              </button>
            </form>
          </div>
        )}

        {/* TAB: AUDIT LOGS & TICKETS */}
        {tab === 'audit' && (
          <div className="rounded-2xl border border-stone-200 bg-white p-6 space-y-4">
            <h3 className="font-bold text-stone-900">{t(translations.admin.ticketsAudit, lang)}</h3>
            {!isSuperAdmin ? (
              <p className="text-xs text-stone-500">
                {lang === 'ar'
                  ? 'سجلات التدقيق التفصيلية متاحة عند تسجيل الدخول بحساب المدير العام.'
                  : 'Detailed audit logs and support tickets unlock upon Super Admin sign-in.'}
              </p>
            ) : (
              <div className="space-y-2 font-mono text-xs">
                {(adminData?.auditLogs ?? []).map((log) => (
                  <div key={log.id} className="flex justify-between border-b border-stone-100 py-2">
                    <span className="font-semibold text-stone-900">
                      {log.action} · {log.entityType} #{log.entityId}
                    </span>
                    <span className="text-stone-500">{new Date(log.createdAt).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
