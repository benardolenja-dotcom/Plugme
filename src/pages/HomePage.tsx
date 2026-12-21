import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BatteryCharging,
  Camera,
  Car,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Gamepad2,
  Headphones,
  Home,
  Laptop,
  ShieldCheck,
  Smartphone,
  Star,
  Tag,
  Truck,
  Tv,
  Watch,
  Wifi,
  Zap,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ProductCard } from '../components/ProductCard';
import { ResilientImage } from '../components/ResilientImage';
import { formatKES } from '../lib/formatters';
import {
  formatCountdownSegments,
  getActiveDailyDeals,
  getActiveFlashSales,
  getFlashEntryRemainingStock,
  getScheduledFlashSales,
} from '../lib/promotionalPricing';

const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  'audio-entertainment': <Headphones className="w-5 h-5" />,
  'power-charging': <BatteryCharging className="w-5 h-5" />,
  'smartphones-accessories': <Smartphone className="w-5 h-5" />,
  'smart-gadgets-wearables': <Watch className="w-5 h-5" />,
  'home-office-electronics': <Home className="w-5 h-5" />,
  'computer-accessories': <Laptop className="w-5 h-5" />,
  'gaming-accessories': <Gamepad2 className="w-5 h-5" />,
  'cameras-photography': <Camera className="w-5 h-5" />,
  'home-electronics': <Tv className="w-5 h-5" />,
  'car-accessories': <Car className="w-5 h-5" />,
  'networking-connectivity': <Wifi className="w-5 h-5" />,
};

