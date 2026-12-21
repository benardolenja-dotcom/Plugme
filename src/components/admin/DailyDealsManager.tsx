import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clock,
  FolderOpen,
  Image as ImageIcon,
  Pause,
  Pencil,
  Play,
  Plus,
  Save,
  Tag,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { formatKES } from '../../lib/formatters';
import {
  ALLOWED_IMAGE_ACCEPT,
  broadcastStoreSync,
  isInvalidTransientUrl,
  uploadSingleFile,
} from '../../lib/mediaUpload';
import { MediaPickerModal } from './MediaPickerModal';
import { ResilientImage } from '../ResilientImage';
import type { AdminProduct, DailyDealItem } from '../../types';

function toLocalDateTimeInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function getDealStatus(deal: DailyDealItem, nowMs: number) {
  const startMs = new Date(deal.startDate).getTime();
  const endMs = new Date(deal.endDate).getTime();
  if (!Number.isNaN(endMs) && nowMs >= endMs) {
    return { label: 'Expired', cls: 'bg-slate-100 text-slate-600 border-slate-300' };
  }
  if (!deal.active) {
    return { label: 'Paused', cls: 'bg-amber-50 text-amber-800 border-amber-300' };
  }
  if (!Number.isNaN(startMs) && nowMs < startMs) {
    return { label: 'Scheduled', cls: 'bg-blue-50 text-blue-700 border-blue-200' };
  }
  return { label: 'Live', cls: 'bg-emerald-50 text-[#075C2A] border-[#16A629]/40' };
}

