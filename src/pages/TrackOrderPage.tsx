import React, { useEffect, useState } from 'react';
import { PackageCheck, Search } from 'lucide-react';
import { formatKES } from '../lib/formatters';
import type {
  DeliveryScheduleStatus,
  DeliverySpeedType,
  OrderStatus,
  OrderTrackingEvent,
  PaymentMethod,
  PaymentStatus,
} from '../types';

interface TrackedOrderResult {
  orderNumber: string;
  customerName: string;
  county: string;
  town: string;
  items: Array<{ sku: string; name: string; quantity: number; sellingPrice: number }>;
  subtotal: number;
  deliveryCost: number;
  discount: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  mpesaCode: string;
  orderStatus: OrderStatus;
  deliveryCompletionStatus: string;
  estimatedDelivery: string;
  deliverySpeed?: DeliverySpeedType;
  scheduledDeliveryDate?: string;
  scheduledDeliverySlot?: string;
  deliveryScheduleStatus?: DeliveryScheduleStatus;
  trackingHistory: OrderTrackingEvent[];
  createdAt: string;
}

export const TrackOrderPage: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const [orderNumber, setOrderNumber] = useState(params.get('order') || '');
  const [phone, setPhone] = useState(params.get('phone') || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<TrackedOrderResult | null>(null);

  const performLookup = async (ord: string, ph: string) => {
    if (!ord.trim() || !ph.trim()) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(
        `/api/orders/track?orderNumber=${encodeURIComponent(ord.trim())}&phone=${encodeURIComponent(ph.trim())}`,
      );
      const data = await res.json();
      if (!res.ok) {
        setResult(null);
        setError(data.error || 'No matching order found');
      } else {
        setResult(data);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (params.get('order') && params.get('phone')) {
      void performLookup(params.get('order')!, params.get('phone')!);
    }
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void performLookup(orderNumber, phone);
  };

  return (
    <div className="max-w-3xl mx-auto px-4 md:px-6 py-12 space-y-8">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-slate-900 mb-2">Track Your Order</h1>
        <p className="text-sm text-slate-600">
          Enter your Plug Me Accessories order number and phone number to check live payment and delivery progress.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-2xl p-6 grid grid-cols-1 sm:grid-cols-3 gap-4 items-end"
      >
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Order Number</label>
          <input
            type="text"
            required
            value={orderNumber}
            onChange={(e) => setOrderNumber(e.target.value)}
            placeholder="e.g. PM-20261215-1024"
            className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg font-mono uppercase"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Phone Number</label>
          <input
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="e.g. 0712345678"
            className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold green-cta rounded-lg"
        >
          <Search className="w-4 h-4 text-[#E8D5A3]" />
          <span>{loading ? 'Searching...' : 'Track Order'}</span>
        </button>
      </form>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 text-red-800 text-sm rounded-xl">
          {error}
        </div>
      )}

      {result && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <p className="text-xs text-slate-500 font-semibold">ORDER NUMBER</p>
              <h2 className="text-xl font-bold font-mono text-slate-900">{result.orderNumber}</h2>
              <p className="text-xs text-slate-600 mt-1">
                Destination: {result.town}, {result.county} · Est. {result.estimatedDelivery}
              </p>
            </div>
            <div className="text-right">
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#075C2A]">
                <PackageCheck className="w-4 h-4 text-[#16A629]" />
                {result.orderStatus}
              </span>
              <p className="text-xs text-slate-500 mt-1">
                Payment: {result.paymentStatus} {result.mpesaCode ? `(${result.mpesaCode})` : ''}
              </p>
              <p className="text-xs text-slate-500">
                Delivery: {result.deliveryCompletionStatus}
              </p>
            </div>
          </div>

          {result.scheduledDeliveryDate && result.scheduledDeliverySlot && (
            <div className="p-4 rounded-xl bg-[#F5F7F5] border border-[#D4AF37]/45 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase">Scheduled Date</p>
                <p className="font-bold text-[#075C2A] mt-0.5">{result.scheduledDeliveryDate}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase">Time Slot (EAT)</p>
                <p className="font-bold text-[#075C2A] font-mono mt-0.5">
                  {result.scheduledDeliverySlot}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase">Schedule Status</p>
                <p className="font-bold text-[#075C2A] mt-0.5">
                  {result.deliveryScheduleStatus || 'Scheduled'}
                  {result.deliverySpeed ? ` · ${result.deliverySpeed.toUpperCase()}` : ''}
                </p>
              </div>
            </div>
          )}

          <div>
            <h3 className="text-sm font-bold text-slate-900 mb-3">Purchased Items</h3>
            <div className="divide-y divide-slate-100 text-sm">
              {result.items.map((item) => (
                <div key={item.sku} className="py-2 flex justify-between">
                  <span className="text-slate-700">
                    {item.name} × {item.quantity}
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatKES(item.sellingPrice * item.quantity)}
                  </span>
                </div>
              ))}
              <div className="py-2 flex justify-between font-bold text-slate-900">
                <span>Total Payable</span>
                <span className="tabular-nums">{formatKES(result.totalAmount)}</span>
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold text-slate-900 mb-3">Tracking History</h3>
            <div className="space-y-3">
              {result.trackingHistory.map((ev, idx) => (
                <div key={idx} className="flex items-start gap-3 text-xs">
                  <span className="font-mono text-slate-400 shrink-0 w-36">
                    {new Date(ev.timestamp).toLocaleString()}
                  </span>
                  <div>
                    <p className="font-semibold text-slate-900">{ev.status}</p>
                    <p className="text-slate-600">{ev.note}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
