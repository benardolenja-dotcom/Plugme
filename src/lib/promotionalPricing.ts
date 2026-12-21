import type {
  DailyDealItem,
  FlashSaleCampaign,
  FlashSaleProductEntry,
  Product,
} from '../types';

export interface ResolvedProductPricing {
  effectivePrice: number;
  compareAtPrice: number | null;
  discountPercent: number;
  promoSource: 'flash_sale' | 'daily_deal' | 'catalog' | 'none';
  promoLabel: string | null;
  promoEndDate: string | null;
  promoStockRemaining: number | null;
  promoSoldOut: boolean;
  flashSaleCampaignId?: string;
  dailyDealId?: string;
}

export function isWindowLive(startDate: string | undefined, endDate: string | undefined, nowMs: number): boolean {
  if (startDate) {
    const startMs = new Date(startDate).getTime();
    if (!Number.isNaN(startMs) && nowMs < startMs) return false;
  }
  if (endDate) {
    const endMs = new Date(endDate).getTime();
    if (!Number.isNaN(endMs) && nowMs >= endMs) return false;
  }
  return true;
}

export function getActiveDailyDeals(deals: DailyDealItem[], nowMs: number): DailyDealItem[] {
  return [...deals]
    .filter((d) => d.active && isWindowLive(d.startDate, d.endDate, nowMs))
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export function getActiveFlashSales(campaigns: FlashSaleCampaign[], nowMs: number): FlashSaleCampaign[] {
  return campaigns.filter((c) => c.active && isWindowLive(c.startDate, c.endDate, nowMs));
}

export function getScheduledFlashSales(campaigns: FlashSaleCampaign[], nowMs: number): FlashSaleCampaign[] {
  return campaigns
    .filter((c) => {
      if (!c.active) return false;
      const startMs = new Date(c.startDate).getTime();
      return !Number.isNaN(startMs) && nowMs < startMs;
    })
    .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());
}

export function getFlashEntryRemainingStock(
  entry: FlashSaleProductEntry,
  product: Pick<Product, 'stockQuantity'>,
): number {
  if (product.stockQuantity <= 0) return 0;
  if (entry.allocatedQty > 0) {
    return Math.max(0, Math.min(product.stockQuantity, entry.allocatedQty - (entry.soldQty || 0)));
  }
  return product.stockQuantity;
}

export function resolveProductPricing(
  product: Pick<Product, 'id' | 'sellingPrice' | 'originalPrice' | 'stockQuantity' | 'isSpecialOffer'>,
  dailyDeals: DailyDealItem[],
  flashSales: FlashSaleCampaign[],
  nowMs: number = Date.now(),
): ResolvedProductPricing {
  const baseSelling = product.sellingPrice;
  const baseCompare =
    product.originalPrice && product.originalPrice > baseSelling ? product.originalPrice : null;

  // 1. Check active Flash Sale campaigns first
  const activeFlash = getActiveFlashSales(flashSales, nowMs);
  for (const camp of activeFlash) {
    const entry = camp.items.find((i) => i.productId === product.id);
    if (entry && entry.flashPrice > 0) {
      const remaining = getFlashEntryRemainingStock(entry, product);
      const promoSoldOut = remaining <= 0;
      const compareRef = Math.max(baseCompare || 0, baseSelling);
      if (!promoSoldOut && entry.flashPrice < compareRef) {
        const discountPct = Math.round(((compareRef - entry.flashPrice) / compareRef) * 100);
        return {
          effectivePrice: entry.flashPrice,
          compareAtPrice: compareRef,
          discountPercent: discountPct,
          promoSource: 'flash_sale',
          promoLabel: `FLASH SALE · -${discountPct}%`,
          promoEndDate: camp.endDate,
          promoStockRemaining: remaining,
          promoSoldOut: false,
          flashSaleCampaignId: camp.id,
        };
      }
      if (promoSoldOut) {
        // Promotional allocation exhausted: fall through to normal catalog pricing (or daily deal)
        continue;
      }
    }
  }

  // 2. Check active Daily Deals
  const activeDaily = getActiveDailyDeals(dailyDeals, nowMs);
  const dailyMatch = activeDaily.find((d) => d.productId === product.id);
  if (dailyMatch && dailyMatch.dailyPrice > 0) {
    const compareRef = Math.max(baseCompare || 0, baseSelling);
    if (dailyMatch.dailyPrice < compareRef) {
      const discountPct = Math.round(((compareRef - dailyMatch.dailyPrice) / compareRef) * 100);
      return {
        effectivePrice: dailyMatch.dailyPrice,
        compareAtPrice: compareRef,
        discountPercent: discountPct,
        promoSource: 'daily_deal',
        promoLabel: `DAILY DEAL · -${discountPct}%`,
        promoEndDate: dailyMatch.endDate,
        promoStockRemaining: product.stockQuantity,
        promoSoldOut: product.stockQuantity <= 0,
        dailyDealId: dailyMatch.id,
      };
    }
  }

  // 3. Normal catalogue pricing
  if (baseCompare) {
    const discountPct = Math.round(((baseCompare - baseSelling) / baseCompare) * 100);
    return {
      effectivePrice: baseSelling,
      compareAtPrice: baseCompare,
      discountPercent: discountPct,
      promoSource: 'catalog',
      promoLabel: `SAVE ${discountPct}%`,
      promoEndDate: null,
      promoStockRemaining: product.stockQuantity,
      promoSoldOut: product.stockQuantity <= 0,
    };
  }

  return {
    effectivePrice: baseSelling,
    compareAtPrice: null,
    discountPercent: 0,
    promoSource: 'none',
    promoLabel: product.isSpecialOffer ? 'LIMITED OFFER' : null,
    promoEndDate: null,
    promoStockRemaining: product.stockQuantity,
    promoSoldOut: product.stockQuantity <= 0,
  };
}

export function formatCountdownSegments(endDateIso: string, nowMs: number) {
  const endMs = new Date(endDateIso).getTime();
  if (!Number.isFinite(endMs) || endMs <= nowMs) return null;
  const totalSec = Math.floor((endMs - nowMs) / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return {
    days,
    hours: String(hours).padStart(2, '0'),
    mins: String(mins).padStart(2, '0'),
    secs: String(secs).padStart(2, '0'),
    totalSec,
  };
}
