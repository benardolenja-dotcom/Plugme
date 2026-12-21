import React, { useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, MessageCircle, Search, Truck, X } from 'lucide-react';
import { INITIAL_DELIVERY_HOURS } from '../../data/initialStoreData';
import { buildSlotOccupancyMap, generateAvailableSlotsForDate } from '../../lib/deliverySchedule';
import { formatKES } from '../../lib/formatters';
import type {
  DeliveryCompletionStatus,
  DeliveryHoursConfig,
  DeliveryPaymentStatus,
  DeliveryScheduleStatus,
  Order,
  OrderStatus,
  PaymentRecord,
  PaymentStatus,
} from '../../types';

const ORDER_STATUSES: OrderStatus[] = [
  'Order Received',
  'Payment Pending',
  'Payment Confirmed',
  'Processing',
  'Packed',
  'Dispatched',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
  'Refunded',
];

const PAYMENT_STATUSES: PaymentStatus[] = [
  'Awaiting Payment',
  'Pending Verification',
  'Confirmed',
  'Failed',
  'Refunded',
];

const SCHEDULE_STATUSES: DeliveryScheduleStatus[] = [
  'Scheduled',
  'Confirmed',
  'Out for Delivery',
  'Delivered',
  'Failed',
  'Cancelled',
];

function buildWhatsAppDeliveryUrl(order: Order): string {
  const digits = (order.customerPhone || '').replace(/\D/g, '');
  const intl =
    digits.startsWith('0') && digits.length === 10
      ? `254${digits.slice(1)}`
      : digits.startsWith('254')
        ? digits
        : digits;
  const schedStatus = order.deliveryScheduleStatus || 'Scheduled';
  const slotLine = order.scheduledDeliveryDate
    ? `${order.scheduledDeliveryDate}${order.scheduledDeliverySlot ? ` (${order.scheduledDeliverySlot} EAT)` : ''}`
    : order.estimatedDelivery;
  const msg =
    `Hello ${order.customerName}, update from Plug Me Accessories on Order ${order.orderNumber}: ` +
    `Your delivery slot is *${schedStatus}* for *${slotLine}* to ${order.town}, ${order.county}. ` +
    `${order.assignedRider ? `Assigned Rider/Courier: ${order.assignedRider}. ` : ''}` +
    `Thank you for shopping with Plug Me Accessories!`;
  return intl ? `https://wa.me/${intl}?text=${encodeURIComponent(msg)}` : '';
}

