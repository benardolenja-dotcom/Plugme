import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Lock,
  Smartphone,
  Truck,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatKES, trackStoreEvent } from '../lib/formatters';
import { syncOrderToFirestore } from '../lib/firebase';
import {
  formatTimeDisplay,
  formatYmdNice,
  getBookableDatesSummary,
  getNairobiNow,
  type DaySlotsResult,
} from '../lib/deliverySchedule';
import { DeliveryStatusBanner } from '../components/DeliveryStatusBanner';
import type {
  DeliveryHoursConfig,
  DeliverySpeedType,
  Order,
  PaymentMethod,
} from '../types';

const KENYA_COUNTIES = [
  'Nairobi',
  'Kiambu',
  'Machakos',
  'Kajiado',
  'Mombasa',
  'Kisumu',
  'Nakuru',
  'Uasin Gishu',
  'Nyeri',
  'Meru',
  'Kilifi',
  'Other',
];

export const CheckoutPage: React.FC = () => {
  const {
    cart,
    cartSubtotal,
    deliveryZones,
    deliveryHours: storeDeliveryHours,
    slotOccupancy: storeSlotOccupancy,
    websiteSettings,
    mpesaConfigured,
    customerUser,
    clearCart,
    navigate,
    showToast,
    refreshStore,
  } = useStore();

  const [fullName, setFullName] = useState(customerUser?.displayName || '');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState(customerUser?.email || '');
  const [county, setCounty] = useState('Nairobi');
  const [town, setTown] = useState('');
  const [address, setAddress] = useState('');
  const [instructions, setInstructions] = useState('');
  const [zoneId, setZoneId] = useState(deliveryZones[0]?.id || 'zone-nairobi-cbd');
  const [deliverySpeed, setDeliverySpeed] = useState<DeliverySpeedType>('standard');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedSlot, setSelectedSlot] = useState<string>('');
  const [liveConfig, setLiveConfig] = useState<DeliveryHoursConfig>(storeDeliveryHours);
  const [liveOccupancy, setLiveOccupancy] = useState<Record<string, number>>(storeSlotOccupancy);
  const [loadingAvailability, setLoadingAvailability] = useState(false);

  const [couponCode, setCouponCode] = useState('');
  const [discountAmount, setDiscountAmount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('M-Pesa STK Push');

  const [submitting, setSubmitting] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [mpesaStatusNote, setMpesaStatusNote] = useState<string>('');
  const [stkCheckoutId, setStkCheckoutId] = useState<string>('');
  const [checkingStk, setCheckingStk] = useState(false);

  // Sync store defaults if store refreshes
  useEffect(() => {
    setLiveConfig(storeDeliveryHours);
    setLiveOccupancy(storeSlotOccupancy);
  }, [storeDeliveryHours, storeSlotOccupancy]);

  // Fetch live slot occupancy & availability from server whenever zone or speed changes
  useEffect(() => {
    let active = true;
    setLoadingAvailability(true);
    fetch(
      `/api/store/delivery-availability?zoneId=${encodeURIComponent(zoneId)}&speed=${encodeURIComponent(deliverySpeed)}`,
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (data.deliveryHours) setLiveConfig(data.deliveryHours);
        if (data.slotOccupancy) setLiveOccupancy(data.slotOccupancy);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingAvailability(false);
      });
    return () => {
      active = false;
    };
  }, [zoneId, deliverySpeed]);

  // Ensure selected deliverySpeed is enabled
  const enabledSpeeds = useMemo(() => {
    const opts: Array<{ key: DeliverySpeedType; config: DeliveryHoursConfig['serviceOptions']['standard'] }> = [
      { key: 'standard', config: liveConfig.serviceOptions.standard },
      { key: 'express', config: liveConfig.serviceOptions.express },
      { key: 'scheduled', config: liveConfig.serviceOptions.scheduled },
    ];
    return opts.filter((o) => o.config?.enabled);
  }, [liveConfig]);

  useEffect(() => {
    if (enabledSpeeds.length > 0 && !enabledSpeeds.some((s) => s.key === deliverySpeed)) {
      setDeliverySpeed(enabledSpeeds[0].key);
    }
  }, [enabledSpeeds, deliverySpeed]);

  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, []);

  const datesSummary: DaySlotsResult[] = useMemo(
    () =>
      getBookableDatesSummary(liveConfig, {
        zoneId,
        speed: deliverySpeed,
        occupancyMap: liveOccupancy,
        nowMs: nowTick,
      }),
    [liveConfig, zoneId, deliverySpeed, liveOccupancy, nowTick],
  );

  const bookableDates = useMemo(
    () => datesSummary.filter((d) => d.dayBookable),
    [datesSummary],
  );

  useEffect(() => {
    if (bookableDates.length === 0) {
      setSelectedDate('');
      setSelectedSlot('');
      return;
    }
    const currentDay = bookableDates.find((d) => d.dateYmd === selectedDate) || bookableDates[0];
    if (currentDay.dateYmd !== selectedDate) {
      setSelectedDate(currentDay.dateYmd);
    }
    const openSlots = currentDay.slots.filter((s) => s.available);
    if (openSlots.length === 0) {
      setSelectedSlot('');
    } else if (!openSlots.some((s) => s.label === selectedSlot)) {
      setSelectedSlot(openSlots[0].label);
    }
  }, [bookableDates, selectedDate, selectedSlot]);

  const activeDaySummary = bookableDates.find((d) => d.dateYmd === selectedDate) || null;
  const availableSlots = activeDaySummary
    ? activeDaySummary.slots.filter((s) => s.available)
    : [];
  const selectedSpeedConfig = liveConfig.serviceOptions[deliverySpeed] || liveConfig.serviceOptions.standard;
  const speedExtraFee = selectedSpeedConfig?.enabled ? Math.max(0, selectedSpeedConfig.extraFee || 0) : 0;

  const selectedZone = deliveryZones.find((z) => z.id === zoneId) || deliveryZones[0];
  const afterDiscount = Math.max(0, cartSubtotal - discountAmount);
  const baseDeliveryCost =
    !selectedZone || cart.length === 0
      ? 0
      : afterDiscount >= selectedZone.freeThreshold
        ? 0
        : selectedZone.fee;
  const deliveryCost = cart.length === 0 ? 0 : baseDeliveryCost + speedExtraFee;
  const totalPayable = afterDiscount + deliveryCost;

  useEffect(() => {
    if (cart.length > 0) {
      trackStoreEvent({
        eventName: 'begin_checkout',
        path: '/checkout',
        value: totalPayable,
        county,
      });
    }
  }, []);

  const applyCoupon = async () => {
    if (!couponCode.trim()) return;
    const res = await fetch('/api/store/validate-coupon', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: couponCode.trim(), subtotal: cartSubtotal }),
    });
    const data = await res.json();
    if (!res.ok) {
      setDiscountAmount(0);
      showToast(data.error || 'Invalid coupon');
      return;
    }
    setDiscountAmount(data.discountAmount || 0);
    showToast(`Coupon ${data.code} applied`);
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    if (liveConfig.paused) {
      showToast(liveConfig.pauseNotice || 'Deliveries are currently paused.');
      return;
    }
    if (!selectedDate || !selectedSlot) {
      showToast('Please choose an available delivery date and time slot.');
      return;
    }
    setSubmitting(true);
    setMpesaStatusNote('');
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerUid: customerUser?.uid || 'guest',
          customerName: fullName.trim(),
          customerPhone: phone.trim(),
          customerEmail: email.trim(),
          county,
          town: town.trim(),
          deliveryAddress: address.trim(),
          deliveryInstructions: instructions.trim(),
          deliveryZoneId: zoneId,
          deliverySpeed,
          scheduledDeliveryDate: selectedDate,
          scheduledDeliverySlot: selectedSlot,
          paymentMethod,
          couponCode: couponCode.trim(),
          items: cart.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
            selectedVariations: item.selectedVariations,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Unable to create order');
        // Refresh availability in case slot filled concurrently
        fetch(
          `/api/store/delivery-availability?zoneId=${encodeURIComponent(zoneId)}&speed=${encodeURIComponent(deliverySpeed)}`,
        )
          .then((r) => (r.ok ? r.json() : null))
          .then((avail) => {
            if (avail?.deliveryHours) setLiveConfig(avail.deliveryHours);
            if (avail?.slotOccupancy) setLiveOccupancy(avail.slotOccupancy);
          })
          .catch(() => {});
        return;
      }

      const order: Order = data.order;
      setCreatedOrder(order);
      clearCart();
      trackStoreEvent({
        eventName: 'purchase',
        path: '/checkout',
        value: order.totalAmount,
        county: order.county,
      });

      if (customerUser?.emailVerified) {
        syncOrderToFirestore(order).catch(() => {});
      }

      if (paymentMethod === 'M-Pesa STK Push') {
        const stkRes = await fetch('/api/mpesa/stkpush', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderNumber: order.orderNumber,
            phoneNumber: phone.trim(),
          }),
        });
        const stkData = await stkRes.json();
        if (stkRes.ok && stkData.checkoutRequestId) {
          setStkCheckoutId(stkData.checkoutRequestId);
          setMpesaStatusNote(
            stkData.customerMessage || 'STK Push sent to your phone. Enter your M-Pesa PIN to confirm.',
          );
        } else {
          setMpesaStatusNote(
            stkData.message ||
              stkData.error ||
              'Order recorded as Payment Pending. Daraja API confirmation is required before marking payment confirmed.',
          );
        }
      }
      await refreshStore();
    } finally {
      setSubmitting(false);
    }
  };

  const checkStkStatus = async () => {
    if (!stkCheckoutId) return;
    setCheckingStk(true);
    try {
      const res = await fetch('/api/mpesa/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkoutRequestId: stkCheckoutId }),
      });
      const data = await res.json();
      if (res.ok && createdOrder) {
        setCreatedOrder({
          ...createdOrder,
          paymentStatus: data.paymentStatus || createdOrder.paymentStatus,
          orderStatus: data.orderStatus || createdOrder.orderStatus,
          mpesaCode: data.mpesaCode || createdOrder.mpesaCode,
        });
        if (data.paymentStatus === 'Confirmed') {
          setMpesaStatusNote(`M-Pesa payment confirmed (${data.mpesaCode}).`);
        } else {
          setMpesaStatusNote(data.darajaResultDesc || `Current status: ${data.paymentStatus}`);
        }
      }
    } finally {
      setCheckingStk(false);
    }
  };

  if (createdOrder) {
    const isConfirmed = createdOrder.paymentStatus === 'Confirmed';
    return (
      <div className="max-w-2xl mx-auto px-4 py-12">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-6 shadow-sm">
          <div className="flex items-start gap-4">
            {isConfirmed ? (
              <CheckCircle2 className="w-10 h-10 text-emerald-600 shrink-0" />
            ) : (
              <Clock className="w-10 h-10 text-amber-600 shrink-0" />
            )}
            <div>
              <p className="text-xs font-semibold text-slate-500">ORDER REFERENCE</p>
              <h1 className="text-2xl font-bold text-slate-900 font-mono">
                {createdOrder.orderNumber}
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                Status: <span className="font-semibold text-slate-900">{createdOrder.orderStatus}</span> ·
                Payment: <span className="font-semibold text-slate-900">{createdOrder.paymentStatus}</span>
              </p>
            </div>
          </div>

          {mpesaStatusNote && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-2">
              <p className="font-semibold text-slate-900">M-Pesa Verification Status</p>
              <p>{mpesaStatusNote}</p>
              {stkCheckoutId && !isConfirmed && (
                <button
                  type="button"
                  onClick={checkStkStatus}
                  disabled={checkingStk}
                  className="px-4 py-2 bg-[#075C2A] text-white text-xs font-semibold rounded-lg"
                >
                  {checkingStk ? 'Checking Daraja...' : 'Check Payment Verification'}
                </button>
              )}
            </div>
          )}

          {createdOrder.paymentMethod === 'M-Pesa Paybill' && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-[#16A629]/40 text-xs text-[#075C2A] space-y-1">
              <p className="font-semibold">M-Pesa Paybill Instructions</p>
              <p>
                Paybill Number:{' '}
                <span className="font-mono font-bold">
                  {websiteSettings.mpesaPaybillNumber || 'Pending owner setup in Settings'}
                </span>
              </p>
              <p>
                Account Number: <span className="font-mono font-bold">{createdOrder.orderNumber}</span>
              </p>
              <p>
                Amount: <span className="font-mono font-bold">{formatKES(createdOrder.totalAmount)}</span>
              </p>
            </div>
          )}

          {createdOrder.paymentMethod === 'M-Pesa Till' && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-[#16A629]/40 text-xs text-[#075C2A] space-y-1">
              <p className="font-semibold">M-Pesa Buy Goods Till Instructions</p>
              <p>
                Till Number:{' '}
                <span className="font-mono font-bold">
                  {websiteSettings.mpesaTillNumber || 'Pending owner setup in Settings'}
                </span>
              </p>
              <p>
                Amount: <span className="font-mono font-bold">{formatKES(createdOrder.totalAmount)}</span>
              </p>
            </div>
          )}

          <div className="border-t border-slate-100 pt-4 space-y-2 text-sm">
            {createdOrder.scheduledDeliveryDate && createdOrder.scheduledDeliverySlot && (
              <div className="p-3.5 rounded-xl bg-[#F5F7F5] border border-[#D4AF37]/45 text-xs mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#075C2A]">Scheduled Delivery Window</p>
                  <p className="text-slate-700 mt-0.5">{createdOrder.estimatedDelivery}</p>
                </div>
                <span className="px-2.5 py-1 rounded-md bg-white border border-[#16A629]/30 text-[#075C2A] font-semibold">
                  {createdOrder.deliveryScheduleStatus || 'Scheduled'}
                </span>
              </div>
            )}
            {createdOrder.items.map((item) => (
              <div key={`${item.sku}-${item.name}`} className="flex justify-between">
                <span className="text-slate-700">
                  {item.name} × {item.quantity}
                </span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatKES(item.sellingPrice * item.quantity)}
                </span>
              </div>
            ))}
            <div className="flex justify-between text-slate-500 pt-2 border-t border-slate-100">
              <span>Delivery ({createdOrder.county} – {createdOrder.town})</span>
              <span className="tabular-nums">
                {createdOrder.deliveryCost === 0 ? 'Free' : formatKES(createdOrder.deliveryCost)}
              </span>
            </div>
            <div className="flex justify-between text-base font-bold text-slate-900">
              <span>Total Amount</span>
              <span className="tabular-nums">{formatKES(createdOrder.totalAmount)}</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() =>
                navigate(
                  `/track-order?order=${encodeURIComponent(createdOrder.orderNumber)}&phone=${encodeURIComponent(createdOrder.customerPhone)}`,
                )
              }
              className="px-5 py-2.5 text-xs font-semibold green-cta rounded-lg"
            >
              Track This Order
            </button>
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className="px-5 py-2.5 text-xs font-semibold border border-[#075C2A]/30 text-[#075C2A] rounded-lg hover:bg-[#F5F7F5]"
            >
              Continue Shopping
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (cart.length === 0) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <h1 className="text-2xl font-bold text-[#075C2A] mb-2">Checkout</h1>
        <p className="text-sm text-slate-600 mb-6">Your shopping cart is currently empty.</p>
        <button
          type="button"
          onClick={() => navigate('/shop')}
          className="px-6 py-3 text-sm font-semibold green-cta rounded-lg"
        >
          Shop Gadgets
        </button>
      </div>
    );
  }

  const payOpts = websiteSettings.paymentOptionsEnabled;

  return (
    <div className="max-w-[1200px] mx-auto px-4 md:px-6 py-10">
      <h1 className="text-2xl md:text-3xl font-bold text-slate-900 mb-2">Secure Kenyan Checkout</h1>
      <p className="text-sm text-slate-600 mb-8">
        Same-day Nairobi dispatch and nationwide courier delivery across Kenya.
      </p>

      <form onSubmit={handlePlaceOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">1. Customer &amp; Delivery Details</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Amina Wanjiku"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Phone Number (M-Pesa / Contact) *
                </label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. 0712345678"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Email Address (Optional)
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">County *</label>
                <select
                  value={county}
                  onChange={(e) => setCounty(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {KENYA_COUNTIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Town or Estate *
                </label>
                <input
                  type="text"
                  required
                  value={town}
                  onChange={(e) => setTown(e.target.value)}
                  placeholder="e.g. Kilimani, Westlands, Thika"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Delivery Zone *
                </label>
                <select
                  value={zoneId}
                  onChange={(e) => setZoneId(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {deliveryZones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name} ({formatKES(z.fee)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Street / Building / Apartment Address *
              </label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Building name, floor, street or pickup station"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Delivery Instructions (Optional)
              </label>
              <textarea
                rows={2}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Preferred delivery window or gate instructions..."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">2. Delivery Schedule &amp; Time Slot</h2>
              {loadingAvailability && (
                <span className="text-xs text-slate-500">Refreshing live slots...</span>
              )}
            </div>

            <DeliveryStatusBanner
              variant="card"
              zoneId={zoneId}
              zoneName={selectedZone?.name}
            />

            {!liveConfig.paused && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-2">
                    Delivery Service Option *
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {enabledSpeeds.map(({ key, config }) => {
                      const active = deliverySpeed === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setDeliverySpeed(key)}
                          className={`p-3 text-left rounded-xl border transition-all ${
                            active
                              ? 'border-[#16A629] bg-emerald-50/70 ring-1 ring-[#D4AF37]/60'
                              : 'border-slate-200 hover:border-[#16A629]/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-bold text-[#075C2A]">{config.label}</span>
                            <span className="text-[11px] font-semibold text-[#075C2A] tabular-nums">
                              {config.extraFee > 0 ? `+${formatKES(config.extraFee)}` : 'Included'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-1">{config.estimatedWindow}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {bookableDates.length === 0 ? (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                    <span>
                      No delivery dates are currently open for <strong>{selectedZone?.name}</strong> within the next{' '}
                      {liveConfig.advanceBookingDays} days. Please pick another delivery zone or contact support.
                    </span>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <label className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                          <CalendarDays className="w-3.5 h-3.5 text-[#16A629]" />
                          <span>Preferred Delivery Date *</span>
                        </label>
                        {datesSummary[0] && !datesSummary[0].dayBookable && (
                          <span className="text-[11px] text-amber-800">
                            Today unavailable ({datesSummary[0].unavailableReason})
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {bookableDates.map((d) => {
                          const active = d.dateYmd === selectedDate;
                          const nairobiToday = getNairobiNow(nowTick).ymd;
                          const label = formatYmdNice(d.dateYmd, nairobiToday);
                          const openSlotCount = d.slots.filter((s) => s.available).length;
                          return (
                            <button
                              key={d.dateYmd}
                              type="button"
                              onClick={() => setSelectedDate(d.dateYmd)}
                              className={`p-2.5 rounded-xl border text-left transition-all ${
                                active
                                  ? 'border-[#16A629] bg-[#075C2A] text-white ring-1 ring-[#D4AF37]'
                                  : 'border-slate-200 bg-white hover:border-[#16A629]/60 text-[#1F2923]'
                              }`}
                            >
                              <p className="text-xs font-bold">{label}</p>
                              <p
                                className={`text-[11px] font-mono mt-0.5 ${
                                  active ? 'text-[#E8D5A3]' : 'text-slate-500'
                                }`}
                              >
                                {d.dateYmd}
                              </p>
                              <p
                                className={`text-[10px] mt-1 ${
                                  active ? 'text-emerald-100' : 'text-[#16A629]'
                                }`}
                              >
                                {openSlotCount} slot{openSlotCount === 1 ? '' : 's'} open
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-2">
                        Available Time Slot (Africa/Nairobi EAT) *
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {availableSlots.map((slot) => {
                          const active = slot.label === selectedSlot;
                          return (
                            <button
                              key={slot.label}
                              type="button"
                              onClick={() => setSelectedSlot(slot.label)}
                              className={`p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${
                                active
                                  ? 'border-[#16A629] bg-emerald-50/80 ring-1 ring-[#D4AF37]/60'
                                  : 'border-slate-200 hover:border-[#16A629]/50'
                              }`}
                            >
                              <div>
                                <p className="text-xs font-bold text-[#075C2A] flex items-center gap-1.5">
                                  <Clock className="w-3.5 h-3.5 text-[#16A629]" />
                                  <span>
                                    {formatTimeDisplay(slot.startTime)} – {formatTimeDisplay(slot.endTime)}
                                  </span>
                                </p>
                                <p className="text-[10px] font-mono text-slate-500 mt-0.5">
                                  {slot.label} EAT
                                </p>
                              </div>
                              <span
                                className={`text-[11px] font-semibold px-2 py-0.5 rounded-md tabular-nums ${
                                  slot.remaining <= 2
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-white border border-slate-200 text-slate-600'
                                }`}
                              >
                                {slot.remaining} left
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">3. Payment Method</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {payOpts.mpesaStk && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('M-Pesa STK Push')}
                  className={`p-3.5 text-left rounded-xl border transition-all ${
                    paymentMethod === 'M-Pesa STK Push'
                      ? 'border-[#16A629] bg-emerald-50/70 ring-1 ring-[#D4AF37]/50'
                      : 'border-slate-200 hover:border-[#16A629]/50'
                  }`}
                >
                  <p className="text-sm font-semibold text-[#075C2A] flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-[#16A629]" />
                    <span>M-Pesa STK Push</span>
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Instant prompt on your Safaricom line via Daraja API
                  </p>
                </button>
              )}
              {payOpts.mpesaPaybill && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('M-Pesa Paybill')}
                  className={`p-3.5 text-left rounded-xl border transition-all ${
                    paymentMethod === 'M-Pesa Paybill'
                      ? 'border-[#16A629] bg-emerald-50/70 ring-1 ring-[#D4AF37]/50'
                      : 'border-slate-200 hover:border-[#16A629]/50'
                  }`}
                >
                  <p className="text-sm font-semibold text-[#075C2A]">M-Pesa Paybill</p>
                  <p className="text-xs text-slate-500 mt-1">Pay using official Paybill &amp; order ref</p>
                </button>
              )}
              {payOpts.mpesaTill && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('M-Pesa Till')}
                  className={`p-3.5 text-left rounded-xl border transition-all ${
                    paymentMethod === 'M-Pesa Till'
                      ? 'border-[#16A629] bg-emerald-50/70 ring-1 ring-[#D4AF37]/50'
                      : 'border-slate-200 hover:border-[#16A629]/50'
                  }`}
                >
                  <p className="text-sm font-semibold text-[#075C2A]">M-Pesa Buy Goods Till</p>
                  <p className="text-xs text-slate-500 mt-1">Lipa na M-Pesa Till Number</p>
                </button>
              )}
              {payOpts.card && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('Card')}
                  className={`p-3.5 text-left rounded-xl border transition-all ${
                    paymentMethod === 'Card'
                      ? 'border-[#16A629] bg-emerald-50/70 ring-1 ring-[#D4AF37]/50'
                      : 'border-slate-200 hover:border-[#16A629]/50'
                  }`}
                >
                  <p className="text-sm font-semibold text-[#075C2A]">Debit / Credit Card</p>
                  <p className="text-xs text-slate-500 mt-1">Visa &amp; Mastercard</p>
                </button>
              )}
              {payOpts.cashOnDelivery && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('Cash on Delivery')}
                  className={`p-3.5 text-left rounded-xl border transition-all ${
                    paymentMethod === 'Cash on Delivery'
                      ? 'border-[#16A629] bg-emerald-50/70 ring-1 ring-[#D4AF37]/50'
                      : 'border-slate-200 hover:border-[#16A629]/50'
                  }`}
                >
                  <p className="text-sm font-semibold text-[#075C2A]">Cash on Delivery</p>
                  <p className="text-xs text-slate-500 mt-1">Pay rider upon inspection</p>
                </button>
              )}
            </div>

            {paymentMethod === 'M-Pesa STK Push' && !mpesaConfigured && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Daraja API keys are not yet set on the server. Placing this order saves it as{' '}
                  <strong>Payment Pending</strong> until official Daraja confirmation is enabled.
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 sticky top-24">
            <h2 className="text-lg font-bold text-slate-900">Order Review</h2>
            <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
              {cart.map((item) => (
                <div key={`${item.sku}-${item.name}`} className="py-2.5 flex justify-between text-sm gap-3">
                  <span className="text-slate-700 truncate">
                    {item.name} × {item.quantity}
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                    {formatKES(item.price * item.quantity)}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex gap-2 pt-2">
              <input
                type="text"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value)}
                placeholder="Promo code"
                className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg uppercase"
              />
              <button
                type="button"
                onClick={applyCoupon}
                className="px-3.5 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Apply
              </button>
            </div>

            <div className="space-y-2 pt-3 border-t border-slate-200 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatKES(cartSubtotal)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Discount</span>
                  <span className="tabular-nums">-{formatKES(discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>Zone Delivery ({selectedZone?.estimatedTime})</span>
                <span className="tabular-nums">
                  {baseDeliveryCost === 0 ? 'Free' : formatKES(baseDeliveryCost)}
                </span>
              </div>
              {speedExtraFee > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>{selectedSpeedConfig.label} Fee</span>
                  <span className="tabular-nums">+{formatKES(speedExtraFee)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold text-slate-900 pt-2 border-t border-slate-200">
                <span>Total Payable</span>
                <span className="tabular-nums">{formatKES(totalPayable)}</span>
              </div>
            </div>

            {selectedDate && selectedSlot && !liveConfig.paused && (
              <div className="p-3 rounded-xl bg-[#F5F7F5] border border-[#D4AF37]/45 text-xs space-y-1">
                <p className="font-semibold text-[#075C2A] flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-[#16A629]" />
                  <span>Estimated Delivery Confirmation</span>
                </p>
                <p className="text-slate-700">
                  {formatYmdNice(selectedDate, getNairobiNow(nowTick).ymd)} ({selectedDate}) ·{' '}
                  <span className="font-mono font-semibold">{selectedSlot} EAT</span>
                </p>
                <p className="text-[11px] text-slate-500">
                  {selectedSpeedConfig.label} · {selectedSpeedConfig.estimatedWindow}
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || liveConfig.paused || !selectedDate || !selectedSlot}
              className="w-full py-3.5 text-sm font-semibold green-cta rounded-lg inline-flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Lock className="w-4 h-4 text-[#E8D5A3]" />
              <span>
                {liveConfig.paused
                  ? 'Deliveries Currently Paused'
                  : !selectedDate || !selectedSlot
                    ? 'No Available Delivery Slot'
                    : submitting
                      ? 'Processing Order...'
                      : `Confirm Order (${formatKES(totalPayable)})`}
              </span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
