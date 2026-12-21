import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Check,
  Cloud,
  Copy,
  Crop,
  Eye,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Link2,
  Monitor,
  Plus,
  RefreshCw,
  Save,
  Search,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PlugMeLogo } from '../PlugMeLogo';
import { ResilientImage } from '../ResilientImage';
import { MediaPickerModal, type MediaSelectionResult } from './MediaPickerModal';
import {
  auth,
  checkIsFirebaseAdminUser,
  signInCustomerWithGoogle,
  signOutFirebaseUser,
  syncBlogPostToFirestore,
  syncCategoryToFirestore,
  syncProductToFirestore,
  syncWebsiteSettingsToFirestore,
} from '../../lib/firebase';
import {
  ALLOWED_MEDIA_ACCEPT,
  broadcastStoreSync,
  isInvalidTransientUrl,
  uploadSingleFile,
} from '../../lib/mediaUpload';
import type {
  AdminProduct,
  BlogPost,
  Category,
  DailyDealItem,
  MediaAsset,
  MediaFolder,
  WebsiteContent,
} from '../../types';

const FOLDERS: MediaFolder[] = [
  'Logos',
  'Banners',
  'Products',
  'Categories',
  'Daily Deals',
  'Flash Sales',
  'Blog',
  'Pages',
  'Backgrounds',
];

type WebsiteMediaSlotKey =
  | 'desktopLogoUrl'
  | 'mobileLogoUrl'
  | 'dailyDealsBannerImage'
  | 'flashSalesBannerImage'
  | 'bestSellersBannerImage'
  | 'newArrivalsBannerImage'
  | 'featuredProductsBannerImage'
  | 'announcementBannerImage'
  | 'promoPopupBannerImage'
  | 'aboutPageImage'
  | 'contactPageImage'
  | 'siteBackgroundImage'
  | 'footerPromoBannerImage';

interface MediaSlotDefinition {
  key: WebsiteMediaSlotKey;
  label: string;
  whereUsed: string;
  folder: MediaFolder;
  isLogo?: boolean;
  recommendedSize: string;
}

const WEBSITE_SLOTS: MediaSlotDefinition[] = [
  {
    key: 'desktopLogoUrl',
    label: 'Official Logo — Desktop',
    whereUsed: 'Storefront Header (Desktop), Footer, & Admin Brand Bar',
    folder: 'Logos',
    isLogo: true,
    recommendedSize: 'Transparent PNG or SVG · Height ~36–48px displayed',
  },
  {
    key: 'mobileLogoUrl',
    label: 'Official Logo — Mobile',
    whereUsed: 'Storefront Header on Mobile Screens (< 768px)',
    folder: 'Logos',
    isLogo: true,
    recommendedSize: 'Transparent PNG or SVG · Compact horizontal or mark',
  },
  {
    key: 'dailyDealsBannerImage',
    label: 'Daily Deals Section Banner',
    whereUsed: 'Homepage Daily Deals Header & /daily-deals Page',
    folder: 'Daily Deals',
    recommendedSize: '16:9 Widescreen Banner (1600×900)',
  },
  {
    key: 'flashSalesBannerImage',
    label: 'Flash Sales Section Banner',
    whereUsed: 'Homepage Flash Sales Header & /flash-sales Page',
    folder: 'Flash Sales',
    recommendedSize: '16:9 Widescreen Banner (1600×900)',
  },
  {
    key: 'bestSellersBannerImage',
    label: 'Best Sellers Banner',
    whereUsed: 'Homepage Best Sellers Showcase & /best-sellers Page',
    folder: 'Banners',
    recommendedSize: '16:9 Showcase Banner',
  },
  {
    key: 'newArrivalsBannerImage',
    label: 'New Arrivals Banner',
    whereUsed: 'Homepage New Arrivals Header & /new-arrivals Page',
    folder: 'Banners',
    recommendedSize: '16:9 Showcase Banner',
  },
  {
    key: 'featuredProductsBannerImage',
    label: 'Featured Products Banner',
    whereUsed: 'Homepage Featured Products Section',
    folder: 'Banners',
    recommendedSize: '16:9 Showcase Banner',
  },
  {
    key: 'announcementBannerImage',
    label: 'Announcement Promo Strip Image',
    whereUsed: 'Top Storefront Promotional Announcement Strip',
    folder: 'Banners',
    recommendedSize: 'Wide Horizontal Strip (1400×240)',
  },
  {
    key: 'promoPopupBannerImage',
    label: 'Promotional Pop-Up Banner',
    whereUsed: 'First-visit Promotional Modal Overlay (dismissible)',
    folder: 'Banners',
    recommendedSize: '4:3 or 16:9 Promotional Graphic',
  },
  {
    key: 'aboutPageImage',
    label: 'About Us Page Image',
    whereUsed: '/about Company Story Hero Card',
    folder: 'Pages',
    recommendedSize: '16:9 High-Resolution Team / Nairobi Store Photo',
  },
  {
    key: 'contactPageImage',
    label: 'Contact Us Page Image',
    whereUsed: '/contact Support & Location Card',
    folder: 'Pages',
    recommendedSize: '16:9 Storefront / Support Desk Photo',
  },
  {
    key: 'siteBackgroundImage',
    label: 'Website Background Texture / Image',
    whereUsed: 'Subtle Storefront Page Backdrop Layer',
    folder: 'Backgrounds',
    recommendedSize: 'Subtle Pattern or Wide Background',
  },
  {
    key: 'footerPromoBannerImage',
    label: 'Footer Promotional Strip Image',
    whereUsed: 'Above Main Green & Gold Footer',
    folder: 'Banners',
    recommendedSize: 'Wide Footer Banner (1600×320)',
  },
];

type ActivePickerTarget =
  | { kind: 'slot'; slot: MediaSlotDefinition; cropUrl?: string }
  | { kind: 'hero-desktop'; index: number; cropUrl?: string }
  | { kind: 'hero-mobile'; index: number; cropUrl?: string }
  | { kind: 'hero-video'; index: number }
  | { kind: 'product'; product: AdminProduct; cropUrl?: string }
  | { kind: 'category-banner'; category: Category; cropUrl?: string }
  | { kind: 'category-icon'; category: Category; cropUrl?: string }
  | { kind: 'blog'; post: BlogPost; cropUrl?: string }
  | { kind: 'daily-deal'; deal: DailyDealItem; productName: string; cropUrl?: string };

