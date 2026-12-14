import { useEffect, useState } from 'react';
import { Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { t, translations, type AppLang } from '../core/i18n';
import { authFetch } from '../lib/firebase';
import { LiveMap } from './LiveMap';
import type { BranchRecord, CartItem, OrderRecord } from '../types/ecosystem';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  lang: AppLang;
  items: CartItem[];
  branches: BranchRecord[];
  isSignedIn: boolean;
  onSignIn: () => void;
  onUpdateQty: (index: number, delta: number) => void;
  onRemoveItem: (index: number) => void;
  onClearCart: () => void;
  onOrderCreated: (order: OrderRecord) => void;
}

export function CartDrawer({
  isOpen,
  onClose,
  lang,
  items,
  branches,
  isSignedIn,
  onSignIn,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onOrderCreated,
}: CartDrawerProps) {
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'COD' | 'CARD_GATEWAY'>('COD');
  const [addressText, setAddressText] = useState(
    lang === 'ar' ? 'حي العليا، طريق التحلية، مبنى 14' : 'Al Olaya, Tahlia St, Bldg 14',
  );
  const [coords, setCoords] = useState<{ lat: number; lng: number }>({ lat: 24.7005, lng: 46.6845 });
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'info'; text: string } | null>(null);
  const [quote, setQuote] = useState<{
    subtotal: number;
    deliveryFee: number;
    discountAmount: number;
    totalAmount: number;
    couponApplied: boolean;
    couponMessageAr?: string;
    couponMessageEn?: string;
  } | null>(null);

  const activeBranchId = items[0]?.branchId;
  const activeBranch = branches.find((b) => b.id === activeBranchId);

  useEffect(() => {
    if (!isOpen || items.length === 0 || !activeBranchId) {
      setQuote(null);
      return;
    }

    let cancelled = false;
    fetch('/api/public/quote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId: activeBranchId,
        items: items.map((i) => ({
          productId: i.product.id,
          quantity: i.quantity,
          selectedOptionIds: i.selectedOptions.map((o) => o.id),
        })),
        couponCode: appliedCoupon,
        customerLat: coords.lat,
        customerLng: coords.lng,
      }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.quote) {
          setQuote(data.quote);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [isOpen, items, activeBranchId, appliedCoupon, coords]);

  if (!isOpen) return null;

  const handleApplyCoupon = () => {
    setAppliedCoupon(couponInput.trim().toUpperCase());
  };

  const handleCheckout = async () => {
    if (items.length === 0 || !activeBranchId) return;
    if (!addressText.trim()) {
      setFeedback({
        type: 'error',
        text: lang === 'ar' ? 'يرجى إدخال عنوان التوصيل' : 'Delivery address is required',
      });
      return;
    }
    if (!isSignedIn) {
      setFeedback({
        type: 'info',
        text: t(translations.auth.authRequiredBody, lang),
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const response = await authFetch('/api/customer/orders', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId,
          items: items.map((i) => ({
            productId: i.product.id,
            quantity: i.quantity,
            selectedOptionIds: i.selectedOptions.map((o) => o.id),
          })),
          paymentMethod,
          gatewayToken: paymentMethod === 'CARD_GATEWAY' ? `MW-AUTH-${Date.now()}` : undefined,
          couponCode: appliedCoupon,
          notes,
          deliveryAddressText: addressText,
          deliveryLat: coords.lat,
          deliveryLng: coords.lng,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setFeedback({ type: 'error', text: data.errorAr || data.error || 'Checkout failed' });
        return;
      }
      onClearCart();
      onOrderCreated(data.order);
      onClose();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Checkout failed',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const currency = t(translations.brand.currency, lang);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-label={t(translations.cart.title, lang)}
        className="flex h-full w-full max-w-lg flex-col bg-[#FAF9F6] shadow-2xl border-s border-stone-200"
      >
        <div className="flex items-center justify-between border-b border-stone-200 bg-white px-6 py-4">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="h-5 w-5 text-amber-700" />
            <h2 className="text-lg font-bold text-stone-900">{t(translations.cart.title, lang)}</h2>
          </div>
          <button
            type="button"
            aria-label={t(translations.common.cancel, lang)}
            onClick={onClose}
            className="rounded-lg p-2 text-stone-500 hover:bg-stone-100 hover:text-stone-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {items.length === 0 ? (
            <div className="rounded-xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-600">
              {t(translations.cart.empty, lang)}
            </div>
          ) : (
            <>
              <div className="space-y-3">
                {items.map((item, idx) => {
                  const optSum = item.selectedOptions.reduce((s, o) => s + o.priceDelta, 0);
                  const lineTotal = (Number(item.product.price) + optSum) * item.quantity;
                  return (
                    <div
                      key={`${item.product.id}-${idx}`}
                      className="flex items-start justify-between gap-4 rounded-xl border border-stone-200 bg-white p-4"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-stone-900">
                          {lang === 'ar' ? item.product.nameAr : item.product.nameEn}
                        </p>
                        {item.selectedOptions.length > 0 && (
                          <p className="mt-1 text-xs text-stone-500">
                            {item.selectedOptions.map((o) => (lang === 'ar' ? o.nameAr : o.nameEn)).join(' · ')}
                          </p>
                        )}
                        <p className="mt-1.5 font-mono text-sm font-semibold text-amber-700 tabular-nums">
                          {lineTotal.toFixed(2)} {currency}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label="Decrease quantity"
                          onClick={() => onUpdateQty(idx, -1)}
                          className="rounded-md border border-stone-200 p-1.5 text-stone-700 hover:bg-stone-100"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-6 text-center font-mono text-sm font-medium tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label="Increase quantity"
                          onClick={() => onUpdateQty(idx, 1)}
                          className="rounded-md border border-stone-200 p-1.5 text-stone-700 hover:bg-stone-100"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Remove item"
                          onClick={() => onRemoveItem(idx)}
                          className="ms-1 rounded-md p-1.5 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Coupon */}
              <div className="rounded-xl border border-stone-200 bg-white p-4 space-y-2">
                <label className="block text-xs font-semibold text-stone-700">
                  {t(translations.cart.couponLabel, lang)}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value)}
                    placeholder="MAWASIL20"
                    className="flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm font-mono uppercase focus:border-stone-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleApplyCoupon}
                    className="rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800 whitespace-nowrap"
                  >
                    {t(translations.cart.applyCoupon, lang)}
                  </button>
                </div>
                {quote?.couponMessageEn && (
                  <p className={`text-xs ${quote.couponApplied ? 'text-teal-700' : 'text-amber-700'}`}>
                    {lang === 'ar' ? quote.couponMessageAr : quote.couponMessageEn}
                  </p>
                )}
              </div>

              {/* Delivery Address + Interactive Map Pin */}
              <div className="rounded-xl border border-stone-200 bg-white p-4 space-y-3">
                <label className="block text-xs font-semibold text-stone-700">
                  {t(translations.cart.deliveryAddress, lang)}
                </label>
                <input
                  type="text"
                  value={addressText}
                  onChange={(e) => setAddressText(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
                />
                <LiveMap
                  center={[coords.lat, coords.lng]}
                  zoom={13}
                  heightClass="h-40"
                  lang={lang}
                  interactivePick
                  onPickLocation={(lat, lng) => setCoords({ lat, lng })}
                  markers={[
                    ...(activeBranch
                      ? [
                          {
                            id: 'branch',
                            lat: activeBranch.lat,
                            lng: activeBranch.lng,
                            label: lang === 'ar' ? activeBranch.nameAr : activeBranch.nameEn,
                            kind: 'branch' as const,
                          },
                        ]
                      : []),
                    {
                      id: 'dropoff',
                      lat: coords.lat,
                      lng: coords.lng,
                      label: lang === 'ar' ? 'موقع التوصيل' : 'Dropoff Pin',
                      kind: 'customer',
                    },
                  ]}
                />
                <p className="font-mono text-[11px] text-stone-500 tabular-nums">
                  {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
                </p>
              </div>

              {/* Payment Method & Notes */}
              <div className="rounded-xl border border-stone-200 bg-white p-4 space-y-3">
                <span className="block text-xs font-semibold text-stone-700">
                  {t(translations.cart.paymentMethod, lang)}
                </span>
                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('COD')}
                    className={`rounded-lg border px-3 py-2.5 text-start text-xs font-semibold transition-colors ${
                      paymentMethod === 'COD'
                        ? 'border-stone-900 bg-stone-900 text-white'
                        : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                    }`}
                  >
                    {t(translations.cart.cod, lang)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('CARD_GATEWAY')}
                    className={`rounded-lg border px-3 py-2.5 text-start text-xs font-semibold transition-colors ${
                      paymentMethod === 'CARD_GATEWAY'
                        ? 'border-stone-900 bg-stone-900 text-white'
                        : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                    }`}
                  >
                    {t(translations.cart.cardGateway, lang)}
                  </button>
                </div>

                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t(translations.cart.orderNotes, lang)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
                />
              </div>

              {/* Totals */}
              {quote && (
                <div className="rounded-xl border border-stone-200 bg-white p-4 space-y-2 text-sm">
                  <div className="flex justify-between text-stone-600">
                    <span>{t(translations.cart.subtotal, lang)}</span>
                    <span className="font-mono tabular-nums">
                      {quote.subtotal.toFixed(2)} {currency}
                    </span>
                  </div>
                  <div className="flex justify-between text-stone-600">
                    <span>{t(translations.cart.deliveryFee, lang)}</span>
                    <span className="font-mono tabular-nums">
                      {quote.deliveryFee.toFixed(2)} {currency}
                    </span>
                  </div>
                  {quote.discountAmount > 0 && (
                    <div className="flex justify-between text-teal-700">
                      <span>{t(translations.cart.discount, lang)}</span>
                      <span className="font-mono tabular-nums">
                        -{quote.discountAmount.toFixed(2)} {currency}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-stone-200 pt-2 text-base font-bold text-stone-900">
                    <span>{t(translations.cart.total, lang)}</span>
                    <span className="font-mono tabular-nums">
                      {quote.totalAmount.toFixed(2)} {currency}
                    </span>
                  </div>
                </div>
              )}

              {feedback && (
                <div
                  className={`rounded-xl border p-3 text-xs ${
                    feedback.type === 'error'
                      ? 'border-rose-200 bg-rose-50 text-rose-800'
                      : 'border-amber-200 bg-amber-50 text-amber-900'
                  }`}
                >
                  <p>{feedback.text}</p>
                  {!isSignedIn && (
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="mt-2 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800"
                    >
                      {t(translations.auth.googleSignIn, lang)}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {items.length > 0 && (
          <div className="border-t border-stone-200 bg-white p-4">
            <button
              type="button"
              disabled={submitting}
              onClick={handleCheckout}
              className="w-full rounded-xl bg-amber-600 py-3 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50 transition-colors"
            >
              {submitting ? t(translations.common.loading, lang) : t(translations.cart.placeOrder, lang)}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