export const OrdersPaymentsDeliverySection: React.FC<{
  mode: 'orders' | 'payments' | 'deliveries';
  adminToken: string;
  orders: Order[];
  payments: PaymentRecord[];
  deliveryHours?: DeliveryHoursConfig;
  canWriteOrders: boolean;
  canWriteDeliveries: boolean;
  onRefresh: () => Promise<void>;
}> = ({
  mode,
  adminToken,
  orders,
  payments,
  deliveryHours = INITIAL_DELIVERY_HOURS,
  canWriteOrders,
  canWriteDeliveries,
  onRefresh,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [riderDraft, setRiderDraft] = useState<Record<string, string>>({});
  const [mpesaDraft, setMpesaDraft] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState('');

  // Reschedule / Edit Delivery Slot Modal
  const [rescheduleOrder, setRescheduleOrder] = useState<Order | null>(null);
  const [editSchedDate, setEditSchedDate] = useState('');
  const [editSchedSlot, setEditSchedSlot] = useState('');
  const [editSchedStatus, setEditSchedStatus] = useState<DeliveryScheduleStatus>('Scheduled');
  const [editRider, setEditRider] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [rescheduleError, setRescheduleError] = useState('');

  const patchOrder = async (orderId: string, body: Record<string, unknown>) => {
    setSavingId(orderId);
    setActionError('');
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) setActionError(data.error || 'Could not update order');
      await onRefresh();
    } finally {
      setSavingId(null);
    }
  };

  const patchDelivery = async (orderId: string, body: Record<string, unknown>) => {
    setSavingId(orderId);
    setActionError('');
    try {
      const res = await fetch(`/api/admin/deliveries/${orderId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || 'Could not update delivery slot');
        return false;
      }
      await onRefresh();
      return true;
    } finally {
      setSavingId(null);
    }
  };

  const patchPayment = async (paymentId: string, body: Record<string, unknown>) => {
    setSavingId(paymentId);
    try {
      await fetch(`/api/admin/payments/${paymentId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(body),
      });
      await onRefresh();
    } finally {
      setSavingId(null);
    }
  };

  const openRescheduleModal = (order: Order) => {
    setRescheduleOrder(order);
    setEditSchedDate(order.scheduledDeliveryDate || new Date().toISOString().slice(0, 10));
    setEditSchedSlot(order.scheduledDeliverySlot || '');
    setEditSchedStatus(order.deliveryScheduleStatus || 'Scheduled');
    setEditRider(order.assignedRider || '');
    setEditNotes(order.deliveryNotes || '');
    setRescheduleError('');
  };

  const slotOptionsForReschedule = useMemo(() => {
    if (!rescheduleOrder || !editSchedDate) return [];
    const otherOrders = orders.filter((o) => o.id !== rescheduleOrder.id);
    const occupancy = buildSlotOccupancyMap(otherOrders);
    const res = generateAvailableSlotsForDate(deliveryHours, editSchedDate, {
      zoneId: rescheduleOrder.deliveryZoneId,
      speed: rescheduleOrder.deliverySpeed || 'standard',
      occupancyMap: occupancy,
    });
    return res.slots;
  }, [rescheduleOrder, editSchedDate, orders, deliveryHours]);

  const handleSaveReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleOrder) return;
    setRescheduleError('');
    const ok = await patchDelivery(rescheduleOrder.id, {
      scheduledDeliveryDate: editSchedDate,
      scheduledDeliverySlot: editSchedSlot,
      deliveryScheduleStatus: editSchedStatus,
      assignedRider: editRider,
      deliveryNotes: editNotes,
    });
    if (!ok) {
      setRescheduleError('Could not save slot update — verify capacity or date.');
      return;
    }
    setRescheduleOrder(null);
  };

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'ALL' && o.orderStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        o.county.toLowerCase().includes(q) ||
        (o.scheduledDeliveryDate || '').toLowerCase().includes(q) ||
        o.mpesaCode.toLowerCase().includes(q)
      );
    });
  }, [orders, search, statusFilter]);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.orderNumber.toLowerCase().includes(q) ||
        p.customerName.toLowerCase().includes(q) ||
        p.customerPhone.toLowerCase().includes(q) ||
        p.mpesaCode.toLowerCase().includes(q)
      );
    });
  }, [payments, search, statusFilter]);

  const scheduleBadgeClass = (st?: DeliveryScheduleStatus) => {
    if (st === 'Delivered') return 'bg-emerald-50 text-[#075C2A] border-emerald-200';
    if (st === 'Confirmed' || st === 'Out for Delivery') return 'bg-blue-50 text-blue-800 border-blue-200';
    if (st === 'Failed' || st === 'Cancelled') return 'bg-red-50 text-red-700 border-red-200';
    return 'bg-amber-50 text-amber-800 border-amber-200';
  };

  if (mode === 'payments') {
    const confirmedRevenue = payments
      .filter((p) => p.status === 'Confirmed')
      .reduce((acc, p) => acc + p.amount, 0);

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">M-Pesa &amp; Gateway Payments</h2>
            <p className="text-xs text-slate-500">
              Verified Daraja callbacks update here automatically. Authorized admins can reconcile Paybill/Till codes.
            </p>
          </div>
          <div className="px-4 py-2 bg-emerald-50 border border-emerald-200 rounded-xl text-xs">
            Confirmed Total:{' '}
            <strong className="font-mono text-emerald-800">{formatKES(confirmedRevenue)}</strong>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by M-Pesa receipt code, order #, phone..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          >
            <option value="ALL">All Payment Statuses</option>
            {PAYMENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#075C2A] text-[#F5F7F5]">
              <tr>
                <th className="px-3 py-3">Date</th>
                <th className="px-3 py-3">Order #</th>
                <th className="px-3 py-3">Customer</th>
                <th className="px-3 py-3">Method</th>
                <th className="px-3 py-3 text-right">Amount</th>
                <th className="px-3 py-3">M-Pesa Receipt</th>
                <th className="px-3 py-3">Status</th>
                {canWriteOrders && <th className="px-3 py-3 text-right">Verify</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredPayments.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    No payments recorded yet.
                  </td>
                </tr>
              ) : (
                filteredPayments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-mono text-slate-500">
                      {new Date(p.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-semibold">{p.orderNumber}</td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-slate-900">{p.customerName}</p>
                      <p className="text-[11px] font-mono text-slate-500">{p.customerPhone}</p>
                    </td>
                    <td className="px-3 py-2.5">{p.method}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold">{formatKES(p.amount)}</td>
                    <td className="px-3 py-2.5">
                      {canWriteOrders ? (
                        <input
                          type="text"
                          value={mpesaDraft[p.id] ?? p.mpesaCode}
                          onChange={(e) => setMpesaDraft({ ...mpesaDraft, [p.id]: e.target.value })}
                          placeholder="M-Pesa Code"
                          className="w-28 px-2 py-1 border border-slate-200 rounded font-mono uppercase text-[11px]"
                        />
                      ) : (
                        <span className="font-mono">{p.mpesaCode || '—'}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded font-semibold ${
                          p.status === 'Confirmed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : p.status === 'Failed' || p.status === 'Refunded'
                              ? 'bg-red-50 text-red-700'
                              : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    {canWriteOrders && (
                      <td className="px-3 py-2.5 text-right">
                        <select
                          disabled={savingId === p.id}
                          value={p.status}
                          onChange={(e) =>
                            patchPayment(p.id, {
                              status: e.target.value,
                              mpesaCode: mpesaDraft[p.id] ?? p.mpesaCode,
                            })
                          }
                          className="px-2 py-1 border border-slate-200 rounded text-xs"
                        >
                          {PAYMENT_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (mode === 'deliveries') {
    const unpaidFees = orders
      .filter((o) => o.deliveryPaymentStatus !== 'Paid' && o.orderStatus !== 'Cancelled')
      .reduce((a, o) => a + o.deliveryCost, 0);

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Delivery Scheduling &amp; Dispatch</h2>
            <p className="text-xs text-slate-500">
              Confirm, reschedule, or cancel customer time slots, assign riders, and send WhatsApp delivery confirmations.
            </p>
          </div>
          <div className="px-4 py-2 bg-amber-50 border border-amber-200 rounded-xl text-xs">
            Unpaid Delivery Fees:{' '}
            <strong className="font-mono text-amber-900">{formatKES(unpaidFees)}</strong>
          </div>
        </div>

        {actionError && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl">{actionError}</div>
        )}

        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order #, scheduled date, town, or customer..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left whitespace-nowrap">
            <thead className="bg-[#075C2A] text-[#F5F7F5]">
              <tr>
                <th className="px-3 py-3">Order #</th>
                <th className="px-3 py-3">Scheduled Date &amp; Slot (EAT)</th>
                <th className="px-3 py-3">Schedule Status</th>
                <th className="px-3 py-3">Destination</th>
                <th className="px-3 py-3 text-right">Fee</th>
                <th className="px-3 py-3">Fee Status</th>
                <th className="px-3 py-3">Assigned Rider / Courier</th>
                <th className="px-3 py-3 text-right">Manage &amp; Notify</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    No deliveries scheduled yet.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((o) => {
                  const waUrl = buildWhatsAppDeliveryUrl(o);
                  return (
                    <tr key={o.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5">
                        <p className="font-mono font-semibold text-slate-900">{o.orderNumber}</p>
                        <p className="text-[11px] text-slate-500">{o.customerName}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-[#075C2A]">
                          {o.scheduledDeliveryDate || 'Asap'} {o.scheduledDeliverySlot ? `· ${o.scheduledDeliverySlot}` : ''}
                        </p>
                        <p className="text-[11px] text-slate-500 uppercase">{o.deliverySpeed || 'standard'}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        {canWriteDeliveries ? (
                          <select
                            disabled={savingId === o.id}
                            value={o.deliveryScheduleStatus || 'Scheduled'}
                            onChange={(e) =>
                              void patchDelivery(o.id, {
                                deliveryScheduleStatus: e.target.value as DeliveryScheduleStatus,
                              })
                            }
                            className={`px-2 py-1 border rounded text-xs font-semibold ${scheduleBadgeClass(
                              o.deliveryScheduleStatus,
                            )}`}
                          >
                            {SCHEDULE_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className={`px-2 py-0.5 rounded border font-semibold ${scheduleBadgeClass(o.deliveryScheduleStatus)}`}>
                            {o.deliveryScheduleStatus || 'Scheduled'}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-slate-900">
                          {o.town}, {o.county}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate max-w-[180px]">{o.deliveryAddress}</p>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold">
                        {o.deliveryCost === 0 ? 'Free' : formatKES(o.deliveryCost)}
                      </td>
                      <td className="px-3 py-2.5">
                        <select
                          disabled={!canWriteDeliveries || savingId === o.id}
                          value={o.deliveryPaymentStatus}
                          onChange={(e) =>
                            void patchDelivery(o.id, {
                              deliveryPaymentStatus: e.target.value as DeliveryPaymentStatus,
                            })
                          }
                          className="px-2 py-1 border border-slate-200 rounded text-xs bg-white"
                        >
                          <option value="Paid">Paid</option>
                          <option value="Unpaid">Unpaid</option>
                          <option value="Partially Paid">Partially Paid</option>
                        </select>
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="text"
                          disabled={!canWriteDeliveries}
                          value={riderDraft[o.id] ?? o.assignedRider}
                          onChange={(e) => setRiderDraft({ ...riderDraft, [o.id]: e.target.value })}
                          placeholder="Rider / Courier"
                          className="w-36 px-2 py-1 border border-slate-200 rounded text-xs"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {canWriteDeliveries && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  void patchDelivery(o.id, { assignedRider: riderDraft[o.id] ?? o.assignedRider })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#075C2A] text-[#E8D5A3] rounded text-[11px] font-semibold"
                              >
                                <Truck className="w-3 h-3" /> Save
                              </button>
                              <button
                                type="button"
                                onClick={() => openRescheduleModal(o)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 bg-white hover:bg-slate-50 rounded text-[11px] font-semibold text-slate-800"
                              >
                                <CalendarClock className="w-3 h-3 text-[#075C2A]" /> Slot
                              </button>
                            </>
                          )}
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#16A629] hover:bg-[#075C2A] text-white rounded text-[11px] font-semibold"
                            >
                              <MessageCircle className="w-3 h-3" /> WhatsApp
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Reschedule / Slot Modal */}
        {rescheduleOrder && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <div className="bg-white w-full max-w-lg rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
              <div className="px-5 py-3.5 bg-[#075C2A] text-white flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#E8D5A3]">
                  Manage Delivery Slot · {rescheduleOrder.orderNumber}
                </h3>
                <button type="button" onClick={() => setRescheduleOrder(null)} className="p-1 hover:bg-white/10 rounded">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleSaveReschedule} className="p-5 space-y-4 text-xs">
                {rescheduleError && (
                  <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg">{rescheduleError}</div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Delivery Date</label>
                    <input
                      type="date"
                      required
                      value={editSchedDate}
                      onChange={(e) => setEditSchedDate(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Time Slot (EAT)</label>
                    {slotOptionsForReschedule.length > 0 ? (
                      <select
                        value={editSchedSlot}
                        onChange={(e) => setEditSchedSlot(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">Select slot...</option>
                        {slotOptionsForReschedule.map((s) => (
                          <option key={s.label} value={s.label} disabled={!s.available}>
                            {s.label} ({s.remaining}/{s.capacity} open)
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={editSchedSlot}
                        onChange={(e) => setEditSchedSlot(e.target.value)}
                        placeholder="e.g. 10:00 - 12:00"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                      />
                    )}
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Delivery Schedule Status</label>
                    <select
                      value={editSchedStatus}
                      onChange={(e) => setEditSchedStatus(e.target.value as DeliveryScheduleStatus)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                    >
                      {SCHEDULE_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Assigned Rider / Courier</label>
                    <input
                      type="text"
                      value={editRider}
                      onChange={(e) => setEditRider(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Dispatch Notes</label>
                  <textarea
                    rows={2}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setRescheduleOrder(null)}
                    className="px-4 py-2 border border-slate-300 rounded-lg font-semibold"
                  >
                    Close
                  </button>
                  <button type="submit" className="px-4 py-2 font-bold green-cta rounded-lg">
                    Save Delivery Slot
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Default mode: 'orders'
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Orders Management ({orders.length})</h2>
        <p className="text-xs text-slate-500">
          Manage customer orders, view scheduled delivery windows, confirm or update statuses, and notify via WhatsApp.
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order #, customer, phone, county, scheduled date..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
        >
          <option value="ALL">All Order Statuses</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-[#075C2A] text-[#F5F7F5]">
            <tr>
              <th className="px-3 py-3">Order #</th>
              <th className="px-3 py-3">Customer</th>
              <th className="px-3 py-3">Items</th>
              <th className="px-3 py-3 text-right">Total</th>
              <th className="px-3 py-3">Payment</th>
              <th className="px-3 py-3">Scheduled Delivery</th>
              <th className="px-3 py-3">Order Status</th>
              <th className="px-3 py-3 text-right">Notify</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredOrders.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                  No orders matching the current filter.
                </td>
              </tr>
            ) : (
              filteredOrders.map((o) => {
                const waUrl = buildWhatsAppDeliveryUrl(o);
                return (
                  <tr key={o.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5">
                      <p className="font-mono font-bold text-slate-900">{o.orderNumber}</p>
                      <p className="text-[11px] text-slate-400">
                        {new Date(o.createdAt).toLocaleDateString()}
                      </p>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-slate-900">{o.customerName}</p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {o.customerPhone} • {o.county}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 max-w-[200px]">
                      {o.items.map((it) => (
                        <p key={`${o.id}-${it.sku}`} className="truncate">
                          {it.quantity}× {it.name}
                        </p>
                      ))}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900">
                      {formatKES(o.totalAmount)}
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-medium">{o.paymentMethod}</p>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                          o.paymentStatus === 'Confirmed' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {o.paymentStatus === 'Confirmed' && <CheckCircle2 className="w-3 h-3" />}
                        {o.paymentStatus}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-[#075C2A]">
                        {o.scheduledDeliveryDate
                          ? `${o.scheduledDeliveryDate} · ${o.scheduledDeliverySlot || ''}`
                          : o.estimatedDelivery}
                      </p>
                      <span
                        className={`inline-block mt-0.5 px-1.5 py-0.5 text-[10px] font-semibold rounded border ${scheduleBadgeClass(
                          o.deliveryScheduleStatus,
                        )}`}
                      >
                        {o.deliveryScheduleStatus || o.deliveryCompletionStatus}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <select
                        disabled={!canWriteOrders || savingId === o.id}
                        value={o.orderStatus}
                        onChange={(e) => patchOrder(o.id, { orderStatus: e.target.value as OrderStatus })}
                        className="px-2 py-1 border border-slate-200 rounded text-xs font-medium bg-white"
                      >
                        {ORDER_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#16A629] hover:bg-[#075C2A] text-white rounded text-[11px] font-semibold"
                        >
                          <MessageCircle className="w-3 h-3" /> WhatsApp
                        </a>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