export const DailyDealsManager: React.FC<{
  adminToken: string;
  products: AdminProduct[];
  onPublished: () => Promise<void>;
}> = ({ adminToken, products, onPublished }) => {
  const [deals, setDeals] = useState<DailyDealItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploadingField, setUploadingField] = useState<'promoImage' | 'promoVideoUrl' | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [productId, setProductId] = useState('');
  const [dailyPrice, setDailyPrice] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [promoImage, setPromoImage] = useState('');
  const [promoVideoUrl, setPromoVideoUrl] = useState('');
  const [active, setActive] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);

  const loadDeals = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/daily-deals', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setDeals(data.dailyDeals || []);
      }
    } finally {
      setLoading(false);
    }
  }, [adminToken]);

  useEffect(() => {
    void loadDeals();
  }, [loadDeals]);

  const productsById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );

  const availableProducts = useMemo(() => {
    const usedIds = new Set(deals.filter((d) => d.id !== editingId).map((d) => d.productId));
    return products.filter((p) => !usedIds.has(p.id));
  }, [deals, editingId, products]);

  const selectedProduct = productsById.get(productId);
  const compareRef = selectedProduct
    ? Math.max(selectedProduct.originalPrice || 0, selectedProduct.sellingPrice)
    : 0;
  const parsedPrice = Number(dailyPrice) || 0;
  const computedDiscountPct =
    compareRef > 0 && parsedPrice > 0 && parsedPrice < compareRef
      ? Math.round(((compareRef - parsedPrice) / compareRef) * 100)
      : 0;

  const openCreateForm = () => {
    const defaultProd = availableProducts[0] || products[0];
    const now = new Date();
    const inOneDay = new Date(Date.now() + 24 * 3600000);
    setEditingId(null);
    setProductId(defaultProd?.id || '');
    setDailyPrice(
      defaultProd ? String(Math.max(100, Math.round(defaultProd.sellingPrice * 0.88))) : '',
    );
    setStartDate(toLocalDateTimeInput(now.toISOString()));
    setEndDate(toLocalDateTimeInput(inOneDay.toISOString()));
    setPromoImage('');
    setPromoVideoUrl('');
    setActive(true);
    setNotice(null);
    setFormOpen(true);
  };

  const openEditForm = (deal: DailyDealItem) => {
    setEditingId(deal.id);
    setProductId(deal.productId);
    setDailyPrice(String(deal.dailyPrice));
    setStartDate(toLocalDateTimeInput(deal.startDate));
    setEndDate(toLocalDateTimeInput(deal.endDate));
    setPromoImage(deal.promoImage || '');
    setPromoVideoUrl(deal.promoVideoUrl || '');
    setActive(deal.active);
    setNotice(null);
    setFormOpen(true);
  };

  const handleProductPick = (nextId: string) => {
    setProductId(nextId);
    if (!editingId) {
      const prod = productsById.get(nextId);
      if (prod) {
        setDailyPrice(String(Math.max(100, Math.round(prod.sellingPrice * 0.88))));
      }
    }
  };

  const handleMediaUpload = async (field: 'promoImage' | 'promoVideoUrl', file: File | null) => {
    if (!file) return;
    setUploadingField(field);
    setNotice(null);
    try {
      const uploaded = await uploadSingleFile({
        file,
        adminToken,
        folder: 'Daily Deals',
        allowVideo: field === 'promoVideoUrl',
      });
      if (field === 'promoImage') setPromoImage(uploaded.desktopUrl || uploaded.url);
      else setPromoVideoUrl(uploaded.url);
      setNotice({
        type: 'ok',
        text: `Uploaded ${file.name} (${uploaded.storageProvider === 'firebase' ? 'Firebase Storage' : 'Server Storage'}). Save the deal to apply it.`,
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Upload failed' });
    } finally {
      setUploadingField(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!productId || !dailyPrice || !startDate || !endDate) {
      setNotice({ type: 'err', text: 'Select a product, daily deal price, start date, and expiry date.' });
      return;
    }
    if (isInvalidTransientUrl(promoImage) || isInvalidTransientUrl(promoVideoUrl)) {
      setNotice({ type: 'err', text: 'Temporary browser blob or local device paths cannot be saved. Please re-upload.' });
      return;
    }

    setBusy(true);
    try {
      const payload = {
        productId,
        dailyPrice: Number(dailyPrice),
        promoImage: promoImage.trim(),
        promoVideoUrl: promoVideoUrl.trim(),
        startDate: new Date(startDate).toISOString(),
        endDate: new Date(endDate).toISOString(),
        active,
      };
      const url = editingId ? `/api/admin/daily-deals/${editingId}` : '/api/admin/daily-deals';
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
        setNotice({ type: 'err', text: data.error || 'Failed to save Daily Deal' });
        return;
      }
      broadcastStoreSync('daily_deals');
      await loadDeals();
      await onPublished();
      setFormOpen(false);
      setEditingId(null);
      setNotice({ type: 'ok', text: editingId ? 'Daily Deal updated.' : 'Daily Deal added to storefront.' });
    } finally {
      setBusy(false);
    }
  };

  const toggleDealActive = async (deal: DailyDealItem) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/daily-deals/${deal.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ active: !deal.active }),
      });
      if (res.ok) {
        broadcastStoreSync('daily_deals');
        await loadDeals();
        await onPublished();
      }
    } finally {
      setBusy(false);
    }
  };

  const moveDeal = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= deals.length) return;
    const next = [...deals];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    setDeals(next);
    const orderedIds = next.map((d) => d.id);
    await fetch('/api/admin/daily-deals/reorder', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ orderedIds }),
    });
    broadcastStoreSync('daily_deals');
    await onPublished();
  };

  const deleteDeal = async (deal: DailyDealItem) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/daily-deals/${deal.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.ok) {
        broadcastStoreSync('daily_deals');
        await loadDeals();
        await onPublished();
        setNotice({ type: 'ok', text: 'Daily Deal removed.' });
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
            <Tag className="w-5 h-5 text-[#D4AF37]" />
            <span>Daily Deals Manager</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Select catalogue products, assign discounted daily KES pricing, set expiry countdowns, and order the Daily Deals carousel.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateForm}
          className="px-4 py-2 text-xs font-semibold green-cta rounded-lg inline-flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4 text-[#E8D5A3]" />
          Add Product to Daily Deals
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
          className="bg-white border-2 border-[#D4AF37]/70 rounded-xl p-5 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 className="text-sm font-bold text-[#075C2A]">
              {editingId ? 'Edit Daily Deal' : 'Add Product to Daily Deals'}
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
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Catalogue Product
              </label>
              <select
                value={productId}
                onChange={(e) => handleProductPick(e.target.value)}
                disabled={Boolean(editingId)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white disabled:bg-slate-50"
              >
                <option value="">-- Choose a product --</option>
                {(editingId ? products : availableProducts).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.brand} · {formatKES(p.sellingPrice)} · Stock: {p.stockQuantity})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Daily Deal Price (KES)
              </label>
              <input
                type="number"
                min={1}
                required
                value={dailyPrice}
                onChange={(e) => setDailyPrice(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
              />
              {selectedProduct && (
                <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  Compare price: <span className="font-semibold">{formatKES(compareRef)}</span>
                  {computedDiscountPct > 0 ? (
                    <span className="ml-2 font-bold text-[#075C2A]">
                      ({computedDiscountPct}% OFF)
                    </span>
                  ) : (
                    <span className="ml-2 text-red-600">Must be below compare price</span>
                  )}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Start Date &amp; Time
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
                Expiry Date &amp; Time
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
                <span>Active on Storefront</span>
              </label>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Optional Promo Banner Image URL
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={promoImage}
                  onChange={(e) => setPromoImage(e.target.value)}
                  placeholder="Optional highlight image URL"
                  className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className="px-3 py-2 text-xs font-semibold bg-[#075C2A] text-[#E8D5A3] rounded-lg inline-flex items-center gap-1 shrink-0"
                >
                  <FolderOpen className="w-3.5 h-3.5" /> Library
                </button>
                <label className="px-3 py-2 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer inline-flex items-center gap-1 shrink-0">
                  <Upload className="w-3.5 h-3.5 text-[#075C2A]" />
                  <span>{uploadingField === 'promoImage' ? '...' : 'Upload'}</span>
                  <input
                    type="file"
                    accept={ALLOWED_IMAGE_ACCEPT}
                    className="hidden"
                    onChange={(e) => {
                      void handleMediaUpload('promoImage', e.target.files?.[0] || null);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              <MediaPickerModal
                open={pickerOpen}
                adminToken={adminToken}
                defaultFolder="Daily Deals"
                title="Select or Upload Daily Deal Promo Image"
                onClose={() => setPickerOpen(false)}
                onSelect={(sel) => setPromoImage(sel.url)}
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Optional Promo Video URL
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={promoVideoUrl}
                  onChange={(e) => setPromoVideoUrl(e.target.value)}
                  placeholder="Optional MP4/WebM promo video URL"
                  className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
                <label className="px-3 py-2 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer inline-flex items-center gap-1 shrink-0">
                  <Video className="w-3.5 h-3.5 text-[#075C2A]" />
                  <span>{uploadingField === 'promoVideoUrl' ? '...' : 'Upload Video'}</span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime"
                    className="hidden"
                    onChange={(e) =>
                      void handleMediaUpload('promoVideoUrl', e.target.files?.[0] || null)
                    }
                  />
                </label>
              </div>
            </div>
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
              {busy ? 'Saving...' : editingId ? 'Save Changes' : 'Create Daily Deal'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          Loading daily deals...
        </div>
      ) : deals.length === 0 ? (
        <div className="bg-white border border-dashed border-[#D4AF37]/70 rounded-xl p-10 text-center">
          <p className="text-sm font-bold text-[#075C2A] mb-1">No Daily Deals configured yet</p>
          <p className="text-xs text-slate-500 mb-4">
            Add products from your catalogue to showcase discounted Daily Deals on the storefront.
          </p>
          <button
            type="button"
            onClick={openCreateForm}
            className="px-4 py-2 text-xs font-semibold green-cta rounded-lg"
          >
            Add First Daily Deal
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#075C2A] text-[#E8D5A3] uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4">Order</th>
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4">Daily Pricing</th>
                  <th className="py-3 px-4">Stock</th>
                  <th className="py-3 px-4">Active Window</th>
                  <th className="py-3 px-4">Media</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {deals.map((deal, idx) => {
                  const prod = productsById.get(deal.productId);
                  const refPrice = prod ? Math.max(prod.originalPrice || 0, prod.sellingPrice) : 0;
                  const pct =
                    refPrice > deal.dailyPrice
                      ? Math.round(((refPrice - deal.dailyPrice) / refPrice) * 100)
                      : 0;
                  const status = getDealStatus(deal, nowMs);

                  return (
                    <tr key={deal.id} className="hover:bg-[#F5F7F5]/60">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <span className="font-mono font-bold text-slate-500 w-5">{idx + 1}</span>
                          <button
                            type="button"
                            onClick={() => void moveDeal(idx, -1)}
                            disabled={idx === 0}
                            aria-label="Move up"
                            className="p-1 rounded border border-slate-200 disabled:opacity-30 hover:bg-white"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void moveDeal(idx, 1)}
                            disabled={idx === deals.length - 1}
                            aria-label="Move down"
                            className="p-1 rounded border border-slate-200 disabled:opacity-30 hover:bg-white"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <ResilientImage
                            src={prod?.primaryImage || deal.promoImage || ''}
                            alt={prod?.name || 'Product'}
                            showAdminError
                            className="w-11 h-11 rounded-lg object-cover bg-slate-100 border border-slate-200 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 truncate max-w-[220px]">
                              {prod?.name || deal.productId}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {prod?.brand} · {prod?.sku}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap tabular-nums">
                        <p className="font-bold text-[#075C2A]">{formatKES(deal.dailyPrice)}</p>
                        {refPrice > 0 && (
                          <p className="text-[11px] text-slate-400">
                            <span className="line-through">{formatKES(refPrice)}</span>
                            {pct > 0 && (
                              <span className="ml-1.5 font-bold text-[#9A7815]">-{pct}%</span>
                            )}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap tabular-nums">
                        <span
                          className={`font-semibold ${
                            (prod?.stockQuantity || 0) <= 0 ? 'text-red-600' : 'text-slate-800'
                          }`}
                        >
                          {prod ? `${prod.stockQuantity} units` : '—'}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-[11px] text-slate-600">
                        <div className="flex items-center gap-1">
                          <Clock className="w-3 h-3 text-[#D4AF37]" />
                          <span>Ends {new Date(deal.endDate).toLocaleString()}</span>
                        </div>
                        <p className="text-slate-400 mt-0.5">
                          Starts {new Date(deal.startDate).toLocaleString()}
                        </p>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 text-slate-500">
                          {deal.promoImage && (
                            <span
                              title="Custom promo banner image attached"
                              className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 rounded text-[10px]"
                            >
                              <ImageIcon className="w-3 h-3 text-[#075C2A]" /> Img
                            </span>
                          )}
                          {deal.promoVideoUrl && (
                            <span
                              title="Promo video attached"
                              className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 rounded text-[10px]"
                            >
                              <Video className="w-3 h-3 text-[#075C2A]" /> Video
                            </span>
                          )}
                          {!deal.promoImage && !deal.promoVideoUrl && (
                            <span className="text-[11px] text-slate-400">Catalogue img</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-semibold ${status.cls}`}
                        >
                          {status.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void toggleDealActive(deal)}
                            disabled={busy}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700"
                            title={deal.active ? 'Pause Daily Deal' : 'Activate Daily Deal'}
                          >
                            {deal.active ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 text-[#16A629]" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditForm(deal)}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700"
                            title="Edit Daily Deal"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteDeal(deal)}
                            disabled={busy}
                            className="p-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-600"
                            title="Remove Daily Deal"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
