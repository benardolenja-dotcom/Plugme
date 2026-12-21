import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StoreProvider, useStore } from './context/StoreContext';
import { Header } from './components/Header';
import { DeliveryStatusBanner } from './components/DeliveryStatusBanner';
import { Footer } from './components/Footer';
import { SearchModal } from './components/SearchModal';
import { CartDrawer } from './components/CartDrawer';
import { WhatsAppFloatingButton } from './components/WhatsAppFloatingButton';
import { AnalyticsConsentBanner } from './components/AnalyticsConsentBanner';
import { ResilientImage } from './components/ResilientImage';
import { sanitizePersistentImageUrl } from './lib/mediaUpload';
import { HomePage } from './pages/HomePage';
import { CatalogPage } from './pages/CatalogPage';
import { ProductDetailPage } from './pages/ProductDetailPage';
import { CartPage } from './pages/CartPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { CustomerAccountPage } from './pages/CustomerAccountPage';
import { TrackOrderPage } from './pages/TrackOrderPage';
import { BlogPage } from './pages/BlogPage';
import { ComparePage } from './pages/ComparePage';
import {
  AboutPage,
  ContactPage,
  DeliveryReturnsPage,
  FaqsPage,
  PolicyPage,
} from './pages/InfoPages';
import { AdminLoginPage } from './pages/admin/AdminLoginPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';

const CATEGORY_ALIASES = new Set([
  'smartphones-accessories',
  'phone-accessories',
  'audio-entertainment',
  'computer-accessories',
  'power-charging',
  'smart-gadgets-wearables',
  'gaming-accessories',
  'cameras-photography',
  'home-electronics',
  'car-accessories',
  'networking-connectivity',
  'home-office-electronics',
]);

