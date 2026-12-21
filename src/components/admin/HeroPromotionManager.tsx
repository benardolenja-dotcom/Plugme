import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Eye,
  FolderOpen,
  Monitor,
  Pause,
  Play,
  Plus,
  Save,
  Smartphone,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import { formatKES } from '../../lib/formatters';
import { syncWebsiteSettingsToFirestore } from '../../lib/firebase';
import {
  ALLOWED_IMAGE_ACCEPT,
  broadcastStoreSync,
  isInvalidTransientUrl,
  uploadSingleFile,
} from '../../lib/mediaUpload';
import { MediaPickerModal } from './MediaPickerModal';
import { ResilientImage } from '../ResilientImage';
import type { AdminProduct, HeroBanner, HeroCampaignType, WebsiteContent } from '../../types';

const CAMPAIGN_TYPES: HeroCampaignType[] = [
  'Daily Deals',
  'Weekly Offers',
  'Flash Sales',
  'New Arrivals',
  'Best Sellers',
  'Weekend Promotions',
  'Clearance Deals',
  'Special Product Campaigns',
];

function formatDateTimeLocal(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const HeroPromotionManager: React.FC<{
  adminToken: string;
  products: AdminProduct[];
  onPublished: () => Promise<void>;
}> = ({ adminToken, products, onPublished }) => {
  const [draft, setDraft] = useState<WebsiteContent | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [busy, setBusy] = useState(false);
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [mediaField, setMediaField] = useState<null | 'desktopImage' | 'mobileImage' | 'productImage' | 'videoUrl'>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadWebsite = async () => {
    const res = await fetch('/api/admin/website', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    if (!res.ok) return;
    const data = await res.json();
    setDraft(data.draft);
  };

  useEffect(() => {
    void loadWebsite();
  }, [adminToken]);

  if (!draft) return <p className="text-sm text-slate-500">Loading Hero &amp; Promotion Manager...</p>;

  const slides = draft.heroBanners || [];
  const activeSlide: HeroBanner | undefined = slides[Math.min(selectedIdx, Math.max(0, slides.length - 1))];

  const updateSlide = (idx: number, patch: Partial<HeroBanner>) => {
    const next = [...slides];
    next[idx] = { ...next[idx], ...patch };
    setDraft({ ...draft, heroBanners: next });
  };

  const addSlide = () => {
    const firstProd = products[0];
    const now = new Date();
    const inSevenDays = new Date(Date.now() + 7 * 86400000);
    const created: HeroBanner = {
      id: `hero-${Date.now()}`,
      campaignType: 'Daily Deals',
      title: firstProd ? firstProd.name : 'New Plug Me Hot Deal',
      subtitle: firstProd
        ? firstProd.shortDescription
        : 'Genuine electronics & accessories with official warranty and Nairobi dispatch.',
      badgeText: 'DAILY DEAL · LIMITED TIME',
      featuredProductId: firstProd?.id || '',
      productImage: firstProd?.primaryImage || '/src/assets/images/hero_power_charging_1797334106770.jpg',
      previousPrice: firstProd?.originalPrice || (firstProd ? Math.round(firstProd.sellingPrice * 1.15) : 0),
      discountedPrice: firstProd?.sellingPrice || 0,
      ctaText: 'Shop Now',
      ctaLink: firstProd ? `/product/${firstProd.slug}` : '/hot-deals',
      desktopImage: firstProd?.primaryImage || '/src/assets/images/hero_power_charging_1797334106770.jpg',
      mobileImage: firstProd?.primaryImage || '/src/assets/images/hero_power_charging_1797334106770.jpg',
      videoUrl: '',
      overlayOpacity: 0.54,
      startDate: now.toISOString(),
      endDate: inSevenDays.toISOString(),
      active: true,
      sortOrder: slides.length + 1,
    };
    const nextSlides = [...slides, created];
    setDraft({ ...draft, heroBanners: nextSlides });
    setSelectedIdx(nextSlides.length - 1);
  };

  const moveSlide = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= slides.length) return;
    const next = [...slides];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    setDraft({
      ...draft,
      heroBanners: next.map((b, i) => ({ ...b, sortOrder: i + 1 })),
    });
    setSelectedIdx(target);
  };

  const deleteSlide = (idx: number) => {
    const next = slides.filter((_, i) => i !== idx).map((b, i) => ({ ...b, sortOrder: i + 1 }));
    setDraft({ ...draft, heroBanners: next });
    setSelectedIdx((prev) => Math.max(0, Math.min(prev, next.length - 1)));
  };

  const handleLinkProduct = (idx: number, prodId: string) => {
    const prod = products.find((p) => p.id === prodId);
    if (!prod) {
      updateSlide(idx, { featuredProductId: '' });
      return;
    }
    const prevPrice = prod.originalPrice && prod.originalPrice > prod.sellingPrice ? prod.originalPrice : undefined;
    const pct = prevPrice ? Math.round(((prevPrice - prod.sellingPrice) / prevPrice) * 100) : 0;
    updateSlide(idx, {
      featuredProductId: prod.id,
      productImage: prod.primaryImage,
      previousPrice: prevPrice,
      discountedPrice: prod.sellingPrice,
      ctaLink: `/product/${prod.slug}`,
      badgeText: pct > 0 ? `SAVE ${pct}% · ${(slides[idx].campaignType || 'HOT DEAL').toUpperCase()}` : slides[idx].badgeText,
    });
  };

  const handleUploadMedia = async (
    idx: number,
    field: 'desktopImage' | 'mobileImage' | 'productImage' | 'videoUrl',
    file: File | null,
  ) => {
    if (!file) return;
    setUploadingField(`${idx}-${field}`);
    setNotice(null);
    try {
      const uploaded = await uploadSingleFile({
        file,
        adminToken,
        folder: field === 'productImage' ? 'Products' : 'Banners',
        allowVideo: field === 'videoUrl',
        objectPosition: 'center center',
      });
      const resolvedUrl =
        field === 'mobileImage'
          ? uploaded.mobileUrl || uploaded.url
          : uploaded.desktopUrl || uploaded.url;
      const nextSlides = [...slides];
      nextSlides[idx] = { ...nextSlides[idx], [field]: resolvedUrl };
      const nextDraft = { ...draft, heroBanners: nextSlides };
      setDraft(nextDraft);
      await fetch('/api/admin/website/draft', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(nextDraft),
      }).catch(() => {});
      setNotice({
        type: 'ok',
        text: uploaded.storageWarning
          ? `Uploaded ${file.name} (${uploaded.storageWarning}) and saved to Slide #${idx + 1} draft. Click Publish Live when ready.`
          : `Uploaded ${file.name} (${uploaded.storageProvider === 'firebase' ? 'Firebase Storage' : 'Server Storage'}) and saved to Slide #${idx + 1} draft. Click Publish Live when ready.`,
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Upload failed' });
    } finally {
      setUploadingField(null);
    }
  };

  const hasTransientSlideUrls = (): boolean =>
    (draft?.heroBanners || []).some(
      (b) =>
        isInvalidTransientUrl(b.desktopImage) ||
        isInvalidTransientUrl(b.mobileImage) ||
        isInvalidTransientUrl(b.productImage) ||
        isInvalidTransientUrl(b.videoUrl),
    );

  const saveDraft = async () => {
    if (hasTransientSlideUrls()) {
      setNotice({
        type: 'err',
        text: 'One or more slide fields use a temporary browser blob or local path. Re-upload the image first.',
      });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/website/draft', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(draft),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setNotice({ type: 'ok', text: 'Hero draft saved. Click Publish Live to update the storefront immediately.' });
      } else {
        setNotice({ type: 'err', text: data.error || 'Failed to save hero draft.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const publishNow = async () => {
    if (hasTransientSlideUrls()) {
      setNotice({
        type: 'err',
        text: 'One or more slide fields use a temporary browser blob or local path. Re-upload the image first.',
      });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const draftRes = await fetch('/api/admin/website/draft', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(draft),
      });
      if (!draftRes.ok) {
        const d = await draftRes.json().catch(() => ({}));
        setNotice({ type: 'err', text: d.error || 'Failed to save draft before publishing.' });
        return;
      }
      const pubRes = await fetch('/api/admin/website/publish', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (pubRes.ok) {
        const pubData = await pubRes.json().catch(() => ({}));
        if (pubData.published) {
          await syncWebsiteSettingsToFirestore(pubData.published as WebsiteContent).catch(() => {});
        }
        broadcastStoreSync('website');
        setNotice({ type: 'ok', text: 'PLUG ME HOT DEALS hero slider published live to storefront.' });
        await onPublished();
      } else {
        const pErr = await pubRes.json().catch(() => ({}));
        setNotice({ type: 'err', text: pErr.error || 'Failed to publish hero slider.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const computeSlideStatus = (b: HeroBanner) => {
    if (!b.active) return { label: 'Paused', tone: 'bg-slate-100 text-slate-700' };
    const now = Date.now();
    if (b.startDate && new Date(b.startDate).getTime() > now) {
      return { label: 'Scheduled', tone: 'bg-blue-50 text-blue-700' };
    }
    if (b.endDate && new Date(b.endDate).getTime() <= now) {
      return { label: 'Expired (Auto-hidden)', tone: 'bg-amber-50 text-amber-800' };
    }
    return { label: 'Live Eligible', tone: 'bg-emerald-50 text-[#075C2A]' };
  };

  const safeIdx = Math.min(selectedIdx, Math.max(0, slides.length - 1));

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#075C2A]">HERO &amp; PROMOTION MANAGER</h2>
          <p className="text-xs text-slate-600">
            Manage the unified <strong>PLUG ME HOT DEALS</strong> storefront slider: upload images/videos, schedule countdowns, link products, and publish live.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={addSlide}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-[#16A629] text-[#075C2A] rounded-lg hover:bg-emerald-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Hero Slide</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void saveDraft()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-slate-300 bg-white rounded-lg hover:bg-slate-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Draft</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void publishNow()}
            className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold green-cta rounded-lg"
          >
            <Check className="w-3.5 h-3.5 text-[#E8D5A3]" />
            <span>Publish Live</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`p-3 rounded-xl border text-xs ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Slide Selector + Editor Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Slide List */}
        <div className="xl:col-span-4 bg-white border border-slate-200 rounded-2xl p-4 space-y-3 h-fit">
          <h3 className="text-xs font-bold text-[#075C2A] uppercase tracking-wide">
            Carousel Slides ({slides.length})
          </h3>
          {slides.length === 0 ? (
            <p className="text-xs text-slate-500 p-4 border border-dashed border-slate-200 rounded-xl">
              No hero slides yet. Click &ldquo;Add Hero Slide&rdquo; to create your first campaign.
            </p>
          ) : (
            <div className="space-y-2">
              {slides.map((s, idx) => {
                const st = computeSlideStatus(s);
                const selected = idx === safeIdx;
                return (
                  <div
                    key={s.id}
                    onClick={() => setSelectedIdx(idx)}
                    className={`p-3 rounded-xl border cursor-pointer transition-colors ${
                      selected
                        ? 'border-[#16A629] bg-emerald-50/50 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className="text-[11px] font-bold text-[#075C2A]">#{idx + 1}</span>
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#075C2A] text-[#E8D5A3]">
                            {s.campaignType || 'Daily Deals'}
                          </span>
                          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${st.tone}`}>
                            {st.label}
                          </span>
                        </div>
                        <p className="text-xs font-bold text-slate-900 truncate">{s.title}</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => updateSlide(idx, { active: !s.active })}
                          className="p-1 border border-slate-200 rounded bg-white hover:bg-slate-50"
                          title={s.active ? 'Pause slide' : 'Activate slide'}
                        >
                          {s.active ? <Pause className="w-3 h-3 text-amber-700" /> : <Play className="w-3 h-3 text-[#16A629]" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSlide(idx, -1)}
                          className="p-1 border border-slate-200 rounded bg-white hover:bg-slate-50"
                          aria-label="Move up"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSlide(idx, 1)}
                          className="p-1 border border-slate-200 rounded bg-white hover:bg-slate-50"
                          aria-label="Move down"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteSlide(idx)}
                          className="p-1 border border-slate-200 rounded bg-white text-red-600 hover:bg-red-50"
                          aria-label="Delete slide"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Slide Configuration + Desktop/Mobile Live Preview */}
        {activeSlide && (
          <div className="xl:col-span-8 space-y-6">
            {/* Live Preview Box */}
            <div className="bg-white border-2 border-[#D4AF37]/70 rounded-2xl overflow-hidden">
              <div className="px-4 py-2.5 bg-[#075C2A] text-white flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-xs font-bold text-[#E8D5A3]">
                  <Eye className="w-3.5 h-3.5" />
                  LIVE STOREFRONT PREVIEW — PLUG ME HOT DEALS (SLIDE #{safeIdx + 1})
                </span>
                <div className="inline-flex items-center gap-1 bg-[#05441F] p-0.5 rounded-lg border border-white/15 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('desktop')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded ${
                      previewDevice === 'desktop' ? 'bg-[#16A629] text-white' : 'text-emerald-100'
                    }`}
                  >
                    <Monitor className="w-3 h-3" /> Desktop
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('mobile')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded ${
                      previewDevice === 'mobile' ? 'bg-[#16A629] text-white' : 'text-emerald-100'
                    }`}
                  >
                    <Smartphone className="w-3 h-3" /> Mobile
                  </button>
                </div>
              </div>

              <div className="p-4 bg-[#F5F7F5] flex justify-center">
                <div
                  className={`relative rounded-xl overflow-hidden bg-[#075C2A] text-white shadow-md transition-all ${
                    previewDevice === 'mobile' ? 'w-[340px] min-h-[420px]' : 'w-full min-h-[300px]'
                  }`}
                >
                  {activeSlide.videoUrl ? (
                    <video
                      src={activeSlide.videoUrl}
                      autoPlay
                      muted
                      loop
                      playsInline
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                  ) : (
                    <ResilientImage
                      src={
                        previewDevice === 'mobile'
                          ? activeSlide.mobileImage || activeSlide.desktopImage
                          : activeSlide.desktopImage
                      }
                      alt={activeSlide.title}
                      showAdminError
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                  )}
                  <div
                    className="absolute inset-0"
                    style={{
                      background:
                        'linear-gradient(95deg, rgba(7,92,42,0.94) 0%, rgba(7,92,42,0.78) 52%, rgba(7,92,42,0.22) 100%)',
                      opacity: Math.min(0.96, Math.max(0.55, activeSlide.overlayOpacity + 0.25)),
                    }}
                  />
                  <div
                    className={`relative p-6 flex ${
                      previewDevice === 'mobile'
                        ? 'flex-col gap-4'
                        : 'flex-row items-center justify-between gap-6 min-h-[300px]'
                    }`}
                  >
                    <div className="max-w-md space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 text-[10px] font-bold bg-[#05441F] text-[#E8D5A3] border border-[#D4AF37] rounded">
                          {activeSlide.badgeText || activeSlide.campaignType || 'HOT DEAL'}
                        </span>
                        {activeSlide.endDate && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono bg-black/35 text-[#E8D5A3] rounded">
                            <Clock className="w-3 h-3 text-[#D4AF37]" /> Ends {activeSlide.endDate.slice(0, 10)}
                          </span>
                        )}
                      </div>
                      <h4 className="text-xl font-bold leading-snug">{activeSlide.title}</h4>
                      <p className="text-xs text-emerald-100/90 line-clamp-3">{activeSlide.subtitle}</p>
                      {(activeSlide.discountedPrice || activeSlide.previousPrice) && (
                        <div className="flex items-baseline gap-2 pt-1">
                          {activeSlide.discountedPrice ? (
                            <span className="text-lg font-bold text-[#E8D5A3] tabular-nums">
                              {formatKES(activeSlide.discountedPrice)}
                            </span>
                          ) : null}
                          {activeSlide.previousPrice ? (
                            <span className="text-xs text-emerald-200/75 line-through tabular-nums">
                              {formatKES(activeSlide.previousPrice)}
                            </span>
                          ) : null}
                        </div>
                      )}
                      <span className="inline-block px-4 py-2 text-xs font-bold green-cta rounded-lg mt-1">
                        {activeSlide.ctaText || 'Shop Now'} →
                      </span>
                    </div>

                    {activeSlide.productImage && (
                      <div className="w-32 h-32 rounded-xl overflow-hidden border border-[#D4AF37]/70 bg-white/95 shrink-0 self-center">
                        <ResilientImage
                          src={activeSlide.productImage}
                          alt="Featured gadget"
                          showAdminError
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Edit Form */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Campaign Type</label>
                  <select
                    value={activeSlide.campaignType || 'Daily Deals'}
                    onChange={(e) => updateSlide(safeIdx, { campaignType: e.target.value as HeroCampaignType })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {CAMPAIGN_TYPES.map((ct) => (
                      <option key={ct} value={ct}>
                        {ct}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Link Featured Product (Auto-fills Image, Prices &amp; Link)
                  </label>
                  <select
                    value={activeSlide.featuredProductId || ''}
                    onChange={(e) => handleLinkProduct(safeIdx, e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Custom Campaign (No linked product)</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {formatKES(p.sellingPrice)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Promotional Heading *</label>
                  <input
                    type="text"
                    value={activeSlide.title}
                    onChange={(e) => updateSlide(safeIdx, { title: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Offer / Discount Badge</label>
                  <input
                    type="text"
                    value={activeSlide.badgeText || ''}
                    onChange={(e) => updateSlide(safeIdx, { badgeText: e.target.value })}
                    placeholder="e.g. SAVE 15% · FLASH SALE"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Promotional Description</label>
                  <textarea
                    rows={2}
                    value={activeSlide.subtitle}
                    onChange={(e) => updateSlide(safeIdx, { subtitle: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Previous Price (KES)</label>
                  <input
                    type="number"
                    min={0}
                    value={activeSlide.previousPrice || ''}
                    onChange={(e) =>
                      updateSlide(safeIdx, {
                        previousPrice: e.target.value ? Number(e.target.value) : undefined,
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Discounted Offer Price (KES)</label>
                  <input
                    type="number"
                    min={0}
                    value={activeSlide.discountedPrice || ''}
                    onChange={(e) =>
                      updateSlide(safeIdx, {
                        discountedPrice: e.target.value ? Number(e.target.value) : undefined,
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">CTA Button Label</label>
                  <input
                    type="text"
                    value={activeSlide.ctaText}
                    onChange={(e) => updateSlide(safeIdx, { ctaText: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Custom Destination Link</label>
                  <input
                    type="text"
                    value={activeSlide.ctaLink}
                    onChange={(e) => updateSlide(safeIdx, { ctaLink: e.target.value })}
                    placeholder="/product/... or /category/..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Publication Start Date</label>
                  <input
                    type="datetime-local"
                    value={formatDateTimeLocal(activeSlide.startDate)}
                    onChange={(e) =>
                      updateSlide(safeIdx, {
                        startDate: e.target.value ? new Date(e.target.value).toISOString() : undefined,
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Expiry Date (Auto-hides after expiry)</label>
                  <input
                    type="datetime-local"
                    value={formatDateTimeLocal(activeSlide.endDate)}
                    onChange={(e) =>
                      updateSlide(safeIdx, {
                        endDate: e.target.value ? new Date(e.target.value).toISOString() : undefined,
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {/* Media Upload Controls (Desktop Image, Mobile Image, Featured Product Cutout, Video) */}
              <div className="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Desktop Banner Image (URL or Upload)</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={activeSlide.desktopImage}
                      onChange={(e) => updateSlide(safeIdx, { desktopImage: e.target.value })}
                      className="flex-1 px-3 py-2 border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setMediaField('desktopImage')}
                      className="inline-flex items-center gap-1 px-2.5 py-2 bg-[#075C2A] text-[#E8D5A3] rounded-lg font-semibold shrink-0"
                    >
                      <FolderOpen className="w-3.5 h-3.5" /> Library
                    </button>
                    <label className="inline-flex items-center gap-1 px-3 py-2 bg-[#F5F7F5] border border-slate-300 rounded-lg cursor-pointer hover:border-[#16A629] font-semibold">
                      <Upload className="w-3.5 h-3.5 text-[#075C2A]" />
                      <span>{uploadingField === `${safeIdx}-desktopImage` ? '...' : 'Upload'}</span>
                      <input
                        type="file"
                        accept={ALLOWED_IMAGE_ACCEPT}
                        className="hidden"
                        onChange={(e) => {
                          void handleUploadMedia(safeIdx, 'desktopImage', e.target.files?.[0] || null);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Mobile Banner Image (URL or Upload)</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={activeSlide.mobileImage}
                      onChange={(e) => updateSlide(safeIdx, { mobileImage: e.target.value })}
                      className="flex-1 px-3 py-2 border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setMediaField('mobileImage')}
                      className="inline-flex items-center gap-1 px-2.5 py-2 bg-[#075C2A] text-[#E8D5A3] rounded-lg font-semibold shrink-0"
                    >
                      <FolderOpen className="w-3.5 h-3.5" /> Library
                    </button>
                    <label className="inline-flex items-center gap-1 px-3 py-2 bg-[#F5F7F5] border border-slate-300 rounded-lg cursor-pointer hover:border-[#16A629] font-semibold">
                      <Upload className="w-3.5 h-3.5 text-[#075C2A]" />
                      <span>{uploadingField === `${safeIdx}-mobileImage` ? '...' : 'Upload'}</span>
                      <input
                        type="file"
                        accept={ALLOWED_IMAGE_ACCEPT}
                        className="hidden"
                        onChange={(e) => {
                          void handleUploadMedia(safeIdx, 'mobileImage', e.target.files?.[0] || null);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Featured Product Image (URL or Upload)</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={activeSlide.productImage || ''}
                      onChange={(e) => updateSlide(safeIdx, { productImage: e.target.value })}
                      className="flex-1 px-3 py-2 border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setMediaField('productImage')}
                      className="inline-flex items-center gap-1 px-2.5 py-2 bg-[#075C2A] text-[#E8D5A3] rounded-lg font-semibold shrink-0"
                    >
                      <FolderOpen className="w-3.5 h-3.5" /> Library
                    </button>
                    <label className="inline-flex items-center gap-1 px-3 py-2 bg-[#F5F7F5] border border-slate-300 rounded-lg cursor-pointer hover:border-[#16A629] font-semibold">
                      <Upload className="w-3.5 h-3.5 text-[#075C2A]" />
                      <span>{uploadingField === `${safeIdx}-productImage` ? '...' : 'Upload'}</span>
                      <input
                        type="file"
                        accept={ALLOWED_IMAGE_ACCEPT}
                        className="hidden"
                        onChange={(e) => {
                          void handleUploadMedia(safeIdx, 'productImage', e.target.files?.[0] || null);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Promotional Video (.mp4 / .webm, max 20MB)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={activeSlide.videoUrl}
                      onChange={(e) => updateSlide(safeIdx, { videoUrl: e.target.value })}
                      placeholder="Optional video URL"
                      className="flex-1 px-3 py-2 border border-slate-300 rounded-lg"
                    />
                    <label className="inline-flex items-center gap-1 px-3 py-2 bg-[#F5F7F5] border border-slate-300 rounded-lg cursor-pointer hover:border-[#16A629] font-semibold">
                      <Video className="w-3.5 h-3.5 text-[#075C2A]" />
                      <span>{uploadingField === `${safeIdx}-videoUrl` ? '...' : 'Upload'}</span>
                      <input
                        type="file"
                        accept="video/mp4,video/webm,video/quicktime"
                        className="hidden"
                        onChange={(e) => void handleUploadMedia(safeIdx, 'videoUrl', e.target.files?.[0] || null)}
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
                <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeSlide.active}
                    onChange={(e) => updateSlide(safeIdx, { active: e.target.checked })}
                  />
                  <span>Slide Active (uncheck to pause without deleting)</span>
                </label>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-slate-600">Scrim Opacity ({activeSlide.overlayOpacity.toFixed(2)})</span>
                  <input
                    type="range"
                    min={0.2}
                    max={0.85}
                    step={0.05}
                    value={activeSlide.overlayOpacity}
                    onChange={(e) => updateSlide(safeIdx, { overlayOpacity: Number(e.target.value) })}
                    className="accent-[#16A629]"
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      <MediaPickerModal
        open={Boolean(mediaField)}
        adminToken={adminToken}
        defaultFolder={mediaField === 'productImage' ? 'Products' : 'Banners'}
        allowVideo={mediaField === 'videoUrl'}
        title="Pick or Upload Hero Banner Media"
        onClose={() => setMediaField(null)}
        onSelect={async (sel) => {
          if (!mediaField) return;
          const nextSlides = [...slides];
          nextSlides[safeIdx] = { ...nextSlides[safeIdx], [mediaField]: sel.url };
          const nextDraft = { ...draft, heroBanners: nextSlides };
          setDraft(nextDraft);
          await fetch('/api/admin/website/draft', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${adminToken}`,
            },
            body: JSON.stringify(nextDraft),
          }).catch(() => {});
          setNotice({ type: 'ok', text: `Saved "${sel.url}" to Slide #${safeIdx + 1} draft.` });
        }}
      />
    </div>
  );
};
