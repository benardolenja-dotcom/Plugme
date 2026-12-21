import { trackVisitorEvent } from './visitorAnalytics';
import type { AnalyticsEventName } from '../types';

export function formatKES(amount: number): string {
  return `KES ${Math.round(amount).toLocaleString('en-KE')}`;
}

export function buildWhatsAppOrderUrl(
  whatsappNumber: string,
  params: {
    productName: string;
    sku: string;
    quantity: number;
    sellingPrice: number;
    variations?: Record<string, string>;
    totalAmount: number;
    customerName?: string;
    deliveryPreference?: string;
  },
): string | null {
  const cleanDigits = whatsappNumber.replace(/\D/g, '');
  if (!cleanDigits) return null;
  const intl =
    cleanDigits.startsWith('0') && cleanDigits.length === 10
      ? `254${cleanDigits.slice(1)}`
      : cleanDigits;

  const variationText =
    params.variations && Object.keys(params.variations).length > 0
      ? Object.entries(params.variations)
          .map(([k, v]) => `${k}: ${v}`)
          .join(', ')
      : 'Standard';

  const lines = [
    'Hello Plug Me Accessories, I would like to place an order:',
    `Product: ${params.productName}`,
    `SKU: ${params.sku}`,
    `Variation: ${variationText}`,
    `Quantity: ${params.quantity}`,
    `Unit Price: ${formatKES(params.sellingPrice)}`,
    `Total Amount: ${formatKES(params.totalAmount)}`,
    params.customerName ? `Customer Name: ${params.customerName}` : '',
    params.deliveryPreference ? `Delivery Preference: ${params.deliveryPreference}` : '',
  ].filter(Boolean);

  return `https://wa.me/${intl}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function getDeviceType(): 'mobile' | 'tablet' | 'desktop' {
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth;
  if (w < 640) return 'mobile';
  if (w < 1024) return 'tablet';
  return 'desktop';
}

export function trackStoreEvent(payload: {
  eventName: AnalyticsEventName;
  path: string;
  productId?: string;
  productName?: string;
  value?: number;
  county?: string;
  pageTitle?: string;
}) {
  trackVisitorEvent(payload);
}
