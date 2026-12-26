import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Compass,
  Globe2,
  HelpCircle,
  Mail,
  MapPin,
  Moon,
  Phone,
  ShieldCheck,
  Store,
  Sun,
  Truck,
  Users,
} from 'lucide-react';
import heroDeliveryImg from '../assets/images/hero_mawasil_delivery_1797203239677.jpg';
import { apiRequest } from '../lib/apiClient';
import type { DeliveryZoneDto, SiteConfigDto } from '../types/ecosystem';

type Lang = 'ar' | 'en';
type CorpRoute =
  | 'company'
  | 'about'
  | 'vision'
  | 'services'
  | 'how-it-works'
  | 'partner'
  | 'drive'
  | 'careers'
  | 'help-center';

function parseCorpRoute(pathname: string): CorpRoute {
  if (pathname === '/about' || pathname.startsWith('/company/about')) return 'about';
  if (pathname === '/vision' || pathname.startsWith('/company/vision')) return 'vision';
  if (pathname === '/services' || pathname.startsWith('/company/services')) return 'services';
  if (pathname === '/how-it-works' || pathname.startsWith('/company/how-it-works')) return 'how-it-works';
  if (pathname === '/partner' || pathname.startsWith('/company/partner')) return 'partner';
  if (pathname === '/drive' || pathname.startsWith('/company/drive')) return 'drive';
  if (pathname === '/careers' || pathname.startsWith('/company/careers')) return 'careers';
  if (pathname === '/help-center' || pathname.startsWith('/company/help-center')) return 'help-center';
  return 'company';
}

