import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Heart,
  MapPin,
  Search,
  ShoppingBag,
  Smartphone,
  Star,
  Store,
  Truck,
} from 'lucide-react';
import { t, translations, type AppLang } from '../core/i18n';
import { ORDER_LIFECYCLE_STEPS, ORDER_STATUS_LABELS } from '../core/orderEngine';
import { authFetch } from '../lib/firebase';
import { LiveMap } from './LiveMap';
import type {
  CatalogPayload,
  LiveOverviewPayload,
  MerchantRecord,
  OrderRecord,
  ProductOption,
  ProductRecord,
} from '../types/ecosystem';

export type PublicSubPage =
  | 'directory'
  | 'track'
  | 'services'
  | 'about'
  | 'faq'
  | 'contact'
  | 'downloads'
  | 'onboarding'
  | 'legal';

interface PublicMarketplaceProps {
  lang: AppLang;
  catalog: CatalogPayload | null;
  overview: LiveOverviewPayload | null;
  activeSubPage: PublicSubPage;
  onChangeSubPage: (page: PublicSubPage) => void;
  favorites: number[];
  onToggleFavorite: (merchantId: number) => void;
  onAddToCart: (product: ProductRecord, branchId: number, selectedOptions: ProductOption[]) => void;
  onOpenCart: () => void;
  cartCount: number;
  isSignedIn: boolean;
  onSignIn: () => void;
  onRefreshData: () => void;
}

