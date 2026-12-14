import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { Globe, Monitor, Smartphone, User } from 'lucide-react';
import { t, translations, type AppLang } from './core/i18n';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase';
import { PublicMarketplace, type PublicSubPage } from './components/PublicMarketplace';
import { CustomerMobileWorkspace } from './components/CustomerMobileWorkspace';
import { CourierMobileWorkspace } from './components/CourierMobileWorkspace';
import { MerchantPortal } from './components/MerchantPortal';
import { AdminAndDesktopPortal } from './components/AdminAndDesktopPortal';
import { CartDrawer } from './components/CartDrawer';
import type {
  AuthSessionState,
  CartItem,
  CatalogPayload,
  LiveOverviewPayload,
  ProductOption,
  ProductRecord,
} from './types/ecosystem';

type PortalView = 'public' | 'customer' | 'courier' | 'merchant' | 'admin' | 'desktop';

export default function App() {
  const [lang, setLang] = useState<AppLang>(() => {
    try {
      return localStorage.getItem('mawasil_lang') === 'en' ? 'en' : 'ar';
    } catch {
      return 'ar';
    }
  });
  const [portal, setPortal] = useState<PortalView>('public');
  const [publicSubPage, setPublicSubPage] = useState<PublicSubPage>('directory');
  const [catalog, setCatalog] = useState<CatalogPayload | null>(null);
  const [overview, setOverview] = useState<LiveOverviewPayload | null>(null);
  const [session, setSession] = useState<AuthSessionState | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [favorites, setFavorites] = useState<number[]>([1]);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    try {
      localStorage.setItem('mawasil_lang', lang);
    } catch {
      // ignore storage errors
    }
  }, [lang]);

  const loadEcosystemData = useCallback(async () => {
    try {
      const [catRes, ovRes] = await Promise.all([
        fetch('/api/public/catalog'),
        fetch('/api/public/live-overview'),
      ]);
      if (catRes.ok) {
        setCatalog(await catRes.json());
      }
      if (ovRes.ok) {
        setOverview(await ovRes.json());
      }
    } catch (err) {
      console.error('Failed to load MAWASIL data:', err);
    }
  }, []);

  useEffect(() => {
    void loadEcosystemData();
  }, [loadEcosystemData]);

  // Real-time WebSocket subscription on port 3000
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
    socket.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (
          msg.event === 'order:created' ||
          msg.event === 'order:status_changed' ||
          msg.event === 'courier:location_updated' ||
          msg.event === 'catalog:updated'
        ) {
          void loadEcosystemData();
        }
      } catch {
        // ignore non-json pings
      }
    };
    return () => {
      socket.close();
    };
  }, [loadEcosystemData]);

  // Firebase Authentication sync
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setSession(null);
        return;
      }
      try {
        const res = await authFetch('/api/auth/me');
        if (res.ok) {
          const data = await res.json();
          setSession({
            uid: user.uid,
            email: data.profile.email,
            fullName: data.profile.fullName,
            roleCode: data.roleCode,
            notifications: data.notifications ?? [],
          });
        }
      } catch {
        setSession(null);
      }
    });
    return () => unsubscribe();
  }, []);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled');
    }
  };

  const handleToggleLang = () => {
    const next: AppLang = lang === 'ar' ? 'en' : 'ar';
    setLang(next);
    if (session) {
      void authFetch('/api/auth/preferred-lang', {
        method: 'POST',
        body: JSON.stringify({ lang: next }),
      }).catch(() => {});
    }
  };

  const handleAddToCart = (product: ProductRecord, branchId: number, selectedOptions: ProductOption[]) => {
    setCart((prev) => {
      // Keep single-branch cart consistency
      const base = prev.length > 0 && prev[0].branchId !== branchId ? [] : prev;
      return [...base, { product, branchId, merchantId: product.merchantId, quantity: 1, selectedOptions }];
    });
    setCartOpen(true);
  };

  const cartCount = cart.reduce((s, item) => s + item.quantity, 0);

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#121417] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => {
              setPortal('public');
              setPublicSubPage('directory');
            }}
            className="text-xl font-bold tracking-tight text-stone-900 whitespace-nowrap shrink-0"
          >
            {t(translations.brand.name, lang)}
          </button>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-stone-600">
            {(
              [
                ['public', translations.nav.marketplace],
                ['customer', translations.nav.customerApp],
                ['courier', translations.nav.courierApp],
                ['merchant', translations.nav.merchantPortal],
                ['admin', translations.nav.adminPortal],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPortal(key)}
                className={`whitespace-nowrap shrink-0 transition-colors ${
                  portal === key ? 'font-bold text-stone-900 underline underline-offset-8' : 'hover:text-stone-900'
                }`}
              >
                {t(label, lang)}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            {session ? (
              <button
                type="button"
                onClick={() => void logOut()}
                className="inline-flex items-center gap-2 rounded-lg border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-900 hover:bg-stone-50 whitespace-nowrap shrink-0"
              >
                <User className="h-3.5 w-3.5" />
                <span>{t(translations.auth.signOut, lang)}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800 whitespace-nowrap shrink-0"
              >
                {t(translations.auth.signIn, lang)}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Workspace & Language Switcher Toolbar */}
      <div className="border-b border-stone-200 bg-stone-100/70">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-6 py-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {(
              [
                ['public', translations.nav.marketplace, null],
                ['customer', translations.nav.customerApp, Smartphone],
                ['courier', translations.nav.courierApp, Smartphone],
                ['merchant', translations.nav.merchantPortal, null],
                ['admin', translations.nav.adminPortal, null],
                ['desktop', translations.nav.desktopApp, Monitor],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPortal(key)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  portal === key
                    ? 'bg-white text-stone-900 shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {Icon && <Icon className="h-3.5 w-3.5" />}
                <span>{t(label, lang)}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleToggleLang}
            data-testid="language-switcher"
            className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-900 hover:bg-stone-50 whitespace-nowrap shrink-0"
          >
            <Globe className="h-3.5 w-3.5 text-amber-700" />
            <span>{lang === 'ar' ? 'English (LTR)' : 'العربية (RTL)'}</span>
          </button>
        </div>
      </div>

      {authError && (
        <div className="mx-auto mt-4 w-full max-w-7xl px-6">
          <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700">{authError}</p>
        </div>
      )}

      {/* Main Viewport */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-8">
        {portal === 'public' && (
          <PublicMarketplace
            lang={lang}
            catalog={catalog}
            overview={overview}
            activeSubPage={publicSubPage}
            onChangeSubPage={setPublicSubPage}
            favorites={favorites}
            onToggleFavorite={(id) =>
              setFavorites((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
            }
            onAddToCart={handleAddToCart}
            onOpenCart={() => setCartOpen(true)}
            cartCount={cartCount}
            isSignedIn={Boolean(session)}
            onSignIn={handleSignIn}
            onRefreshData={loadEcosystemData}
          />
        )}

        {portal === 'customer' && (
          <CustomerMobileWorkspace
            lang={lang}
            catalog={catalog}
            overview={overview}
            session={session}
            favorites={favorites}
            onOpenCart={() => setCartOpen(true)}
            onRefreshData={loadEcosystemData}
          />
        )}

        {portal === 'courier' && (
          <CourierMobileWorkspace
            lang={lang}
            overview={overview}
            session={session}
            onSignIn={handleSignIn}
            onRefreshData={loadEcosystemData}
          />
        )}

        {portal === 'merchant' && (
          <MerchantPortal
            lang={lang}
            catalog={catalog}
            overview={overview}
            session={session}
            onSignIn={handleSignIn}
            onRefreshData={loadEcosystemData}
          />
        )}

        {(portal === 'admin' || portal === 'desktop') && (
          <AdminAndDesktopPortal
            lang={lang}
            mode={portal}
            overview={overview}
            session={session}
            onSignIn={handleSignIn}
            onRefreshData={loadEcosystemData}
          />
        )}
      </main>

      {/* Slide-Over Cart Drawer */}
      <CartDrawer
        isOpen={cartOpen}
        onClose={() => setCartOpen(false)}
        lang={lang}
        items={cart}
        branches={catalog?.branches ?? []}
        isSignedIn={Boolean(session)}
        onSignIn={handleSignIn}
        onUpdateQty={(idx, delta) =>
          setCart((prev) =>
            prev
              .map((item, i) => (i === idx ? { ...item, quantity: item.quantity + delta } : item))
              .filter((item) => item.quantity > 0),
          )
        }
        onRemoveItem={(idx) => setCart((prev) => prev.filter((_, i) => i !== idx))}
        onClearCart={() => setCart([])}
        onOrderCreated={() => {
          void loadEcosystemData();
          setPortal('public');
          setPublicSubPage('track');
        }}
      />

      {/* Quiet Footer */}
      <footer className="border-t border-stone-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-5 text-xs text-stone-500">
          <span>
            {t(translations.brand.name, lang)} · {t(translations.brand.tagline, lang)}
          </span>
          <div className="flex flex-wrap gap-4">
            <button
              type="button"
              onClick={() => {
                setPortal('public');
                setPublicSubPage('downloads');
              }}
              className="hover:text-stone-900"
            >
              {t(translations.nav.downloads, lang)}
            </button>
            <button
              type="button"
              onClick={() => {
                setPortal('public');
                setPublicSubPage('legal');
              }}
              className="hover:text-stone-900"
            >
              {t(translations.nav.privacy, lang)} · {t(translations.nav.terms, lang)}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