export const WebsiteMediaManager: React.FC<{
  adminToken: string;
  products: AdminProduct[];
  categories: Category[];
  blogPosts: BlogPost[];
  onPublished: () => Promise<void>;
}> = ({ adminToken, products, categories, blogPosts, onPublished }) => {
  const [activeTab, setActiveTab] = useState<'sections' | 'catalogue' | 'library'>('sections');
  const [draft, setDraft] = useState<WebsiteContent | null>(null);
  const [dailyDeals, setDailyDeals] = useState<DailyDealItem[]>([]);
  const [mediaAssets, setMediaAssets] = useState<MediaAsset[]>([]);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [showLivePreview, setShowLivePreview] = useState(true);
  const [folderFilter, setFolderFilter] = useState<MediaFolder | 'ALL'>('ALL');
  const [librarySearch, setLibrarySearch] = useState('');
  const [bulkUploadFolder, setBulkUploadFolder] = useState<MediaFolder>('Banners');
  const [draggingLibrary, setDraggingLibrary] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<ActivePickerTarget | null>(null);
  const [replacingAsset, setReplacingAsset] = useState<MediaAsset | null>(null);
  const [previewAsset, setPreviewAsset] = useState<MediaAsset | null>(null);
  const [copiedAssetId, setCopiedAssetId] = useState<string | null>(null);
  const [assignAsset, setAssignAsset] = useState<MediaAsset | null>(null);
  const [assignTarget, setAssignTarget] = useState<string>('desktopLogoUrl');
  const [assignPublishNow, setAssignPublishNow] = useState<boolean>(true);
  const [firebaseAdminActive, setFirebaseAdminActive] = useState(false);
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadAllMediaState = useCallback(async () => {
    const headers = { Authorization: `Bearer ${adminToken}` };
    const [webRes, medRes, ddRes] = await Promise.all([
      fetch('/api/admin/website', { headers }),
      fetch('/api/admin/media', { headers }),
      fetch('/api/admin/daily-deals', { headers }),
    ]);
    if (webRes.ok) {
      const w = await webRes.json();
      setDraft(w.draft);
    }
    if (medRes.ok) {
      const m = await medRes.json();
      setMediaAssets(m.media || []);
    }
    if (ddRes.ok) {
      const d = await ddRes.json();
      setDailyDeals(d.dailyDeals || []);
    }
  }, [adminToken]);

  useEffect(() => {
    void loadAllMediaState();
  }, [loadAllMediaState]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setGoogleEmail(user?.email || null);
      void checkIsFirebaseAdminUser().then(setFirebaseAdminActive);
    });
    return unsub;
  }, []);

  const handleToggleCloudSync = async () => {
    setNotice(null);
    try {
      if (firebaseAdminActive || googleEmail) {
        await signOutFirebaseUser();
        setFirebaseAdminActive(false);
        setGoogleEmail(null);
        setNotice({ type: 'ok', text: 'Disconnected Firebase Cloud Sync. Server persistent uploads remain active.' });
      } else {
        const cred = await signInCustomerWithGoogle();
        const isAdmin = await checkIsFirebaseAdminUser();
        setGoogleEmail(cred.user.email || null);
        setFirebaseAdminActive(isAdmin);
        setNotice({
          type: isAdmin ? 'ok' : 'err',
          text: isAdmin
            ? `Connected verified owner (${cred.user.email}) for Firebase Storage & Firestore live sync.`
            : `Signed in as ${cred.user.email}, which is not listed as the Firebase owner account. Server uploads remain active.`,
        });
      }
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Google Cloud Sync connection cancelled.' });
    }
  };

  const draftHasTransientUrls = (content: WebsiteContent): boolean => {
    for (const slot of WEBSITE_SLOTS) {
      if (isInvalidTransientUrl(content[slot.key])) return true;
    }
    return (content.heroBanners || []).some(
      (b) =>
        isInvalidTransientUrl(b.desktopImage) ||
        isInvalidTransientUrl(b.mobileImage) ||
        isInvalidTransientUrl(b.productImage) ||
        isInvalidTransientUrl(b.videoUrl),
    );
  };

  const saveDraftOnly = async (nextDraft: WebsiteContent, message?: string) => {
    if (draftHasTransientUrls(nextDraft)) {
      setNotice({
        type: 'err',
        text: 'One or more image fields contain a temporary browser blob or local device path. Please upload cleanly first.',
      });
      return false;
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
        body: JSON.stringify(nextDraft),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setNotice({ type: 'err', text: d.error || 'Failed to save draft website media.' });
        return false;
      }
      setDraft(nextDraft);
      if (message) setNotice({ type: 'ok', text: message });
      return true;
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAndPublish = async () => {
    if (!draft) return;
    if (draftHasTransientUrls(draft)) {
      setNotice({
        type: 'err',
        text: 'One or more image fields contain a temporary browser blob or local device path. Please upload cleanly first.',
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
        const dErr = await draftRes.json().catch(() => ({}));
        setNotice({ type: 'err', text: dErr.error || 'Could not save draft before publishing.' });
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
        setNotice({
          type: 'ok',
          text: 'Logo & Website Images saved and published live across Header, Footer, Homepage, and Storefront pages.',
        });
        await loadAllMediaState();
        await onPublished();
      } else {
        const pErr = await pubRes.json().catch(() => ({}));
        setNotice({ type: 'err', text: pErr.error || 'Publish failed.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePickerSelected = async (res: MediaSelectionResult) => {
    if (replacingAsset) {
      setNotice({
        type: 'ok',
        text: `Replaced "${replacingAsset.title}" and automatically updated all website sections using it.`,
      });
      setReplacingAsset(null);
      broadcastStoreSync('website');
      await loadAllMediaState();
      await onPublished();
      return;
    }
    if (!pickerTarget) return;
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    };

    if (pickerTarget.kind === 'slot' && draft) {
      const next = { ...draft, [pickerTarget.slot.key]: res.url };
      setDraft(next);
      const saveRes = await fetch('/api/admin/website/draft', {
        method: 'PUT',
        headers,
        body: JSON.stringify(next),
      });
      if (saveRes.ok) {
        const saved = await saveRes.json().catch(() => ({}));
        if (saved.draft) setDraft(saved.draft);
        setNotice({
          type: 'ok',
          text: `Saved "${pickerTarget.slot.label}" to website draft. Click "Save & Publish" to push live to the storefront.`,
        });
      } else {
        const err = await saveRes.json().catch(() => ({}));
        setNotice({ type: 'err', text: err.error || `Failed to save "${pickerTarget.slot.label}" to draft.` });
      }
    } else if (pickerTarget.kind === 'hero-desktop' && draft) {
      const slides = [...draft.heroBanners];
      slides[pickerTarget.index] = {
        ...slides[pickerTarget.index],
        desktopImage: res.desktopUrl || res.url,
        mobileImage: slides[pickerTarget.index].mobileImage || res.mobileUrl || res.url,
      };
      const next = { ...draft, heroBanners: slides };
      setDraft(next);
      const saveRes = await fetch('/api/admin/website/draft', {
        method: 'PUT',
        headers,
        body: JSON.stringify(next),
      });
      if (saveRes.ok) {
        setNotice({ type: 'ok', text: `Saved Hero Slide #${pickerTarget.index + 1} Desktop Banner to draft.` });
      }
    } else if (pickerTarget.kind === 'hero-mobile' && draft) {
      const slides = [...draft.heroBanners];
      slides[pickerTarget.index] = {
        ...slides[pickerTarget.index],
        mobileImage: res.mobileUrl || res.url,
      };
      const next = { ...draft, heroBanners: slides };
      setDraft(next);
      const saveRes = await fetch('/api/admin/website/draft', {
        method: 'PUT',
        headers,
        body: JSON.stringify(next),
      });
      if (saveRes.ok) {
        setNotice({ type: 'ok', text: `Saved Hero Slide #${pickerTarget.index + 1} Mobile Banner to draft.` });
      }
    } else if (pickerTarget.kind === 'hero-video' && draft) {
      const slides = [...draft.heroBanners];
      slides[pickerTarget.index] = { ...slides[pickerTarget.index], videoUrl: res.url };
      const next = { ...draft, heroBanners: slides };
      setDraft(next);
      const saveRes = await fetch('/api/admin/website/draft', {
        method: 'PUT',
        headers,
        body: JSON.stringify(next),
      });
      if (saveRes.ok) {
        setNotice({ type: 'ok', text: `Saved Hero Slide #${pickerTarget.index + 1} Video to draft.` });
      }
    } else if (pickerTarget.kind === 'product') {
      const r = await fetch(`/api/admin/products/${pickerTarget.product.id}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          primaryImage: res.url,
          images: [res.url, ...pickerTarget.product.images.filter((i) => i !== pickerTarget.product.primaryImage && i !== res.url)],
        }),
      });
      if (r.ok) {
        const d = await r.json().catch(() => ({}));
        if (d.product) await syncProductToFirestore(d.product as AdminProduct).catch(() => {});
        broadcastStoreSync('products');
        setNotice({ type: 'ok', text: `Updated product photo for "${pickerTarget.product.name}".` });
        await onPublished();
      }
    } else if (pickerTarget.kind === 'category-banner') {
      const r = await fetch(`/api/admin/categories/${pickerTarget.category.id}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ imageUrl: res.url }),
      });
      if (r.ok) {
        const d = await r.json().catch(() => ({}));
        if (d.category) await syncCategoryToFirestore(d.category as Category).catch(() => {});
        broadcastStoreSync('categories');
        setNotice({ type: 'ok', text: `Updated banner image for category "${pickerTarget.category.name}".` });
        await onPublished();
      }
    } else if (pickerTarget.kind === 'category-icon') {
      const r = await fetch(`/api/admin/categories/${pickerTarget.category.id}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ iconImageUrl: res.url }),
      });
      if (r.ok) {
        const d = await r.json().catch(() => ({}));
        if (d.category) await syncCategoryToFirestore(d.category as Category).catch(() => {});
        broadcastStoreSync('categories');
        setNotice({ type: 'ok', text: `Updated icon image for category "${pickerTarget.category.name}".` });
        await onPublished();
      }
    } else if (pickerTarget.kind === 'blog') {
      const r = await fetch(`/api/admin/blog/${pickerTarget.post.id}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ featuredImage: res.url }),
      });
      if (r.ok) {
        const d = await r.json().catch(() => ({}));
        if (d.post) await syncBlogPostToFirestore(d.post as BlogPost).catch(() => {});
        broadcastStoreSync('blog');
        setNotice({ type: 'ok', text: `Updated cover image for "${pickerTarget.post.title}".` });
        await onPublished();
      }
    } else if (pickerTarget.kind === 'daily-deal') {
      const r = await fetch(`/api/admin/daily-deals/${pickerTarget.deal.id}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ promoImage: res.url }),
      });
      if (r.ok) {
        broadcastStoreSync('daily_deals');
        setNotice({ type: 'ok', text: `Updated Daily Deal promo image for "${pickerTarget.productName}".` });
        await loadAllMediaState();
        await onPublished();
      }
    }

    await loadAllMediaState();
  };

  const handleBulkDropToLibrary = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => {
      const m = f.type.toLowerCase();
      const name = f.name.toLowerCase();
      return (
        m.startsWith('image/') ||
        m.startsWith('video/') ||
        /\.(png|jpe?g|webp|svg|mp4|webm|mov)$/.test(name)
      );
    });
    if (list.length === 0) return;
    setBusy(true);
    setNotice(null);
    let uploadedCount = 0;
    let lastWarning: string | undefined;
    try {
      for (const file of list) {
        const upRes = await uploadSingleFile({
          file,
          adminToken,
          folder: bulkUploadFolder,
          isLogo: bulkUploadFolder === 'Logos',
          allowVideo: true,
        });
        if (upRes.storageWarning) lastWarning = upRes.storageWarning;
        uploadedCount += 1;
      }
      setNotice({
        type: 'ok',
        text: lastWarning
          ? `Uploaded ${uploadedCount} file(s) into "${bulkUploadFolder}" (${lastWarning}).`
          : `Uploaded ${uploadedCount} file(s) into folder "${bulkUploadFolder}" (${firebaseAdminActive ? 'Firebase Storage' : 'Server Storage'}).`,
      });
      await loadAllMediaState();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Bulk upload failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCopyAssetUrl = async (asset: MediaAsset) => {
    const fullUrl = asset.url.startsWith('http') ? asset.url : `${window.location.origin}${asset.url}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedAssetId(asset.id);
      setTimeout(() => setCopiedAssetId((curr) => (curr === asset.id ? null : curr)), 2000);
    } catch {
      setNotice({ type: 'ok', text: `Image URL: ${fullUrl}` });
    }
  };

  const handleConfirmAssignAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignAsset || !assignTarget) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/media/${assignAsset.id}/assign`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          target: assignTarget,
          publishImmediately: assignPublishNow,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: data.error || 'Failed to assign image.' });
        return;
      }
      broadcastStoreSync('website');
      setNotice({
        type: 'ok',
        text: `Assigned "${assignAsset.title}" to ${data.summary}${data.publishedImmediately ? ' (Published Live)' : ' (Saved to Draft)'}.`,
      });
      setAssignAsset(null);
      await loadAllMediaState();
      await onPublished();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAsset = async (asset: MediaAsset) => {
    setNotice(null);
    const res = await fetch(`/api/admin/media/${asset.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice({
        type: 'err',
        text: data.error || 'Could not delete active image.',
      });
      return;
    }
    setNotice({ type: 'ok', text: `Deleted "${asset.title}" from Media Library.` });
    await loadAllMediaState();
  };

  const filteredLibrary = useMemo(() => {
    const q = librarySearch.trim().toLowerCase();
    return mediaAssets.filter((m) => {
      if (folderFilter !== 'ALL' && m.folder !== folderFilter) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.originalFilename.toLowerCase().includes(q) ||
        m.folder.toLowerCase().includes(q)
      );
    });
  }, [mediaAssets, folderFilter, librarySearch]);

  if (!draft) {
    return <p className="text-sm text-slate-500 py-8">Loading Website Media Manager...</p>;
  }

  return (
    <div className="space-y-6">
      {/* Top Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#075C2A]">Website Media Manager</h2>
          <p className="text-xs text-slate-600">
            Upload your official Desktop &amp; Mobile Plug Me logos and easily manage images for every section on the website.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleToggleCloudSync()}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
              firebaseAdminActive
                ? 'bg-emerald-50 border-[#16A629] text-[#075C2A]'
                : 'bg-[#F5F7F5] border-[#D4AF37]/70 text-slate-700 hover:bg-emerald-50'
            }`}
            title="Optional: Connect owner Google account to store images directly in Firebase Storage & Firestore"
          >
            <Cloud className="w-3.5 h-3.5 text-[#16A629]" />
            <span>
              {firebaseAdminActive
                ? 'Firebase Storage Connected'
                : 'Connect Google Cloud Sync'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setShowLivePreview((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-300 bg-white rounded-lg hover:bg-slate-50"
          >
            <Eye className="w-3.5 h-3.5 text-[#075C2A]" />
            <span>{showLivePreview ? 'Hide Live Preview' : 'Show Live Preview'}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void saveDraftOnly(draft, 'Draft media changes saved.')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-[#16A629] text-[#075C2A] bg-white rounded-lg hover:bg-emerald-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Draft</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSaveAndPublish()}
            className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold green-cta rounded-lg"
          >
            <Check className="w-3.5 h-3.5 text-[#E8D5A3]" />
            <span>Save &amp; Publish</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'sections', label: 'Logos & Website Sections', icon: <Layers className="w-3.5 h-3.5" /> },
          { key: 'catalogue', label: 'Products, Categories & Blog Images', icon: <ImageIcon className="w-3.5 h-3.5" /> },
          { key: 'library', label: `Media Library Folders (${mediaAssets.length})`, icon: <FolderOpen className="w-3.5 h-3.5" /> },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActiveTab(t.key as typeof activeTab)}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl border transition-colors ${
              activeTab === t.key
                ? 'bg-[#075C2A] text-[#E8D5A3] border-[#D4AF37]'
                : 'bg-white text-slate-700 border-slate-200 hover:border-[#16A629]'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* Live Preview Panel (Desktop & Mobile) */}
      {showLivePreview && activeTab === 'sections' && (
        <div className="bg-white border-2 border-[#D4AF37]/70 rounded-2xl overflow-hidden">
          <div className="px-5 py-3 bg-[#F5F7F5] border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-[#075C2A]">Live Website Preview (Draft Before Publishing)</p>
              <p className="text-[11px] text-slate-500">Verify logo transparency, proportions, and banners on Desktop &amp; Mobile.</p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPreviewDevice('desktop')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md border ${
                  previewDevice === 'desktop'
                    ? 'bg-[#075C2A] text-[#E8D5A3] border-[#D4AF37]'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" /> Desktop
              </button>
              <button
                type="button"
                onClick={() => setPreviewDevice('mobile')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md border ${
                  previewDevice === 'mobile'
                    ? 'bg-[#075C2A] text-[#E8D5A3] border-[#D4AF37]'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" /> Mobile
              </button>
            </div>
          </div>

          <div className="p-4 bg-slate-100 flex justify-center">
            <div
              className={`bg-white border border-slate-300 rounded-xl overflow-hidden shadow-md transition-all ${
                previewDevice === 'mobile' ? 'w-[360px]' : 'w-full'
              }`}
            >
              {/* Simulated Header with uploaded Desktop / Mobile Logo */}
              <div
                className={`px-4 h-14 flex items-center justify-between border-b border-[#D4AF37]/40 ${
                  draft.theme.headerStyle === 'white' ? 'bg-white text-[#075C2A]' : 'bg-[#075C2A] text-white'
                }`}
              >
                <PlugMeLogo
                  text={draft.logoText || 'PLUG ME ACCESSORIES'}
                  desktopLogoUrl={draft.desktopLogoUrl}
                  mobileLogoUrl={draft.mobileLogoUrl || draft.desktopLogoUrl}
                  variant={draft.theme.headerStyle === 'white' ? 'on-light' : 'on-dark'}
                  compact={previewDevice === 'mobile'}
                  forceMode={previewDevice}
                  showAdminError
                />
                <span className="text-[11px] font-semibold text-[#E8D5A3]">Cart (0)</span>
              </div>

              {/* Simulated Hero / Banner Preview */}
              <div className="relative h-44 bg-[#05441F] text-white overflow-hidden">
                {(previewDevice === 'mobile'
                  ? draft.heroBanners[0]?.mobileImage || draft.heroBanners[0]?.desktopImage
                  : draft.heroBanners[0]?.desktopImage) && (
                  <ResilientImage
                    src={
                      previewDevice === 'mobile'
                        ? draft.heroBanners[0]?.mobileImage || draft.heroBanners[0]?.desktopImage
                        : draft.heroBanners[0]?.desktopImage
                    }
                    alt="Hero preview"
                    showAdminError
                    className="w-full h-full object-cover opacity-55"
                  />
                )}
                <div className="absolute inset-0 p-5 flex flex-col justify-end bg-gradient-to-t from-[#05441F]/90 to-transparent pointer-events-none">
                  <span className="text-[10px] font-bold uppercase text-[#E8D5A3]">{draft.slogan}</span>
                  <p className="text-base font-bold truncate">{draft.heroBanners[0]?.title || 'Homepage Hero Banner'}</p>
                </div>
              </div>

              {/* Simulated Footer Logo */}
              <div className="px-4 py-3 bg-[#05441F] text-emerald-100 flex items-center justify-between text-[11px]">
                <PlugMeLogo
                  text={draft.logoText || 'PLUG ME ACCESSORIES'}
                  desktopLogoUrl={draft.desktopLogoUrl}
                  mobileLogoUrl={draft.mobileLogoUrl}
                  variant="on-dark"
                  compact
                  forceMode={previewDevice}
                  showAdminError
                />
                <span>{draft.storeName}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: LOGOS & WEBSITE SECTIONS */}
      {activeTab === 'sections' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {WEBSITE_SLOTS.map((slot) => {
              const currentUrl = draft[slot.key] || '';
              return (
                <div
                  key={slot.key}
                  className={`bg-white border rounded-2xl p-4 flex flex-col justify-between gap-3 ${
                    slot.isLogo ? 'border-[#D4AF37]/80 ring-1 ring-[#D4AF37]/20' : 'border-slate-200'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-[#075C2A]">{slot.label}</p>
                        <p className="text-[11px] font-medium text-emerald-800">{slot.whereUsed}</p>
                      </div>
                      <span className="px-2 py-0.5 text-[10px] font-semibold bg-[#F5F7F5] text-slate-600 rounded border border-slate-200 shrink-0">
                        {slot.folder}
                      </span>
                    </div>

                    <div
                      className="h-32 rounded-xl border border-slate-200 overflow-hidden flex items-center justify-center relative"
                      style={
                        slot.isLogo
                          ? {
                              backgroundImage:
                                'linear-gradient(45deg, #f1f5f9 25%, transparent 25%), linear-gradient(-45deg, #f1f5f9 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #f1f5f9 75%), linear-gradient(-45deg, transparent 75%, #f1f5f9 75%)',
                              backgroundSize: '14px 14px',
                            }
                          : undefined
                      }
                    >
                      {currentUrl ? (
                        <ResilientImage
                          src={currentUrl}
                          alt={slot.label}
                          showAdminError
                          className={`w-full h-full ${slot.isLogo ? 'object-contain p-3' : 'object-cover'}`}
                        />
                      ) : (
                        <div className="text-center px-4 text-slate-400">
                          <ImageIcon className="w-6 h-6 mx-auto mb-1 opacity-60" />
                          <p className="text-[11px]">
                            {slot.isLogo ? 'Using built-in SVG emblem' : 'No custom image set'}
                          </p>
                        </div>
                      )}
                    </div>

                    <p className="text-[10px] text-slate-500">{slot.recommendedSize}</p>
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setPickerTarget({ kind: 'slot', slot })}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-[#075C2A] text-[#E8D5A3] rounded-lg hover:bg-[#16A629] hover:text-white transition-colors"
                    >
                      <Upload className="w-3 h-3" />
                      <span>{currentUrl ? 'Replace' : 'Upload Image'}</span>
                    </button>
                    {currentUrl && (
                      <button
                        type="button"
                        onClick={() => setPickerTarget({ kind: 'slot', slot, cropUrl: currentUrl })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50"
                        title="Crop & Position"
                      >
                        <Crop className="w-3 h-3" />
                      </button>
                    )}
                    {currentUrl && (
                      <button
                        type="button"
                        onClick={async () => {
                          const next = { ...draft, [slot.key]: '' };
                          setDraft(next);
                          await fetch('/api/admin/website/draft', {
                            method: 'PUT',
                            headers: {
                              'Content-Type': 'application/json',
                              Authorization: `Bearer ${adminToken}`,
                            },
                            body: JSON.stringify(next),
                          }).catch(() => {});
                          setNotice({ type: 'ok', text: `Removed image from "${slot.label}" in draft.` });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-600 border border-red-200 bg-red-50 rounded-lg hover:bg-red-100"
                        title="Remove image"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Hero Banner Slides Quick Image Controls */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#075C2A]">Homepage Hero Slider Images ({draft.heroBanners.length} slides)</h3>
                <p className="text-xs text-slate-500">Upload Desktop, Mobile, or Video media directly for each hero slide.</p>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {draft.heroBanners.map((slide, idx) => (
                <div key={slide.id} className="border border-slate-200 rounded-xl p-4 space-y-3 bg-[#F5F7F5]/60">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#075C2A]">Slide #{idx + 1}: {slide.title}</span>
                    <span className="text-[10px] font-semibold text-slate-500">{slide.active ? 'Active' : 'Paused'}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1.5">
                      <ResilientImage
                        src={slide.desktopImage}
                        alt={`${slide.title} desktop`}
                        showAdminError
                        className="w-full h-24 object-cover rounded-lg border border-slate-200 bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => setPickerTarget({ kind: 'hero-desktop', index: idx })}
                        className="w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold bg-white border border-slate-300 rounded-lg hover:border-[#16A629]"
                      >
                        <Upload className="w-3 h-3" /> Replace Desktop
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      <ResilientImage
                        src={slide.mobileImage || slide.desktopImage}
                        alt={`${slide.title} mobile`}
                        showAdminError
                        className="w-full h-24 object-cover rounded-lg border border-slate-200 bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => setPickerTarget({ kind: 'hero-mobile', index: idx })}
                        className="w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold bg-white border border-slate-300 rounded-lg hover:border-[#16A629]"
                      >
                        <Upload className="w-3 h-3" /> Replace Mobile
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CATALOGUE, CATEGORIES, DAILY DEALS & BLOG MEDIA */}
      {activeTab === 'catalogue' && (
        <div className="space-y-6">
          {/* Categories Images & Icons */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-[#075C2A]">Category Banners &amp; Custom Icons ({categories.length})</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {categories.map((cat) => (
                <div key={cat.id} className="border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-lg bg-[#075C2A] border border-[#D4AF37]/60 flex items-center justify-center overflow-hidden shrink-0">
                      {cat.iconImageUrl ? (
                        <ResilientImage src={cat.iconImageUrl} alt={cat.name} showAdminError className="w-full h-full object-contain p-1" />
                      ) : (
                        <ImageIcon className="w-4 h-4 text-[#E8D5A3]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{cat.name}</p>
                      <p className="text-[10px] text-slate-500">Category Homepage Tile &amp; Page Banner</p>
                    </div>
                  </div>
                  {cat.imageUrl && (
                    <ResilientImage src={cat.imageUrl} alt={cat.name} showAdminError className="w-full h-20 object-cover rounded-lg border border-slate-200" />
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setPickerTarget({ kind: 'category-icon', category: cat })}
                      className="flex-1 px-2.5 py-1.5 text-[11px] font-semibold bg-[#F5F7F5] border border-slate-200 rounded-lg hover:border-[#16A629]"
                    >
                      Upload Icon
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickerTarget({ kind: 'category-banner', category: cat })}
                      className="flex-1 px-2.5 py-1.5 text-[11px] font-semibold bg-[#075C2A] text-[#E8D5A3] rounded-lg"
                    >
                      Upload Banner
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Product Catalogue Images */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-[#075C2A]">Product Catalogue Primary Images ({products.length})</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {products.map((prod) => (
                <div key={prod.id} className="border border-slate-200 rounded-xl p-3 flex flex-col justify-between gap-2.5">
                  <div className="space-y-2">
                    <ResilientImage
                      src={prod.primaryImage}
                      alt={prod.name}
                      showAdminError
                      className="w-full aspect-[4/3] object-cover rounded-lg bg-slate-100"
                    />
                    <div>
                      <p className="text-xs font-bold text-slate-900 line-clamp-1">{prod.name}</p>
                      <p className="text-[10px] font-mono text-slate-500">{prod.sku}</p>
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPickerTarget({ kind: 'product', product: prod })}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-[#075C2A] text-[#E8D5A3] rounded-lg hover:bg-[#16A629] hover:text-white"
                    >
                      <Upload className="w-3 h-3" /> Replace Photo
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickerTarget({ kind: 'product', product: prod, cropUrl: prod.primaryImage })}
                      className="px-2 py-1.5 text-xs border border-slate-200 rounded-lg hover:bg-slate-50"
                      title="Crop current product image"
                    >
                      <Crop className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Daily Deals Promo Images & Blog Covers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#075C2A]">Daily Deal Promo Images ({dailyDeals.length})</h3>
              {dailyDeals.length === 0 ? (
                <p className="text-xs text-slate-500">No active Daily Deals configured.</p>
              ) : (
                <div className="space-y-2.5">
                  {dailyDeals.map((deal) => {
                    const prod = products.find((p) => p.id === deal.productId);
                    const imgUrl = deal.promoImage || prod?.primaryImage || '';
                    return (
                      <div key={deal.id} className="flex items-center justify-between gap-3 p-2.5 border border-slate-200 rounded-xl">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {imgUrl && <ResilientImage src={imgUrl} alt="" showAdminError className="w-12 h-10 object-cover rounded-lg shrink-0" />}
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">{prod?.name || deal.productId}</p>
                            <p className="text-[10px] text-slate-500">Daily Deal Spotlight</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setPickerTarget({
                              kind: 'daily-deal',
                              deal,
                              productName: prod?.name || 'Daily Deal',
                            })
                          }
                          className="px-3 py-1.5 text-[11px] font-semibold bg-[#075C2A] text-[#E8D5A3] rounded-lg shrink-0"
                        >
                          Upload Promo
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#075C2A]">Blog Article Cover Images ({blogPosts.length})</h3>
              <div className="space-y-2.5">
                {blogPosts.map((post) => (
                  <div key={post.id} className="flex items-center justify-between gap-3 p-2.5 border border-slate-200 rounded-xl">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ResilientImage src={post.featuredImage} alt={post.title} showAdminError className="w-14 h-10 object-cover rounded-lg shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{post.title}</p>
                        <p className="text-[10px] text-slate-500">{post.category}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPickerTarget({ kind: 'blog', post })}
                      className="px-3 py-1.5 text-[11px] font-semibold bg-[#075C2A] text-[#E8D5A3] rounded-lg shrink-0"
                    >
                      Replace Cover
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: ORGANIZED MEDIA LIBRARY FOLDERS */}
      {activeTab === 'library' && (
        <div className="space-y-5">
          {/* Multi-file Drag & Drop Bulk Upload Bar */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDraggingLibrary(true);
            }}
            onDragLeave={() => setDraggingLibrary(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDraggingLibrary(false);
              if (e.dataTransfer.files?.length) void handleBulkDropToLibrary(e.dataTransfer.files);
            }}
            className={`bg-white border-2 border-dashed rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 transition-colors ${
              draggingLibrary ? 'border-[#16A629] bg-emerald-50' : 'border-[#D4AF37]/70'
            }`}
          >
            <div>
              <h3 className="text-sm font-bold text-[#075C2A]">Bulk Upload Images &amp; Logos into Library</h3>
              <p className="text-xs text-slate-500">
                Drag and drop multiple files here or pick them below. Select target folder first.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={bulkUploadFolder}
                onChange={(e) => setBulkUploadFolder(e.target.value as MediaFolder)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {FOLDERS.map((f) => (
                  <option key={f} value={f}>
                    Folder: {f}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold green-cta rounded-lg cursor-pointer">
                <Plus className="w-3.5 h-3.5 text-[#E8D5A3]" />
                <span>{busy ? 'Uploading...' : 'Select Files'}</span>
                <input
                  type="file"
                  multiple
                  accept={ALLOWED_MEDIA_ACCEPT}
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) void handleBulkDropToLibrary(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => void loadAllMediaState()}
                className="p-2 border border-slate-200 rounded-lg bg-white hover:bg-slate-50"
                title="Refresh media list"
              >
                <RefreshCw className="w-4 h-4 text-slate-600" />
              </button>
            </div>
          </div>

          {/* Folder Filter Pills & Search */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setFolderFilter('ALL')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border ${
                  folderFilter === 'ALL'
                    ? 'bg-[#075C2A] text-[#E8D5A3] border-[#D4AF37]'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                All ({mediaAssets.length})
              </button>
              {FOLDERS.map((f) => {
                const count = mediaAssets.filter((m) => m.folder === f).length;
                return (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFolderFilter(f)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border ${
                      folderFilter === f
                        ? 'bg-[#075C2A] text-[#E8D5A3] border-[#D4AF37]'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {f} ({count})
                  </button>
                );
              })}
            </div>
            <div className="relative min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={librarySearch}
                onChange={(e) => setLibrarySearch(e.target.value)}
                placeholder="Search filenames or titles..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          {/* Asset Grid */}
          {filteredLibrary.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
              No uploaded files match this filter yet. Drag and drop images above to populate your organized media library.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {filteredLibrary.map((asset) => {
                const usages = asset.inUseLocations || [];
                const isUsed = usages.length > 0;
                return (
                  <div key={asset.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
                    <div className="aspect-[4/3] bg-slate-100 relative">
                      {asset.mediaType === 'video' ? (
                        <video src={asset.url} className="w-full h-full object-cover" controls />
                      ) : (
                        <ResilientImage
                          src={asset.url}
                          alt={asset.title}
                          className="w-full h-full object-contain p-2"
                        />
                      )}
                      <span className="absolute top-2 left-2 px-2 py-0.5 text-[10px] font-bold bg-[#075C2A] text-[#E8D5A3] rounded">
                        {asset.folder}
                      </span>
                    </div>
                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5 text-xs">
                      <div>
                        <p className="font-bold text-slate-900 truncate">{asset.title}</p>
                        <p className="text-[10px] text-slate-500 font-mono">
                          {(asset.sizeBytes / 1024).toFixed(0)} KB
                          {asset.width && asset.height ? ` · ${asset.width}×${asset.height}` : ''}
                        </p>
                        <div className="mt-1.5">
                          {isUsed ? (
                            <p className="text-[10px] font-semibold text-emerald-700 line-clamp-2">
                              Active in: {usages.join(', ')}
                            </p>
                          ) : (
                            <p className="text-[10px] text-slate-400">Not currently assigned to any live slot</p>
                          )}
                        </div>
                      </div>
                      <div className="space-y-1.5 pt-2 border-t border-slate-100">
                        <div className="grid grid-cols-3 gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewAsset(asset)}
                            className="inline-flex items-center justify-center gap-1 px-1.5 py-1 text-[10px] font-semibold border border-slate-200 rounded bg-slate-50 hover:bg-slate-100 text-slate-700"
                            title="Preview full resolution & URL"
                          >
                            <Eye className="w-3 h-3" /> Preview
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyAssetUrl(asset)}
                            className="inline-flex items-center justify-center gap-1 px-1.5 py-1 text-[10px] font-semibold border border-slate-200 rounded bg-slate-50 hover:bg-slate-100 text-slate-700"
                            title="Copy permanent image URL"
                          >
                            {copiedAssetId === asset.id ? (
                              <Check className="w-3 h-3 text-[#16A629]" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedAssetId === asset.id ? 'Copied' : 'URL'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setReplacingAsset(asset)}
                            className="inline-flex items-center justify-center gap-1 px-1.5 py-1 text-[10px] font-semibold border border-[#16A629]/40 rounded bg-emerald-50 hover:bg-emerald-100 text-[#075C2A]"
                            title="Replace file across all live website references"
                          >
                            <RefreshCw className="w-3 h-3" /> Replace
                          </button>
                        </div>
                        <div className="flex items-center justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setAssignAsset(asset);
                              setAssignTarget(
                                asset.folder === 'Logos'
                                  ? 'desktopLogoUrl'
                                  : asset.folder === 'Daily Deals'
                                    ? 'dailyDealsBannerImage'
                                    : asset.folder === 'Flash Sales'
                                      ? 'flashSalesBannerImage'
                                      : draft.heroBanners.length > 0
                                        ? 'hero-desktop:0'
                                        : 'dailyDealsBannerImage',
                              );
                              setAssignPublishNow(true);
                            }}
                            className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-semibold bg-[#075C2A] text-[#E8D5A3] rounded hover:bg-[#16A629] hover:text-white transition-colors"
                          >
                            <Link2 className="w-3 h-3" />
                            <span>Assign to Section</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteAsset(asset)}
                            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded ${
                              isUsed
                                ? 'text-amber-700 bg-amber-50 hover:bg-amber-100'
                                : 'text-red-600 bg-red-50 hover:bg-red-100'
                            }`}
                            title={isUsed ? 'In-use protection active' : 'Delete unused image'}
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>{isUsed ? 'In Use' : 'Delete'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Preview Lightbox Modal */}
      {previewAsset && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden border border-[#D4AF37]/70 shadow-2xl">
            <div className="px-5 py-3.5 bg-[#075C2A] text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">{previewAsset.title}</h3>
                <p className="text-[11px] text-[#E8D5A3]">
                  {previewAsset.folder} · {(previewAsset.sizeBytes / 1024).toFixed(0)} KB
                  {previewAsset.width && previewAsset.height ? ` · ${previewAsset.width}×${previewAsset.height}` : ''}
                </p>
              </div>
              <button type="button" onClick={() => setPreviewAsset(null)} className="p-1 text-emerald-100 hover:bg-white/10 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="h-64 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden">
                {previewAsset.mediaType === 'video' ? (
                  <video src={previewAsset.url} controls className="w-full h-full object-contain" />
                ) : (
                  <ResilientImage src={previewAsset.url} alt={previewAsset.title} className="w-full h-full object-contain p-2" />
                )}
              </div>
              <div className="flex items-center gap-2 text-xs">
                <input
                  type="text"
                  readOnly
                  value={previewAsset.url}
                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-700"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyAssetUrl(previewAsset)}
                  className="px-3.5 py-2 bg-[#075C2A] text-[#E8D5A3] font-semibold rounded-lg inline-flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy URL
                </button>
              </div>
              {previewAsset.inUseLocations && previewAsset.inUseLocations.length > 0 && (
                <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                  Used in: {previewAsset.inUseLocations.join(', ')}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Assign Asset to Section / Item Modal */}
      {assignAsset && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmAssignAsset}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-[#D4AF37]/70 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#075C2A]">Assign Image to Website</h3>
              <button type="button" onClick={() => setAssignAsset(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex items-center gap-3 p-2.5 bg-[#F5F7F5] rounded-xl border border-slate-200">
              <ResilientImage
                src={assignAsset.url}
                alt={assignAsset.title}
                className="w-12 h-12 rounded-lg object-contain bg-white border border-slate-200 shrink-0"
              />
              <div className="min-w-0 text-xs">
                <p className="font-bold text-slate-900 truncate">{assignAsset.title}</p>
                <p className="text-slate-500">{assignAsset.folder}</p>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Target Website Location</label>
              <select
                value={assignTarget}
                onChange={(e) => setAssignTarget(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <optgroup label="Logos & Website Slots">
                  {WEBSITE_SLOTS.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </optgroup>
                {draft.heroBanners.length > 0 && (
                  <optgroup label="Homepage Hero Slider Slides">
                    {draft.heroBanners.map((b, i) => (
                      <React.Fragment key={b.id}>
                        <option value={`hero-desktop:${i}`}>Hero Slide #{i + 1} Desktop — {b.title}</option>
                        <option value={`hero-mobile:${i}`}>Hero Slide #{i + 1} Mobile — {b.title}</option>
                      </React.Fragment>
                    ))}
                  </optgroup>
                )}
                {categories.length > 0 && (
                  <optgroup label="Categories (Banners & Icons)">
                    {categories.map((c) => (
                      <React.Fragment key={c.id}>
                        <option value={`category-banner:${c.id}`}>Category Banner — {c.name}</option>
                        <option value={`category-icon:${c.id}`}>Category Icon — {c.name}</option>
                      </React.Fragment>
                    ))}
                  </optgroup>
                )}
                {products.length > 0 && (
                  <optgroup label="Products (Primary Image)">
                    {products.map((p) => (
                      <option key={p.id} value={`product:${p.id}`}>
                        Product — {p.name} ({p.sku})
                      </option>
                    ))}
                  </optgroup>
                )}
                {dailyDeals.length > 0 && (
                  <optgroup label="Daily Deals Promo Banners">
                    {dailyDeals.map((d) => {
                      const prod = products.find((p) => p.id === d.productId);
                      return (
                        <option key={d.id} value={`daily-deal:${d.id}`}>
                          Daily Deal — {prod?.name || d.productId}
                        </option>
                      );
                    })}
                  </optgroup>
                )}
                {blogPosts.length > 0 && (
                  <optgroup label="Blog Article Covers">
                    {blogPosts.map((b) => (
                      <option key={b.id} value={`blog:${b.id}`}>
                        Blog — {b.title}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={assignPublishNow}
                onChange={(e) => setAssignPublishNow(e.target.checked)}
              />
              <span>Publish immediately to live customer storefront</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAssignAsset(null)}
                className="px-4 py-2 text-xs font-semibold border border-slate-200 rounded-lg text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 text-xs font-bold green-cta rounded-lg"
              >
                {busy ? 'Assigning...' : 'Confirm Assignment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Dual-mode Media Picker & Cropper Modal */}
      <MediaPickerModal
        open={Boolean(pickerTarget) || Boolean(replacingAsset)}
        adminToken={adminToken}
        replaceAssetId={replacingAsset?.id}
        defaultFolder={
          replacingAsset
            ? replacingAsset.folder
            : pickerTarget?.kind === 'slot'
              ? pickerTarget.slot.folder
              : pickerTarget?.kind === 'product'
                ? 'Products'
                : pickerTarget?.kind === 'category-banner' || pickerTarget?.kind === 'category-icon'
                  ? 'Categories'
                  : pickerTarget?.kind === 'blog'
                    ? 'Blog'
                    : pickerTarget?.kind === 'daily-deal'
                      ? 'Daily Deals'
                      : 'Banners'
        }
        allowVideo={
          Boolean(replacingAsset?.mediaType === 'video') ||
          pickerTarget?.kind === 'hero-video' ||
          pickerTarget?.kind === 'hero-desktop'
        }
        isLogo={
          replacingAsset?.folder === 'Logos' ||
          (pickerTarget?.kind === 'slot' && Boolean(pickerTarget.slot.isLogo))
        }
        title={
          replacingAsset
            ? `Replace Image Everywhere: ${replacingAsset.title}`
            : pickerTarget?.kind === 'slot'
              ? pickerTarget.slot.label
              : pickerTarget?.kind === 'product'
                ? `Update Image: ${pickerTarget.product.name}`
                : pickerTarget?.kind === 'category-banner'
                  ? `Category Banner: ${pickerTarget.category.name}`
                  : pickerTarget?.kind === 'category-icon'
                    ? `Category Icon: ${pickerTarget.category.name}`
                    : pickerTarget?.kind === 'blog'
                      ? `Blog Cover: ${pickerTarget.post.title}`
                      : pickerTarget?.kind === 'daily-deal'
                        ? `Daily Deal Promo: ${pickerTarget.productName}`
                        : 'Select Slide Media'
        }
        initialCropUrl={
          replacingAsset
            ? undefined
            : pickerTarget && 'cropUrl' in pickerTarget
              ? pickerTarget.cropUrl
              : undefined
        }
        onClose={() => {
          setPickerTarget(null);
          setReplacingAsset(null);
        }}
        onSelect={(result) => void handlePickerSelected(result)}
      />
    </div>
  );
};