export const HomePage: React.FC = () => {
  const {
    products,
    categories,
    dailyDeals,
    flashSales,
    blogPosts,
    reviews,
    websiteSettings,
    getServerNowMs,
    navigate,
    showToast,
  } = useStore();

  const [nowMs, setNowMs] = useState(() => getServerNowMs());
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [selectedFlashCampaignId, setSelectedFlashCampaignId] = useState<string>('');
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [submittingNewsletter, setSubmittingNewsletter] = useState(false);

  const heroTouchStartX = useRef<number | null>(null);
  const dailyTrackRef = useRef<HTMLDivElement | null>(null);
  const flashTrackRef = useRef<HTMLDivElement | null>(null);
  const dailyTouchStartX = useRef<number | null>(null);
  const flashTouchStartX = useRef<number | null>(null);

  useEffect(() => {
    const id = setInterval(() => {
      setNowMs(getServerNowMs());
    }, 1000);
    return () => clearInterval(id);
  }, [getServerNowMs]);

  const activeHeroBanners = useMemo(() => {
    return [...(websiteSettings.heroBanners || [])]
      .filter((b) => {
        if (!b.active) return false;
        const start = b.startDate ? new Date(b.startDate).getTime() : NaN;
        const end = b.endDate ? new Date(b.endDate).getTime() : NaN;
        if (!Number.isNaN(start) && nowMs < start) return false;
        if (!Number.isNaN(end) && nowMs > end) return false;
        return true;
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [websiteSettings.heroBanners, nowMs]);

  useEffect(() => {
    if (heroIdx >= activeHeroBanners.length && activeHeroBanners.length > 0) {
      setHeroIdx(0);
    }
  }, [heroIdx, activeHeroBanners.length]);

  useEffect(() => {
    if (activeHeroBanners.length <= 1 || heroPaused) return;
    const id = window.setInterval(() => {
      setHeroIdx((prev) => (prev + 1) % activeHeroBanners.length);
    }, 6500);
    return () => window.clearInterval(id);
  }, [activeHeroBanners.length, heroPaused]);

  const activeHeroSlide = activeHeroBanners[heroIdx] || activeHeroBanners[0] || null;
  const activeHeroCountdown = useMemo(() => {
    if (!activeHeroSlide?.endDate) return null;
    return formatCountdownSegments(activeHeroSlide.endDate, nowMs);
  }, [activeHeroSlide, nowMs]);

  const productsById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );

  // 1. Active Daily Deals resolved against catalogue
  const activeDailyEntries = useMemo(() => {
    return getActiveDailyDeals(dailyDeals, nowMs)
      .map((deal) => {
        const product = productsById.get(deal.productId);
        if (!product) return null;
        return { deal, product };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [dailyDeals, nowMs, productsById]);

  const dailyCountdown = useMemo(() => {
    if (activeDailyEntries.length === 0) return null;
    const soonestEnd = activeDailyEntries.reduce(
      (min, item) =>
        new Date(item.deal.endDate).getTime() < new Date(min).getTime()
          ? item.deal.endDate
          : min,
      activeDailyEntries[0].deal.endDate,
    );
    return formatCountdownSegments(soonestEnd, nowMs);
  }, [activeDailyEntries, nowMs]);

  const dailyMediaHighlight = useMemo(() => {
    const withVideo = activeDailyEntries.find((e) => e.deal.promoVideoUrl);
    if (withVideo) return withVideo;
    const withImage = activeDailyEntries.find((e) => e.deal.promoImage);
    return withImage || activeDailyEntries[0] || null;
  }, [activeDailyEntries]);

  // 2. Active & Scheduled Flash Sales campaigns
  const activeFlashCampaigns = useMemo(
    () => getActiveFlashSales(flashSales, nowMs),
    [flashSales, nowMs],
  );
  const scheduledFlashCampaigns = useMemo(
    () => getScheduledFlashSales(flashSales, nowMs),
    [flashSales, nowMs],
  );

  const currentFlashCampaign = useMemo(() => {
    if (activeFlashCampaigns.length === 0) return null;
    const matched = activeFlashCampaigns.find((c) => c.id === selectedFlashCampaignId);
    return matched || activeFlashCampaigns[0];
  }, [activeFlashCampaigns, selectedFlashCampaignId]);

  const flashCountdown = useMemo(() => {
    if (!currentFlashCampaign) return null;
    return formatCountdownSegments(currentFlashCampaign.endDate, nowMs);
  }, [currentFlashCampaign, nowMs]);

  const nextScheduledFlash = scheduledFlashCampaigns[0] || null;
  const nextScheduledCountdown = useMemo(() => {
    if (!nextScheduledFlash) return null;
    return formatCountdownSegments(nextScheduledFlash.startDate, nowMs);
  }, [nextScheduledFlash, nowMs]);

  const currentFlashEntries = useMemo(() => {
    if (!currentFlashCampaign) return [];
    return [...currentFlashCampaign.items]
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
      .map((entry) => {
        const product = productsById.get(entry.productId);
        if (!product) return null;
        const remainingQty = getFlashEntryRemainingStock(entry, product);
        const soldQty = entry.soldQty || 0;
        const cap = Math.max(1, entry.allocatedQty || product.stockQuantity || 1);
        const soldPercent = Math.min(100, Math.round((soldQty / cap) * 100));
        return { entry, product, remainingQty, soldQty, cap, soldPercent };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [currentFlashCampaign, productsById]);

  // 4, 5, 6 Catalogue Grids
  const bestSellerProducts = useMemo(
    () => products.filter((p) => p.isBestSeller).slice(0, 4),
    [products],
  );
  const newArrivalProducts = useMemo(
    () => products.filter((p) => p.isNewArrival).slice(0, 4),
    [products],
  );
  const featuredProducts = useMemo(() => {
    const featured = products.filter((p) => p.isFeatured || p.isTrending);
    return featured.slice(0, 8);
  }, [products]);

  const scrollTrack = (
    ref: React.RefObject<HTMLDivElement | null>,
    direction: 'left' | 'right',
  ) => {
    const el = ref.current;
    if (!el) return;
    const step = Math.max(300, Math.round(el.clientWidth * 0.78));
    el.scrollBy({
      left: direction === 'right' ? step : -step,
      behavior: 'smooth',
    });
  };

  const handleTrackSwipeStart = (
    refStore: React.MutableRefObject<number | null>,
    e: React.TouchEvent,
  ) => {
    refStore.current = e.touches[0]?.clientX ?? null;
  };

  const handleTrackSwipeEnd = (
    refStore: React.MutableRefObject<number | null>,
    trackRef: React.RefObject<HTMLDivElement | null>,
    e: React.TouchEvent,
  ) => {
    if (refStore.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? refStore.current;
    const delta = endX - refStore.current;
    refStore.current = null;
    if (Math.abs(delta) < 35) return;
    scrollTrack(trackRef, delta < 0 ? 'right' : 'left');
  };

  const handleNewsletter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newsletterEmail.trim()) return;
    setSubmittingNewsletter(true);
    try {
      const res = await fetch('/api/newsletter/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: newsletterEmail.trim() }),
      });
      if (!res.ok) {
        const err = await res.json();
        showToast(err.error || 'Could not subscribe');
      } else {
        showToast('Subscribed to Plug Me Accessories updates.');
        setNewsletterEmail('');
      }
    } finally {
      setSubmittingNewsletter(false);
    }
  };

  const vis = websiteSettings.sectionsVisibility;
  const colsClass =
    websiteSettings.theme.productColumns === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4';

  return (
    <div className="space-y-12 pb-16">
      {/* =====================================================================
          0. UNIFIED HOMEPAGE HERO & DAILY OFFERS SLIDER
         ===================================================================== */}
      {vis.showHero !== false && activeHeroSlide && (
        <section
          aria-label="Featured Campaigns"
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          onTouchStart={(e) => {
            heroTouchStartX.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            if (heroTouchStartX.current === null || activeHeroBanners.length <= 1) return;
            const endX = e.changedTouches[0]?.clientX ?? heroTouchStartX.current;
            const delta = endX - heroTouchStartX.current;
            heroTouchStartX.current = null;
            if (Math.abs(delta) < 35) return;
            setHeroIdx((prev) =>
              delta < 0
                ? (prev + 1) % activeHeroBanners.length
                : (prev - 1 + activeHeroBanners.length) % activeHeroBanners.length,
            );
          }}
          className="relative bg-[#05441F] text-white overflow-hidden border-b-2 border-[#D4AF37]/70"
        >
          {/* Slide Background Layer */}
          <div className="absolute inset-0">
            {activeHeroSlide.videoUrl ? (
              <video
                key={activeHeroSlide.videoUrl}
                src={activeHeroSlide.videoUrl}
                autoPlay
                muted
                loop
                playsInline
                className="w-full h-full object-cover"
              />
            ) : (
              <>
                <ResilientImage
                  src={activeHeroSlide.desktopImage}
                  alt={activeHeroSlide.title}
                  loading="eager"
                  className="hidden md:block w-full h-full object-cover"
                />
                <ResilientImage
                  src={activeHeroSlide.mobileImage || activeHeroSlide.desktopImage}
                  alt={activeHeroSlide.title}
                  loading="eager"
                  className="block md:hidden w-full h-full object-cover"
                />
              </>
            )}
            <div
              className="absolute inset-0"
              style={{
                background: `linear-gradient(95deg, rgba(5,68,31,${Math.min(0.95, Math.max(0.55, (activeHeroSlide.overlayOpacity || 0.55) + 0.35))}) 0%, rgba(7,92,42,${Math.min(0.88, Math.max(0.4, activeHeroSlide.overlayOpacity || 0.5))}) 52%, rgba(5,68,31,0.45) 100%)`,
              }}
            />
          </div>

          <div className="relative z-10 max-w-[1320px] mx-auto px-4 md:px-6 py-10 md:py-16 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className={activeHeroSlide.productImage ? 'lg:col-span-7 space-y-4' : 'lg:col-span-9 space-y-4'}>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#D4AF37] text-[#05441F] text-[11px] font-extrabold uppercase tracking-wider shadow-xs">
                    <Flame className="w-3.5 h-3.5 fill-current" />
                    {activeHeroSlide.badgeText || activeHeroSlide.campaignType || 'FEATURED OFFER'}
                  </span>
                  {activeHeroCountdown && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#05441F]/90 border border-[#D4AF37]/70 text-[#E8D5A3] font-mono text-[11px] font-bold tabular-nums">
                      <Clock className="w-3 h-3 text-[#D4AF37]" />
                      {activeHeroCountdown.days > 0 ? `${activeHeroCountdown.days}d ` : ''}
                      {activeHeroCountdown.hours}:{activeHeroCountdown.mins}:{activeHeroCountdown.secs}
                    </span>
                  )}
                </div>

                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold leading-tight text-white">
                  {activeHeroSlide.title}
                </h1>
                <div className="gold-divider w-24" />
                {activeHeroSlide.subtitle && (
                  <p className="text-sm sm:text-base text-emerald-100/90 max-w-2xl leading-relaxed">
                    {activeHeroSlide.subtitle}
                  </p>
                )}

                {typeof activeHeroSlide.discountedPrice === 'number' && activeHeroSlide.discountedPrice > 0 && (
                  <div className="flex items-baseline gap-3 pt-1 tabular-nums">
                    <span className="text-2xl sm:text-3xl font-extrabold text-[#E8D5A3]">
                      {formatKES(activeHeroSlide.discountedPrice)}
                    </span>
                    {typeof activeHeroSlide.previousPrice === 'number' &&
                      activeHeroSlide.previousPrice > activeHeroSlide.discountedPrice && (
                        <span className="text-sm sm:text-base text-emerald-200/75 line-through">
                          {formatKES(activeHeroSlide.previousPrice)}
                        </span>
                      )}
                  </div>
                )}

                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => navigate(activeHeroSlide.ctaLink || '/shop')}
                    className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold green-cta rounded-xl shadow-lg"
                  >
                    <span>{activeHeroSlide.ctaText || 'Shop Now'}</span>
                    <ArrowRight className="w-4 h-4 text-[#E8D5A3]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/shop')}
                    className="inline-flex items-center gap-1.5 px-5 py-3 text-xs sm:text-sm font-semibold rounded-xl border border-[#D4AF37]/70 bg-[#05441F]/70 hover:bg-[#075C2A] text-[#E8D5A3] transition-colors"
                  >
                    <span>Explore All Categories</span>
                  </button>
                </div>
              </div>

              {activeHeroSlide.productImage && (
                <div className="lg:col-span-5 flex justify-center lg:justify-end">
                  <div
                    onClick={() => navigate(activeHeroSlide.ctaLink || '/shop')}
                    className="cursor-pointer group bg-white/10 backdrop-blur-xs border-2 border-[#D4AF37]/75 rounded-2xl p-3 max-w-sm w-full shadow-2xl"
                  >
                    <div className="aspect-[4/3] rounded-xl overflow-hidden bg-white">
                      <ResilientImage
                        src={activeHeroSlide.productImage}
                        alt={activeHeroSlide.title}
                        loading="eager"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {activeHeroBanners.length > 1 && (
              <div className="mt-8 flex items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  {activeHeroBanners.map((b, idx) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setHeroIdx(idx)}
                      aria-label={`View banner slide ${idx + 1}`}
                      className={`h-2 rounded-full transition-all ${
                        idx === heroIdx ? 'w-8 bg-[#D4AF37]' : 'w-2.5 bg-white/40 hover:bg-white/70'
                      }`}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setHeroIdx((prev) => (prev - 1 + activeHeroBanners.length) % activeHeroBanners.length)
                    }
                    aria-label="Previous slide"
                    className="w-9 h-9 rounded-full bg-[#05441F]/80 border border-[#D4AF37]/70 text-[#E8D5A3] hover:bg-[#16A629] hover:text-white flex items-center justify-center transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroIdx((prev) => (prev + 1) % activeHeroBanners.length)}
                    aria-label="Next slide"
                    className="w-9 h-9 rounded-full bg-[#05441F]/80 border border-[#D4AF37]/70 text-[#E8D5A3] hover:bg-[#16A629] hover:text-white flex items-center justify-center transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* =====================================================================
          1. DAILY DEALS SECTION (Independent Green, White & Metallic Gold)
         ===================================================================== */}
      {activeDailyEntries.length > 0 && (
        <section
          aria-label="Daily Deals"
          className="bg-gradient-to-b from-[#075C2A] via-[#075C2A] to-[#F5F7F5] pt-8 md:pt-10 pb-6 border-b border-slate-200/80"
        >
          <div className="max-w-[1320px] mx-auto px-4 md:px-6 space-y-6">
            {websiteSettings.dailyDealsBannerImage && (
              <button
                type="button"
                onClick={() => navigate('/daily-deals')}
                className="block w-full rounded-2xl overflow-hidden border border-[#D4AF37]/60 shadow-md"
              >
                <ResilientImage
                  src={websiteSettings.dailyDealsBannerImage}
                  alt="Daily Deals Banner"
                  className="w-full max-h-48 object-cover"
                />
              </button>
            )}
            {/* Daily Deals Header + Countdown + Optional Promo Media Highlight */}
            <div className="bg-[#05441F] text-white rounded-2xl border-2 border-[#D4AF37]/80 p-5 md:p-7 shadow-lg grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              <div className={dailyMediaHighlight ? 'lg:col-span-7 space-y-3' : 'lg:col-span-12 space-y-3'}>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#16A629] text-white border border-[#D4AF37] text-[11px] font-bold tracking-wider">
                    <Tag className="w-3.5 h-3.5 text-[#E8D5A3]" />
                    DAILY DEALS
                  </span>
                  <span className="text-xs font-medium text-[#E8D5A3]">
                    {activeDailyEntries.length} curated {activeDailyEntries.length === 1 ? 'gadget' : 'gadgets'} discounted today
                  </span>
                </div>

                {vis.showHero !== false && activeHeroSlide ? (
                  <h2 className="text-2xl sm:text-3xl md:text-4xl font-bold leading-tight text-white">
                    Today&apos;s Best <span className="text-[#E8D5A3]">KES Gadget Deals</span>
                  </h2>
                ) : (
                  <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold leading-tight text-white">
                    Today&apos;s Best <span className="text-[#E8D5A3]">KES Gadget Deals</span>
                  </h1>
                )}
                <div className="gold-divider w-28" />
                <p className="text-sm text-emerald-100/90 max-w-xl leading-relaxed">
                  Verified electronics &amp; accessories pulled directly from Nairobi stock with transparent daily savings and official warranty.
                </p>

                {/* Live Daily Deals Countdown */}
                {dailyCountdown && (
                  <div className="pt-1 flex flex-wrap items-center gap-4">
                    <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#075C2A] border border-[#D4AF37]/80">
                      <Clock className="w-4 h-4 text-[#D4AF37] shrink-0" />
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#E8D5A3]">
                        Ends In
                      </span>
                      <div className="flex items-center gap-1.5 font-mono text-sm sm:text-base font-bold tabular-nums text-white">
                        {dailyCountdown.days > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#05441F] border border-[#D4AF37]/40 text-[#E8D5A3]">
                            {dailyCountdown.days}d
                          </span>
                        )}
                        <span className="px-1.5 py-0.5 rounded bg-[#05441F] border border-[#D4AF37]/40">
                          {dailyCountdown.hours}h
                        </span>
                        <span>:</span>
                        <span className="px-1.5 py-0.5 rounded bg-[#05441F] border border-[#D4AF37]/40">
                          {dailyCountdown.mins}m
                        </span>
                        <span>:</span>
                        <span className="px-1.5 py-0.5 rounded bg-[#05441F] border border-[#D4AF37]/40 text-[#E8D5A3]">
                          {dailyCountdown.secs}s
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => navigate('/daily-deals')}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold green-cta rounded-xl whitespace-nowrap"
                    >
                      <span>View All Daily Deals</span>
                      <ArrowRight className="w-4 h-4 text-[#E8D5A3]" />
                    </button>
                  </div>
                )}
              </div>

              {/* Optional Admin-Uploaded Promo Media or Lead Deal Spotlight */}
              {dailyMediaHighlight && (
                <div className="lg:col-span-5">
                  <div
                    onClick={() => navigate(`/product/${dailyMediaHighlight.product.slug}`)}
                    className="group cursor-pointer relative rounded-xl overflow-hidden border border-[#D4AF37]/70 bg-[#075C2A] aspect-[16/9]"
                  >
                    {dailyMediaHighlight.deal.promoVideoUrl ? (
                      <video
                        src={dailyMediaHighlight.deal.promoVideoUrl}
                        autoPlay
                        muted
                        loop
                        playsInline
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ResilientImage
                        src={
                          dailyMediaHighlight.deal.promoImage ||
                          dailyMediaHighlight.product.primaryImage
                        }
                        alt={dailyMediaHighlight.product.name}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    )}
                    <div
                      className="absolute inset-0 flex flex-col justify-end p-4"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(5,68,31,0.08) 25%, rgba(5,68,31,0.92) 100%)',
                      }}
                    >
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#E8D5A3]">
                        Featured Daily Deal
                      </span>
                      <p className="text-sm font-bold text-white line-clamp-1">
                        {dailyMediaHighlight.product.name}
                      </p>
                      <div className="flex items-baseline gap-2 mt-0.5 tabular-nums">
                        <span className="text-base font-bold text-[#E8D5A3]">
                          {formatKES(dailyMediaHighlight.deal.dailyPrice)}
                        </span>
                        <span className="text-xs text-emerald-200/80 line-through">
                          {formatKES(
                            Math.max(
                              dailyMediaHighlight.product.originalPrice || 0,
                              dailyMediaHighlight.product.sellingPrice,
                            ),
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Daily Deals Horizontal Sliding Carousel */}
            <div className="relative">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-white bg-[#05441F] px-2.5 py-1 rounded-md border border-[#D4AF37]/60">
                    Swipe or Slide Deals
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => scrollTrack(dailyTrackRef, 'left')}
                    aria-label="Slide daily deals left"
                    className="w-9 h-9 rounded-full bg-white border border-[#D4AF37]/70 text-[#075C2A] hover:bg-[#075C2A] hover:text-[#E8D5A3] flex items-center justify-center shadow-xs transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollTrack(dailyTrackRef, 'right')}
                    aria-label="Slide daily deals right"
                    className="w-9 h-9 rounded-full bg-white border border-[#D4AF37]/70 text-[#075C2A] hover:bg-[#075C2A] hover:text-[#E8D5A3] flex items-center justify-center shadow-xs transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/daily-deals')}
                    className="hidden sm:inline-flex items-center gap-1 text-xs font-bold text-[#075C2A] bg-white px-3 py-2 rounded-lg border border-slate-200 hover:border-[#D4AF37] whitespace-nowrap"
                  >
                    <span>View All Daily Deals →</span>
                  </button>
                </div>
              </div>

              <div
                ref={dailyTrackRef}
                onTouchStart={(e) => handleTrackSwipeStart(dailyTouchStartX, e)}
                onTouchEnd={(e) => handleTrackSwipeEnd(dailyTouchStartX, dailyTrackRef, e)}
                className="flex gap-5 overflow-x-auto scroll-smooth snap-x snap-mandatory pb-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {activeDailyEntries.map(({ deal, product }) => (
                  <div
                    key={deal.id}
                    className="w-[270px] sm:w-[290px] lg:w-[304px] shrink-0 snap-start"
                  >
                    <ProductCard product={product} variant="daily-deal" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          2. FLASH SALES SECTION (Separate High-Impact Limited-Time Campaign Band)
         ===================================================================== */}
      {(currentFlashCampaign || nextScheduledFlash) && (
        <section
          aria-label="Flash Sales"
          className="max-w-[1320px] mx-auto px-4 md:px-6"
        >
          <div className="bg-[#05441F] text-white rounded-2xl border-2 border-[#D4AF37] p-5 md:p-8 shadow-xl space-y-6">
            {websiteSettings.flashSalesBannerImage && (
              <button
                type="button"
                onClick={() => navigate('/flash-sales')}
                className="block w-full rounded-xl overflow-hidden border border-[#D4AF37]/60"
              >
                <ResilientImage
                  src={websiteSettings.flashSalesBannerImage}
                  alt="Flash Sales Banner"
                  loading="lazy"
                  className="w-full max-h-44 object-cover"
                />
              </button>
            )}
            {currentFlashCampaign ? (
              <>
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 pb-5 border-b border-[#D4AF37]/30">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#D4AF37] text-[#05441F] text-[11px] font-extrabold uppercase tracking-wider">
                        <Zap className="w-3.5 h-3.5 fill-current" />
                        FLASH SALE LIVE
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#E8D5A3]">
                        <Flame className="w-3.5 h-3.5 text-[#D4AF37]" />
                        Limited promotional stock per item
                      </span>
                    </div>

                    <h2 className="text-2xl md:text-3xl font-bold text-white">
                      {currentFlashCampaign.title}
                    </h2>
                    {currentFlashCampaign.subtitle && (
                      <p className="text-sm text-emerald-100/85 max-w-2xl">
                        {currentFlashCampaign.subtitle}
                      </p>
                    )}

                    {/* Campaign Switcher when Admin Runs Multiple Simultaneous Flash Sales */}
                    {activeFlashCampaigns.length > 1 && (
                      <div className="flex flex-wrap gap-2 pt-2">
                        {activeFlashCampaigns.map((camp) => (
                          <button
                            key={camp.id}
                            type="button"
                            onClick={() => setSelectedFlashCampaignId(camp.id)}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                              camp.id === currentFlashCampaign.id
                                ? 'bg-[#16A629] text-white border-[#D4AF37]'
                                : 'bg-[#075C2A] text-emerald-100 border-white/20 hover:border-[#D4AF37]/60'
                            }`}
                          >
                            {camp.title}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Animated Flash Sale Countdown Timer */}
                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 shrink-0">
                    {flashCountdown && (
                      <div className="bg-[#075C2A] border border-[#D4AF37] rounded-xl px-4 py-3">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#E8D5A3] mb-1.5 flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-[#D4AF37] animate-pulse" />
                          Flash Ends In
                        </p>
                        <div className="flex items-center gap-1.5 font-mono text-base sm:text-lg font-bold tabular-nums">
                          {flashCountdown.days > 0 && (
                            <div className="px-2 py-1 rounded bg-[#05441F] border border-[#D4AF37]/50 text-[#E8D5A3]">
                              {flashCountdown.days}d
                            </div>
                          )}
                          <div className="px-2 py-1 rounded bg-[#05441F] border border-[#D4AF37]/50">
                            {flashCountdown.hours}h
                          </div>
                          <span className="text-[#D4AF37]">:</span>
                          <div className="px-2 py-1 rounded bg-[#05441F] border border-[#D4AF37]/50">
                            {flashCountdown.mins}m
                          </div>
                          <span className="text-[#D4AF37]">:</span>
                          <div className="px-2 py-1 rounded bg-[#05441F] border border-[#D4AF37]/50 text-[#E8D5A3]">
                            {flashCountdown.secs}s
                          </div>
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => navigate('/flash-sales')}
                      className="px-4 py-3 text-xs font-bold rounded-xl border border-[#D4AF37] bg-[#16A629] hover:bg-[#149324] text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <span>View Flash Sales</span>
                      <ArrowRight className="w-4 h-4 text-[#E8D5A3]" />
                    </button>
                  </div>
                </div>

                {/* Flash Sale Sliding Controls & Product Track */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-emerald-100/80">
                      {currentFlashEntries.length} flash {currentFlashEntries.length === 1 ? 'item' : 'items'} in this drop
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => scrollTrack(flashTrackRef, 'left')}
                        aria-label="Slide flash sale products left"
                        className="w-9 h-9 rounded-full bg-[#075C2A] border border-[#D4AF37]/80 text-[#E8D5A3] hover:bg-[#16A629] hover:text-white flex items-center justify-center transition-colors"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollTrack(flashTrackRef, 'right')}
                        aria-label="Slide flash sale products right"
                        className="w-9 h-9 rounded-full bg-[#075C2A] border border-[#D4AF37]/80 text-[#E8D5A3] hover:bg-[#16A629] hover:text-white flex items-center justify-center transition-colors"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div
                    ref={flashTrackRef}
                    onTouchStart={(e) => handleTrackSwipeStart(flashTouchStartX, e)}
                    onTouchEnd={(e) => handleTrackSwipeEnd(flashTouchStartX, flashTrackRef, e)}
                    className="flex gap-5 overflow-x-auto scroll-smooth snap-x snap-mandatory pb-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  >
                    {currentFlashEntries.map(({ product, remainingQty, soldQty, cap, soldPercent }) => (
                      <div
                        key={product.id}
                        className="w-[270px] sm:w-[290px] lg:w-[304px] shrink-0 snap-start flex flex-col gap-2"
                      >
                        <ProductCard
                          product={product}
                          variant="flash-sale"
                          overrideRemainingQty={remainingQty}
                        />
                        <div className="bg-[#075C2A] border border-[#D4AF37]/50 rounded-xl px-3.5 py-2.5 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] tabular-nums">
                            <span className="text-emerald-100/85">
                              {soldQty} of {cap} claimed
                            </span>
                            <span
                              className={`font-bold ${
                                remainingQty === 0
                                  ? 'text-red-300'
                                  : remainingQty <= 3
                                    ? 'text-[#E8D5A3]'
                                    : 'text-emerald-200'
                              }`}
                            >
                              {remainingQty === 0
                                ? 'SOLD OUT'
                                : remainingQty <= 3
                                  ? `Only ${remainingQty} left`
                                  : `${remainingQty} remaining`}
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[#05441F] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#8BCF35] to-[#D4AF37] transition-all"
                              style={{ width: `${Math.max(8, soldPercent)}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : null}

            {/* Upcoming Scheduled Flash Sale Preview Strip */}
            {nextScheduledFlash && nextScheduledCountdown && (
              <div className="bg-[#075C2A] border border-[#D4AF37]/60 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#E8D5A3]">
                    Next Scheduled Flash Sale
                  </p>
                  <p className="text-sm font-bold text-white">{nextScheduledFlash.title}</p>
                  {nextScheduledFlash.subtitle && (
                    <p className="text-xs text-emerald-100/80">{nextScheduledFlash.subtitle}</p>
                  )}
                </div>
                <div className="flex items-center gap-2 font-mono text-xs font-bold tabular-nums bg-[#05441F] px-3.5 py-2 rounded-lg border border-[#D4AF37]/50 shrink-0">
                  <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span className="text-emerald-100">Starts in</span>
                  <span className="text-[#E8D5A3]">
                    {nextScheduledCountdown.days > 0 ? `${nextScheduledCountdown.days}d ` : ''}
                    {nextScheduledCountdown.hours}:{nextScheduledCountdown.mins}:{nextScheduledCountdown.secs}
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* =====================================================================
          3. PRODUCT CATEGORIES
         ===================================================================== */}
      {vis.showCategoryGrid && (
        <section className="max-w-[1320px] mx-auto px-4 md:px-6">
          <div className="flex items-end justify-between mb-6">
            <div>
              <h2 className="text-2xl font-bold text-[#075C2A]">Product Categories</h2>
              <div className="gold-divider w-20 mt-2 mb-2" />
              <p className="text-sm text-slate-600">
                Browse genuine electronics across all {categories.length} departments ready for dispatch across Kenya.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className="text-sm font-semibold text-[#075C2A] hover:text-[#16A629] whitespace-nowrap"
            >
              View All →
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => navigate(`/category/${cat.slug}`)}
                className="group text-left p-4 bg-white border border-slate-200 rounded-xl hover:border-[#16A629] hover:shadow-sm transition-all flex items-start gap-3"
              >
                <div className="w-10 h-10 rounded-lg bg-[#075C2A] border border-[#D4AF37]/60 text-[#E8D5A3] flex items-center justify-center shrink-0 group-hover:bg-[#16A629] transition-colors overflow-hidden">
                  {cat.iconImageUrl ? (
                    <ResilientImage
                      src={cat.iconImageUrl}
                      alt={cat.name}
                      loading="lazy"
                      className="w-full h-full object-contain p-1 bg-white/95"
                      fallback={CATEGORY_ICONS[cat.slug] || <Smartphone className="w-5 h-5" />}
                    />
                  ) : (
                    CATEGORY_ICONS[cat.slug] || <Smartphone className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1F2923] group-hover:text-[#075C2A] leading-snug">
                    {cat.name}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {cat.subcategories.length} subcategories
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* =====================================================================
          4. BEST SELLERS
         ===================================================================== */}
      {vis.showBestSellers && bestSellerProducts.length > 0 && (
        <section className="max-w-[1320px] mx-auto px-4 md:px-6 space-y-5">
          {websiteSettings.bestSellersBannerImage && (
            <button
              type="button"
              onClick={() => navigate('/best-sellers')}
              className="block w-full rounded-2xl overflow-hidden border border-[#D4AF37]/50 shadow-xs"
            >
              <ResilientImage
                src={websiteSettings.bestSellersBannerImage}
                alt="Best Sellers Banner"
                loading="lazy"
                className="w-full max-h-44 object-cover"
              />
            </button>
          )}
          <div className="flex items-end justify-between">
            <div>
              <h2 className="text-2xl font-bold text-[#075C2A]">Best Sellers</h2>
              <div className="gold-divider w-20 mt-2 mb-2" />
              <p className="text-sm text-slate-600">
                Top-rated audio, GaN chargers, and flagship accessories trusted by Nairobi shoppers.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/best-sellers')}
              className="text-sm font-semibold text-[#075C2A] hover:text-[#16A629] whitespace-nowrap"
            >
              View Best Sellers →
            </button>
          </div>
          <div className={`grid grid-cols-1 sm:grid-cols-2 ${colsClass} gap-6`}>
            {bestSellerProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        </section>
      )}

      {/* =====================================================================
          5. NEW ARRIVALS
         ===================================================================== */}
      {vis.showNewArrivals && newArrivalProducts.length > 0 && (
        <section className="max-w-[1320px] mx-auto px-4 md:px-6 space-y-5">
          {websiteSettings.newArrivalsBannerImage && (
            <button
              type="button"
              onClick={() => navigate('/new-arrivals')}
              className="block w-full rounded-2xl overflow-hidden border border-[#D4AF37]/50 shadow-xs"
            >
              <ResilientImage
                src={websiteSettings.newArrivalsBannerImage}
                alt="New Arrivals Banner"
                loading="lazy"
                className="w-full max-h-44 object-cover"
              />
            </button>
          )}
          <div className="flex items-end justify-between">
            <div>
              <h2 className="text-2xl font-bold text-[#075C2A]">New Arrivals</h2>
              <div className="gold-divider w-20 mt-2 mb-2" />
              <p className="text-sm text-slate-600">
                Freshly landed smart gadgets, creator tools, and accessories stocked in Kenya.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/new-arrivals')}
              className="text-sm font-semibold text-[#075C2A] hover:text-[#16A629] whitespace-nowrap"
            >
              Explore New Arrivals →
            </button>
          </div>
          <div className={`grid grid-cols-1 sm:grid-cols-2 ${colsClass} gap-6`}>
            {newArrivalProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        </section>
      )}

      {/* =====================================================================
          6. FEATURED PRODUCTS & OFFICIAL PARTNER BRANDS
         ===================================================================== */}
      {(vis.showRecommended || vis.showTrending) && featuredProducts.length > 0 && (
        <section className="max-w-[1320px] mx-auto px-4 md:px-6 space-y-5">
          {websiteSettings.featuredProductsBannerImage && (
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className="block w-full rounded-2xl overflow-hidden border border-[#D4AF37]/50 shadow-xs"
            >
              <ResilientImage
                src={websiteSettings.featuredProductsBannerImage}
                alt="Featured Products Banner"
                loading="lazy"
                className="w-full max-h-44 object-cover"
              />
            </button>
          )}
          <div className="flex items-end justify-between">
            <div>
              <h2 className="text-2xl font-bold text-[#075C2A]">Featured Products</h2>
              <div className="gold-divider w-20 mt-2 mb-2" />
              <p className="text-sm text-slate-600">
                High-reliability essentials and trending electronics tested for Kenyan power and mobile workflows.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className="text-sm font-semibold text-[#075C2A] hover:text-[#16A629] whitespace-nowrap"
            >
              Shop Full Catalogue →
            </button>
          </div>
          <div className={`grid grid-cols-1 sm:grid-cols-2 ${colsClass} gap-6`}>
            {featuredProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>

          {vis.showFeaturedBrands && websiteSettings.featuredBrands.length > 0 && (
            <div className="mt-10 pt-8 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
              <span className="text-xs font-semibold text-[#075C2A]">Official Partner Brands</span>
              <div className="flex flex-wrap items-center gap-6">
                {websiteSettings.featuredBrands.map((brand) => (
                  <button
                    key={brand}
                    type="button"
                    onClick={() => navigate(`/shop?brand=${encodeURIComponent(brand)}`)}
                    className="text-sm font-bold text-[#1F2923] hover:text-[#16A629] transition-colors"
                  >
                    {brand}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 7. WHY SHOP WITH US? */}
      <section className="max-w-[1320px] mx-auto px-4 md:px-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 md:p-8">
          <div className="mb-6">
            <h2 className="text-2xl font-bold text-[#075C2A]">Why Shop With Us?</h2>
            <div className="gold-divider w-20 mt-2" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                icon: <ShieldCheck className="w-5 h-5 text-[#D4AF37]" />,
                title: 'Official 12–24 Month Warranty',
                desc: 'Every gadget is 100% genuine, serialized, and backed by local Plug Me Nairobi warranty support.',
              },
              {
                icon: <Truck className="w-5 h-5 text-[#D4AF37]" />,
                title: 'Same-Day Nairobi Dispatch',
                desc: 'Order before 4:00 PM EAT for same-day doorstep rider delivery in Nairobi and 1–2 day nationwide courier.',
              },
              {
                icon: <Zap className="w-5 h-5 text-[#D4AF37]" />,
                title: 'Instant M-Pesa & Flexible Pay',
                desc: 'Pay seamlessly with M-Pesa STK Push, Paybill, Till, Visa/Mastercard, or Cash on Delivery.',
              },
              {
                icon: <Star className="w-5 h-5 text-[#D4AF37]" />,
                title: 'Tested For Kenyan Power',
                desc: 'Surge-protected GaN chargers, genuine UK 3-pin plugs, and certified lithium power banks.',
              },
            ].map((item) => (
              <div key={item.title} className="p-4 rounded-xl bg-[#F5F7F5] border border-slate-200/80">
                <div className="w-10 h-10 rounded-lg bg-[#075C2A] flex items-center justify-center mb-3">
                  {item.icon}
                </div>
                <h3 className="text-sm font-bold text-[#075C2A] mb-1">{item.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 8. CUSTOMER REVIEWS & TECH GUIDES */}
      <section className="max-w-[1320px] mx-auto px-4 md:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
        {vis.showTestimonials && (
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6">
            <h2 className="text-xl font-bold text-[#075C2A] mb-1">Customer Reviews</h2>
            <p className="text-xs text-slate-500 mb-5">
              Authentic feedback submitted directly by Plug Me Accessories shoppers.
            </p>
            {reviews.length === 0 ? (
              <div className="py-8 text-center border border-dashed border-[#D4AF37]/60 rounded-xl px-4 bg-[#F5F7F5]">
                <p className="text-sm font-medium text-[#1F2923] mb-1">No customer reviews yet</p>
                <p className="text-xs text-slate-500 mb-4">
                  Open any product page to submit the first verified buyer review.
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/shop')}
                  className="px-4 py-2 text-xs font-semibold green-cta rounded-lg"
                >
                  Explore Catalogue
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {reviews.slice(0, 3).map((r) => (
                  <div key={r.id} className="pb-4 border-b border-slate-100 last:border-0 last:pb-0">
                    <div className="flex items-center gap-1 text-[#D4AF37] mb-1">
                      {Array.from({ length: r.rating }).map((_, i) => (
                        <Star key={i} className="w-3.5 h-3.5 fill-current" />
                      ))}
                    </div>
                    <p className="text-sm text-[#1F2923] mb-1">{r.comment}</p>
                    <p className="text-xs text-slate-500">
                      {r.authorName} · {new Date(r.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {vis.showBlog && (
          <div className={vis.showTestimonials ? 'lg:col-span-7' : 'lg:col-span-12'}>
            <div className="flex items-end justify-between mb-4">
              <h2 className="text-xl font-bold text-[#075C2A]">Latest Tech Guides &amp; News</h2>
              <button
                type="button"
                onClick={() => navigate('/blog')}
                className="text-xs font-semibold text-[#075C2A] hover:text-[#16A629]"
              >
                All Articles →
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {blogPosts.slice(0, 2).map((post) => (
                <article
                  key={post.id}
                  onClick={() => navigate(`/blog/${post.slug}`)}
                  className="bg-white border border-slate-200 hover:border-[#16A629]/60 rounded-xl overflow-hidden cursor-pointer hover:shadow-sm transition-all flex flex-col"
                >
                  <ResilientImage
                    src={post.featuredImage}
                    alt={post.title}
                    loading="lazy"
                    className="aspect-[16/9] w-full object-cover bg-[#F5F7F5]"
                    fallback={
                      <div className="aspect-[16/9] w-full bg-gradient-to-br from-[#075C2A] to-[#05441F] flex items-center justify-center text-[#E8D5A3] text-xs font-semibold px-4 text-center">
                        {post.title}
                      </div>
                    }
                  />
                  <div className="p-4 flex-1 flex flex-col">
                    <p className="text-xs text-slate-500 mb-1.5">
                      {post.category} · {new Date(post.createdAt).toLocaleDateString()}
                    </p>
                    <h3 className="text-base font-bold text-[#1F2923] leading-snug mb-2 line-clamp-2">
                      {post.title}
                    </h3>
                    <p className="text-xs text-slate-600 line-clamp-2 mb-3">{post.excerpt}</p>
                    <span className="mt-auto text-xs font-semibold text-[#075C2A]">
                      Read Guide →
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 9. NEWSLETTER SUBSCRIPTION */}
      {vis.showNewsletter && (
        <section className="max-w-[1320px] mx-auto px-4 md:px-6">
          <div className="bg-[#075C2A] text-white rounded-2xl p-8 md:p-10 border border-[#D4AF37]/60 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="max-w-xl">
              <h2 className="text-2xl font-bold mb-2">
                New Arrivals &amp; <span className="text-[#E8D5A3]">Tech Alerts</span>
              </h2>
              <p className="text-sm text-emerald-100/85">
                Get notified when flagship accessories, GaN chargers, and special bundles land in Nairobi. Price alerts in KES.
              </p>
            </div>
            <form onSubmit={handleNewsletter} className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto">
              <input
                type="email"
                required
                value={newsletterEmail}
                onChange={(e) => setNewsletterEmail(e.target.value)}
                placeholder="Enter your email address"
                className="px-4 py-3 text-sm bg-[#05441F] border border-[#D4AF37]/50 rounded-lg text-white placeholder:text-emerald-200/70 min-w-[260px] focus:outline-none focus:border-[#D4AF37]"
              />
              <button
                type="submit"
                disabled={submittingNewsletter}
                className="px-6 py-3 text-sm font-semibold green-cta rounded-lg whitespace-nowrap"
              >
                {submittingNewsletter ? 'Subscribing...' : 'Subscribe'}
              </button>
            </form>
          </div>
        </section>
      )}
    </div>
  );
};
