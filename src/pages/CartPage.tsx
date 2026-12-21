import React, { useState } from 'react';
import { Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { serializeVariations, useStore } from '../context/StoreContext';
import { formatKES } from '../lib/formatters';
import { DeliveryStatusBanner } from '../components/DeliveryStatusBanner';
import { ResilientImage } from '../components/ResilientImage';

export const CartPage: React.FC = () => {
  const {
    cart,
    cartSubtotal,
    updateCartQuantity,
    removeFromCart,
    deliveryZones,
    navigate,
    showToast,
  } = useStore();

  const [selectedZoneId, setSelectedZoneId] = useState(deliveryZones[0]?.id || 'zone-nairobi-cbd');
  const [couponInput, setCouponInput] = useState('');
  const [discountAmount, setDiscountAmount] = useState(0);

  const selectedZone = deliveryZones.find((z) => z.id === selectedZoneId) || deliveryZones[0];
  const afterDiscount = Math.max(0, cartSubtotal - discountAmount);
  const deliveryFee =
    !selectedZone || cart.length === 0
      ? 0
      : afterDiscount >= selectedZone.freeThreshold
        ? 0
        : selectedZone.fee;
  const totalPayable = afterDiscount + deliveryFee;

  const applyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponInput.trim()) return;
    const res = await fetch('/api/store/validate-coupon', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: couponInput.trim(), subtotal: cartSubtotal }),
    });
    const data = await res.json();
    if (!res.ok) {
      setDiscountAmount(0);
      showToast(data.error || 'Invalid coupon code');
      return;
    }
    setDiscountAmount(data.discountAmount || 0);
    showToast(`Coupon ${data.code} applied (-${formatKES(data.discountAmount)})`);
  };

  return (
    <div className="max-w-[1200px] mx-auto px-4 md:px-6 py-10">
      <h1 className="text-2xl md:text-3xl font-bold text-slate-900 mb-2">Shopping Cart</h1>
      <p className="text-sm text-slate-600 mb-8">
        Review your selected gadgets, quantities, and Kenyan delivery estimate before checkout.
      </p>

      {cart.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center">
          <ShoppingBag className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h2 className="text-lg font-bold text-slate-900 mb-1">Your cart is empty</h2>
          <p className="text-sm text-slate-500 mb-6">
            Add smartphones, earbuds, power banks, or desk gear to continue.
          </p>
          <button
            type="button"
            onClick={() => navigate('/shop')}
            className="px-6 py-3 text-sm font-semibold green-cta rounded-lg"
          >
            Continue Shopping
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
            {cart.map((item) => {
              const varKey = serializeVariations(item.selectedVariations);
              return (
                <div key={`${item.sku}-${varKey}`} className="p-5 flex flex-col sm:flex-row gap-4 sm:items-center">
                  <ResilientImage
                    src={item.image}
                    alt={item.name}
                    className="w-24 h-20 rounded-xl object-cover bg-slate-100 shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-base font-semibold text-slate-900">{item.name}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      SKU: {item.sku}
                      {Object.keys(item.selectedVariations).length > 0 &&
                        ` · ${Object.values(item.selectedVariations).join(', ')}`}
                    </p>
                    <p className="text-sm font-bold text-[#075C2A] mt-1 tabular-nums">
                      {formatKES(item.price)}
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4">
                    <div className="inline-flex items-center border border-slate-200 rounded-lg">
                      <button
                        type="button"
                        onClick={() => updateCartQuantity(item.sku, varKey, -1)}
                        className="p-2 text-slate-600 hover:bg-slate-50"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-3 text-sm font-semibold tabular-nums">{item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => updateCartQuantity(item.sku, varKey, 1)}
                        className="p-2 text-slate-600 hover:bg-slate-50"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <span className="text-sm font-bold text-slate-900 w-24 text-right tabular-nums">
                      {formatKES(item.price * item.quantity)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeFromCart(item.sku, varKey)}
                      className="p-2 text-slate-400 hover:text-red-600"
                      aria-label="Remove item"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-6 h-fit space-y-4">
            <h2 className="text-lg font-bold text-slate-900">Order Summary</h2>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Delivery Zone Estimate
              </label>
              <select
                value={selectedZoneId}
                onChange={(e) => setSelectedZoneId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {deliveryZones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name} ({formatKES(z.fee)})
                  </option>
                ))}
              </select>
            </div>

            <DeliveryStatusBanner
              variant="card"
              zoneId={selectedZoneId}
              zoneName={selectedZone?.name}
            />

            <form onSubmit={applyCoupon} className="flex gap-2">
              <input
                type="text"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value)}
                placeholder="Coupon code (e.g. POWER10)"
                className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg uppercase"
              />
              <button
                type="submit"
                className="px-3.5 py-2 text-xs font-semibold bg-[#075C2A] text-white rounded-lg hover:bg-[#16A629] transition-colors"
              >
                Apply
              </button>
            </form>

            <div className="space-y-2 pt-3 border-t border-slate-100 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-semibold text-slate-900 tabular-nums">{formatKES(cartSubtotal)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Discount</span>
                  <span className="font-semibold tabular-nums">-{formatKES(discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>Delivery Charges</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {deliveryFee === 0 ? 'Free' : formatKES(deliveryFee)}
                </span>
              </div>
              <div className="flex justify-between text-base font-bold text-slate-900 pt-2 border-t border-slate-200">
                <span>Total Payable</span>
                <span className="tabular-nums">{formatKES(totalPayable)}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate('/checkout')}
              className="w-full py-3 text-sm font-semibold green-cta rounded-lg"
            >
              Proceed to Checkout
            </button>
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className="w-full py-2.5 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Continue Shopping
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
