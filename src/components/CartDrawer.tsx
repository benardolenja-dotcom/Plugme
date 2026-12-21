import React from 'react';
import { Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { serializeVariations, useStore } from '../context/StoreContext';
import { formatKES } from '../lib/formatters';
import { DeliveryStatusBanner } from './DeliveryStatusBanner';
import { ResilientImage } from './ResilientImage';

export const CartDrawer: React.FC = () => {
  const {
    cart,
    cartOpen,
    setCartOpen,
    cartSubtotal,
    updateCartQuantity,
    removeFromCart,
    deliveryZones,
    navigate,
  } = useStore();

  if (!cartOpen) return null;

  const defaultFee =
    deliveryZones[0] && cartSubtotal >= deliveryZones[0].freeThreshold
      ? 0
      : deliveryZones[0]?.fee ?? 150;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs">
      <div className="bg-white w-full max-w-md h-full flex flex-col shadow-2xl border-l border-[#D4AF37]/40">
        <div className="px-5 py-4 border-b border-[#D4AF37]/40 flex items-center justify-between bg-[#075C2A] text-white">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-[#D4AF37]" />
            <h2 className="text-base font-semibold">Shopping Cart</h2>
          </div>
          <button
            type="button"
            onClick={() => setCartOpen(false)}
            aria-label="Close cart"
            className="p-1.5 rounded-lg hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {cart.length === 0 ? (
            <div className="text-center py-16">
              <ShoppingBag className="w-10 h-10 text-[#16A629]/35 mx-auto mb-3" />
              <p className="text-sm font-medium text-[#1F2923] mb-1">Your cart is empty</p>
              <p className="text-xs text-slate-500 mb-6">
                Explore smartphones, earbuds, power banks, and desk gear.
              </p>
              <button
                type="button"
                onClick={() => {
                  setCartOpen(false);
                  navigate('/shop');
                }}
                className="px-4 py-2 text-xs font-semibold green-cta rounded-lg"
              >
                Browse Products
              </button>
            </div>
          ) : (
            cart.map((item) => {
              const varKey = serializeVariations(item.selectedVariations);
              return (
                <div
                  key={`${item.sku}-${varKey}`}
                  className="flex gap-3 pb-4 border-b border-slate-100"
                >
                  <ResilientImage
                    src={item.image}
                    alt={item.name}
                    className="w-16 h-16 rounded-lg object-cover bg-[#F5F7F5] shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-[#1F2923] line-clamp-1">{item.name}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {Object.values(item.selectedVariations).join(' · ') || item.sku}
                    </p>
                    <div className="flex items-center justify-between mt-2">
                      <div className="inline-flex items-center border border-slate-200 rounded-lg">
                        <button
                          type="button"
                          onClick={() => updateCartQuantity(item.sku, varKey, -1)}
                          className="p-1.5 text-slate-600 hover:bg-[#F5F7F5]"
                          aria-label="Decrease quantity"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="px-2.5 text-xs font-medium tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateCartQuantity(item.sku, varKey, 1)}
                          className="p-1.5 text-slate-600 hover:bg-[#F5F7F5]"
                          aria-label="Increase quantity"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <span className="text-sm font-bold text-[#075C2A] tabular-nums">
                        {formatKES(item.price * item.quantity)}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFromCart(item.sku, varKey)}
                    aria-label="Remove item"
                    className="p-1 text-slate-400 hover:text-red-600 self-start"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {cart.length > 0 && (
          <div className="p-5 border-t border-slate-200 bg-[#F5F7F5] space-y-3">
            <DeliveryStatusBanner variant="compact" />
            <div className="flex justify-between text-sm text-slate-600">
              <span>Subtotal</span>
              <span className="font-semibold text-[#1F2923] tabular-nums">
                {formatKES(cartSubtotal)}
              </span>
            </div>
            <div className="flex justify-between text-xs text-slate-500">
              <span>Nairobi CBD Delivery (Est.)</span>
              <span className="tabular-nums">
                {defaultFee === 0 ? 'Free' : formatKES(defaultFee)}
              </span>
            </div>
            <div className="flex justify-between text-base font-bold text-[#075C2A] pt-2 border-t border-slate-200">
              <span>Total</span>
              <span className="tabular-nums">{formatKES(cartSubtotal + defaultFee)}</span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setCartOpen(false);
                  navigate('/cart');
                }}
                className="px-4 py-2.5 text-xs font-semibold border border-[#075C2A]/30 bg-white text-[#075C2A] rounded-lg hover:bg-emerald-50"
              >
                View Full Cart
              </button>
              <button
                type="button"
                onClick={() => {
                  setCartOpen(false);
                  navigate('/checkout');
                }}
                className="px-4 py-2.5 text-xs font-semibold green-cta rounded-lg"
              >
                Checkout
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
