import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Pause,
  Pencil,
  Play,
  Plus,
  Save,
  Square,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { formatKES } from '../../lib/formatters';
import { ResilientImage } from '../ResilientImage';
import type { AdminProduct, FlashSaleCampaign, FlashSaleProductEntry } from '../../types';

function toLocalDateTimeInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function getCampaignStatus(camp: FlashSaleCampaign, nowMs: number) {
  const startMs = new Date(camp.startDate).getTime();
  const endMs = new Date(camp.endDate).getTime();
  if (!Number.isNaN(endMs) && nowMs >= endMs) {
    return { label: 'Ended / Expired', cls: 'bg-slate-100 text-slate-600 border-slate-300' };
  }
  if (!camp.active) {
    return { label: 'Paused', cls: 'bg-amber-50 text-amber-800 border-amber-300' };
  }
  if (!Number.isNaN(startMs) && nowMs < startMs) {
    return { label: 'Scheduled', cls: 'bg-blue-50 text-blue-700 border-blue-200' };
  }
  return { label: 'Live Now', cls: 'bg-emerald-50 text-[#075C2A] border-[#16A629]/40' };
}

interface DraftFlashItem {
  productId: string;
  flashPrice: string;
  allocatedQty: string;
  soldQty: number;
}

export const FlashSalesManager: React.FC<{
  adminToken: string;
  products: AdminProduct[];
  onPublished: () => Promise<void>;
}> = ({ adminToken, products, onPublished }) => {
  const [campaigns, setCampaigns] = useState<FlashSaleCampaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [active, setActive] = useState(true);
  const [items, setItems] = useState<DraftFlashItem[]>([]);
  const [pickerProductId, setPickerProductId] = useState('');

  const loadCampaigns = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/flash-sales', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setCampaigns(data.flashSales || []);
      }
    } finally {
      setLoading(false);
    }
  }, [adminToken]);

  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  const productsById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );

  const availableForPicker = useMemo(() => {
    const selectedIds = new Set(items.map((i) => i.productId));
    return products.filter((p) => !selectedIds.has(p.id) && p.stockQuantity > 0);
  }, [items, products]);

  const openCreateForm = () => {
    const now = new Date();
    const inEightHours = new Date(Date.now() + 8 * 3600000);
    setEditingId(null);
    setTitle('Nairobi Flash Tech Drop');
    setSubtitle('Verified flash stock allocation with real-time countdown.');
    setStartDate(toLocalDateTimeInput(now.toISOString()));
    setEndDate(toLocalDateTimeInput(inEightHours.toISOString()));
    setActive(true);
    setItems([]);
    setPickerProductId(products.find((p) => p.stockQuantity > 0)?.id || '');
    setNotice(null);
    setFormOpen(true);
  };

  const openEditForm = (camp: FlashSaleCampaign) => {
    setEditingId(camp.id);
    setTitle(camp.title);
    setSubtitle(camp.subtitle || '');
    setStartDate(toLocalDateTimeInput(camp.startDate));
    setEndDate(toLocalDateTimeInput(camp.endDate));
    setActive(camp.active);
    setItems(
      camp.items.map((entry) => ({
        productId: entry.productId,
        flashPrice: String(entry.flashPrice),
        allocatedQty: String(entry.allocatedQty),
        soldQty: entry.soldQty || 0,
      })),
    );
    const firstUnused = products.find(
      (p) => p.stockQuantity > 0 && !camp.items.some((i) => i.productId === p.id),
    );
    setPickerProductId(firstUnused?.id || '');
    setNotice(null);
    setFormOpen(true);
  };

  const addProductToDraft = () => {
    if (!pickerProductId) return;
    const prod = productsById.get(pickerProductId);
    if (!prod || items.some((i) => i.productId === pickerProductId)) return;
    const suggestedFlash = Math.max(100, Math.round(prod.sellingPrice * 0.8));
    const suggestedQty = Math.min(Math.max(1, prod.stockQuantity), 10);
    const nextItems = [
      ...items,
      {
        productId: prod.id,
        flashPrice: String(suggestedFlash),
        allocatedQty: String(suggestedQty),
        soldQty: 0,
      },
    ];
    setItems(nextItems);
    const nextUnused = products.find(
      (p) => p.stockQuantity > 0 && !nextItems.some((i) => i.productId === p.id),
    );
    setPickerProductId(nextUnused?.id || '');
  };

  const updateDraftItem = (idx: number, patch: Partial<DraftFlashItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const removeDraftItem = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!title.trim() || !startDate || !endDate || items.length === 0) {
      setNotice({
        type: 'err',
        text: 'Provide a campaign title, valid start/end times, and at least one product.',
      });
      return;
    }

    setBusy(true);
    try {
      const payload = {
        title: title.trim(),
        subtitle: subtitle.trim(),
        startDate: new Date(startDate).toISOString(),
        endDate: new Date(endDate).toISOString(),
        active,
        items: items.map((it, idx) => ({
          productId: it.productId,
          flashPrice: Number(it.flashPrice),
          allocatedQty: Number(it.allocatedQty),
          soldQty: it.soldQty,
          sortOrder: idx + 1,
        })),
      };
      const url = editingId ? `/api/admin/flash-sales/${editingId}` : '/api/admin/flash-sales';
      const method = editingId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: data.error || 'Failed to save flash sale campaign' });
        return;
      }
      await loadCampaigns();
      await onPublished();
      setFormOpen(false);
      setEditingId(null);
      setNotice({
        type: 'ok',
        text: editingId ? 'Flash sale campaign updated.' : 'Flash sale campaign created.',
      });
    } finally {
      setBusy(false);
    }
  };

  const toggleCampaignActive = async (camp: FlashSaleCampaign) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/flash-sales/${camp.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ active: !camp.active }),
      });
      if (res.ok) {
        await loadCampaigns();
        await onPublished();
      }
    } finally {
      setBusy(false);
    }
  };

  const endCampaignNow = async (camp: FlashSaleCampaign) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/flash-sales/${camp.id}/end`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.ok) {
        await loadCampaigns();
        await onPublished();
        setNotice({ type: 'ok', text: `Ended "${camp.title}" immediately.` });
      }
    } finally {
      setBusy(false);
    }
  };

  const deleteCampaign = async (camp: FlashSaleCampaign) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/flash-sales/${camp.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.ok) {
        await loadCampaigns();
        await onPublished();
        setNotice({ type: 'ok', text: `Deleted "${camp.title}".` });
      }
    } finally {
      setBusy(false);
    }
  };

  const nowMs = Date.now();

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#075C2A] flex items-center gap-2">
            <Zap className="w-5 h-5 text-[#D4AF37]" />
            <span>Flash Sales Manager</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Schedule limited-time Flash Sale campaigns, pick multiple catalogue products, cap promotional quantities, and monitor sold counts.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateForm}
          className="px-4 py-2 text-xs font-semibold green-cta rounded-lg inline-flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4 text-[#E8D5A3]" />
          New Flash Sale Campaign
        </button>
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-semibold ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {notice.text}
        </div>
      )}

      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border-2 border-[#D4AF37]/70 rounded-xl p-5 space-y-5 shadow-sm"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 className="text-sm font-bold text-[#075C2A]">
              {editingId ? 'Edit Flash Sale Campaign' : 'Create Flash Sale Campaign'}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="p-1 text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Campaign Title
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Midnight Power & Audio Flash Drop"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Subtitle / Offer Summary
              </label>
              <input
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="Short campaign headline shown above flash cards"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Start Date &amp; Time (Can schedule ahead)
              </label>
              <input
                type="datetime-local"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                End Date &amp; Time
              </label>
              <input
                type="datetime-local"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
            </div>

            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Campaign Enabled</span>
              </label>
            </div>
          </div>

          {/* Multi-Product Selector */}
          <div className="border-t border-slate-100 pt-4 space-y-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[240px]">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Add Catalogue Product to This Flash Sale
                </label>
                <select
                  value={pickerProductId}
                  onChange={(e) => setPickerProductId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">-- Choose available product --</option>
                  {availableForPicker.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatKES(p.sellingPrice)} · Stock: {p.stockQuantity})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={addProductToDraft}
                disabled={!pickerProductId}
                className="px-4 py-2 text-xs font-semibold bg-[#075C2A] text-[#E8D5A3] border border-[#D4AF37]/60 rounded-lg disabled:opacity-40"
              >
                + Add Product
              </button>
            </div>

            {items.length === 0 ? (
              <p className="text-xs text-slate-500 bg-[#F5F7F5] rounded-lg p-4 text-center border border-dashed border-slate-300">
                No products added to this flash sale campaign yet. Pick one or more catalogue products above.
              </p>
            ) : (
              <div className="space-y-2">
                {items.map((item, idx) => {
                  const prod = productsById.get(item.productId);
                  const compareRef = prod ? Math.max(prod.originalPrice || 0, prod.sellingPrice) : 0;
                  const flashP = Number(item.flashPrice) || 0;
                  const pct =
                    compareRef > 0 && flashP > 0 && flashP < compareRef
                      ? Math.round(((compareRef - flashP) / compareRef) * 100)
                      : 0;
                  return (
                    <div
                      key={item.productId}
                      className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center p-3 rounded-xl bg-[#F5F7F5] border border-slate-200"
                    >
                      <div className="md:col-span-5 flex items-center gap-3 min-w-0">
                        <ResilientImage
                          src={prod?.primaryImage || ''}
                          alt={prod?.name || 'Product'}
                          showAdminError
                          className="w-10 h-10 rounded-lg object-cover bg-white border border-slate-200 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {prod?.name || item.productId}
                          </p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            Normal: {formatKES(compareRef)} · Catalog Stock: {prod?.stockQuantity ?? 0}
                          </p>
                        </div>
                      </div>

                      <div className="md:col-span-3">
                        <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                          Flash Price (KES) {pct > 0 ? `· -${pct}%` : ''}
                        </label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={item.flashPrice}
                          onChange={(e) => updateDraftItem(idx, { flashPrice: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-white"
                        />
                      </div>

                      <div className="md:col-span-3">
                        <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                          Flash Qty Cap (Sold: {item.soldQty})
                        </label>
                        <input
                          type="number"
                          min={Math.max(1, item.soldQty)}
                          max={prod?.stockQuantity || 9999}
                          required
                          value={item.allocatedQty}
                          onChange={(e) => updateDraftItem(idx, { allocatedQty: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-white"
                        />
                      </div>

                      <div className="md:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => removeDraftItem(idx)}
                          disabled={item.soldQty > 0}
                          title={
                            item.soldQty > 0
                              ? 'Cannot remove product with recorded flash sales'
                              : 'Remove from campaign'
                          }
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg disabled:opacity-30"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-xs font-semibold border border-slate-200 rounded-lg text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 text-xs font-semibold green-cta rounded-lg inline-flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5 text-[#E8D5A3]" />
              {busy ? 'Saving...' : editingId ? 'Save Campaign' : 'Launch Flash Sale'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          Loading flash sale campaigns...
        </div>
      ) : campaigns.length === 0 ? (
        <div className="bg-white border border-dashed border-[#D4AF37]/70 rounded-xl p-10 text-center">
          <p className="text-sm font-bold text-[#075C2A] mb-1">No Flash Sale campaigns yet</p>
          <p className="text-xs text-slate-500 mb-4">
            Create timed multi-product flash drops with strict promotional stock limits.
          </p>
          <button
            type="button"
            onClick={openCreateForm}
            className="px-4 py-2 text-xs font-semibold green-cta rounded-lg"
          >
            Create Flash Sale Campaign
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {campaigns.map((camp) => {
            const status = getCampaignStatus(camp, nowMs);
            const totalAllocated = camp.items.reduce((s, i) => s + i.allocatedQty, 0);
            const totalSold = camp.items.reduce((s, i) => s + (i.soldQty || 0), 0);
            const promoRevenue = camp.items.reduce(
              (s, i) => s + i.flashPrice * (i.soldQty || 0),
              0,
            );

            return (
              <div
                key={camp.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden"
              >
                <div className="p-4 sm:p-5 bg-[#F5F7F5] border-b border-slate-200 flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${status.cls}`}
                      >
                        {status.label}
                      </span>
                      <h3 className="text-base font-bold text-[#075C2A]">{camp.title}</h3>
                    </div>
                    {camp.subtitle && <p className="text-xs text-slate-600">{camp.subtitle}</p>}
                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 pt-1">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
                        {new Date(camp.startDate).toLocaleString()} → {new Date(camp.endDate).toLocaleString()}
                      </span>
                      <span className="font-mono font-semibold text-slate-700 tabular-nums">
                        {totalSold}/{totalAllocated} flash units sold · Revenue: {formatKES(promoRevenue)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void toggleCampaignActive(camp)}
                      disabled={busy}
                      className="px-2.5 py-1.5 text-xs font-semibold border border-slate-200 bg-white rounded-lg hover:bg-slate-50 inline-flex items-center gap-1"
                    >
                      {camp.active ? (
                        <>
                          <Pause className="w-3.5 h-3.5" /> Pause
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5 text-[#16A629]" /> Activate
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(camp)}
                      className="px-2.5 py-1.5 text-xs font-semibold border border-slate-200 bg-white rounded-lg hover:bg-slate-50 inline-flex items-center gap-1"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Edit
                    </button>
                    {camp.active && new Date(camp.endDate).getTime() > nowMs && (
                      <button
                        type="button"
                        onClick={() => void endCampaignNow(camp)}
                        disabled={busy}
                        className="px-2.5 py-1.5 text-xs font-semibold border border-amber-300 bg-amber-50 text-amber-900 rounded-lg hover:bg-amber-100 inline-flex items-center gap-1"
                      >
                        <Square className="w-3.5 h-3.5" /> End Now
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void deleteCampaign(camp)}
                      disabled={busy}
                      className="p-1.5 text-red-600 border border-red-200 bg-white rounded-lg hover:bg-red-50"
                      title="Delete Campaign"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {camp.items.map((entry: FlashSaleProductEntry) => {
                    const prod = productsById.get(entry.productId);
                    const refPrice = prod ? Math.max(prod.originalPrice || 0, prod.sellingPrice) : 0;
                    const pct =
                      refPrice > entry.flashPrice
                        ? Math.round(((refPrice - entry.flashPrice) / refPrice) * 100)
                        : 0;
                    const sold = entry.soldQty || 0;
                    const remaining = Math.max(
                      0,
                      Math.min(prod?.stockQuantity ?? entry.allocatedQty, entry.allocatedQty - sold),
                    );
                    const pctSold =
                      entry.allocatedQty > 0
                        ? Math.min(100, Math.round((sold / entry.allocatedQty) * 100))
                        : 0;

                    return (
                      <div
                        key={entry.productId}
                        className="p-3 rounded-xl border border-slate-200 bg-white flex flex-col gap-2"
                      >
                        <div className="flex items-center gap-3">
                          <ResilientImage
                            src={prod?.primaryImage || ''}
                            alt={prod?.name || 'Product'}
                            showAdminError
                            className="w-12 h-12 rounded-lg object-cover bg-slate-100 border border-slate-200 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {prod?.name || entry.productId}
                            </p>
                            <div className="flex items-baseline gap-2 mt-0.5 tabular-nums">
                              <span className="text-xs font-bold text-[#075C2A]">
                                {formatKES(entry.flashPrice)}
                              </span>
                              {refPrice > 0 && (
                                <span className="text-[11px] text-slate-400 line-through">
                                  {formatKES(refPrice)}
                                </span>
                              )}
                              {pct > 0 && (
                                <span className="text-[11px] font-bold text-[#9A7815]">
                                  -{pct}%
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] tabular-nums">
                            <span className="text-slate-600">
                              Sold: <strong>{sold}</strong> / {entry.allocatedQty}
                            </span>
                            <span
                              className={`font-semibold ${
                                remaining === 0 ? 'text-red-600' : 'text-[#075C2A]'
                              }`}
                            >
                              {remaining === 0 ? 'SOLD OUT' : `${remaining} left`}
                            </span>
                          </div>
                          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#16A629] rounded-full transition-all"
                              style={{ width: `${pctSold}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