const AppRouter: React.FC = () => {
  const { route, navigate, categories, products, blogPosts, toast, websiteSettings } = useStore();
  const [searchOpen, setSearchOpen] = useState(false);
  const [mapsQuotaWarning, setMapsQuotaWarning] = useState(false);
  const [promoPopupDismissed, setPromoPopupDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('plugme_promo_popup_closed') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const onQuota = () => setMapsQuotaWarning(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const cleanRoute = route === '/' ? '/' : route.replace(/\/+$/, '');
  const isAdminRoute = cleanRoute === '/admin-login' || cleanRoute === '/admin';

  // Sync page <title> dynamically for SEO and clarity
  useEffect(() => {
    const store = websiteSettings.storeName || 'Plug Me Accessories';
    if (cleanRoute === '/admin-login') {
      document.title = `Administrator Portal | ${store}`;
    } else if (cleanRoute === '/admin') {
      document.title = `Business Management Dashboard | ${store}`;
    } else if (cleanRoute.startsWith('/product/')) {
      const slug = cleanRoute.slice('/product/'.length);
      const prod = products.find((p) => p.slug === slug);
      document.title = prod ? `${prod.name} | ${store}` : `Product Details | ${store}`;
    } else if (cleanRoute.startsWith('/category/')) {
      const slug = cleanRoute.slice('/category/'.length);
      const cat = categories.find((c) => c.slug === slug);
      document.title = cat ? `${cat.name} | ${store}` : `Category | ${store}`;
    } else if (cleanRoute.startsWith('/blog/')) {
      const slug = cleanRoute.slice('/blog/'.length);
      const post = blogPosts.find((b) => b.slug === slug);
      document.title = post ? `${post.seoTitle || post.title} | ${store}` : `Blog | ${store}`;
    } else if (cleanRoute === '/shop') {
      document.title = `Shop All Electronics & Gadgets | ${store}`;
    } else if (cleanRoute === '/new-arrivals') {
      document.title = `New Arrivals | ${store}`;
    } else if (cleanRoute === '/best-sellers') {
      document.title = `Best Sellers | ${store}`;
    } else if (cleanRoute === '/daily-deals') {
      document.title = `Daily Deals | ${store}`;
    } else if (cleanRoute === '/flash-sales') {
      document.title = `Flash Sales | ${store}`;
    } else if (cleanRoute === '/special-offers' || cleanRoute === '/hot-deals') {
      document.title = `Hot Deals & Special Offers | ${store}`;
    } else if (cleanRoute === '/cart') {
      document.title = `Shopping Cart | ${store}`;
    } else if (cleanRoute === '/checkout') {
      document.title = `Checkout | ${store}`;
    } else if (cleanRoute === '/track-order') {
      document.title = `Track Order | ${store}`;
    } else if (cleanRoute === '/account' || cleanRoute === '/login') {
      document.title = `Customer Account | ${store}`;
    } else if (cleanRoute === '/blog') {
      document.title = `Tech Blog & Guides | ${store}`;
    } else if (cleanRoute === '/compare') {
      document.title = `Compare Products | ${store}`;
    } else if (cleanRoute === '/about') {
      document.title = `About Us | ${store}`;
    } else if (cleanRoute === '/contact') {
      document.title = `Contact Us | ${store}`;
    } else if (cleanRoute === '/faqs') {
      document.title = `FAQs | ${store}`;
    } else if (cleanRoute === '/delivery-returns') {
      document.title = `Delivery & Returns | ${store}`;
    } else if (cleanRoute === '/privacy-policy') {
      document.title = `Privacy Policy | ${store}`;
    } else if (cleanRoute === '/terms') {
      document.title = `Terms & Conditions | ${store}`;
    } else {
      document.title = `${store} — ${websiteSettings.slogan || 'POWER YOUR EVERYDAY.'}`;
    }
  }, [cleanRoute, categories, products, blogPosts, websiteSettings]);

  const renderPage = () => {
    if (cleanRoute === '/admin-login') return <AdminLoginPage />;
    if (cleanRoute === '/admin') return <AdminDashboardPage />;

    if (cleanRoute === '/') return <HomePage />;
    if (cleanRoute === '/shop') return <CatalogPage key="shop" mode="shop" />;
    if (cleanRoute === '/new-arrivals') return <CatalogPage key="new" mode="new-arrivals" />;
    if (cleanRoute === '/best-sellers') return <CatalogPage key="best" mode="best-sellers" />;
    if (cleanRoute === '/daily-deals') return <CatalogPage key="daily-deals" mode="daily-deals" />;
    if (cleanRoute === '/flash-sales') return <CatalogPage key="flash-sales" mode="flash-sales" />;
    if (cleanRoute === '/special-offers' || cleanRoute === '/hot-deals') {
      return <CatalogPage key="offers" mode="special-offers" />;
    }

    if (cleanRoute.startsWith('/category/')) {
      const slug = cleanRoute.slice('/category/'.length);
      const normalized = slug === 'phone-accessories' ? 'smartphones-accessories' : slug;
      return <CatalogPage key={`cat-${normalized}`} mode="category" categorySlug={normalized} />;
    }
    const bareSlug = cleanRoute.slice(1);
    if (CATEGORY_ALIASES.has(bareSlug)) {
      const normalized = bareSlug === 'phone-accessories' ? 'smartphones-accessories' : bareSlug;
      return <CatalogPage key={`cat-${normalized}`} mode="category" categorySlug={normalized} />;
    }

    if (cleanRoute.startsWith('/product/')) {
      const slug = cleanRoute.slice('/product/'.length);
      return <ProductDetailPage key={`prod-${slug}`} slug={slug} />;
    }

    if (cleanRoute === '/cart') return <CartPage />;
    if (cleanRoute === '/checkout') return <CheckoutPage />;
    if (cleanRoute === '/login' || cleanRoute === '/account') return <CustomerAccountPage />;
    if (cleanRoute === '/track-order') return <TrackOrderPage />;
    if (cleanRoute === '/compare') return <ComparePage />;

    if (cleanRoute === '/blog') return <BlogPage />;
    if (cleanRoute.startsWith('/blog/')) {
      return <BlogPage slug={cleanRoute.slice('/blog/'.length)} />;
    }

    if (cleanRoute === '/about') return <AboutPage />;
    if (cleanRoute === '/contact') return <ContactPage />;
    if (cleanRoute === '/faqs') return <FaqsPage />;
    if (cleanRoute === '/delivery-returns') return <DeliveryReturnsPage />;
    if (cleanRoute === '/privacy-policy') return <PolicyPage type="privacy" />;
    if (cleanRoute === '/terms') return <PolicyPage type="terms" />;

    return <HomePage />;
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F7F5] text-[#1F2923] relative">
      {!isAdminRoute && sanitizePersistentImageUrl(websiteSettings.siteBackgroundImage) && (
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none z-0 opacity-[0.06] bg-cover bg-center bg-no-repeat"
          style={{
            backgroundImage: `url("${sanitizePersistentImageUrl(websiteSettings.siteBackgroundImage)}")`,
          }}
        />
      )}

      {mapsQuotaWarning && (
        <div className="sticky top-0 z-[100] bg-amber-100 border-b border-amber-300 text-amber-950 px-4 py-2.5 text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              This app uses the Google Maps demo key, which has reached its preview quota limit. View{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold underline text-amber-900"
              >
                Google Maps AI Studio quota details
              </a>{' '}
              or attach a billed Google Cloud key to restore full map rendering.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMapsQuotaWarning(false)}
            aria-label="Dismiss map quota notice"
            className="p-1 hover:bg-amber-200 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {!isAdminRoute && <Header onOpenSearch={() => setSearchOpen(true)} />}
      {!isAdminRoute && <DeliveryStatusBanner variant="strip" />}

      <main className="flex-1 relative z-10">{renderPage()}</main>

      {!isAdminRoute && <Footer />}
      {!isAdminRoute && <WhatsAppFloatingButton />}
      {!isAdminRoute && <AnalyticsConsentBanner />}
      {!isAdminRoute && <CartDrawer />}
      {!isAdminRoute && <SearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />}

      {!isAdminRoute && websiteSettings.promoPopupBannerImage && !promoPopupDismissed && (
        <div
          role="dialog"
          aria-label="Special Promotion"
          className="fixed inset-0 z-[85] bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="relative bg-white rounded-2xl overflow-hidden border-2 border-[#D4AF37] shadow-2xl max-w-lg w-full">
            <button
              type="button"
              onClick={() => {
                setPromoPopupDismissed(true);
                try {
                  sessionStorage.setItem('plugme_promo_popup_closed', '1');
                } catch {}
              }}
              aria-label="Close promotional popup"
              className="absolute top-3 right-3 z-10 w-8 h-8 rounded-full bg-[#05441F]/90 text-white hover:bg-[#16A629] flex items-center justify-center border border-[#D4AF37]/70"
            >
              <X className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPromoPopupDismissed(true);
                try {
                  sessionStorage.setItem('plugme_promo_popup_closed', '1');
                } catch {}
                navigate('/daily-deals');
              }}
              className="block w-full text-left"
            >
              <ResilientImage
                src={websiteSettings.promoPopupBannerImage}
                alt="Plug Me Accessories Promotion"
                className="w-full max-h-[75vh] object-cover"
              />
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[90] px-4 py-2.5 bg-[#075C2A] text-[#E8D5A3] text-xs font-semibold rounded-xl shadow-lg border border-[#D4AF37]/70">
          {toast}
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <StoreProvider>
        <AppRouter />
      </StoreProvider>
    </ErrorBoundary>
  );
}