export function PublicMarketplace({
  lang,
  catalog,
  overview,
  activeSubPage,
  onChangeSubPage,
  favorites,
  onToggleFavorite,
  onAddToCart,
  onOpenCart,
  cartCount,
  isSignedIn,
  onSignIn,
  onRefreshData,
}: PublicMarketplaceProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'restaurant' | 'grocery' | 'pharmacy' | 'retail'>('all');
  const [selectedMerchant, setSelectedMerchant] = useState<MerchantRecord | null>(null);
  const [customizingProduct, setCustomizingProduct] = useState<ProductRecord | null>(null);
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const [trackInput, setTrackInput] = useState('MW-2026-1041');
  const [trackedOrder, setTrackedOrder] = useState<{
    order: OrderRecord;
    merchant?: MerchantRecord;
    courier?: { fullName: string; vehicleType: string; plateNumber: string; currentLat: number | null; currentLng: number | null } | null;
    branch?: { lat: number; lng: number; nameAr: string; nameEn: string };
    history: Array<{ id: number; toStatus: string; note: string; createdAt: string }>;
  } | null>(null);
  const [contactForm, setContactForm] = useState({ name: '', email: '', subject: '', message: '' });
  const [contactStatus, setContactStatus] = useState<string | null>(null);
  const [onboardingMode, setOnboardingMode] = useState<'merchant' | 'courier'>('merchant');
  const [merchantForm, setMerchantForm] = useState({ nameAr: '', nameEn: '', type: 'restaurant', city: 'الرياض', addressText: '' });
  const [courierForm, setCourierForm] = useState({ vehicleType: 'MOTORCYCLE', plateNumber: '', nationalId: '' });
  const [onboardingMsg, setOnboardingMsg] = useState<string | null>(null);

  const currency = t(translations.brand.currency, lang);
  const BackArrow = lang === 'ar' ? ArrowRight : ArrowLeft;

  const filteredMerchants = useMemo(() => {
    const list = catalog?.merchants ?? [];
    return list.filter((m) => {
      if (typeFilter !== 'all' && m.type !== typeFilter) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        m.nameAr.toLowerCase().includes(q) ||
        m.nameEn.toLowerCase().includes(q) ||
        m.descriptionAr.toLowerCase().includes(q) ||
        m.descriptionEn.toLowerCase().includes(q)
      );
    });
  }, [catalog, typeFilter, searchQuery]);

  const merchantBranches = useMemo(() => {
    if (!selectedMerchant || !catalog) return [];
    return catalog.branches.filter((b) => b.merchantId === selectedMerchant.id);
  }, [selectedMerchant, catalog]);

  const merchantProducts = useMemo(() => {
    if (!selectedMerchant || !catalog) return [];
    return catalog.products.filter((p) => p.merchantId === selectedMerchant.id);
  }, [selectedMerchant, catalog]);

  const defaultTrackedOrder = useMemo(() => {
    if (trackedOrder) return trackedOrder;
    if (!overview) return null;
    const first =
      overview.orders.find((o) => o.orderNumber === 'MW-2026-1041') ??
      overview.orders.find((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED') ??
      overview.orders[0];
    if (!first) return null;
    const branch = overview.branches.find((b) => b.id === first.branchId);
    const merchant = overview.merchants.find((m) => m.id === first.merchantId);
    const courier = overview.couriers.find((c) => c.id === first.courierId) ?? null;
    const history = overview.statusHistory.filter((h) => h.orderId === first.id);
    return { order: first, branch, merchant, courier, history };
  }, [trackedOrder, overview]);

  const handleTrackLookup = async () => {
    if (!trackInput.trim()) return;
    const res = await fetch(`/api/public/orders/${encodeURIComponent(trackInput.trim())}/track`);
    if (res.ok) {
      const data = await res.json();
      setTrackedOrder(data);
    }
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactStatus(null);
    const res = await fetch('/api/public/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contactName: contactForm.name,
        contactEmail: contactForm.email,
        subject: contactForm.subject,
        message: contactForm.message,
      }),
    });
    if (res.ok) {
      setContactStatus(lang === 'ar' ? 'تم استلام رسالتك وتسجيل تذكرة دعم في النظام المركزي.' : 'Inquiry submitted and ticket logged in the central database.');
      setContactForm({ name: '', email: '', subject: '', message: '' });
    } else {
      setContactStatus(lang === 'ar' ? 'يرجى تعبئة جميع الحقول المطلوبة.' : 'Please complete all required fields.');
    }
  };

  const handleOnboardingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onSignIn();
      return;
    }
    setOnboardingMsg(null);
    const url = onboardingMode === 'merchant' ? '/api/onboarding/merchant' : '/api/onboarding/courier';
    const body = onboardingMode === 'merchant' ? merchantForm : courierForm;
    const res = await authFetch(url, { method: 'POST', body: JSON.stringify(body) });
    const data = await res.json();
    if (res.ok) {
      setOnboardingMsg(
        lang === 'ar'
          ? 'تم تسجيل الطلب بنجاح وحالته الآن بانتظار المراجعة والاعتماد من الإدارة العليا.'
          : 'Registration saved in PostgreSQL and awaiting Super Admin approval.',
      );
      onRefreshData();
    } else {
      setOnboardingMsg(data.error || 'Error submitting registration');
    }
  };

  return (
    <div className="space-y-8">
      {/* Sub-page Secondary Navigation Strip */}
      <div className="flex items-center justify-between gap-3 border-b border-stone-200 pb-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {(
            [
              ['directory', translations.nav.marketplace],
              ['track', translations.hero.trackOrderBtn],
              ['services', translations.nav.services],
              ['about', translations.nav.about],
              ['faq', translations.nav.faq],
              ['contact', translations.nav.contact],
              ['downloads', translations.nav.downloads],
              ['onboarding', { ar: 'انضم كشريك أو مندوب', en: 'Partner & Courier Signup' }],
              ['legal', { ar: 'الخصوصية والشروط', en: 'Privacy & Terms' }],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setSelectedMerchant(null);
                onChangeSubPage(key);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeSubPage === key
                  ? 'bg-stone-900 text-white'
                  : 'text-stone-600 hover:bg-stone-200/70 hover:text-stone-900'
              }`}
            >
              {t(label, lang)}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onOpenCart}
          className="inline-flex items-center gap-2 rounded-lg border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-stone-900 hover:bg-stone-50 whitespace-nowrap shrink-0"
        >
          <ShoppingBag className="h-4 w-4 text-amber-700" />
          <span>{t(translations.cart.title, lang)}</span>
          <span className="font-mono tabular-nums text-amber-700">({cartCount})</span>
        </button>
      </div>

      {/* DIRECTORY & HERO */}
      {activeSubPage === 'directory' && !selectedMerchant && (
        <div className="space-y-10">
          {/* Split Hero */}
          <section className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12">
            <div className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-8 lg:col-span-7">
              <div className="space-y-4">
                <p className="text-xs font-semibold text-amber-700">
                  {t(translations.brand.tagline, lang)}
                </p>
                <h1 className="text-3xl font-bold leading-tight text-stone-900 sm:text-4xl [text-wrap:balance]">
                  {t(translations.hero.headline, lang)}
                </h1>
                <p className="max-w-2xl text-base leading-relaxed text-stone-600">
                  {t(translations.hero.subtitle, lang)}
                </p>
              </div>

              <div className="mt-8 space-y-4">
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute top-3 start-3.5 h-4 w-4 text-stone-400" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t(translations.hero.searchPlaceholder, lang)}
                      className="w-full rounded-xl border border-stone-300 bg-[#FAF9F6] py-2.5 ps-10 pe-4 text-sm text-stone-900 focus:border-stone-900 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeSubPage('track')}
                    className="rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-amber-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    {t(translations.hero.trackOrderBtn, lang)}
                  </button>
                </div>

                {catalog?.promotions[0] && (
                  <p className="text-xs text-stone-600">
                    {lang === 'ar' ? catalog.promotions[0].titleAr : catalog.promotions[0].titleEn}
                    <span className="mx-2" aria-hidden="true">·</span>
                    <span className="font-mono font-semibold text-teal-700">MAWASIL20</span>
                  </p>
                )}
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-stone-200 bg-stone-200 lg:col-span-5">
              <img
                src="/src/assets/images/hero_mawasil_delivery_1797203239677.jpg"
                alt={t(translations.brand.name, lang)}
                referrerPolicy="no-referrer"
                className="h-72 w-full object-cover lg:h-full"
              />
            </div>
          </section>

          {/* Operational KPI Strip */}
          <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              {
                label: lang === 'ar' ? 'المتاجر المعتمدة' : 'Verified Stores',
                val: String(catalog?.merchants.length ?? 0),
              },
              {
                label: lang === 'ar' ? 'الأصناف الحية' : 'Live Catalog Items',
                val: String(catalog?.products.length ?? 0),
              },
              {
                label: lang === 'ar' ? 'المندوبون المتصلون' : 'Online Couriers',
                val: String(overview?.couriers.filter((c) => c.isOnline).length ?? 0),
              },
              {
                label: lang === 'ar' ? 'الطلبات المسجلة' : 'Recorded Orders',
                val: String(overview?.orders.length ?? 0),
              },
            ].map((kpi) => (
              <div key={kpi.label} className="rounded-xl border border-stone-200 bg-white px-5 py-4">
                <p className="text-xs text-stone-500">{kpi.label}</p>
                <p className="mt-1 font-mono text-2xl font-bold text-stone-900 tabular-nums">{kpi.val}</p>
              </div>
            ))}
          </section>

          {/* Category Filter & Merchants Grid */}
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-xl font-bold text-stone-900">
                {lang === 'ar' ? 'دليل المطاعم والمتاجر والصيدليات' : 'Restaurants, Groceries & Pharmacies'}
              </h2>
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-stone-200/70 p-1">
                {(['all', 'restaurant', 'grocery', 'pharmacy', 'retail'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setTypeFilter(cat)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      typeFilter === cat
                        ? 'bg-white text-stone-900 shadow-sm'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {t(translations.categories[cat], lang)}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-2">
              {filteredMerchants.map((merchant) => {
                const branch = catalog?.branches.find((b) => b.merchantId === merchant.id);
                const isFav = favorites.includes(merchant.id);
                const categoryLabel =
                  translations.categories[merchant.type as keyof typeof translations.categories] ??
                  translations.categories.retail;

                return (
                  <div
                    key={merchant.id}
                    className="group overflow-hidden rounded-2xl border border-stone-200 bg-white transition-transform duration-150 hover:-translate-y-0.5"
                  >
                    <div className="relative h-52 w-full bg-stone-100">
                      <img
                        src={merchant.imageUrl || '/src/assets/images/store_riyadh_grill_1797203239927.jpg'}
                        alt={lang === 'ar' ? merchant.nameAr : merchant.nameEn}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        aria-label={`${t(translations.store.favorite, lang)} ${lang === 'ar' ? merchant.nameAr : merchant.nameEn}`}
                        onClick={() => onToggleFavorite(merchant.id)}
                        className="absolute top-3 end-3 rounded-lg bg-white/95 p-2 text-stone-700 shadow-sm hover:text-rose-600"
                      >
                        <Heart className={`h-4 w-4 ${isFav ? 'fill-rose-600 text-rose-600' : ''}`} />
                      </button>
                    </div>

                    <div className="p-5 space-y-3">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <h3 className="text-lg font-bold text-stone-900">
                            {lang === 'ar' ? merchant.nameAr : merchant.nameEn}
                          </h3>
                          <p className="mt-0.5 text-xs text-stone-500">
                            {t(categoryLabel, lang)}
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{merchant.ratingAvg} ★</span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span>
                              {branch ? `${branch.prepTimeMins} ${t(translations.store.mins, lang)}` : '20 mins'}
                            </span>
                          </p>
                        </div>
                        <span className={`text-xs font-semibold ${merchant.isOpen ? 'text-teal-700' : 'text-rose-600'}`}>
                          {merchant.isOpen ? t(translations.store.openNow, lang) : t(translations.store.closed, lang)}
                        </span>
                      </div>

                      <p className="text-sm text-stone-600 line-clamp-2">
                        {lang === 'ar' ? merchant.descriptionAr : merchant.descriptionEn}
                      </p>

                      <div className="flex items-center justify-between border-t border-stone-100 pt-3">
                        <div className="text-xs text-stone-500 font-mono tabular-nums">
                          {t(translations.store.deliveryFee, lang)}: {branch?.deliveryFee ?? '9.00'} {currency}
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          {t(translations.store.minOrder, lang)}: {branch?.minOrderAmount ?? '20.00'} {currency}
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedMerchant(merchant)}
                          className="rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800 whitespace-nowrap"
                        >
                          {lang === 'ar' ? 'تصفح القائمة' : 'Browse Menu'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* MERCHANT MENU & PRODUCT CUSTOMIZATION */}
      {activeSubPage === 'directory' && selectedMerchant && (
        <div className="space-y-6">
          <button
            type="button"
            onClick={() => setSelectedMerchant(null)}
            className="inline-flex items-center gap-2 text-sm font-semibold text-stone-700 hover:text-stone-900"
          >
            <BackArrow className="h-4 w-4" />
            <span>{t(translations.store.backToStores, lang)}</span>
          </button>

          <div className="grid grid-cols-1 gap-6 rounded-2xl border border-stone-200 bg-white p-6 lg:grid-cols-12">
            <img
              src={selectedMerchant.imageUrl}
              alt={lang === 'ar' ? selectedMerchant.nameAr : selectedMerchant.nameEn}
              referrerPolicy="no-referrer"
              className="h-52 w-full rounded-xl object-cover lg:col-span-4"
            />
            <div className="flex flex-col justify-between space-y-3 lg:col-span-8">
              <div>
                <h2 className="text-2xl font-bold text-stone-900">
                  {lang === 'ar' ? selectedMerchant.nameAr : selectedMerchant.nameEn}
                </h2>
                <p className="mt-1 text-sm text-stone-600">
                  {lang === 'ar' ? selectedMerchant.descriptionAr : selectedMerchant.descriptionEn}
                </p>
              </div>
              {merchantBranches[0] && (
                <div className="flex flex-wrap gap-4 border-t border-stone-100 pt-3 text-xs text-stone-600">
                  <span>{merchantBranches[0].addressText}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{merchantBranches[0].workingHours}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {t(translations.store.deliveryFee, lang)}: {merchantBranches[0].deliveryFee} {currency}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {merchantProducts.map((prod) => {
              const branchId = merchantBranches[0]?.id ?? 1;
              const inv = catalog?.inventory.find((i) => i.productId === prod.id && i.branchId === branchId);
              const stock = inv?.stockQty ?? 50;

              return (
                <div
                  key={prod.id}
                  className="flex flex-col justify-between overflow-hidden rounded-xl border border-stone-200 bg-white"
                >
                  <div>
                    <img
                      src={prod.imageUrl || selectedMerchant.imageUrl}
                      alt={lang === 'ar' ? prod.nameAr : prod.nameEn}
                      referrerPolicy="no-referrer"
                      className="h-44 w-full object-cover"
                    />
                    <div className="p-4 space-y-1.5">
                      <h3 className="font-bold text-stone-900">
                        {lang === 'ar' ? prod.nameAr : prod.nameEn}
                      </h3>
                      <p className="text-xs text-stone-600 line-clamp-2">
                        {lang === 'ar' ? prod.descriptionAr : prod.descriptionEn}
                      </p>
                      <p className="pt-1 font-mono text-xs text-stone-500 tabular-nums">
                        {stock > 0
                          ? `${t(translations.store.inStock, lang)} (${stock})`
                          : t(translations.store.outOfStock, lang)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-stone-100 px-4 py-3">
                    <span className="font-mono text-base font-bold text-stone-900 tabular-nums">
                      {prod.price} {currency}
                    </span>
                    <button
                      type="button"
                      disabled={stock <= 0}
                      onClick={() => {
                        if (Array.isArray(prod.optionsJson) && prod.optionsJson.length > 0) {
                          setCustomizingProduct(prod);
                          setSelectedOptionIds([]);
                        } else {
                          onAddToCart(prod, branchId, []);
                        }
                      }}
                      className="rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-40 whitespace-nowrap"
                    >
                      {t(translations.store.addToCart, lang)}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Customization Modal */}
      {customizingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div role="dialog" className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 space-y-4 shadow-xl">
            <h3 className="text-lg font-bold text-stone-900">
              {t(translations.store.customizeItem, lang)}: {lang === 'ar' ? customizingProduct.nameAr : customizingProduct.nameEn}
            </h3>
            <div className="space-y-2">
              {customizingProduct.optionsJson.map((opt) => {
                const checked = selectedOptionIds.includes(opt.id);
                return (
                  <label
                    key={opt.id}
                    className="flex cursor-pointer items-center justify-between rounded-lg border border-stone-200 p-3 text-sm hover:bg-stone-50"
                  >
                    <span className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedOptionIds((prev) =>
                            checked ? prev.filter((x) => x !== opt.id) : [...prev, opt.id],
                          )
                        }
                      />
                      <span>{lang === 'ar' ? opt.nameAr : opt.nameEn}</span>
                    </span>
                    <span className="font-mono text-xs font-semibold text-amber-700 tabular-nums">
                      +{opt.priceDelta} {currency}
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCustomizingProduct(null)}
                className="rounded-lg border border-stone-300 px-4 py-2 text-xs font-semibold text-stone-700"
              >
                {t(translations.common.cancel, lang)}
              </button>
              <button
                type="button"
                onClick={() => {
                  const chosen = customizingProduct.optionsJson.filter((o) => selectedOptionIds.includes(o.id));
                  const branchId = merchantBranches[0]?.id ?? 1;
                  onAddToCart(customizingProduct, branchId, chosen);
                  setCustomizingProduct(null);
                }}
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
              >
                {t(translations.store.addToCart, lang)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LIVE ORDER TRACKING PAGE */}
      {activeSubPage === 'track' && (
        <div className="space-y-6">
          <div className="flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-bold text-stone-900">{t(translations.orders.liveTracking, lang)}</h2>
              <p className="text-xs text-stone-500">
                {lang === 'ar' ? 'أدخل رقم الطلب لمتابعة المسار الحي عبر الخريطة' : 'Enter an order number to track live courier GPS and status'}
              </p>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={trackInput}
                onChange={(e) => setTrackInput(e.target.value)}
                className="rounded-lg border border-stone-300 px-3 py-2 font-mono text-sm focus:border-stone-900 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleTrackLookup}
                className="rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800 whitespace-nowrap"
              >
                {t(translations.hero.trackOrderBtn, lang)}
              </button>
            </div>
          </div>

          {defaultTrackedOrder && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-6 lg:col-span-5">
                <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                  <div>
                    <p className="text-xs text-stone-500">{t(translations.orders.orderNumber, lang)}</p>
                    <p className="font-mono text-lg font-bold text-stone-900">{defaultTrackedOrder.order.orderNumber}</p>
                  </div>
                  <span className="font-semibold text-sm text-amber-700">
                    {t(ORDER_STATUS_LABELS[defaultTrackedOrder.order.status], lang)}
                  </span>
                </div>

                <div className="space-y-2">
                  {ORDER_LIFECYCLE_STEPS.map((step) => {
                    const currentIdx = ORDER_LIFECYCLE_STEPS.indexOf(defaultTrackedOrder.order.status);
                    const stepIdx = ORDER_LIFECYCLE_STEPS.indexOf(step);
                    const done = stepIdx <= currentIdx;
                    return (
                      <div key={step} className="flex items-center justify-between text-xs py-1">
                        <span className={done ? 'font-semibold text-stone-900' : 'text-stone-400'}>
                          {t(ORDER_STATUS_LABELS[step], lang)}
                        </span>
                        <span className={`font-mono ${done ? 'text-teal-700' : 'text-stone-300'}`}>
                          {done ? '✓' : '·'}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {defaultTrackedOrder.courier && (
                  <div className="border-t border-stone-100 pt-3 text-xs text-stone-600 space-y-1">
                    <p className="font-semibold text-stone-900">
                      {t(translations.orders.courierAssigned, lang)}: {defaultTrackedOrder.courier.fullName}
                    </p>
                    <p className="font-mono">
                      {defaultTrackedOrder.courier.vehicleType} · {defaultTrackedOrder.courier.plateNumber}
                    </p>
                  </div>
                )}
              </div>

              <div className="lg:col-span-7">
                <LiveMap
                  center={[defaultTrackedOrder.order.deliveryLat, defaultTrackedOrder.order.deliveryLng]}
                  zoom={13}
                  heightClass="h-96"
                  lang={lang}
                  markers={[
                    ...(defaultTrackedOrder.branch
                      ? [
                          {
                            id: 'branch',
                            lat: defaultTrackedOrder.branch.lat,
                            lng: defaultTrackedOrder.branch.lng,
                            label: lang === 'ar' ? defaultTrackedOrder.branch.nameAr : defaultTrackedOrder.branch.nameEn,
                            kind: 'branch' as const,
                          },
                        ]
                      : []),
                    ...(defaultTrackedOrder.courier?.currentLat && defaultTrackedOrder.courier?.currentLng
                      ? [
                          {
                            id: 'courier',
                            lat: defaultTrackedOrder.courier.currentLat,
                            lng: defaultTrackedOrder.courier.currentLng,
                            label: defaultTrackedOrder.courier.fullName,
                            kind: 'courier' as const,
                          },
                        ]
                      : []),
                    {
                      id: 'customer',
                      lat: defaultTrackedOrder.order.deliveryLat,
                      lng: defaultTrackedOrder.order.deliveryLng,
                      label: lang === 'ar' ? 'موقع العميل' : 'Customer',
                      kind: 'customer',
                    },
                  ]}
                  routePoints={
                    defaultTrackedOrder.branch
                      ? [
                          [defaultTrackedOrder.branch.lat, defaultTrackedOrder.branch.lng],
                          ...(defaultTrackedOrder.courier?.currentLat && defaultTrackedOrder.courier?.currentLng
                            ? [[defaultTrackedOrder.courier.currentLat, defaultTrackedOrder.courier.currentLng] as [number, number]]
                            : []),
                          [defaultTrackedOrder.order.deliveryLat, defaultTrackedOrder.order.deliveryLng],
                        ]
                      : undefined
                  }
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* SERVICES */}
      {activeSubPage === 'services' && (
        <section className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {[
            {
              icon: Store,
              titleAr: 'التجارة الفورية للمطاعم والمتاجر',
              titleEn: 'Instant Restaurant & Retail Commerce',
              descAr: 'إدارة القوائم، التخصيص، المخزون الفوري لكل فرع، وقبول الطلبات لحظياً.',
              descEn: 'Branch-level menus, item customization, live inventory, and instant order acceptance.',
            },
            {
              icon: Truck,
              titleAr: 'التوجيه الذكي وتتبع المندوبين',
              titleEn: 'Smart Dispatch & Live GPS Tracking',
              descAr: 'حساب المسافات، مناطق التغطية، وبث إحداثيات المندوب عبر خرائط OpenStreetMap.',
              descEn: 'Haversine routing, delivery zone validation, and live courier telemetry on OpenStreetMap.',
            },
            {
              icon: Building2,
              titleAr: 'المالية والعمولات والتسويات',
              titleEn: 'Automated Financial & Commission Ledger',
              descAr: 'دفع عند الاستلام، بوابة دفع معيارية، احتساب العمولات والتسويات والاسترداد الآمن.',
              descEn: 'COD, modular card gateway, automated commission splits, settlements, and verified refunds.',
            },
          ].map((svc) => (
            <div key={svc.titleEn} className="rounded-2xl border border-stone-200 bg-white p-6 space-y-3">
              <svc.icon className="h-6 w-6 text-amber-700" />
              <h3 className="text-lg font-bold text-stone-900">{lang === 'ar' ? svc.titleAr : svc.titleEn}</h3>
              <p className="text-sm text-stone-600 leading-relaxed">{lang === 'ar' ? svc.descAr : svc.descEn}</p>
            </div>
          ))}
        </section>
      )}

      {/* ABOUT */}
      {activeSubPage === 'about' && (
        <section className="rounded-2xl border border-stone-200 bg-white p-8 space-y-4">
          <h2 className="text-2xl font-bold text-stone-900">{t(translations.nav.about, lang)}</h2>
          <p className="text-base leading-relaxed text-stone-600 max-w-3xl">
            {lang === 'ar'
              ? 'مواصل هي منظومة تقنية متكاملة للتوصيل التجاري في المدن العربية، تجمع بين تطبيقات الهواتف الذكية للعملاء والمندوبين وبوابة التجار ولوحة الإدارة المركزية وتطبيق سطح المكتب في بنية موحدة تعتمد على خادم مركزي وقاعدة بيانات PostgreSQL.'
              : 'MAWASIL is an enterprise commercial delivery ecosystem uniting customer and courier Android apps, merchant management, super admin control, and a Windows desktop operations console over a single centralized API and PostgreSQL database.'}
          </p>
        </section>
      )}

      {/* FAQ */}
      {activeSubPage === 'faq' && (
        <section className="space-y-3">
          {[
            {
              qAr: 'ما طرق الدفع المدعومة في منظومة مواصل؟',
              qEn: 'Which payment methods are supported?',
              aAr: 'تدعم المنصة الدفع عند الاستلام (نقداً أو عبر جهاز الشبكة) وبوابة الدفع الإلكتروني الموثقة من الخادم.',
              aEn: 'MAWASIL supports Cash on Delivery (COD) and server-verified online payment gateway authorizations.',
            },
            {
              qAr: 'هل تتزامن حالة الطلب بين تطبيق العميل وبوابة التاجر والمندوب لحظياً؟',
              qEn: 'Do order updates sync in real time across apps?',
              aAr: 'نعم، كل انتقال في دورة حياة الطلب يُخزن في قاعدة البيانات ويُبث فورياً عبر WebSockets لجميع الأطراف.',
              aEn: 'Yes, every validated transition is persisted in PostgreSQL and broadcast immediately via WebSockets.',
            },
            {
              qAr: 'كيف يتم احتساب عمولة التاجر وأرباح المندوب؟',
              qEn: 'How are merchant commissions and courier earnings calculated?',
              aAr: 'تُحسب تلقائياً عبر محرك التسعير المركزي وفق نسبة العمولة المعتمدة لكل متجر ومسافة التوصيل بالكيلومتر.',
              aEn: 'Calculated server-side by the pricing engine based on merchant commission bps and Haversine delivery distance.',
            },
          ].map((faq) => (
            <div key={faq.qEn} className="rounded-xl border border-stone-200 bg-white p-5 space-y-1.5">
              <h3 className="font-bold text-stone-900">{lang === 'ar' ? faq.qAr : faq.qEn}</h3>
              <p className="text-sm text-stone-600">{lang === 'ar' ? faq.aAr : faq.aEn}</p>
            </div>
          ))}
        </section>
      )}

      {/* CONTACT */}
      {activeSubPage === 'contact' && (
        <form onSubmit={handleContactSubmit} className="max-w-xl rounded-2xl border border-stone-200 bg-white p-6 space-y-4">
          <h2 className="text-xl font-bold text-stone-900">{t(translations.nav.contact, lang)}</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              required
              type="text"
              placeholder={lang === 'ar' ? 'الاسم الكامل' : 'Full Name'}
              value={contactForm.name}
              onChange={(e) => setContactForm((f) => ({ ...f, name: e.target.value }))}
              className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              required
              type="email"
              placeholder={lang === 'ar' ? 'البريد الإلكتروني' : 'Email Address'}
              value={contactForm.email}
              onChange={(e) => setContactForm((f) => ({ ...f, email: e.target.value }))}
              className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
          <input
            required
            type="text"
            placeholder={lang === 'ar' ? 'الموضوع' : 'Subject'}
            value={contactForm.subject}
            onChange={(e) => setContactForm((f) => ({ ...f, subject: e.target.value }))}
            className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
          <textarea
            required
            rows={4}
            placeholder={lang === 'ar' ? 'تفاصيل الرسالة...' : 'Message details...'}
            value={contactForm.message}
            onChange={(e) => setContactForm((f) => ({ ...f, message: e.target.value }))}
            className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded-lg bg-stone-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-stone-800"
          >
            {t(translations.common.submit, lang)}
          </button>
          {contactStatus && <p className="text-xs font-semibold text-teal-700">{contactStatus}</p>}
        </form>
      )}

      {/* DOWNLOADS & REAL BUILD ARTIFACTS */}
      {activeSubPage === 'downloads' && (
        <section className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {[
            {
              titleAr: 'تطبيق العميل للأندرويد (Expo APK)',
              titleEn: 'Android Customer App (Expo APK)',
              path: 'apps/customer-mobile/eas.json',
              cmd: 'eas build -p android --profile production',
            },
            {
              titleAr: 'تطبيق المندوب للأندرويد (Expo APK)',
              titleEn: 'Android Courier App (Expo APK)',
              path: 'apps/courier-mobile/eas.json',
              cmd: 'eas build -p android --profile production',
            },
            {
              titleAr: 'تطبيق مواصل لنظام ويندوز 10/11 (Electron)',
              titleEn: 'MAWASIL Windows Desktop (Electron NSIS)',
              path: 'apps/desktop/electron-builder.yml',
              cmd: 'npm run dist:win',
            },
          ].map((pkg) => (
            <div key={pkg.path} className="rounded-2xl border border-stone-200 bg-white p-6 space-y-3">
              <Smartphone className="h-6 w-6 text-amber-700" />
              <h3 className="font-bold text-stone-900">{lang === 'ar' ? pkg.titleAr : pkg.titleEn}</h3>
              <p className="font-mono text-xs text-stone-500">{pkg.path}</p>
              <pre className="overflow-x-auto rounded-lg bg-stone-900 p-3 font-mono text-xs text-stone-100" dir="ltr">
                {pkg.cmd}
              </pre>
            </div>
          ))}
        </section>
      )}

      {/* PARTNER & COURIER ONBOARDING */}
      {activeSubPage === 'onboarding' && (
        <div className="max-w-2xl rounded-2xl border border-stone-200 bg-white p-6 space-y-5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOnboardingMode('merchant')}
              className={`rounded-lg px-4 py-2 text-xs font-semibold ${
                onboardingMode === 'merchant' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-700'
              }`}
            >
              {lang === 'ar' ? 'تسجيل تاجر / مطعم جديد' : 'Register New Merchant'}
            </button>
            <button
              type="button"
              onClick={() => setOnboardingMode('courier')}
              className={`rounded-lg px-4 py-2 text-xs font-semibold ${
                onboardingMode === 'courier' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-700'
              }`}
            >
              {lang === 'ar' ? 'تسجيل مندوب توصيل' : 'Register New Courier'}
            </button>
          </div>

          <form onSubmit={handleOnboardingSubmit} className="space-y-3">
            {onboardingMode === 'merchant' ? (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    required
                    type="text"
                    placeholder={lang === 'ar' ? 'اسم المتجر بالعربية' : 'Store Name (Arabic)'}
                    value={merchantForm.nameAr}
                    onChange={(e) => setMerchantForm((m) => ({ ...m, nameAr: e.target.value }))}
                    className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                  <input
                    required
                    type="text"
                    placeholder={lang === 'ar' ? 'اسم المتجر بالإنجليزية' : 'Store Name (English)'}
                    value={merchantForm.nameEn}
                    onChange={(e) => setMerchantForm((m) => ({ ...m, nameEn: e.target.value }))}
                    className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <select
                    value={merchantForm.type}
                    onChange={(e) => setMerchantForm((m) => ({ ...m, type: e.target.value }))}
                    className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  >
                    <option value="restaurant">{t(translations.categories.restaurant, lang)}</option>
                    <option value="grocery">{t(translations.categories.grocery, lang)}</option>
                    <option value="pharmacy">{t(translations.categories.pharmacy, lang)}</option>
                    <option value="retail">{t(translations.categories.retail, lang)}</option>
                  </select>
                  <input
                    required
                    type="text"
                    placeholder={lang === 'ar' ? 'المدينة' : 'City'}
                    value={merchantForm.city}
                    onChange={(e) => setMerchantForm((m) => ({ ...m, city: e.target.value }))}
                    className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <input
                  required
                  type="text"
                  placeholder={lang === 'ar' ? 'عنوان الفرع الرئيسي' : 'Main Branch Address'}
                  value={merchantForm.addressText}
                  onChange={(e) => setMerchantForm((m) => ({ ...m, addressText: e.target.value }))}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <select
                  value={courierForm.vehicleType}
                  onChange={(e) => setCourierForm((c) => ({ ...c, vehicleType: e.target.value }))}
                  className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
                >
                  <option value="MOTORCYCLE">MOTORCYCLE</option>
                  <option value="SEDAN">SEDAN</option>
                  <option value="VAN">VAN</option>
                </select>
                <input
                  required
                  type="text"
                  placeholder={lang === 'ar' ? 'رقم اللوحة' : 'Plate Number'}
                  value={courierForm.plateNumber}
                  onChange={(e) => setCourierForm((c) => ({ ...c, plateNumber: e.target.value }))}
                  className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
                <input
                  required
                  type="text"
                  placeholder={lang === 'ar' ? 'رقم الهوية / الإقامة' : 'National ID'}
                  value={courierForm.nationalId}
                  onChange={(e) => setCourierForm((c) => ({ ...c, nationalId: e.target.value }))}
                  className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
            )}

            <button
              type="submit"
              className="rounded-lg bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-700"
            >
              {isSignedIn ? t(translations.common.submit, lang) : t(translations.auth.googleSignIn, lang)}
            </button>
            {onboardingMsg && (
              <p className="flex items-center gap-1.5 text-xs font-semibold text-teal-700">
                <CheckCircle2 className="h-4 w-4" />
                <span>{onboardingMsg}</span>
              </p>
            )}
          </form>
        </div>
      )}

      {/* PRIVACY & TERMS */}
      {activeSubPage === 'legal' && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-stone-200 bg-white p-6 space-y-2">
            <h3 className="text-lg font-bold text-stone-900">{t(translations.nav.privacy, lang)}</h3>
            <p className="text-sm text-stone-600 leading-relaxed">
              {lang === 'ar'
                ? 'تلتزم منظومة مواصل بحماية بيانات العملاء والتجار والمندوبين وتشفير جلسات المصادقة وعدم مشاركة الإحداثيات الجغرافية إلا لأغراض تنفيذ التوصيل الفعلي.'
                : 'MAWASIL protects customer, merchant, and courier data with verified authentication tokens and uses GPS coordinates strictly for active delivery execution.'}
            </p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-6 space-y-2">
            <h3 className="text-lg font-bold text-stone-900">{t(translations.nav.terms, lang)}</h3>
            <p className="text-sm text-stone-600 leading-relaxed">
              {lang === 'ar'
                ? 'تخضع جميع الطلبات والعمولات والتسويات المالية لقواعد التحقق من الخادم المركزي وسجلات التدقيق المعتمدة في المنصة.'
                : 'All orders, commissions, refunds, and settlements are governed by server-side validation and recorded in immutable platform audit logs.'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
