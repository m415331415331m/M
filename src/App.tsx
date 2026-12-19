import React, { Suspense, lazy } from 'react';
import { Monitor, Smartphone, Store, ArrowLeft, ArrowRight } from 'lucide-react';
import { isWebSystemPortalsEnabled } from './core/webPortalMode';
import { CustomerWebsiteApp } from './portals/CustomerWebsiteApp';

const CorporateWebsiteApp = lazy(() =>
  import('./portals/CorporateWebsiteApp').then((m) => ({ default: m.CorporateWebsiteApp })),
);
const MerchantPortalApp = lazy(() =>
  import('./portals/MerchantPortalApp').then((m) => ({ default: m.MerchantPortalApp })),
);
const AdminPortalApp = lazy(() =>
  import('./portals/AdminPortalApp').then((m) => ({ default: m.AdminPortalApp })),
);
const SystemAdminApp = lazy(() =>
  import('./portals/SystemAdminApp').then((m) => ({ default: m.SystemAdminApp })),
);

const CORPORATE_ROUTES = [
  '/company',
  '/about',
  '/vision',
  '/services',
  '/how-it-works',
  '/partner',
  '/drive',
  '/careers',
  '/help-center',
];

function PortalLoadingFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F6F7F9] dark:bg-[#101216] text-[#20242B] dark:text-[#F8FAFC] text-sm font-semibold">
      وِصَال | WESAL ...
    </div>
  );
}

function DesktopRequiredNotice() {
  const isAr =
    typeof window !== 'undefined' &&
    (window.localStorage.getItem('wesal_lang') || window.localStorage.getItem('mawasil_lang') || 'ar') !== 'en';

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="min-h-screen bg-[#F6F7F9] dark:bg-[#101216] text-[#20242B] dark:text-[#F8FAFC] flex items-center justify-center p-6"
    >
      <div className="max-w-lg w-full bg-white dark:bg-[#1C2128] rounded-2xl border border-[#E5E7EB] dark:border-[#2A313C] p-8 space-y-5 text-center shadow-sm">
        <div className="w-12 h-12 rounded-xl bg-[#101216] text-[#D4AF37] flex items-center justify-center mx-auto">
          <Monitor className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-bold text-[#20242B] dark:text-[#F8FAFC]">
          {isAr
            ? 'بوابات الإدارة والتجار متاحة عبر برنامج وِصَال Desktop'
            : 'Partner & Operations Portals Run on WESAL Desktop'}
        </h1>
        <p className="text-sm text-[#697386] dark:text-[#A7B0BE] leading-relaxed">
          {isAr
            ? 'وفقاً لهندسة الإنتاج النهائي المعزولة، يعمل المتجر العام على الويب للعملاء والزوار فقط، بينما تدار عمليات التجار وشاشات المطبخ وإدارة العمليات وإدارة النظام حصرياً عبر تطبيق سطح المكتب لنظام Windows.'
            : 'Under WESAL’s production architecture, the public website serves Customers and Corporate visitors only. Merchant Operations, KDS, Operations Admin, and System Admin run exclusively in the Windows Desktop Console.'}
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
          <a
            href="/downloads"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#101216] text-[#D4AF37] text-xs font-bold hover:bg-[#171B21]"
          >
            <Smartphone className="w-4 h-4" />
            <span>
              {isAr ? 'تنزيل التطبيقات والبرنامج' : 'Download Desktop & Mobile Apps'}
            </span>
          </a>
          <a
            href="/"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg border border-[#E5E7EB] dark:border-[#2A313C] text-xs font-semibold hover:bg-[#F0F2F5] dark:hover:bg-[#252C35]"
          >
            <Store className="w-4 h-4" />
            <span>{isAr ? 'العودة إلى متجر العملاء' : 'Return to Storefront'}</span>
            {isAr ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
          </a>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  const portalsEnabledOnWeb = isWebSystemPortalsEnabled();

  if (pathname === '/sysadmin' || pathname.startsWith('/sysadmin/')) {
    return portalsEnabledOnWeb ? (
      <Suspense fallback={<PortalLoadingFallback />}>
        <SystemAdminApp />
      </Suspense>
    ) : (
      <DesktopRequiredNotice />
    );
  }

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return portalsEnabledOnWeb ? (
      <Suspense fallback={<PortalLoadingFallback />}>
        <AdminPortalApp />
      </Suspense>
    ) : (
      <DesktopRequiredNotice />
    );
  }

  if (pathname === '/merchant' || pathname.startsWith('/merchant/')) {
    return portalsEnabledOnWeb ? (
      <Suspense fallback={<PortalLoadingFallback />}>
        <MerchantPortalApp />
      </Suspense>
    ) : (
      <DesktopRequiredNotice />
    );
  }

  if (
    CORPORATE_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`))
  ) {
    return (
      <Suspense fallback={<PortalLoadingFallback />}>
        <CorporateWebsiteApp />
      </Suspense>
    );
  }

  return <CustomerWebsiteApp />;
}
