import { CustomerWebsiteApp } from './portals/CustomerWebsiteApp';
import { MerchantPortalApp } from './portals/MerchantPortalApp';
import { AdminPortalApp } from './portals/AdminPortalApp';

export default function App() {
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return <AdminPortalApp />;
  }

  if (pathname === '/merchant' || pathname.startsWith('/merchant/')) {
    return <MerchantPortalApp />;
  }

  return <CustomerWebsiteApp />;
}
