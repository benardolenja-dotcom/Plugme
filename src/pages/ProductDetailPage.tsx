import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  GitCompare,
  Heart,
  MessageCircle,
  ShieldCheck,
  ShoppingBag,
  Star,
  Zap,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { buildWhatsAppOrderUrl, formatKES, trackStoreEvent } from '../lib/formatters';
import { formatCountdownSegments, resolveProductPricing } from '../lib/promotionalPricing';
import { ProductCard } from '../components/ProductCard';
import { ResilientImage } from '../components/ResilientImage';

export const ProductDetailPage: React.FC<{ slug: string }> = ({ slug }) => {
  const {
    products,
    reviews,
    websiteSettings,
    dailyDeals,
    flashSales,
    getServerNowMs,
    addToCart,
    navigate,
    wishlist,
    toggleWishlist,
    compareIds,
    toggleCompare,
    refreshStore,
    showToast,
  } = useStore();

  const product = useMemo(
    () => products.find((p) => p.slug === slug || p.id === slug),
    [products, slug],
  );

  const [selectedImage, setSelectedImage] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [selectedVariations, setSelectedVariations] = useState<Record<string, string>>({});
  const [customerName, setCustomerName] = useState('');
  const [deliveryPref, setDeliveryPref] = useState('Nairobi Express Delivery');
  const [reviewAuthor, setReviewAuthor] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  useEffect(() => {
    if (!product) return;
    const defaults: Record<string, string> = {};
    for (const v of product.variations) {
      if (v.options.length > 0) defaults[v.name] = v.options[0];
    }
    setSelectedVariations(defaults);
    setSelectedImage(0);
    setQuantity(1);
    trackStoreEvent({
      eventName: 'view_item',
      path: `/product/${product.slug}`,
      productId: product.id,
      productName: product.name,
      value: product.sellingPrice,
    });
  }, [product]);

  if (!product) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <h1 className="text-2xl font-bold text-slate-900 mb-2">Product Not Found</h1>
        <p className="text-sm text-slate-600 mb-6">
          This gadget may have been moved or is no longer listed.
        </p>
        <button
          type="button"
          onClick={() => navigate('/shop')}
          className="px-5 py-2.5 text-sm font-semibold green-cta rounded-lg"
        >
          Return to Shop
        </button>
      </div>
    );
  }

  const [nowTick, setNowTick] = useState(() => getServerNowMs());
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(getServerNowMs()), 1000);
    return () => window.clearInterval(id);
  }, [getServerNowMs]);

  const gallery = product.images.length > 0 ? product.images : [product.primaryImage];
  const productReviews = reviews.filter((r) => r.productId === product.id);
  const pricing = resolveProductPricing(product, dailyDeals, flashSales, nowTick);
  const effectiveStock =
    pricing.promoSource === 'flash_sale' && pricing.promoStockRemaining !== null
      ? Math.min(product.stockQuantity, pricing.promoStockRemaining)
      : product.stockQuantity;
  const inStock = effectiveStock > 0;
  const promoCountdown = pricing.promoEndDate ? formatCountdownSegments(pricing.promoEndDate, nowTick) : null;
  const isWishlisted = wishlist.includes(product.id);
  const isCompared = compareIds.includes(product.id);

  // Strictly compatible related accessories (never recommend incompatible items)
  const relatedProducts = products
    .filter(
      (p) =>
        p.id !== product.id &&
        (product.compatibleCategories.includes(p.categorySlug) ||
          p.categorySlug === product.categorySlug),
    )
    .slice(0, 4);

  const handleWhatsAppOrder = () => {
    const url = buildWhatsAppOrderUrl(websiteSettings.whatsappNumber, {
      productName: product.name,
      sku: product.sku,
      quantity,
      sellingPrice: pricing.effectivePrice,
      variations: selectedVariations,
      totalAmount: pricing.effectivePrice * quantity,
      customerName: customerName.trim() || undefined,
      deliveryPreference: deliveryPref,
    });
    if (!url) {
      showToast('WhatsApp number is not configured yet in store settings.');
      navigate('/contact');
      return;
    }
    trackStoreEvent({
      eventName: 'whatsapp_click',
      path: `/product/${product.slug}`,
      productId: product.id,
      productName: product.name,
      value: pricing.effectivePrice * quantity,
    });
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const submitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewAuthor.trim() || !reviewComment.trim()) return;
    setSubmittingReview(true);
    try {
      const res = await fetch('/api/orders/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: product.id,
          authorName: reviewAuthor.trim(),
          rating: reviewRating,
          comment: reviewComment.trim(),
        }),
      });
      if (res.ok) {
        setReviewAuthor('');
        setReviewComment('');
        showToast('Thank you! Your review has been published.');
        await refreshStore();
      } else {
        const err = await res.json();
        showToast(err.error || 'Could not submit review');
      }
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <div className="max-w-[1320px] mx-auto px-4 md:px-6 py-8 md:py-12 space-y-14">
      {/* Main Contiguous Purchase Module */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Gallery */}
        <div className="lg:col-span-6 space-y-4">
          <div className="aspect-[4/3] rounded-2xl overflow-hidden bg-slate-100 border border-slate-200">
            <ResilientImage
              src={gallery[selectedImage] || product.primaryImage}
              alt={product.name}
              className="w-full h-full object-cover"
              fallback={
                <div className="w-full h-full flex flex-col items-center justify-center bg-[#F5F7F5] text-[#075C2A] p-6 text-center">
                  <span className="text-sm font-semibold">{product.name}</span>
                  <span className="text-xs text-slate-500 mt-1">{product.brand}</span>
                </div>
              }
            />
          </div>
          {gallery.length > 1 && (
            <div className="flex gap-3 overflow-x-auto pb-1">
              {gallery.map((img, i) => (
                <button
                  key={`${img}-${i}`}
                  type="button"
                  onClick={() => setSelectedImage(i)}
                  className={`w-20 h-16 rounded-lg overflow-hidden border-2 shrink-0 bg-slate-100 ${
                    selectedImage === i ? 'border-[#d4af37]' : 'border-slate-200'
                  }`}
                >
                  <ResilientImage
                    src={img}
                    alt={`${product.name} view ${i + 1}`}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Purchase Details */}
        <div className="lg:col-span-6 flex flex-col">
          <p className="text-xs font-semibold text-slate-500 mb-2">
            {product.brand} · SKU {product.sku} · Model {product.modelNumber || 'Standard'}
          </p>
          <h1 className="text-2xl md:text-3xl font-bold text-slate-900 leading-tight mb-3">
            {product.name}
          </h1>

          <div className="flex items-center gap-3 mb-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
              <Star className="w-4 h-4 text-[#d4af37] fill-current" />
              {product.rating.toFixed(1)}
            </span>
            <span>·</span>
            <span>{productReviews.length} Customer Reviews</span>
            <span>·</span>
            <span className={inStock ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}>
              {inStock
                ? pricing.promoSource === 'flash_sale'
                  ? `Flash Sale Stock: ${effectiveStock} unit${effectiveStock === 1 ? '' : 's'} left`
                  : `In Stock (${effectiveStock} units)`
                : 'Out of Stock'}
            </span>
          </div>

          {pricing.promoLabel && (pricing.promoSource === 'flash_sale' || pricing.promoSource === 'daily_deal') && (
            <div className="mb-3 p-3 rounded-xl bg-[#075C2A] text-white border border-[#D4AF37]/70 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[#E8D5A3]">{pricing.promoLabel}</span>
              {promoCountdown && (
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[#E8D5A3]">
                  <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
                  Ends in {promoCountdown.days > 0 ? `${promoCountdown.days}d ` : ''}
                  {promoCountdown.hours}:{promoCountdown.mins}:{promoCountdown.secs}
                </span>
              )}
            </div>
          )}

          <div className="flex items-baseline gap-3 mb-4">
            <span className="text-3xl font-bold text-[#075C2A] tabular-nums">
              {formatKES(pricing.effectivePrice)}
            </span>
            {pricing.compareAtPrice && pricing.compareAtPrice > pricing.effectivePrice && (
              <span className="text-base text-slate-400 line-through tabular-nums">
                {formatKES(pricing.compareAtPrice)}
              </span>
            )}
          </div>

          <p className="text-sm text-slate-600 leading-relaxed mb-6">{product.shortDescription}</p>

          {/* Variations */}
          {product.variations.length > 0 && (
            <div className="space-y-4 mb-6">
              {product.variations.map((v) => (
                <div key={v.name}>
                  <label className="block text-xs font-semibold text-slate-700 mb-2">
                    {v.name}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {v.options.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() =>
                          setSelectedVariations((prev) => ({ ...prev, [v.name]: opt }))
                        }
                        className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors ${
                          selectedVariations[v.name] === opt
                            ? 'bg-[#075C2A] text-[#E8D5A3] border-[#D4AF37]'
                            : 'bg-white text-[#1F2923] border-slate-200 hover:border-[#16A629]'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Quantity & Actions */}
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <div className="inline-flex items-center border border-slate-300 rounded-lg bg-white">
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                -
              </button>
              <span className="px-4 text-sm font-semibold tabular-nums">{quantity}</span>
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.min(Math.max(1, effectiveStock), q + 1))}
                className="px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                +
              </button>
            </div>

            <button
              type="button"
              disabled={!inStock}
              onClick={() => addToCart(product, quantity, selectedVariations)}
              className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold border border-[#075C2A]/30 bg-white text-[#075C2A] rounded-lg hover:bg-[#F5F7F5] hover:border-[#16A629] disabled:opacity-45"
            >
              <ShoppingBag className="w-4 h-4 text-[#16A629]" />
              <span>Add to Cart</span>
            </button>

            <button
              type="button"
              disabled={!inStock}
              onClick={() => {
                addToCart(product, quantity, selectedVariations);
                navigate('/checkout');
              }}
              className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold green-cta rounded-lg disabled:opacity-45"
            >
              <Zap className="w-4 h-4 text-[#E8D5A3]" />
              <span>Buy Now</span>
            </button>
          </div>

          {/* Order via WhatsApp with pre-filled details */}
          <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-3 mb-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Your name (optional for WhatsApp)"
                className="px-3 py-2 text-xs bg-white border border-emerald-200 rounded-lg"
              />
              <select
                value={deliveryPref}
                onChange={(e) => setDeliveryPref(e.target.value)}
                className="px-3 py-2 text-xs bg-white border border-emerald-200 rounded-lg"
              >
                <option>Nairobi Express Delivery</option>
                <option>Nairobi CBD Pick-Up</option>
                <option>Upcountry Courier Dispatch</option>
              </select>
            </div>
            <button
              type="button"
              onClick={handleWhatsAppOrder}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Order via WhatsApp ({formatKES(pricing.effectivePrice * quantity)})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 text-xs text-slate-600">
            <div className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#d4af37]" />
              <span>{product.warranty}</span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => toggleWishlist(product.id)}
                className={`inline-flex items-center gap-1 font-medium ${
                  isWishlisted ? 'text-red-600' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-current' : ''}`} />
                <span>{isWishlisted ? 'Saved' : 'Wishlist'}</span>
              </button>
              <button
                type="button"
                onClick={() => toggleCompare(product.id)}
                className={`inline-flex items-center gap-1 font-medium ${
                  isCompared ? 'text-[#16A629]' : 'text-slate-600 hover:text-[#075C2A]'
                }`}
              >
                <GitCompare className="w-4 h-4" />
                <span>{isCompared ? 'Comparing' : 'Compare'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Specifications & Reviews */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6">
          <h2 className="text-lg font-bold text-slate-900 mb-4">Technical Specifications</h2>
          <dl className="divide-y divide-slate-100 text-sm">
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-slate-500">Brand</dt>
              <dd className="font-medium text-slate-900">{product.brand}</dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-slate-500">Model Number</dt>
              <dd className="font-mono text-slate-900">{product.modelNumber || product.sku}</dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-slate-500">Warranty</dt>
              <dd className="font-medium text-slate-900">{product.warranty}</dd>
            </div>
            {product.specs.map((spec) => (
              <div key={spec.label} className="py-3 flex justify-between gap-4">
                <dt className="text-slate-500">{spec.label}</dt>
                <dd className="font-medium text-slate-900 text-right">{spec.value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 space-y-6">
          <div>
            <h2 className="text-lg font-bold text-slate-900 mb-1">Customer Reviews</h2>
            <p className="text-xs text-slate-500">
              {productReviews.length === 0
                ? 'Be the first buyer to review this product.'
                : `Average rating ${product.rating.toFixed(1)} out of 5`}
            </p>
          </div>

          <form onSubmit={submitReview} className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={reviewAuthor}
                onChange={(e) => setReviewAuthor(e.target.value)}
                placeholder="Your name"
                className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
              />
              <select
                value={reviewRating}
                onChange={(e) => setReviewRating(Number(e.target.value))}
                className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
              >
                <option value={5}>5 Stars – Excellent</option>
                <option value={4}>4 Stars – Very Good</option>
                <option value={3}>3 Stars – Good</option>
                <option value={2}>2 Stars – Fair</option>
                <option value={1}>1 Star – Poor</option>
              </select>
            </div>
            <textarea
              required
              rows={2}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="Share your experience with build quality, charging speed, or audio clarity..."
              className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
            />
            <button
              type="submit"
              disabled={submittingReview}
              className="px-4 py-2 text-xs font-semibold green-cta rounded-lg"
            >
              {submittingReview ? 'Submitting...' : 'Submit Review'}
            </button>
          </form>

          {productReviews.length > 0 && (
            <div className="space-y-4">
              {productReviews.map((rev) => (
                <div key={rev.id} className="pb-3 border-b border-slate-100 last:border-0">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
                      {rev.authorName}
                      {rev.verifiedPurchase && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      )}
                    </span>
                    <span className="text-xs text-[#d4af37] font-semibold tabular-nums">
                      {rev.rating}/5 ★
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">{rev.comment}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Compatible Related Accessories */}
      {relatedProducts.length > 0 && (
        <section>
          <h2 className="text-xl font-bold text-slate-900 mb-5">Compatible Related Accessories</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {relatedProducts.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
