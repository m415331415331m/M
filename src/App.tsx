import { CustomerWebsiteApp } from './portals/CustomerWebsiteApp';
import { CorporateWebsiteApp } from './portals/CorporateWebsiteApp';
import { MerchantPortalApp } from './portals/MerchantPortalApp';
import { AdminPortalApp } from './portals/AdminPortalApp';
import { SystemAdminApp } from './portals/SystemAdminApp';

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

export default function App() {
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';

  if (pathname === '/sysadmin' || pathname.startsWith('/sysadmin/')) {
    return <SystemAdminApp />;
  }

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return <AdminPortalApp />;
  }

  if (pathname === '/merchant/kds' || pathname.startsWith('/merchant/kds/')) {
    return <MerchantPortalApp initialTab="kds" />;
  }

  if (pathname === '/merchant' || pathname.startsWith('/merchant/')) {
    return <MerchantPortalApp initialTab="orders" />;
  }

  if (
    CORPORATE_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`))
  ) {
    return <CorporateWebsiteApp />;
  }

  return <CustomerWebsiteApp />;
}
