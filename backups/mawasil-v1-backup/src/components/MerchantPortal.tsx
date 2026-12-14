import { useMemo, useState } from 'react';
import { BarChart3, Building, ClipboardList, PackagePlus } from 'lucide-react';
import { t, translations, type AppLang } from '../core/i18n';
import { ORDER_STATUS_LABELS, type OrderStatus } from '../core/orderEngine';
import { authFetch } from '../lib/firebase';
import type { AuthSessionState, CatalogPayload, LiveOverviewPayload } from '../types/ecosystem';

interface MerchantPortalProps {
  lang: AppLang;
  catalog: CatalogPayload | null;
  overview: LiveOverviewPayload | null;
  session: AuthSessionState | null;
  onSignIn: () => void;
  onRefreshData: () => void;
}

export function MerchantPortal({
  lang,
  catalog,
  overview,
  session,
  onSignIn,
  onRefreshData,
}: MerchantPortalProps) {
  const [selectedMerchantId, setSelectedMerchantId] = useState<number>(
    catalog?.merchants[0]?.id ?? 1,
  );
  const [tab, setTab] = useState<'orders' | 'products' | 'branches' | 'finance'>('orders');
  const [newProd, setNewProd] = useState({
    nameAr: '',
    nameEn: '',
    descriptionAr: '',
    descriptionEn: '',
    price: '',
    stockQty: '40',
  });
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const currency = t(translations.brand.currency, lang);
  const merchants = catalog?.merchants ?? [];
  const activeMerchant = merchants.find((m) => m.id === selectedMerchantId) ?? merchants[0];

  const merchantOrders = useMemo(
    () => (overview?.orders ?? []).filter((o) => o.merchantId === activeMerchant?.id),
    [overview, activeMerchant],
  );
  const merchantProducts = useMemo(
    () => (catalog?.products ?? []).filter((p) => p.merchantId === activeMerchant?.id),
    [catalog, activeMerchant],
  );
  const merchantBranches = useMemo(
    () => (catalog?.branches ?? []).filter((b) => b.merchantId === activeMerchant?.id),
    [catalog, activeMerchant],
  );
  const merchantCategories = useMemo(
    () => (catalog?.categories ?? []).filter((c) => c.merchantId === activeMerchant?.id),
    [catalog, activeMerchant],
  );

  const financeSummary = useMemo(() => {
    return merchantOrders.reduce(
      (acc, o) => {
        if (o.status !== 'CANCELLED') {
          acc.gross += Number(o.subtotal);
          acc.commission += Number(o.commissionAmount);
          acc.net += Number(o.merchantNetAmount);
        }
        return acc;
      },
      { gross: 0, commission: 0, net: 0 },
    );
  }, [merchantOrders]);

  const handleTransition = async (orderId: number, nextStatus: OrderStatus) => {
    if (!session) {
      onSignIn();
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/orders/${orderId}/transition`, {
        method: 'POST',
        body: JSON.stringify({ nextStatus, portalContext: 'MERCHANT' }),
      });
      const data = await res.json();
      if (res.ok) {
        setFeedback(lang === 'ar' ? `تم تحديث حالة الطلب إلى ${nextStatus}` : `Order moved to ${nextStatus}`);
        onRefreshData();
      } else {
        setFeedback(data.error || 'Transition error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) {
      onSignIn();
      return;
    }
    if (!activeMerchant || !merchantCategories[0]) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/merchant/products', {
        method: 'POST',
        body: JSON.stringify({
          merchantId: activeMerchant.id,
          categoryId: merchantCategories[0].id,
          nameAr: newProd.nameAr,
          nameEn: newProd.nameEn,
          descriptionAr: newProd.descriptionAr,
          descriptionEn: newProd.descriptionEn,
          price: Number(newProd.price),
          stockQty: Number(newProd.stockQty),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setFeedback(lang === 'ar' ? 'تمت إضافة الصنف وتحديث المخزون في قاعدة البيانات' : 'Product added to database');
        setNewProd({ nameAr: '', nameEn: '', descriptionAr: '', descriptionEn: '', price: '', stockQty: '40' });
        onRefreshData();
      } else {
        setFeedback(data.error || 'Failed to add product');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Store Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-6">
        <div>
          <h1 className="text-xl font-bold text-stone-900">{t(translations.merchant.title, lang)}</h1>
          <p className="text-xs text-stone-500">
            {activeMerchant
              ? `${lang === 'ar' ? activeMerchant.nameAr : activeMerchant.nameEn} · ${activeMerchant.verificationStatus}`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Select Merchant"
            value={activeMerchant?.id ?? ''}
            onChange={(e) => setSelectedMerchantId(Number(e.target.value))}
            className="rounded-lg border border-stone-300 bg-[#FAF9F6] px-3 py-2 text-xs font-semibold text-stone-900"
          >
            {merchants.map((m) => (
              <option key={m.id} value={m.id}>
                {lang === 'ar' ? m.nameAr : m.nameEn}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Financial Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs text-stone-500">{t(translations.merchant.grossSales, lang)}</p>
          <p className="mt-1 font-mono text-2xl font-bold text-stone-900 tabular-nums">
            {financeSummary.gross.toFixed(2)} {currency}
          </p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs text-stone-500">{t(translations.merchant.platformCommission, lang)}</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-700 tabular-nums">
            -{financeSummary.commission.toFixed(2)} {currency}
          </p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs text-stone-500">{t(translations.merchant.netPayout, lang)}</p>
          <p className="mt-1 font-mono text-2xl font-bold text-teal-700 tabular-nums">
            {financeSummary.net.toFixed(2)} {currency}
          </p>
        </div>
      </div>

      {/* Portal Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 pb-3">
        {(
          [
            ['orders', translations.merchant.incomingOrders, ClipboardList],
            ['products', translations.merchant.productsInventory, PackagePlus],
            ['branches', translations.merchant.branchesHours, Building],
            ['finance', translations.merchant.financeReports, BarChart3],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === key ? 'bg-stone-900 text-white' : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{t(label, lang)}</span>
          </button>
        ))}
      </div>

      {feedback && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-800">
          {feedback}
        </div>
      )}

      {/* INCOMING ORDERS */}
      {tab === 'orders' && (
        <div className="space-y-3">
          {merchantOrders.length === 0 ? (
            <div className="rounded-xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
              {t(translations.orders.noOrders, lang)}
            </div>
          ) : (
            merchantOrders.map((order) => (
              <div
                key={order.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-stone-200 bg-white p-5"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-bold text-stone-900">{order.orderNumber}</span>
                    <span className="text-xs font-semibold text-amber-700">
                      {t(ORDER_STATUS_LABELS[order.status], lang)}
                    </span>
                  </div>
                  <p className="text-xs text-stone-600">{order.deliveryAddressText}</p>
                  <p className="font-mono text-xs text-stone-500 tabular-nums">
                    {order.subtotal} {currency} · {order.paymentMethod}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {order.status === 'PENDING' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleTransition(order.id, 'ACCEPTED')}
                      className="rounded-lg bg-stone-900 px-3.5 py-2 text-xs font-semibold text-white"
                    >
                      {t(translations.merchant.acceptOrder, lang)}
                    </button>
                  )}
                  {order.status === 'ACCEPTED' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleTransition(order.id, 'PREPARING')}
                      className="rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white"
                    >
                      {t(translations.merchant.startPreparing, lang)}
                    </button>
                  )}
                  {order.status === 'PREPARING' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleTransition(order.id, 'READY_FOR_PICKUP')}
                      className="rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white"
                    >
                      {t(translations.merchant.markReady, lang)}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* PRODUCTS & INVENTORY */}
      {tab === 'products' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form onSubmit={handleCreateProduct} className="space-y-3 rounded-2xl border border-stone-200 bg-white p-6 lg:col-span-5">
            <h3 className="text-base font-bold text-stone-900">{t(translations.merchant.addProduct, lang)}</h3>
            <input
              required
              type="text"
              placeholder={lang === 'ar' ? 'اسم المنتج (عربي)' : 'Product Name (Arabic)'}
              value={newProd.nameAr}
              onChange={(e) => setNewProd((p) => ({ ...p, nameAr: e.target.value }))}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              required
              type="text"
              placeholder={lang === 'ar' ? 'اسم المنتج (إنجليزي)' : 'Product Name (English)'}
              value={newProd.nameEn}
              onChange={(e) => setNewProd((p) => ({ ...p, nameEn: e.target.value }))}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                type="number"
                step="0.5"
                min="1"
                placeholder={lang === 'ar' ? 'السعر (ر.س)' : 'Price (SAR)'}
                value={newProd.price}
                onChange={(e) => setNewProd((p) => ({ ...p, price: e.target.value }))}
                className="rounded-lg border border-stone-300 px-3 py-2 font-mono text-sm"
              />
              <input
                required
                type="number"
                min="0"
                placeholder={lang === 'ar' ? 'المخزون' : 'Stock Qty'}
                value={newProd.stockQty}
                onChange={(e) => setNewProd((p) => ({ ...p, stockQty: e.target.value }))}
                className="rounded-lg border border-stone-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-amber-600 py-2.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              {t(translations.merchant.addProduct, lang)}
            </button>
          </form>

          <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white lg:col-span-7">
            <table className="w-full text-start text-sm">
              <thead className="border-b border-stone-200 bg-stone-50 text-xs text-stone-600">
                <tr>
                  <th className="px-4 py-3 text-start">{lang === 'ar' ? 'المنتج' : 'Product'}</th>
                  <th className="px-4 py-3 text-end">{lang === 'ar' ? 'السعر' : 'Price'}</th>
                  <th className="px-4 py-3 text-end">{lang === 'ar' ? 'المخزون' : 'Stock'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {merchantProducts.map((prod) => {
                  const inv = catalog?.inventory.find((i) => i.productId === prod.id);
                  return (
                    <tr key={prod.id} className="hover:bg-stone-50">
                      <td className="px-4 py-3 font-medium text-stone-900">
                        {lang === 'ar' ? prod.nameAr : prod.nameEn}
                      </td>
                      <td className="px-4 py-3 text-end font-mono tabular-nums">
                        {prod.price} {currency}
                      </td>
                      <td className="px-4 py-3 text-end font-mono tabular-nums">
                        {inv?.stockQty ?? 50}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* BRANCHES */}
      {tab === 'branches' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {merchantBranches.map((b) => (
            <div key={b.id} className="rounded-xl border border-stone-200 bg-white p-5 space-y-2">
              <h3 className="font-bold text-stone-900">{lang === 'ar' ? b.nameAr : b.nameEn}</h3>
              <p className="text-xs text-stone-600">{b.addressText}</p>
              <p className="font-mono text-xs text-stone-500 tabular-nums">
                {b.workingHours} · {b.deliveryRadiusKm} km · {b.deliveryFee} {currency}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* COMMISSION STATEMENTS */}
      {tab === 'finance' && (
        <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-stone-200 bg-stone-50 text-xs text-stone-600">
              <tr>
                <th className="px-4 py-3 text-start">{t(translations.orders.orderNumber, lang)}</th>
                <th className="px-4 py-3 text-end">{t(translations.merchant.grossSales, lang)}</th>
                <th className="px-4 py-3 text-end">{t(translations.merchant.platformCommission, lang)}</th>
                <th className="px-4 py-3 text-end">{t(translations.merchant.netPayout, lang)}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {merchantOrders.map((o) => (
                <tr key={o.id}>
                  <td className="px-4 py-3 font-mono font-semibold text-stone-900">{o.orderNumber}</td>
                  <td className="px-4 py-3 text-end font-mono tabular-nums">{o.subtotal} {currency}</td>
                  <td className="px-4 py-3 text-end font-mono text-amber-700 tabular-nums">-{o.commissionAmount} {currency}</td>
                  <td className="px-4 py-3 text-end font-mono font-semibold text-teal-700 tabular-nums">{o.merchantNetAmount} {currency}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