export function CorporateWebsiteApp() {
  const [lang, setLang] = useState<Lang>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('wesal_lang') === 'en' ? 'en' : 'ar';
    }
    return 'ar';
  });
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('wesal_theme') === 'dark' ? 'dark' : 'light';
    }
    return 'light';
  });
  const [route, setRoute] = useState<CorpRoute>(() =>
    typeof window !== 'undefined' ? parseCorpRoute(window.location.pathname) : 'company',
  );
  const [siteConfig, setSiteConfig] = useState<SiteConfigDto | null>(null);
  const [zones, setZones] = useState<DeliveryZoneDto[]>([]);
  const [inquiryForm, setInquiryForm] = useState({
    contactName: '',
    contactEmail: '',
    subject: '',
    message: '',
    category: 'CORPORATE',
  });
  const [inquiryBusy, setInquiryBusy] = useState(false);
  const [inquirySuccess, setInquirySuccess] = useState('');
  const [inquiryError, setInquiryError] = useState('');

  const isAr = lang === 'ar';
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = isAr ? 'rtl' : 'ltr';
    try {
      localStorage.setItem('wesal_lang', lang);
    } catch {
      // ignore
    }
  }, [lang, isAr]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', themeMode === 'dark');
    try {
      localStorage.setItem('wesal_theme', themeMode);
    } catch {
      // ignore
    }
  }, [themeMode]);

  useEffect(() => {
    const onPopState = () => setRoute(parseCorpRoute(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const titles: Record<CorpRoute, [string, string]> = {
      company: ['وِصَال | WESAL — البوابة المؤسسية الرسمية', 'WESAL — Official Corporate Portal'],
      about: ['من نحن | وِصَال WESAL', 'About Us | WESAL'],
      vision: ['رؤيتنا ورسالتنا | وِصَال WESAL', 'Vision & Mission | WESAL'],
      services: ['خدمات المنظومة | وِصَال WESAL', 'Ecosystem Services | WESAL'],
      'how-it-works': ['كيف تعمل المنظومة | وِصَال WESAL', 'How It Works | WESAL'],
      partner: ['شراكة المتاجر والمطاعم | وِصَال WESAL', 'Partner With Us | WESAL'],
      drive: ['انضم لأسطول المندوبين | وِصَال WESAL', 'Drive With Us | WESAL'],
      careers: ['الوظائف والفرص | وِصَال WESAL', 'Careers | WESAL'],
      'help-center': ['مركز المساعدة والأسئلة الشائعة | وِصَال WESAL', 'Help Center | WESAL'],
    };
    const [arTitle, enTitle] = titles[route];
    document.title = isAr ? arTitle : enTitle;
    const descMeta = document.querySelector('meta[name="description"]');
    if (descMeta) {
      descMeta.setAttribute(
        'content',
        t(
          'منظومة وِصَال (WESAL) للتجارة المحلية والتوصيل التشغيلي في الجمهورية اليمنية.',
          'WESAL commerce and fleet delivery operations ecosystem.',
        ),
      );
    }
  }, [route, isAr, t]);

  useEffect(() => {
    Promise.all([
      apiRequest<SiteConfigDto>('/api/public/site-config').catch(() => null),
      apiRequest<{ zones: DeliveryZoneDto[] }>('/api/public/zones').catch(() => ({ zones: [] })),
    ]).then(([cfg, z]) => {
      if (cfg) setSiteConfig(cfg);
      setZones(z?.zones ?? []);
    });
  }, []);

  const navigateCorp = useCallback((path: string) => {
    window.history.pushState({}, '', path);
    setRoute(parseCorpRoute(path));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleInquirySubmit = async (e: React.FormEvent, defaultCategory: string) => {
    e.preventDefault();
    setInquiryBusy(true);
    setInquiryError('');
    setInquirySuccess('');
    try {
      await apiRequest('/api/public/contact', {
        method: 'POST',
        body: {
          ...inquiryForm,
          category: defaultCategory,
        },
      });
      setInquirySuccess(
        t(
          'تم استلام رسالتك وتسجيلها رسمياً في نظام التذاكر المركزي. سيتواصل معك فريق العمليات.',
          'Your inquiry has been logged in our central ticket desk. Our operations team will respond.',
        ),
      );
      setInquiryForm({ contactName: '', contactEmail: '', subject: '', message: '', category: defaultCategory });
    } catch (err) {
      setInquiryError((err as Error).message);
    } finally {
      setInquiryBusy(false);
    }
  };

  const company = (siteConfig?.companyProfile ?? {}) as Record<string, string | undefined>;
  const activeCurrency = siteConfig?.deliveryDefaults?.currencyCode || 'YER';
  const defaultCountry = isAr
    ? siteConfig?.deliveryDefaults?.countryNameAr || 'اليمن'
    : siteConfig?.deliveryDefaults?.countryNameEn || 'Yemen';

  const navLinks: Array<{ route: CorpRoute; path: string; ar: string; en: string }> = [
    { route: 'company', path: '/company', ar: 'المؤسسة', en: 'Company' },
    { route: 'about', path: '/about', ar: 'من نحن', en: 'About' },
    { route: 'services', path: '/services', ar: 'الخدمات', en: 'Services' },
    { route: 'how-it-works', path: '/how-it-works', ar: 'كيف تعمل', en: 'How It Works' },
    { route: 'partner', path: '/partner', ar: 'انضم كتاجر', en: 'Partner' },
    { route: 'drive', path: '/drive', ar: 'انضم كمندوب', en: 'Drive' },
    { route: 'help-center', path: '/help-center', ar: 'مركز المساعدة', en: 'Help Center' },
  ];

  return (
    <div className="wesal-portal min-h-screen bg-[#F6F7F9] dark:bg-[#101216] text-[#20242B] dark:text-[#F8FAFC] flex flex-col overflow-x-hidden transition-colors">
      {/* Corporate Header */}
      <header className="sticky top-0 z-30 bg-[#101216]/95 backdrop-blur text-[#F8FAFC] border-b border-[#2A313C]">
        <div className="max-w-7xl mx-auto px-3 sm:px-8 h-16 flex items-center justify-between gap-2 sm:gap-5">
          <a
            href="/company"
            onClick={(e) => {
              e.preventDefault();
              navigateCorp('/company');
            }}
            className="flex items-center gap-2 text-base sm:text-lg font-bold tracking-tight whitespace-nowrap shrink-0"
          >
            <Building2 className="w-5 h-5 text-[#D4AF37]" />
            <span>{isAr ? company.companyNameAr || 'وِصَال | WESAL' : company.companyNameEn || 'WESAL'}</span>
          </a>

          <nav className="hidden lg:flex items-center gap-5 text-xs font-medium text-stone-300">
            {navLinks.map((item) => (
              <button
                key={item.route}
                type="button"
                onClick={() => navigateCorp(item.path)}
                className={`hover:text-[#D4AF37] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  route === item.route ? 'text-[#D4AF37] font-bold underline underline-offset-8' : ''
                }`}
              >
                {isAr ? item.ar : item.en}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setThemeMode(themeMode === 'dark' ? 'light' : 'dark')}
              aria-label={t('تبديل المظهر', 'Toggle Theme')}
              className="p-2 rounded-lg border border-stone-700 text-xs font-semibold hover:border-[#D4AF37] cursor-pointer"
            >
              {themeMode === 'dark' ? <Sun className="w-3.5 h-3.5 text-[#D4AF37]" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setLang(isAr ? 'en' : 'ar')}
              className="px-2.5 sm:px-3 py-1.5 rounded-lg border border-stone-700 text-xs font-semibold hover:border-[#D4AF37] cursor-pointer whitespace-nowrap"
            >
              <span className="sm:hidden">{isAr ? 'EN' : 'ع'}</span>
              <span className="hidden sm:inline">{isAr ? 'English' : 'العربية'}</span>
            </button>
            <a
              href="/"
              className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-lg bg-[#D4AF37] text-[#101216] text-xs font-bold hover:bg-[#C59B27] whitespace-nowrap"
            >
              <span className="sm:hidden">{t('المتجر', 'Storefront')}</span>
              <span className="hidden sm:inline">{t('تصفح المتاجر والطلب', 'Open Storefront')}</span>
              {isAr ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
            </a>
          </div>
        </div>
      </header>

      {/* Mobile Compact Navigation */}
      <div className="lg:hidden w-full max-w-full bg-white dark:bg-[#14171F] border-b border-[#E5E7EB] dark:border-[#2A313C] px-3 py-2 overflow-x-auto flex items-center gap-4 text-xs">
        {navLinks.map((item) => (
          <button
            key={item.route}
            type="button"
            onClick={() => navigateCorp(item.path)}
            className={`whitespace-nowrap shrink-0 py-1 cursor-pointer ${
              route === item.route ? 'text-[#20242B] dark:text-[#F8FAFC] font-bold border-b-2 border-[#C59B27]' : 'text-[#697386] dark:text-[#A7B0BE]'
            }`}
          >
            {isAr ? item.ar : item.en}
          </button>
        ))}
      </div>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-10 space-y-14">
        {/* CORPORATE HERO & OVERVIEW */}
        {route === 'company' && (
          <>
            <section className="grid grid-cols-1 lg:grid-cols-12 rounded-2xl overflow-hidden bg-[#0D0E11] text-[#FAF9F7] border border-stone-800">
              <div className="lg:col-span-7 p-8 sm:p-12 flex flex-col justify-center space-y-6">
                <p className="text-xs font-semibold tracking-wider text-[#D4AF37] uppercase">
                  {defaultCountry} · {t('العملة المعتمدة:', 'Primary Currency:')} {activeCurrency}
                </p>
                <h1 className="text-3xl sm:text-5xl font-bold leading-tight text-balance">
                  {t(
                    'البنية المؤسسية لمنظومة وِصَال للتجارة والتوصيل الذكي',
                    'Enterprise Infrastructure for WESAL Local Commerce & Fleet Delivery',
                  )}
                </h1>
                <p className="text-stone-300 text-base leading-relaxed max-w-2xl">
                  {t(
                    'تجمع منظومة وِصَال تطبيقات العملاء والمندوبين وبوابة التاجر ولوحة العمليات المركزية ونظام إدارة النظام في منصة واحدة متصلة بقاعدة بيانات حقيقية وتسعير محلي شفاف.',
                    'WESAL connects independent customer, courier, merchant KDS, dispatch operations, and desktop administration apps over one verified backend.',
                  )}
                </p>
                <div className="flex flex-wrap gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => navigateCorp('/partner')}
                    className="px-5 py-3 rounded-lg bg-[#D4AF37] text-[#0D0E11] text-sm font-bold hover:bg-[#C59B27] cursor-pointer"
                  >
                    {t('سجّل متجرك كشريك', 'Become a Merchant Partner')}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateCorp('/drive')}
                    className="px-5 py-3 rounded-lg border border-stone-600 text-stone-100 text-sm font-semibold hover:border-[#D4AF37] cursor-pointer"
                  >
                    {t('انضم إلى شبكة المندوبين', 'Join Driver Fleet')}
                  </button>
                  <a
                    href="/"
                    className="px-5 py-3 rounded-lg bg-stone-800 text-stone-100 text-sm font-semibold hover:bg-stone-700"
                  >
                    {t('الدخول لموقع الطلبات', 'Go to Customer Storefront')}
                  </a>
                </div>
              </div>
              <div className="lg:col-span-5 min-h-[280px] relative">
                <img
                  src={heroDeliveryImg}
                  alt={t('عمليات وِصَال WESAL', 'WESAL Operations')}
                  className="w-full h-full object-cover"
                />
              </div>
            </section>

            {/* Independent Portals Architecture */}
            <section className="space-y-6">
              <div className="space-y-1">
                <h2 className="text-2xl font-bold text-[#0D0E11] dark:text-stone-100">{t('تطبيقات المنظومة المستقلة', 'Independent Ecosystem Applications')}</h2>
                <p className="text-sm text-stone-600 dark:text-stone-400">
                  {t('كل طرف في المنظومة يعمل من تطبيقه وبوابته المستقلة بصلاحيات معزولة.', 'Each role operates within an isolated dedicated application.')}
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[
                  {
                    icon: Globe2,
                    title: t('موقع وتطبيق العميل العام', 'Customer Web Storefront'),
                    desc: t('تصفح المتاجر المعتمدة، إدارة السلة والعناوين، الدفع عند الاستلام أو بالمحفظة، وتتبع الطلبات عبر GPS الفعلي.', 'Browse approved stores, manage cart and addresses, COD/Wallet checkout, delivery OTP, and live GPS tracking.'),
                    href: '/',
                    cta: t('فتح المتجر', 'Open Storefront'),
                  },
                  {
                    icon: Truck,
                    title: t('تطبيقات وِصَال للهواتف الذكية (Android & iOS)', 'WESAL Standalone Mobile Apps (Android & iOS)'),
                    desc: t('تطبيقات منفصلة للعميل (com.wesal.customer) وللمندوب (com.wesal.driver) تدعم البصمة، حفظ الجلسة، وضع عدم الاتصال، وتتبع GPS المباشر.', 'Standalone Customer (com.wesal.customer) and Driver (com.wesal.driver) mobile apps with biometrics, offline queue, and live GPS.'),
                    href: '/downloads',
                    cta: t('تنزيل التطبيقات', 'Download Mobile Apps'),
                  },
                  {
                    icon: Store,
                    title: t('برنامج وِصَال لإدارة الشركة (Windows)', 'WESAL Windows Desktop Console'),
                    desc: t('برنامج سطح المكتب الموحد للتجار وشاشة المطبخ KDS وإدارة العمليات وإدارة النظام بصلاحيات معزولة واتصال فوري.', 'Dedicated Windows Desktop console (com.wesal.desktop) uniting Merchant Operations/KDS, Operations Admin, and System Admin.'),
                    href: '/downloads',
                    cta: t('تنزيل برنامج سطح المكتب', 'Download Desktop Console'),
                  },
                  {
                    icon: Compass,
                    title: t('شراكة التجار والمطاعم', 'Merchant Partner Onboarding'),
                    desc: t('انضم إلى شبكة وِصَال المعتمدة عبر برنامج WESAL Desktop لرفع وثائق KYC وإدارة الفروع والقوائم والمبيعات.', 'Partner with WESAL, upload merchant KYC documents, manage branches/menus, and receive instant payouts.'),
                    href: '/partner',
                    cta: t('تقديم طلب شراكة', 'Partner Inquiry'),
                  },
                  {
                    icon: ShieldCheck,
                    title: t('أسطول مندوبي التوصيل', 'WESAL Driver Fleet'),
                    desc: t('سجل كمندوب عبر تطبيق وِصَال للمندوب، ارفع وثائقك للتوثيق، واستلم طلبات التوصيل بالعملة المحلية.', 'Register through WESAL Driver app, submit KYC documents, and start earning per verified delivery.'),
                    href: '/drive',
                    cta: t('الانضمام للأسطول', 'Fleet Inquiry'),
                  },
                  {
                    icon: HelpCircle,
                    title: t('الدعم المؤسسي والاتفاقيات', 'Enterprise Support & Policies'),
                    desc: t('قنوات تواصل رسمية لشركاء التجارة والتوظيف والعملاء مسجلة مباشرة في مكتب التذاكر المركزي.', 'Direct support tickets desk for merchant partners, fleet onboarding, and customer inquiries.'),
                    href: '/help-center',
                    cta: t('مركز المساعدة', 'Help Center'),
                  },
                ].map((card) => (
                  <div key={card.title} className="p-6 bg-white dark:bg-[#16181D] rounded-xl border border-stone-200 dark:border-stone-800 flex flex-col justify-between space-y-4">
                    <div className="space-y-3">
                      <card.icon className="w-6 h-6 text-[#C59B27]" />
                      <h3 className="text-lg font-bold text-[#0D0E11] dark:text-stone-100">{card.title}</h3>
                      <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">{card.desc}</p>
                    </div>
                    <a href={card.href} className="text-xs font-bold text-[#0D0E11] dark:text-[#E6C65A] underline underline-offset-4 hover:text-[#C59B27]">
                      {card.cta}
                    </a>
                  </div>
                ))}
              </div>
            </section>

            {/* Active Delivery Zones from Database */}
            <section className="p-8 bg-white dark:bg-[#16181D] rounded-2xl border border-stone-200 dark:border-stone-800 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-xl font-bold text-[#0D0E11] dark:text-stone-100">{t('نطاقات التغطية المفعّلة', 'Active Service Coverage Zones')}</h2>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                    {t('تُحدَّث النطاقات ورسوم التوصيل مركزياً من لوحة الإدارة بدون قيم ثابتة.', 'Zones and delivery tariffs are dynamically configured from the central Admin Console.')}
                  </p>
                </div>
                <span className="font-mono text-xs px-3 py-1 rounded-lg bg-stone-100 dark:bg-[#1F232B] text-stone-700 dark:text-stone-200">
                  {t('العملة:', 'Currency:')} {activeCurrency}
                </span>
              </div>
              {zones.length === 0 ? (
                <p className="text-sm text-stone-500 dark:text-stone-400">{t('لم يتم تفعيل نطاقات تغطية بعد.', 'No active coverage zones configured yet.')}</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {zones.map((z) => (
                    <div key={z.id} className="p-4 rounded-xl bg-stone-50 dark:bg-[#1F232B] border border-stone-200 dark:border-stone-700 flex items-center justify-between">
                      <div>
                        <div className="font-bold text-sm text-[#0D0E11] dark:text-stone-100">{isAr ? z.nameAr : z.nameEn}</div>
                        <div className="text-xs text-stone-500 dark:text-stone-400">{z.city} · {z.country}</div>
                      </div>
                      <div className="text-end font-mono text-xs tabular-nums text-stone-700 dark:text-stone-300">
                        <div>{Number(z.baseFee).toFixed(0)} {z.currencyCode}</div>
                        <div className="text-[11px] text-stone-500 dark:text-stone-400">{z.radiusKm} km</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {/* ABOUT & VISION */}
        {(route === 'about' || route === 'vision') && (
          <section className="space-y-8">
            <div className="p-8 sm:p-10 bg-white dark:bg-[#16181D] rounded-2xl border border-stone-200 dark:border-stone-800 space-y-5">
              <h1 className="text-3xl font-bold text-[#0D0E11] dark:text-stone-100">
                {route === 'about' ? t('عن منظومة وِصَال | WESAL', 'About WESAL') : t('رؤيتنا ورسالتنا التشغيلية', 'Our Vision & Operational Mission')}
              </h1>
              <p className="text-stone-700 dark:text-stone-300 leading-relaxed max-w-3xl">
                {t(
                  'تأسست منظومة وِصَال (WESAL) لتقديم بنية تشغيلية متكاملة للتجارة المحلية والتوصيل الحضري تعتمد على الشفافية المالية الكاملة، التحقق الصارم من المتاجر والمندوبين عبر مستندات KYC، وتتبع الطلبات عبر إحداثيات GPS حقيقية ورمز تسليم موثق.',
                  'WESAL provides an integrated urban commerce and logistics backbone built around financial transparency, strict merchant/courier KYC verification, real GPS telemetry, and OTP-verified deliveries.',
                )}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4">
                <div className="p-5 rounded-xl bg-stone-50 dark:bg-[#1F232B] border border-stone-200 dark:border-stone-700 space-y-2">
                  <CheckCircle2 className="w-5 h-5 text-[#C59B27]" />
                  <h3 className="font-bold text-sm">{t('بيانات حقيقية 100%', 'Zero Simulated Data')}</h3>
                  <p className="text-xs text-stone-600 dark:text-stone-400">{t('كل متجر ومنتج وطلب وموقع مندوب مخزن وموثق في قاعدة بيانات PostgreSQL المركزية.', 'Every store, product, order, and driver coordinate comes directly from PostgreSQL.')}</p>
                </div>
                <div className="p-5 rounded-xl bg-stone-50 dark:bg-[#1F232B] border border-stone-200 dark:border-stone-700 space-y-2">
                  <ShieldCheck className="w-5 h-5 text-[#C59B27]" />
                  <h3 className="font-bold text-sm">{t('أمان متعدد الطبقات', 'Multi-Layer Security')}</h3>
                  <p className="text-xs text-stone-600 dark:text-stone-400">{t('عزل قنوات WebSocket، جلسات قابلة للإلغاء من القاعدة، وحماية كاملة ضد تلاعب الأسعار.', 'Isolated WebSocket rooms, revocable DB sessions, and server-side authoritative pricing.')}</p>
                </div>
                <div className="p-5 rounded-xl bg-stone-50 dark:bg-[#1F232B] border border-stone-200 dark:border-stone-700 space-y-2">
                  <Globe2 className="w-5 h-5 text-[#C59B27]" />
                  <h3 className="font-bold text-sm">{t('توطين مرن للسوق', 'Configurable Regional Stack')}</h3>
                  <p className="text-xs text-stone-600 dark:text-stone-400">{t(`عملة افتراضية (${activeCurrency}) ومدن ونطاقات قابلة للتعديل والتوسع دون تعديل الشيفرة.`, `Default currency (${activeCurrency}) and dynamic city/zone policies managed from the Admin Console.`)}</p>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* SERVICES */}
        {route === 'services' && (
          <section className="space-y-6">
            <h1 className="text-3xl font-bold text-[#0D0E11] dark:text-stone-100">{t('قطاعات الخدمة في وِصَال', 'WESAL Service Verticals')}</h1>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {[
                { arTitle: 'المطاعم والوجبات السريعة', enTitle: 'Restaurants & Culinary Kitchens', arDesc: 'إدارة القوائم والإضافات الاختيارية، شاشة تحضير المطبخ KDS بتوقيت التحضير الفعلي وطباعة الفواتير.', enDesc: 'Menu management, custom option builders, live KDS queue with prep SLA alerts, and receipt printing.' },
                { arTitle: 'التموينات والسوبرماركت', enTitle: 'Groceries & Daily Markets', arDesc: 'تحكم بالمخزون الفوري لكل صنف، إغلاق مؤقت تلقائي للأصناف المنتهية، وتسليم سريع ضمن نطاق المدينة.', enDesc: 'Per-SKU stock counters, instant availability toggles, and zone-calculated delivery fees.' },
                { arTitle: 'الصيدليات والرعاية', enTitle: 'Pharmacies & Wellness', arDesc: 'عرض المكونات والتحذيرات الدوائية والحساسية بوضوح، مع توثيق التسليم برمز OTP للمستلم.', enDesc: 'Clear ingredient and allergen notes with OTP-verified handover at doorstep.' },
                { arTitle: 'التجارة المحلية وأسطول التوصيل', enTitle: 'Local Retail & Managed Fleet', arDesc: 'ربط المتاجر متعددة الفروع بأسطول مندوبين معتمدين عبر إسناد تلقائي وتسويات مالية قابلة للتصدير CSV.', enDesc: 'Multi-branch store operations paired with automated dispatch and exportable CSV financial ledgers.' },
              ].map((svc) => (
                <div key={svc.enTitle} className="p-6 bg-white dark:bg-[#16181D] rounded-xl border border-stone-200 dark:border-stone-800 space-y-2">
                  <h2 className="text-lg font-bold text-[#0D0E11] dark:text-stone-100">{isAr ? svc.arTitle : svc.enTitle}</h2>
                  <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">{isAr ? svc.arDesc : svc.enDesc}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* HOW IT WORKS */}
        {route === 'how-it-works' && (
          <section className="space-y-6">
            <h1 className="text-3xl font-bold text-[#0D0E11] dark:text-stone-100">{t('كيف تعمل دورة الطلب من الإنشاء حتى التسليم', 'End-to-End Verified Order Lifecycle')}</h1>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
              {[
                { step: '01', ar: 'طلب العميل والتسعير المركزي', en: 'Customer Checkout & Server Quote', descAr: 'يتحقق الخادم من توفر الأصناف والخصم وحساب رسوم التوصيل والعمولة ويصدر رمز OTP للتسليم.', descEn: 'Server validates stock, promo discount, distance fee, and issues a delivery handover OTP.' },
                { step: '02', ar: 'الاستلام في شاشة المطبخ KDS', en: 'Merchant KDS Acceptance', descAr: 'يصل الطلب فوراً لشاشة التاجر مع تنبيه صوتي ومؤقت التحضير حتى يصبح جاهزاً للاستلام.', descEn: 'Order arrives live in the Merchant KDS with prep timer until marked Ready for Pickup.' },
                { step: '03', ar: 'إسناد المندوب ومشاركة GPS', en: 'Driver Dispatch & Real GPS', descAr: 'يُرسل عرض توصيل مؤقت لأقرب مندوب متاح ومعتمد مع مزامنة GPS مستمرة ووضع عدم الاتصال.', descEn: 'Timed dispatch offer targets verified drivers; driver app streams GPS with offline buffering.' },
                { step: '04', ar: 'التحقق بالرمز والتسوية المالية', en: 'OTP Handover & Ledger Settlement', descAr: 'يدخل المندوب رمز OTP عند الباب ويُضاف الصافي للتاجر وأرباح التوصيل للمندوب فوراً.', descEn: 'Driver verifies handover OTP and optionally uploads proof photo; ledgers credit immediately.' },
              ].map((s) => (
                <div key={s.step} className="p-6 bg-white dark:bg-[#16181D] rounded-xl border border-stone-200 dark:border-stone-800 space-y-3">
                  <span className="font-mono text-xl font-bold text-[#C59B27]">{s.step}</span>
                  <h2 className="font-bold text-base text-[#0D0E11] dark:text-stone-100">{isAr ? s.ar : s.en}</h2>
                  <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">{isAr ? s.descAr : s.descEn}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* PARTNER / DRIVE / CAREERS / HELP CENTER WITH REAL TICKET SUBMISSION */}
        {(route === 'partner' || route === 'drive' || route === 'careers' || route === 'help-center') && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 space-y-6">
              <div className="p-8 bg-white dark:bg-[#16181D] rounded-2xl border border-stone-200 dark:border-stone-800 space-y-4">
                <div className="inline-flex items-center gap-2 text-xs font-bold text-[#C59B27]">
                  {route === 'partner' && <Store className="w-4 h-4" />}
                  {route === 'drive' && <Truck className="w-4 h-4" />}
                  {route === 'careers' && <Users className="w-4 h-4" />}
                  {route === 'help-center' && <HelpCircle className="w-4 h-4" />}
                  <span>{t('قناة رسمية متصلة بالخادم المركزي', 'Official Server-Connected Channel')}</span>
                </div>
                <h1 className="text-3xl font-bold text-[#0D0E11] dark:text-stone-100">
                  {route === 'partner' && t('انضم كتاجر شريك في وِصَال | WESAL', 'Partner Your Store with WESAL')}
                  {route === 'drive' && t('انضم إلى أسطول مندوبي وِصَال', 'Join the WESAL Driver Fleet')}
                  {route === 'careers' && t('الفرص الوظيفية والشراكات المؤسسية', 'Careers & Institutional Opportunities')}
                  {route === 'help-center' && t('مركز المساعدة والأسئلة الشائعة', 'Corporate & Operations Help Center')}
                </h1>
                <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                  {route === 'partner' &&
                    t('يمكنك إنشاء حساب متجرك مباشرة عبر برنامج وِصَال Desktop ورفع وثائق التوثيق لمراجعتها واعتمادها من الإدارة.', 'Register your store directly via WESAL Desktop, upload KYC documents, and start managing branches and KDS.')}
                  {route === 'drive' &&
                    t('تطبيق وِصَال للمندوب يتيح لك استلام عروض التوصيل القريبة، متابعة أرباحك بالعملة المحلية، وإثبات التسليم بدقة.', 'Use the dedicated WESAL Driver app to receive timed offers, track earnings, and verify deliveries.')}
                  {route === 'careers' &&
                    t('نرحب بالكوادر الهندسية والتشغيلية وفرق خدمة العملاء. أرسل بياناتك وسجلك عبر النموذج المباشر.', 'We welcome operations, engineering, and support professionals. Submit your application directly via our desk.')}
                  {route === 'help-center' &&
                    t('إجابات سريعة حول الطلبات والدفع والتوثيق، أو تواصل مباشرة مع فريق العمليات والدعم الفني.', 'Find operational answers or log a direct ticket to our operations desk.')}
                </p>

                {route === 'partner' && (
                  <div className="pt-2">
                    <a
                      href="/downloads"
                      className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-sm font-bold hover:bg-[#1E2027]"
                    >
                      <span>{t('تنزيل برنامج WESAL Desktop للتجار', 'Download WESAL Desktop for Merchants')}</span>
                      {isAr ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
                    </a>
                  </div>
                )}

                {route === 'drive' && (
                  <div className="pt-2">
                    <a
                      href="/downloads"
                      className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[#0D0E11] text-[#D4AF37] text-sm font-bold hover:bg-[#1E2027]"
                    >
                      <span>{t('معلومات تطبيق المندوب والمنصات', 'Driver App & Platform Status')}</span>
                      {isAr ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
                    </a>
                  </div>
                )}

                {route === 'help-center' && (
                  <div className="space-y-3 pt-4 border-t border-stone-200">
                    {[
                      {
                        qAr: 'كيف يتم اعتماد المتجر أو المندوب؟',
                        qEn: 'How are merchants and drivers verified?',
                        aAr: 'يقوم التاجر أو المندوب برفع وثائقه من بوابته المستقلة، ثم يراجعها المشرف في لوحة الإدارة ويعتمد التفعيل قبل الظهور للعملاء.',
                        aEn: 'Merchants and drivers upload verification documents in their portals; admins inspect and approve them before activation.',
                      },
                      {
                        qAr: 'ما طرق الدفع المدعومة حالياً؟',
                        qEn: 'Which payment methods are currently supported?',
                        aAr: 'الدفع عند الاستلام (COD) ومحفظة العميل الداخلية بعد شحنها من الإدارة؛ ولا توجد بوابات بطاقات وهمية.',
                        aEn: 'Cash on Delivery (COD) and authenticated Wallet balance; no simulated card gateways are used.',
                      },
                      {
                        qAr: 'كيف يعمل رمز تأكيد التسليم OTP؟',
                        qEn: 'How does delivery OTP verification work?',
                        aAr: 'عند تفعيل رمز التسليم، يظهر الرمز للعميل في صفحة تتبع الطلب، ويُطلب من المندوب إدخاله لإغلاق الطلب كـ "تم التسليم".',
                        aEn: 'When enabled, the customer sees a 4-digit handover code on order tracking that the driver enters upon delivery.',
                      },
                    ].map((faq) => (
                      <div key={faq.qEn} className="p-4 rounded-xl bg-stone-50 dark:bg-[#1F232B] border border-stone-200 dark:border-stone-700 space-y-1">
                        <div className="font-bold text-sm text-[#0D0E11] dark:text-stone-100">{isAr ? faq.qAr : faq.qEn}</div>
                        <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">{isAr ? faq.aAr : faq.aEn}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Official Contact Metadata Card (strictly real configured values only) */}
              <div className="p-6 bg-white dark:bg-[#16181D] rounded-2xl border border-stone-200 dark:border-stone-800 space-y-3">
                <h2 className="text-base font-bold text-[#0D0E11] dark:text-stone-100">{t('بيانات التواصل المؤسسي المعتمدة', 'Configured Corporate Contact Details')}</h2>
                {company.officialEmail || company.supportEmail || company.officialPhone || company.supportPhone || company.hqAddressAr || company.registrationNumber || company.crNumber ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-stone-700 dark:text-stone-300">
                    {(company.officialEmail || company.supportEmail) && (
                      <div className="flex items-center gap-2">
                        <Mail className="w-4 h-4 text-[#C59B27]" />
                        <span>{company.officialEmail || company.supportEmail}</span>
                      </div>
                    )}
                    {(company.officialPhone || company.supportPhone) && (
                      <div className="flex items-center gap-2">
                        <Phone className="w-4 h-4 text-[#C59B27]" />
                        <span dir="ltr">{company.officialPhone || company.supportPhone}</span>
                      </div>
                    )}
                    {(company.hqAddressAr || company.hqAddressEn) && (
                      <div className="flex items-center gap-2 sm:col-span-2">
                        <MapPin className="w-4 h-4 text-[#C59B27]" />
                        <span>{isAr ? company.hqAddressAr || company.hqAddressEn : company.hqAddressEn || company.hqAddressAr}</span>
                      </div>
                    )}
                    {(company.registrationNumber || company.crNumber) && (
                      <div className="sm:col-span-2 font-mono text-stone-500 dark:text-stone-400">
                        {t('السجل التجاري:', 'CR Number:')} {company.registrationNumber || company.crNumber}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    {t(
                      'لم يُضف المشرف بيانات المقر والهاتف الرسمي في إعدادات الشركة بعد. يمكنك إرسال استفسارك مباشرة عبر النموذج المقابل وسيُحفظ في تذاكر الإدارة.',
                      'Official HQ address and phone details have not been entered in Admin Company Profile settings yet. Submit an inquiry via the form to reach our operations desk directly.',
                    )}
                  </p>
                )}
              </div>
            </div>

            {/* Real Ticket / Inquiry Form */}
            <form
              onSubmit={(e) => handleInquirySubmit(e, route.toUpperCase())}
              className="lg:col-span-5 p-6 bg-white dark:bg-[#16181D] rounded-2xl border border-stone-200 dark:border-stone-800 space-y-4"
            >
              <h2 className="text-lg font-bold text-[#0D0E11] dark:text-stone-100">
                {route === 'partner' && t('نموذج طلب شراكة تجارية', 'Merchant Partnership Inquiry')}
                {route === 'drive' && t('نموذج طلب الانضمام كمندوب', 'Driver Fleet Inquiry')}
                {route === 'careers' && t('إرسال طلب توظيف', 'Submit Career Application')}
                {route === 'help-center' && t('إرسال تذكرة مساعدة', 'Submit Help Inquiry')}
              </h2>

              {inquiryError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-red-800 dark:text-red-300 text-xs">{inquiryError}</div>
              )}
              {inquirySuccess && (
                <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300 text-xs">{inquirySuccess}</div>
              )}

              <input
                required
                value={inquiryForm.contactName}
                onChange={(e) => setInquiryForm({ ...inquiryForm, contactName: e.target.value })}
                placeholder={t('الاسم الكامل / اسم المنشأة', 'Full Name / Business Name')}
                className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#101216] text-stone-900 dark:text-stone-100 text-sm"
              />
              <input
                type="email"
                required
                value={inquiryForm.contactEmail}
                onChange={(e) => setInquiryForm({ ...inquiryForm, contactEmail: e.target.value })}
                placeholder={t('البريد الإلكتروني للتواصل', 'Contact Email')}
                className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#101216] text-stone-900 dark:text-stone-100 text-sm"
              />
              <input
                required
                value={inquiryForm.subject}
                onChange={(e) => setInquiryForm({ ...inquiryForm, subject: e.target.value })}
                placeholder={t('عنوان الطلب أو الموضوع', 'Subject')}
                className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#101216] text-stone-900 dark:text-stone-100 text-sm"
              />
              <textarea
                required
                rows={4}
                value={inquiryForm.message}
                onChange={(e) => setInquiryForm({ ...inquiryForm, message: e.target.value })}
                placeholder={t('اكتب تفاصيل الطلب أو الخبرة أو المدينة...', 'Write your inquiry details, city, or experience...')}
                className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#101216] text-stone-900 dark:text-stone-100 text-sm"
              />
              <button
                type="submit"
                disabled={inquiryBusy}
                className="w-full py-3 rounded-xl bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold text-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {inquiryBusy ? t('جاري الإرسال...', 'Sending...') : t('إرسال إلى مكتب العمليات', 'Submit to Operations Desk')}
              </button>
            </form>
          </div>
        )}
      </main>

      {/* Corporate Footer */}
      <footer className="bg-[#0D0E11] text-stone-400 border-t border-stone-800 py-10 px-4 sm:px-8">
        <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-4 gap-8 text-xs">
          <div className="space-y-2">
            <div className="text-sm font-bold text-[#FAF9F7]">
              {isAr ? company.companyNameAr || 'وِصَال | WESAL' : company.companyNameEn || 'WESAL'}
            </div>
            <p className="text-stone-400">
              {t('فريق الدعم الفني: أُنشئ بواسطة شركة معمري تيك البرمجيات للمهندس محمود المعمري.', 'Technical Support: Built by Mamari Tech Software for Eng. Mahmoud Al-Mamari.')}
            </p>
            <a href="tel:+967771540727" dir="ltr" className="inline-block font-mono text-[#D4AF37] hover:underline">
              +967 771 540 727
            </a>
          </div>
          <div className="space-y-2">
            <div className="font-semibold text-stone-200">{t('عن الشركة', 'Corporate')}</div>
            <div className="flex flex-col gap-1.5">
              <button type="button" onClick={() => navigateCorp('/about')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('من نحن', 'About Us')}</button>
              <button type="button" onClick={() => navigateCorp('/vision')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('رؤيتنا', 'Our Vision')}</button>
              <button type="button" onClick={() => navigateCorp('/services')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('الخدمات', 'Services')}</button>
              <button type="button" onClick={() => navigateCorp('/careers')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('الوظائف', 'Careers')}</button>
            </div>
          </div>
          <div className="space-y-2">
            <div className="font-semibold text-stone-200">{t('الشركاء والدعم', 'Partners & Help')}</div>
            <div className="flex flex-col gap-1.5">
              <button type="button" onClick={() => navigateCorp('/partner')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('انضم كتاجر', 'Partner With Us')}</button>
              <button type="button" onClick={() => navigateCorp('/drive')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('انضم كمندوب', 'Drive With Us')}</button>
              <button type="button" onClick={() => navigateCorp('/help-center')} className="text-start hover:text-[#D4AF37] cursor-pointer">{t('مركز المساعدة', 'Help Center')}</button>
              <a href="/downloads" className="hover:text-[#D4AF37]">{t('التطبيقات والإصدارات', 'App Downloads')}</a>
            </div>
          </div>
          <div className="space-y-2">
            <div className="font-semibold text-stone-200">{t('المنظومة والسياسات', 'Ecosystem & Legal')}</div>
            <div className="flex flex-col gap-1.5">
              <a href="/" className="hover:text-[#D4AF37]">{t('موقع طلبات العملاء', 'Customer Storefront')}</a>
              <a href="/downloads" className="hover:text-[#D4AF37]">{t('تطبيق الأندرويد وبرنامج ويندوز', 'Android & Windows Apps')}</a>
              <a href="/privacy" className="hover:text-[#D4AF37]">{t('سياسة الخصوصية', 'Privacy Policy')}</a>
              <a href="/terms" className="hover:text-[#D4AF37]">{t('الشروط والأحكام', 'Terms & Conditions')}</a>
              <a href="/refund-policy" className="hover:text-[#D4AF37]">{t('سياسة الاسترداد', 'Refund Policy')}</a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
