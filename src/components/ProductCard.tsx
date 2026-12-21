import React from 'react';
import { ShoppingBag, Zap, Cpu } from 'lucide-react';
import type { Product } from '../types';
import { formatKES } from '../lib/formatters';
import { useStore } from '../context/StoreContext';
import { resolveProductPricing } from '../lib/promotionalPricing';
import { ResilientImage } from './ResilientImage';

export const ProductCard: React.FC<{
  product: Product;
  variant?: 'default' | 'daily-deal' | 'flash-sale';
  overrideRemainingQty?: number;
}> = ({ product, variant = 'default', overrideRemainingQty }) => {
  const { addToCart, navigate, websiteSettings, dailyDeals, flashSales, getServerNowMs } = useStore();

  const pricing = resolveProductPricing(product, dailyDeals, flashSales, getServerNowMs());
  const effectiveStock =
    overrideRemainingQty !== undefined
      ? Math.max(0, Math.min(product.stockQuantity, overrideRemainingQty))
      : pricing.promoSource === 'flash_sale' && pricing.promoStockRemaining !== null
        ? Math.min(product.stockQuantity, pricing.promoStockRemaining)
        : product.stockQuantity;
  const inStock = effectiveStock > 0;

  const hasDiscount = Boolean(
    pricing.compareAtPrice && pricing.compareAtPrice > pricing.effectivePrice,
  );
  const offerLabel = pricing.promoLabel;

  const handleBuyNow = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!inStock) return;
    addToCart(product, 1);
    navigate('/checkout');
  };

  return (
    <article
      onClick={() => navigate(`/product/${product.slug}`)}
      className={`group bg-white rounded-xl overflow-hidden flex flex-col cursor-pointer transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md border ${
        variant === 'flash-sale'
          ? 'border-[#16A629]/60 hover:border-[#D4AF37]'
          : variant === 'daily-deal' || offerLabel
            ? 'border-[#D4AF37]/65 hover:border-[#D4AF37]'
            : 'border-slate-200 hover:border-[#16A629]/60'
      }`}
    >
      {/* Product Image */}
      <div className="relative aspect-[4/3] bg-[#F5F7F5] overflow-hidden">
        <ResilientImage
          src={product.primaryImage}
          alt={product.name}
          loading="lazy"
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          fallback={
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#F5F7F5] to-[#E5ECE5] text-[#075C2A] p-4 text-center">
              <Cpu className="w-8 h-8 mb-2 text-[#16A629]" />
              <span className="text-xs font-medium text-[#1F2923] line-clamp-2">{product.name}</span>
            </div>
          }
        />
        {offerLabel && (
          <span
            className={`absolute top-2.5 left-2.5 px-2.5 py-1 text-[10px] font-bold tracking-wider rounded-md shadow-xs tabular-nums ${
              pricing.promoSource === 'flash_sale' || variant === 'flash-sale'
                ? 'bg-[#16A629] text-white border border-[#D4AF37]'
                : 'bg-[#075C2A]/95 text-[#E8D5A3] border border-[#D4AF37]'
            }`}
          >
            {offerLabel}
          </span>
        )}
        {!inStock && (
          <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
            <span className="px-3 py-1 bg-slate-900/90 text-white text-xs font-bold rounded-md border border-white/25">
              SOLD OUT
            </span>
          </div>
        )}
      </div>

      <div className="p-4 flex flex-col flex-1">
        {/* Product Name */}
        <h3 className="text-sm md:text-[15px] font-semibold text-[#1F2923] group-hover:text-[#075C2A] leading-snug line-clamp-2 mb-2 min-h-[2.5rem] transition-colors">
          {product.name}
        </h3>

        {/* Effective Price & Original Price */}
        <div className="flex items-baseline gap-2 mb-2">
          <span
            className={`text-base font-bold tabular-nums ${
              variant === 'daily-deal' || pricing.promoSource === 'daily_deal'
                ? 'text-[#A67C00]'
                : 'text-[#075C2A]'
            }`}
          >
            {formatKES(pricing.effectivePrice)}
          </span>
          {hasDiscount && (
            <span className="text-xs text-slate-400 line-through tabular-nums">
              {formatKES(pricing.compareAtPrice!)}
            </span>
          )}
        </div>

        {/* Genuine Remaining Stock Availability */}
        <p
          className={`text-xs font-medium mb-4 tabular-nums ${
            !inStock
              ? 'text-red-600'
              : effectiveStock <= 5
                ? 'text-amber-700'
                : 'text-[#16A629]'
          }`}
        >
          {!inStock
            ? 'Out of Stock'
            : pricing.promoSource === 'flash_sale' || variant === 'flash-sale'
              ? `Flash Stock: ${effectiveStock} unit${effectiveStock === 1 ? '' : 's'} left`
              : `In Stock (${effectiveStock} available)`}
        </p>

        {/* Add to Cart & Buy Now */}
        <div className="mt-auto grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!inStock}
            onClick={(e) => {
              e.stopPropagation();
              addToCart(product, 1);
            }}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold border border-[#075C2A]/25 text-[#075C2A] bg-white hover:bg-[#F5F7F5] hover:border-[#16A629] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap ${websiteSettings.theme.buttonRadius}`}
          >
            <ShoppingBag className="w-3.5 h-3.5 text-[#16A629]" />
            <span>Add to Cart</span>
          </button>
          <button
            type="button"
            disabled={!inStock}
            onClick={handleBuyNow}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold green-cta disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap ${websiteSettings.theme.buttonRadius}`}
          >
            <Zap className="w-3.5 h-3.5 text-[#E8D5A3]" />
            <span>Buy Now</span>
          </button>
        </div>
      </div>
    </article>
  );
};
