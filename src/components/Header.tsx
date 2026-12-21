import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  Heart,
  Menu,
  Search,
  ShoppingBag,
  User,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { PlugMeLogo } from './PlugMeLogo';
import { ResilientImage } from './ResilientImage';

export const Header: React.FC<{ onOpenSearch: () => void }> = ({ onOpenSearch }) => {
  const {
    route,
    navigate,
    websiteSettings,
    categories,
    cartCount,
    setCartOpen,
    wishlist,
  } = useStore();

  const [announcementIdx, setAnnouncementIdx] = useState(0);
  const [dismissAnnouncement, setDismissAnnouncement] = useState(false);
  const [catOpen, setCatOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const messages = websiteSettings.announcementMessages;

  useEffect(() => {
    if (messages.length <= 1) return;
    const id = setInterval(() => {
      setAnnouncementIdx((prev) => (prev + 1) % messages.length);
    }, 4500);
    return () => clearInterval(id);
  }, [messages.length]);

  const isDarkHeader = websiteSettings.theme.headerStyle !== 'white';

  return (
    <div className="sticky top-0 z-40">
      {/* Optional Uploaded Top Announcement Graphic */}
      {!dismissAnnouncement && websiteSettings.announcementBannerImage && (
        <div
          onClick={() => navigate('/daily-deals')}
          className="cursor-pointer bg-[#05441F] border-b border-[#D4AF37]/40 overflow-hidden"
        >
          <ResilientImage
            src={websiteSettings.announcementBannerImage}
            alt="Store announcement"
            className="w-full max-h-12 object-cover"
          />
        </div>
      )}

      {/* Slim Announcement Bar (<= 36px) */}
      {!dismissAnnouncement && messages.length > 0 && (
        <div className="h-8 px-4 flex items-center justify-center relative text-xs font-medium bg-[#05441F] text-[#E8D5A3] border-b border-[#D4AF37]/30">
          <span className="truncate max-w-[85vw]">
            {messages[announcementIdx % messages.length]}
          </span>
          <button
            type="button"
            onClick={() => setDismissAnnouncement(true)}
            aria-label="Dismiss announcement"
            className="absolute right-3 p-1 text-[#E8D5A3]/70 hover:text-white transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Sticky Header */}
      <header
        className={`border-b transition-colors ${
          isDarkHeader
            ? 'bg-[#075C2A] text-white border-[#D4AF37]/40'
            : 'bg-white text-[#1F2923] border-[#D4AF37]/40 shadow-xs'
        }`}
      >
        <div className="max-w-[1320px] mx-auto px-4 md:px-6 h-16 flex items-center justify-between gap-4 md:gap-8">
          {/* Zone 1: Single-line Brand Wordmark & Official Logo */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle menu"
              className={`lg:hidden p-2 -ml-2 rounded-lg transition-colors ${
                isDarkHeader ? 'hover:bg-white/10 text-white' : 'hover:bg-[#F5F7F5] text-[#075C2A]'
              }`}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="whitespace-nowrap shrink-0 flex items-center"
            >
              <PlugMeLogo
                text={websiteSettings.logoText || 'PLUG ME ACCESSORIES'}
                variant={isDarkHeader ? 'on-dark' : 'on-light'}
                desktopLogoUrl={websiteSettings.desktopLogoUrl}
                mobileLogoUrl={websiteSettings.mobileLogoUrl}
              />
            </button>
          </div>

          {/* Zone 2: Concise single-line Navigation */}
          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium">
            <div
              className="relative"
              onMouseEnter={() => setCatOpen(true)}
              onMouseLeave={() => setCatOpen(false)}
            >
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className={`inline-flex items-center gap-1 py-2 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  route === '/shop' || route.startsWith('/category')
                    ? isDarkHeader
                      ? 'text-[#E8D5A3] border-[#D4AF37]'
                      : 'text-[#075C2A] border-[#D4AF37] font-semibold'
                    : isDarkHeader
                      ? 'text-white/90 border-transparent hover:text-[#E8D5A3]'
                      : 'text-[#1F2923] border-transparent hover:text-[#16A629]'
                }`}
              >
                <span>Categories</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {catOpen && (
                <div className="absolute left-0 top-full w-72 bg-white text-[#1F2923] border border-[#D4AF37]/40 rounded-xl shadow-lg py-2 z-50 max-h-[75vh] overflow-y-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setCatOpen(false);
                      navigate('/shop');
                    }}
                    className="w-full text-left px-4 py-2 text-sm font-semibold text-[#075C2A] hover:bg-[#F5F7F5] border-b border-slate-100"
                  >
                    Shop All Products
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setCatOpen(false);
                        navigate(`/category/${cat.slug}`);
                      }}
                      className="w-full text-left px-4 py-2 text-sm text-[#1F2923] hover:bg-[#F5F7F5] hover:text-[#16A629] transition-colors"
                    >
                      {cat.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {[
              { label: 'Daily Deals', path: '/daily-deals' },
              { label: 'Flash Sales', path: '/flash-sales' },
              { label: 'New Arrivals', path: '/new-arrivals' },
              { label: 'Best Sellers', path: '/best-sellers' },
              { label: 'Contact', path: '/contact' },
            ].map((item: { label: string; path: string; altPath?: string; startsWith?: boolean }) => {
              const active = item.startsWith
                ? route.startsWith(item.path)
                : route === item.path || (item.altPath ? route === item.altPath : false);
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => navigate(item.path)}
                  className={`whitespace-nowrap shrink-0 py-2 border-b-2 transition-colors ${
                    active
                      ? isDarkHeader
                        ? 'text-[#E8D5A3] border-[#D4AF37]'
                        : 'text-[#075C2A] border-[#D4AF37] font-semibold'
                      : isDarkHeader
                        ? 'text-white/90 border-transparent hover:text-[#E8D5A3]'
                        : 'text-[#1F2923] border-transparent hover:text-[#16A629]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Search, Account, Wishlist & Live Cart */}
          <div className="flex items-center gap-2 md:gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Search gadgets"
              className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                isDarkHeader
                  ? 'border-white/20 bg-white/10 text-white hover:border-[#D4AF37]/70'
                  : 'border-slate-200 bg-[#F5F7F5] text-[#1F2923] hover:border-[#16A629]'
              }`}
            >
              <Search className="w-4 h-4 text-[#D4AF37]" />
              <span className="hidden sm:inline whitespace-nowrap">Search</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/account')}
              aria-label="Customer account"
              className={`p-2 rounded-lg transition-colors ${
                isDarkHeader ? 'hover:bg-white/10 text-white' : 'hover:bg-[#F5F7F5] text-[#075C2A]'
              }`}
            >
              <User className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => navigate('/account?tab=wishlist')}
              aria-label="Wishlist"
              className={`relative p-2 rounded-lg transition-colors ${
                isDarkHeader ? 'hover:bg-white/10 text-white' : 'hover:bg-[#F5F7F5] text-[#075C2A]'
              }`}
            >
              <Heart className="w-4 h-4" />
              {wishlist.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-4 h-4 text-[10px] font-bold bg-[#16A629] text-white border border-[#D4AF37] rounded-full flex items-center justify-center tabular-nums">
                  {wishlist.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg green-cta whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-4 h-4 text-[#E8D5A3]" />
              <span>Cart</span>
              <span className="tabular-nums font-mono">({cartCount})</span>
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden bg-white text-[#1F2923] border-t border-[#D4AF37]/30 px-4 py-4 space-y-2 max-h-[75vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                navigate('/shop');
              }}
              className="block w-full text-left py-2 text-sm font-semibold text-[#075C2A] border-b border-slate-100"
            >
              Shop All Products
            </button>
            <div className="grid grid-cols-1 gap-1 py-1">
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    navigate(`/category/${c.slug}`);
                  }}
                  className="text-left py-1.5 text-sm text-[#1F2923] hover:text-[#16A629]"
                >
                  {c.name}
                </button>
              ))}
            </div>
            <div className="border-t border-slate-100 pt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('/new-arrivals');
                }}
                className="text-left py-1.5 text-sm font-medium text-[#075C2A]"
              >
                New Arrivals
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('/best-sellers');
                }}
                className="text-left py-1.5 text-sm font-medium text-[#075C2A]"
              >
                Best Sellers
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('/daily-deals');
                }}
                className="text-left py-1.5 text-sm font-semibold text-[#075C2A]"
              >
                Daily Deals
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('/flash-sales');
                }}
                className="text-left py-1.5 text-sm font-semibold text-[#9A7815]"
              >
                Flash Sales
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('/track-order');
                }}
                className="text-left py-1.5 text-sm font-medium text-[#075C2A]"
              >
                Track Order
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('/blog');
                }}
                className="text-left py-1.5 text-sm font-medium text-[#075C2A]"
              >
                Blog
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('/contact');
                }}
                className="text-left py-1.5 text-sm font-medium text-[#075C2A]"
              >
                Contact Us
              </button>
            </div>
          </div>
        )}
      </header>
    </div>
  );
};
