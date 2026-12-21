import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Search, SlidersHorizontal, Tag, Zap } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ProductCard } from '../components/ProductCard';
import { ResilientImage } from '../components/ResilientImage';
import {
  formatCountdownSegments,
  getActiveDailyDeals,
  getActiveFlashSales,
  getFlashEntryRemainingStock,
  resolveProductPricing,
} from '../lib/promotionalPricing';

interface CatalogPageProps {
  mode:
    | 'shop'
    | 'category'
    | 'new-arrivals'
    | 'best-sellers'
    | 'special-offers'
    | 'daily-deals'
    | 'flash-sales';
  categorySlug?: string;
}

export const CatalogPage: React.FC<CatalogPageProps> = ({ mode, categorySlug }) => {
  const { products, categories, dailyDeals, flashSales, websiteSettings, getServerNowMs, navigate } = useStore();

  const urlParams = new URLSearchParams(window.location.search);
  const initialQ = urlParams.get('q') || '';
  const initialBrand = urlParams.get('brand') || 'ALL';

  const [nowMs, setNowMs] = useState(() => getServerNowMs());
  const [searchQuery, setSearchQuery] = useState(initialQ);
  const [selectedCategory, setSelectedCategory] = useState(categorySlug || 'ALL');
  const [selectedSubcategory, setSelectedSubcategory] = useState('ALL');
  const [selectedBrand, setSelectedBrand] = useState(initialBrand);
  const [maxPrice, setMaxPrice] = useState<number>(200000);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [discountsOnly, setDiscountsOnly] = useState(
    mode === 'special-offers' || mode === 'daily-deals' || mode === 'flash-sales',
  );
  const [minRating, setMinRating] = useState(0);
  const [sortBy, setSortBy] = useState<'popular' | 'newest' | 'price_asc' | 'price_desc' | 'best_selling'>('popular');

  useEffect(() => {
    if (mode !== 'daily-deals' && mode !== 'flash-sales') return;
    const id = setInterval(() => setNowMs(getServerNowMs()), 1000);
    return () => clearInterval(id);
  }, [mode, getServerNowMs]);

  const activeDailyDeals = useMemo(
    () => getActiveDailyDeals(dailyDeals, nowMs),
    [dailyDeals, nowMs],
  );
  const activeFlashCampaigns = useMemo(
    () => getActiveFlashSales(flashSales, nowMs),
    [flashSales, nowMs],
  );

  const dailyDealProductIds = useMemo(
    () => new Set(activeDailyDeals.map((d) => d.productId)),
    [activeDailyDeals],
  );

  const flashRemainingMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const camp of activeFlashCampaigns) {
      for (const entry of camp.items) {
        const prod = products.find((p) => p.id === entry.productId);
        if (!prod) continue;
        const rem = getFlashEntryRemainingStock(entry, prod);
        if (!map.has(entry.productId)) {
          map.set(entry.productId, rem);
        }
      }
    }
    return map;
  }, [activeFlashCampaigns, products]);

  const activeCategoryObj = useMemo(
    () => categories.find((c) => c.slug === (categorySlug || selectedCategory)),
    [categories, categorySlug, selectedCategory],
  );

  const sectionCountdown = useMemo(() => {
    if (mode === 'daily-deals' && activeDailyDeals.length > 0) {
      const soonestEnd = activeDailyDeals.reduce(
        (min, d) => (new Date(d.endDate).getTime() < new Date(min).getTime() ? d.endDate : min),
        activeDailyDeals[0].endDate,
      );
      return formatCountdownSegments(soonestEnd, nowMs);
    }
    if (mode === 'flash-sales' && activeFlashCampaigns.length > 0) {
      const soonestEnd = activeFlashCampaigns.reduce(
        (min, c) => (new Date(c.endDate).getTime() < new Date(min).getTime() ? c.endDate : min),
        activeFlashCampaigns[0].endDate,
      );
      return formatCountdownSegments(soonestEnd, nowMs);
    }
    return null;
  }, [mode, activeDailyDeals, activeFlashCampaigns, nowMs]);

  const brands = useMemo(
    () => Array.from(new Set(products.map((p) => p.brand))).sort(),
    [products],
  );

  const pageMeta = useMemo(() => {
    if (mode === 'daily-deals') {
      return {
        eyebrow: 'PLUG ME DAILY DEALS',
        title: 'Daily Deals — Limited-Day KES Markdowns',
        description:
          'Curated daily electronics markdowns verified against live Nairobi stock. Deals automatically expire when the timer reaches zero.',
      };
    }
    if (mode === 'flash-sales') {
      return {
        eyebrow: 'PLUG ME FLASH SALES',
        title: 'Flash Sales — Limited Allocation Drops',
        description:
          'High-demand gadgets with dedicated flash stock caps and real-time countdown timers.',
      };
    }
    if (mode === 'category' && activeCategoryObj) {
      return {
        eyebrow: 'PLUG ME ACCESSORIES CATALOGUE',
        title: activeCategoryObj.name,
        description: activeCategoryObj.description,
      };
    }
    if (mode === 'new-arrivals') {
      return {
        eyebrow: 'PLUG ME ACCESSORIES CATALOGUE',
        title: 'New Arrivals',
        description:
          'Latest smartphones, chargers, wearables, and tech accessories newly stocked in Nairobi.',
      };
    }
    if (mode === 'best-sellers') {
      return {
        eyebrow: 'PLUG ME ACCESSORIES CATALOGUE',
        title: 'Best Sellers',
        description:
          'Most trusted gadgets and daily essentials chosen by Plug Me Accessories customers across Kenya.',
      };
    }
    if (mode === 'special-offers') {
      return {
        eyebrow: 'PLUG ME ACCESSORIES CATALOGUE',
        title: 'Special Offers',
        description:
          'Curated bundle savings and markdown electronics in KES with warranty protection.',
      };
    }
    return {
      eyebrow: 'PLUG ME ACCESSORIES CATALOGUE',
      title: 'Shop All Electronics & Gadgets',
      description:
        'Browse our complete catalog of genuine electronics, mobile, computer, audio, and power accessories.',
    };
  }, [mode, activeCategoryObj]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      if (mode === 'daily-deals' && !dailyDealProductIds.has(p.id)) return false;
      if (mode === 'flash-sales' && !flashRemainingMap.has(p.id)) return false;
      if (mode === 'category' && categorySlug && p.categorySlug !== categorySlug) return false;
      if (mode === 'shop' && selectedCategory !== 'ALL' && p.categorySlug !== selectedCategory) return false;
      if (mode === 'new-arrivals' && !p.isNewArrival) return false;
      if (mode === 'best-sellers' && !p.isBestSeller) return false;

      const resolved = resolveProductPricing(p, dailyDeals, flashSales, nowMs);

      if (
        (mode === 'special-offers' || discountsOnly) &&
        !(
          resolved.discountPercent > 0 ||
          p.isSpecialOffer ||
          (p.originalPrice && p.originalPrice > p.sellingPrice)
        )
      ) {
        return false;
      }
      if (selectedSubcategory !== 'ALL' && p.subcategory !== selectedSubcategory) return false;
      if (selectedBrand !== 'ALL' && p.brand !== selectedBrand) return false;
      if (resolved.effectivePrice > maxPrice) return false;
      if (inStockOnly && p.stockQuantity <= 0) return false;
      if (p.rating < minRating) return false;
      if (q) {
        const specsMatch = p.specs.some(
          (s) => s.label.toLowerCase().includes(q) || s.value.toLowerCase().includes(q),
        );
        const matchesText =
          p.name.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q) ||
          p.modelNumber.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.subcategory.toLowerCase().includes(q) ||
          specsMatch;
        if (!matchesText) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') {
        return (
          resolveProductPricing(a, dailyDeals, flashSales, nowMs).effectivePrice -
          resolveProductPricing(b, dailyDeals, flashSales, nowMs).effectivePrice
        );
      }
      if (sortBy === 'price_desc') {
        return (
          resolveProductPricing(b, dailyDeals, flashSales, nowMs).effectivePrice -
          resolveProductPricing(a, dailyDeals, flashSales, nowMs).effectivePrice
        );
      }
      if (sortBy === 'newest') return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (sortBy === 'best_selling') return b.stockSold - a.stockSold;
      return (b.isTrending ? 1 : 0) - (a.isTrending ? 1 : 0) || b.rating - a.rating;
    });
  }, [
    products,
    mode,
    dailyDealProductIds,
    flashRemainingMap,
    categorySlug,
    selectedCategory,
    selectedSubcategory,
    selectedBrand,
    maxPrice,
    inStockOnly,
    discountsOnly,
    minRating,
    searchQuery,
    sortBy,
    dailyDeals,
    flashSales,
    nowMs,
  ]);

  const cardVariant =
    mode === 'daily-deals' ? 'daily-deal' : mode === 'flash-sales' ? 'flash-sale' : 'default';

  const bannerBgUrl =
    mode === 'category'
      ? activeCategoryObj?.imageUrl
      : mode === 'daily-deals'
        ? websiteSettings.dailyDealsBannerImage
        : mode === 'flash-sales'
          ? websiteSettings.flashSalesBannerImage
          : mode === 'best-sellers'
            ? websiteSettings.bestSellersBannerImage
            : mode === 'new-arrivals'
              ? websiteSettings.newArrivalsBannerImage
              : '';

  return (
    <div className="max-w-[1320px] mx-auto px-4 md:px-6 py-8 md:py-10">
      {/* Page Banner */}
      <div
        className={`relative overflow-hidden rounded-2xl p-6 md:p-8 mb-8 border ${
          mode === 'flash-sales'
            ? 'bg-[#05441F] text-white border-[#D4AF37]'
            : 'bg-[#075C2A] text-white border-[#D4AF37]/60'
        }`}
      >
        {bannerBgUrl && (
          <>
            <ResilientImage
              src={bannerBgUrl}
              alt={pageMeta.title}
              className="absolute inset-0 w-full h-full object-cover opacity-30"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#05441F]/95 via-[#075C2A]/80 to-[#05441F]/70" />
          </>
        )}
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#E8D5A3] mb-1 inline-flex items-center gap-1.5">
              {mode === 'flash-sales' ? (
                <Zap className="w-3.5 h-3.5 text-[#D4AF37]" />
              ) : mode === 'daily-deals' ? (
                <Tag className="w-3.5 h-3.5 text-[#D4AF37]" />
              ) : null}
              <span>{pageMeta.eyebrow}</span>
            </p>
            <h1 className="text-2xl md:text-3xl font-bold mb-2">{pageMeta.title}</h1>
            <div className="gold-divider w-24 mb-3" />
            <p className="text-sm text-emerald-100/85 max-w-2xl">{pageMeta.description}</p>
          </div>

          {sectionCountdown && (
            <div className="bg-[#05441F] border border-[#D4AF37]/80 rounded-xl px-4 py-3 shrink-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#E8D5A3] mb-1 inline-flex items-center gap-1">
                <Clock className="w-3 h-3 text-[#D4AF37]" />
                <span>{mode === 'flash-sales' ? 'Flash Window Ends In' : 'Deals Refresh In'}</span>
              </p>
              <div className="flex items-center gap-2 font-mono text-lg font-bold tabular-nums text-white">
                {sectionCountdown.days > 0 && (
                  <span>{sectionCountdown.days}d</span>
                )}
                <span>{sectionCountdown.hours}h</span>
                <span>:</span>
                <span>{sectionCountdown.mins}m</span>
                <span>:</span>
                <span className="text-[#E8D5A3]">{sectionCountdown.secs}s</span>
              </div>
            </div>
          )}
        </div>

        {activeCategoryObj && activeCategoryObj.subcategories.length > 0 && (
          <div className="relative z-10 mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSelectedSubcategory('ALL')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors border ${
                selectedSubcategory === 'ALL'
                  ? 'bg-[#16A629] text-white border-[#D4AF37]'
                  : 'bg-[#05441F] text-emerald-100 border-white/15 hover:border-[#D4AF37]/50'
              }`}
            >
              All {activeCategoryObj.name}
            </button>
            {activeCategoryObj.subcategories.map((sub) => (
              <button
                key={sub}
                type="button"
                onClick={() => setSelectedSubcategory(sub)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors border ${
                  selectedSubcategory === sub
                    ? 'bg-[#16A629] text-white border-[#D4AF37]'
                    : 'bg-[#05441F] text-emerald-100 border-white/15 hover:border-[#D4AF37]/50'
                }`}
              >
                {sub}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Filters & Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <aside className="lg:col-span-3 space-y-5 bg-white border border-slate-200 rounded-xl p-5 h-fit">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <span className="text-sm font-bold text-[#075C2A] inline-flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#D4AF37]" />
              <span>Filter Products</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory(categorySlug || 'ALL');
                setSelectedSubcategory('ALL');
                setSelectedBrand('ALL');
                setMaxPrice(200000);
                setInStockOnly(false);
                setDiscountsOnly(
                  mode === 'special-offers' || mode === 'daily-deals' || mode === 'flash-sales',
                );
                setMinRating(0);
              }}
              className="text-xs font-medium text-[#16A629] hover:underline"
            >
              Reset
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Search</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Name, brand, model, spec..."
                className="w-full pl-8 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#16A629]"
              />
            </div>
          </div>

          {mode === 'shop' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Category</label>
              <select
                value={selectedCategory}
                onChange={(e) => {
                  setSelectedCategory(e.target.value);
                  setSelectedSubcategory('ALL');
                }}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="ALL">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Brand</label>
            <select
              value={selectedBrand}
              onChange={(e) => setSelectedBrand(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="ALL">All Brands</option>
              {brands.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex justify-between text-xs font-semibold text-slate-700 mb-1.5">
              <span>Max Price</span>
              <span className="tabular-nums">KES {maxPrice.toLocaleString()}</span>
            </div>
            <input
              type="range"
              min={1000}
              max={200000}
              step={500}
              value={maxPrice}
              onChange={(e) => setMaxPrice(Number(e.target.value))}
              className="w-full accent-[#16A629]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Minimum Rating</label>
            <select
              value={minRating}
              onChange={(e) => setMinRating(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value={0}>Any Rating</option>
              <option value={4}>4.0+ Stars</option>
              <option value={4.5}>4.5+ Stars</option>
            </select>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={inStockOnly}
              onChange={(e) => setInStockOnly(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>In Stock Only</span>
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={discountsOnly}
              onChange={(e) => setDiscountsOnly(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Discounted Items Only</span>
          </label>
        </aside>

        <div className="lg:col-span-9">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <p className="text-sm text-slate-600 tabular-nums">
              Showing <span className="font-semibold text-slate-900">{filtered.length}</span> products
            </p>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">Sort by:</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-white"
              >
                <option value="popular">Most Popular</option>
                <option value="newest">Newest</option>
                <option value="best_selling">Best Selling</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
              </select>
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
              <p className="text-base font-semibold text-slate-900 mb-1">
                {mode === 'daily-deals'
                  ? 'No active Daily Deals right now'
                  : mode === 'flash-sales'
                    ? 'No active Flash Sales right now'
                    : 'No matching products found'}
              </p>
              <p className="text-sm text-slate-500 mb-5">
                {mode === 'daily-deals' || mode === 'flash-sales'
                  ? 'Check back shortly for the next scheduled campaign drop or browse the full gadget catalogue.'
                  : 'Adjust your price range, brand, or category filters to explore other gadgets.'}
              </p>
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className="px-5 py-2.5 text-xs font-semibold green-cta rounded-lg"
              >
                View All Gadgets
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6">
              {filtered.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  variant={cardVariant}
                  overrideRemainingQty={
                    mode === 'flash-sales' ? flashRemainingMap.get(product.id) : undefined
                  }
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
