import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Eye, FolderOpen, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { syncWebsiteSettingsToFirestore } from '../../lib/firebase';
import { broadcastStoreSync, isInvalidTransientUrl } from '../../lib/mediaUpload';
import type { HeroBanner, WebsiteContent } from '../../types';
import { MediaPickerModal } from './MediaPickerModal';

export const WebsiteEditorSection: React.FC<{
  adminToken: string;
  onPublished: () => Promise<void>;
}> = ({ adminToken, onPublished }) => {
  const [draft, setDraft] = useState<WebsiteContent | null>(null);
  const [versions, setVersions] = useState<Array<{ id: string; savedAt: string; actor: string }>>([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [heroMediaTarget, setHeroMediaTarget] = useState<{
    idx: number;
    field: 'desktopImage' | 'mobileImage';
  } | null>(null);

  const loadWebsite = async () => {
    const res = await fetch('/api/admin/website', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    if (!res.ok) return;
    const data = await res.json();
    setDraft(data.draft);
    setVersions(data.versions || []);
  };

  useEffect(() => {
    void loadWebsite();
  }, [adminToken]);

  if (!draft) return <p className="text-sm text-slate-500">Loading Website Editor...</p>;

  const hasTransientBannerUrls = (): boolean =>
    (draft?.heroBanners || []).some(
      (b) =>
        isInvalidTransientUrl(b.desktopImage) ||
        isInvalidTransientUrl(b.mobileImage) ||
        isInvalidTransientUrl(b.videoUrl) ||
        isInvalidTransientUrl(b.productImage),
    );

  const saveDraft = async () => {
    if (hasTransientBannerUrls()) {
      setStatusMsg('Error: Hero banners contain temporary blob or local paths. Upload or pick from Media Library.');
      return;
    }
    setBusy(true);
    setStatusMsg('');
    try {
      const res = await fetch('/api/admin/website/draft', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(draft),
      });
      if (res.ok) setStatusMsg('Draft saved. Preview or Publish Changes when ready.');
    } finally {
      setBusy(false);
    }
  };

  const publishChanges = async () => {
    if (hasTransientBannerUrls()) {
      setStatusMsg('Error: Hero banners contain temporary blob or local paths. Upload or pick from Media Library.');
      return;
    }
    setBusy(true);
    setStatusMsg('');
    try {
      const dRes = await fetch('/api/admin/website/draft', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(draft),
      });
      if (!dRes.ok) {
        const dErr = await dRes.json().catch(() => ({}));
        setStatusMsg(dErr.error || 'Could not save draft before publishing.');
        return;
      }
      const res = await fetch('/api/admin/website/publish', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setVersions(data.versions || []);
        if (data.published) {
          await syncWebsiteSettingsToFirestore(data.published as WebsiteContent).catch(() => {});
        }
        broadcastStoreSync('website');
        setStatusMsg('Website changes published live to storefront.');
        await onPublished();
      }
    } finally {
      setBusy(false);
    }
  };

  const restoreVersion = async (versionId: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/website/restore/${versionId}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setDraft(data.draft);
        if (data.published) {
          await syncWebsiteSettingsToFirestore(data.published as WebsiteContent).catch(() => {});
        }
        broadcastStoreSync('website');
        setStatusMsg('Restored previous version.');
        await onPublished();
      }
    } finally {
      setBusy(false);
    }
  };

  const moveBanner = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= draft.heroBanners.length) return;
    const list = [...draft.heroBanners];
    const [item] = list.splice(idx, 1);
    list.splice(nextIdx, 0, item);
    setDraft({
      ...draft,
      heroBanners: list.map((b, i) => ({ ...b, sortOrder: i + 1 })),
    });
  };

  const addBanner = () => {
    const newBanner: HeroBanner = {
      id: `hero-${Date.now()}`,
      title: 'New Electronics Campaign',
      subtitle: 'Discover genuine tech essentials stocked in Nairobi.',
      ctaText: 'Shop Now',
      ctaLink: '/shop',
      desktopImage: '/src/assets/images/hero_smartphones_flagship_1797334107300.jpg',
      mobileImage: '/src/assets/images/hero_smartphones_flagship_1797334107300.jpg',
      videoUrl: '',
      overlayOpacity: 0.55,
      active: true,
      sortOrder: draft.heroBanners.length + 1,
    };
    setDraft({ ...draft, heroBanners: [...draft.heroBanners, newBanner] });
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Visual Website Editor</h2>
          <p className="text-xs text-slate-500">
            Customize colors, fonts, announcements, 5 hero banners, layout, and storefront sections.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={saveDraft}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-slate-300 bg-white rounded-lg hover:bg-slate-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Draft</span>
          </button>
          <button
            type="button"
            onClick={() => setPreviewOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-[#16A629] text-[#075C2A] rounded-lg hover:bg-emerald-50"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{previewOpen ? 'Hide Preview' : 'Preview'}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={publishChanges}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold green-cta rounded-lg"
          >
            <Check className="w-3.5 h-3.5 text-[#E8D5A3]" />
            <span>Publish Changes</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs rounded-xl">
          {statusMsg}
        </div>
      )}

      {previewOpen && (
        <div className="border-2 border-[#D4AF37] rounded-2xl overflow-hidden bg-white">
          <div
            className="px-6 py-4 text-white flex items-center justify-between"
            style={{ backgroundColor: draft.theme.secondaryColor || '#075C2A' }}
          >
            <span className="font-bold">{draft.logoText}</span>
            <span className="text-xs" style={{ color: draft.theme.accentColor }}>
              {draft.announcementMessages[0]}
            </span>
          </div>
          <div
            className="p-8 text-white relative"
            style={{ backgroundColor: draft.theme.secondaryColor || '#075C2A' }}
          >
            <p className="text-xs font-bold mb-1" style={{ color: draft.theme.accentColor }}>
              {draft.slogan}
            </p>
            <h3 className="text-2xl font-bold mb-2">{draft.heroBanners[0]?.title}</h3>
            <p className="text-sm text-emerald-100 mb-4">{draft.heroBanners[0]?.subtitle}</p>
            <span
              className={`inline-block px-4 py-2 text-xs font-bold text-white border ${draft.theme.buttonRadius}`}
              style={{
                backgroundColor: draft.theme.primaryColor || '#16A629',
                borderColor: draft.theme.accentColor || '#D4AF37',
              }}
            >
              {draft.heroBanners[0]?.ctaText}
            </span>
          </div>
        </div>
      )}

      {/* Theme & Layout */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-[#075C2A]">Brand Theme, Fonts &amp; Layout</h3>
          <button
            type="button"
            onClick={() =>
              setDraft({
                ...draft,
                theme: {
                  ...draft.theme,
                  primaryColor: '#16A629',
                  secondaryColor: '#075C2A',
                  accentColor: '#D4AF37',
                  backgroundColor: '#F5F7F5',
                  textColor: '#1F2923',
                  headerStyle: 'forest',
                  footerStyle: 'forest',
                },
              })
            }
            className="px-3 py-1.5 text-xs font-semibold bg-[#F5F7F5] text-[#075C2A] border border-[#D4AF37]/70 rounded-lg hover:bg-emerald-50"
          >
            Apply Official Green &amp; Gold Palette
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Vibrant Green</label>
            <input
              type="color"
              value={draft.theme.primaryColor}
              onChange={(e) =>
                setDraft({ ...draft, theme: { ...draft.theme, primaryColor: e.target.value } })
              }
              className="w-full h-9 rounded border border-slate-200"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Forest Green</label>
            <input
              type="color"
              value={draft.theme.secondaryColor}
              onChange={(e) =>
                setDraft({ ...draft, theme: { ...draft.theme, secondaryColor: e.target.value } })
              }
              className="w-full h-9 rounded border border-slate-200"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Metallic Gold</label>
            <input
              type="color"
              value={draft.theme.accentColor}
              onChange={(e) =>
                setDraft({ ...draft, theme: { ...draft.theme, accentColor: e.target.value } })
              }
              className="w-full h-9 rounded border border-slate-200"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Header Style</label>
            <select
              value={draft.theme.headerStyle}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  theme: { ...draft.theme, headerStyle: e.target.value as 'forest' | 'white' },
                })
              }
              className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-white"
            >
              <option value="forest">Forest Green</option>
              <option value="white">Crisp White</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Product Columns</label>
            <select
              value={draft.theme.productColumns}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  theme: { ...draft.theme, productColumns: Number(e.target.value) as 3 | 4 },
                })
              }
              className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-white"
            >
              <option value={4}>4 Columns</option>
              <option value={3}>3 Columns</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Announcement Messages (one per line)</label>
            <textarea
              rows={4}
              value={draft.announcementMessages.join('\n')}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  announcementMessages: e.target.value.split('\n').filter(Boolean),
                })
              }
              className="w-full px-3 py-2 border border-slate-200 rounded-lg"
            />
          </div>
          <div className="space-y-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Store Logo Text</label>
              <input
                type="text"
                value={draft.logoText}
                onChange={(e) => setDraft({ ...draft, logoText: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Slogan</label>
              <input
                type="text"
                value={draft.slogan}
                onChange={(e) => setDraft({ ...draft, slogan: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Hero Banners Editor */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            Hero Banner Slider ({draft.heroBanners.length} slides)
          </h3>
          <button
            type="button"
            onClick={addBanner}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#075C2A] text-white rounded-lg hover:bg-[#16A629] transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Banner</span>
          </button>
        </div>

        <div className="space-y-4">
          {draft.heroBanners.map((b, idx) => (
            <div key={b.id} className="p-4 border border-slate-200 rounded-xl space-y-3 text-xs bg-slate-50/50">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">Slide #{idx + 1}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => moveBanner(idx, -1)}
                    className="p-1 border border-slate-200 rounded bg-white"
                    aria-label="Move up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveBanner(idx, 1)}
                    className="p-1 border border-slate-200 rounded bg-white"
                    aria-label="Move down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        heroBanners: draft.heroBanners.filter((x) => x.id !== b.id),
                      })
                    }
                    className="p-1 text-red-600 hover:bg-red-50 rounded"
                    aria-label="Delete banner"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={b.title}
                  onChange={(e) => {
                    const next = [...draft.heroBanners];
                    next[idx] = { ...b, title: e.target.value };
                    setDraft({ ...draft, heroBanners: next });
                  }}
                  placeholder="Heading"
                  className="px-3 py-2 bg-white border border-slate-200 rounded-lg"
                />
                <input
                  type="text"
                  value={b.ctaText}
                  onChange={(e) => {
                    const next = [...draft.heroBanners];
                    next[idx] = { ...b, ctaText: e.target.value };
                    setDraft({ ...draft, heroBanners: next });
                  }}
                  placeholder="CTA Button Text"
                  className="px-3 py-2 bg-white border border-slate-200 rounded-lg"
                />
                <input
                  type="text"
                  value={b.subtitle}
                  onChange={(e) => {
                    const next = [...draft.heroBanners];
                    next[idx] = { ...b, subtitle: e.target.value };
                    setDraft({ ...draft, heroBanners: next });
                  }}
                  placeholder="Subheading"
                  className="px-3 py-2 bg-white border border-slate-200 rounded-lg md:col-span-2"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={b.desktopImage}
                    onChange={(e) => {
                      const next = [...draft.heroBanners];
                      next[idx] = { ...b, desktopImage: e.target.value };
                      setDraft({ ...draft, heroBanners: next });
                    }}
                    placeholder="Desktop Image URL"
                    className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => setHeroMediaTarget({ idx, field: 'desktopImage' })}
                    className="inline-flex items-center gap-1 px-2.5 py-2 bg-[#075C2A] text-white rounded-lg hover:bg-[#16A629] shrink-0"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[#E8D5A3]" />
                    <span>Library</span>
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={b.mobileImage}
                    onChange={(e) => {
                      const next = [...draft.heroBanners];
                      next[idx] = { ...b, mobileImage: e.target.value };
                      setDraft({ ...draft, heroBanners: next });
                    }}
                    placeholder="Mobile Image URL"
                    className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => setHeroMediaTarget({ idx, field: 'mobileImage' })}
                    className="inline-flex items-center gap-1 px-2.5 py-2 bg-[#075C2A] text-white rounded-lg hover:bg-[#16A629] shrink-0"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[#E8D5A3]" />
                    <span>Library</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={b.videoUrl}
                  onChange={(e) => {
                    const next = [...draft.heroBanners];
                    next[idx] = { ...b, videoUrl: e.target.value };
                    setDraft({ ...draft, heroBanners: next });
                  }}
                  placeholder="Optional Video Background URL (.mp4)"
                  className="px-3 py-2 bg-white border border-slate-200 rounded-lg"
                />
                <input
                  type="text"
                  value={b.ctaLink}
                  onChange={(e) => {
                    const next = [...draft.heroBanners];
                    next[idx] = { ...b, ctaLink: e.target.value };
                    setDraft({ ...draft, heroBanners: next });
                  }}
                  placeholder="Custom Link (e.g. /category/power-charging)"
                  className="px-3 py-2 bg-white border border-slate-200 rounded-lg"
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Homepage Sections Visibility & Version Restore */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-slate-900">Homepage Sections Visibility</h3>
          <div className="grid grid-cols-2 gap-2">
            {Object.entries(draft.sectionsVisibility).map(([key, val]) => (
              <label key={key} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={val}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      sectionsVisibility: { ...draft.sectionsVisibility, [key]: e.target.checked },
                    })
                  }
                />
                <span>{key.replace('show', '')}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-slate-900">Version History &amp; Restore</h3>
          {versions.length === 0 ? (
            <p className="text-slate-500">Published snapshots appear here so you can restore anytime.</p>
          ) : (
            <div className="space-y-2 max-h-44 overflow-y-auto">
              {versions.map((v) => (
                <div key={v.id} className="flex items-center justify-between p-2 border border-slate-100 rounded-lg">
                  <div>
                    <p className="font-semibold text-slate-800">{new Date(v.savedAt).toLocaleString()}</p>
                    <p className="text-slate-500">By {v.actor}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void restoreVersion(v.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 rounded hover:bg-slate-50 font-semibold"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Restore</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <MediaPickerModal
        open={heroMediaTarget !== null}
        adminToken={adminToken}
        defaultFolder="Banners"
        title={
          heroMediaTarget?.field === 'mobileImage'
            ? 'Select or Upload Mobile Hero Image'
            : 'Select or Upload Desktop Hero Image'
        }
        initialCropUrl={
          heroMediaTarget
            ? draft.heroBanners[heroMediaTarget.idx]?.[heroMediaTarget.field]
            : undefined
        }
        onClose={() => setHeroMediaTarget(null)}
        onSelect={async (res) => {
          if (!heroMediaTarget) return;
          const next = [...draft.heroBanners];
          const current = next[heroMediaTarget.idx];
          if (current) {
            next[heroMediaTarget.idx] = {
              ...current,
              [heroMediaTarget.field]:
                heroMediaTarget.field === 'mobileImage'
                  ? res.mobileUrl || res.url
                  : res.desktopUrl || res.url,
            };
            const nextDraft = { ...draft, heroBanners: next };
            setDraft(nextDraft);
            await fetch('/api/admin/website/draft', {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${adminToken}`,
              },
              body: JSON.stringify(nextDraft),
            }).catch(() => {});
          }
          setHeroMediaTarget(null);
        }}
      />
    </div>
  );
};
