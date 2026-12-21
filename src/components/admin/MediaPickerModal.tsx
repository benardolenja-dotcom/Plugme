import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crop,
  FolderOpen,
  Image as ImageIcon,
  Search,
  Sparkles,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  cropExistingImageUrl,
  prepareMediaForUpload,
  type CropAreaNormalized,
} from '../../lib/imageTools';
import {
  ALLOWED_IMAGE_ACCEPT,
  ALLOWED_MEDIA_ACCEPT,
  uploadOptimizedMediaPair,
} from '../../lib/mediaUpload';
import { ResilientImage } from '../ResilientImage';
import type { MediaAsset, MediaFolder } from '../../types';

const MEDIA_FOLDERS: MediaFolder[] = [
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

type AspectPreset = 'free' | '16:9' | '4:3' | '1:1';

export interface MediaSelectionResult {
  url: string;
  desktopUrl: string;
  mobileUrl: string;
  mediaType: 'image' | 'video';
  asset?: MediaAsset;
}

export const MediaPickerModal: React.FC<{
  open: boolean;
  adminToken: string;
  defaultFolder?: MediaFolder;
  allowVideo?: boolean;
  isLogo?: boolean;
  title?: string;
  initialCropUrl?: string;
  replaceAssetId?: string;
  onClose: () => void;
  onSelect: (result: MediaSelectionResult) => void;
}> = ({
  open,
  adminToken,
  defaultFolder = 'Banners',
  allowVideo = false,
  isLogo = false,
  title = 'Upload or Select Website Media',
  initialCropUrl,
  replaceAssetId,
  onClose,
  onSelect,
}) => {
  const [tab, setTab] = useState<'upload' | 'library' | 'crop'>(
    initialCropUrl ? 'crop' : 'upload',
  );
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [loadingLib, setLoadingLib] = useState(false);
  const [folderFilter, setFolderFilter] = useState<MediaFolder | 'ALL'>(defaultFolder);
  const [uploadFolder, setUploadFolder] = useState<MediaFolder>(defaultFolder);
  const [search, setSearch] = useState('');

  // Upload & Crop state
  const [dragging, setDragging] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string>(initialCropUrl || '');
  const [previewMime, setPreviewMime] = useState<string>('image/png');
  const [customTitle, setCustomTitle] = useState('');
  const [aspectPreset, setAspectPreset] = useState<AspectPreset>(isLogo ? 'free' : '16:9');
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [focalX, setFocalX] = useState<number>(50);
  const [focalY, setFocalY] = useState<number>(50);
  const [progressText, setProgressText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const fetchLibrary = useCallback(async () => {
    setLoadingLib(true);
    try {
      const res = await fetch('/api/admin/media', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setAssets(data.media || []);
      }
    } finally {
      setLoadingLib(false);
    }
  }, [adminToken]);

  useEffect(() => {
    if (!open) return;
    setError('');
    setProgressPct(0);
    setProgressText('');
    setUploadFolder(defaultFolder);
    setFolderFilter(defaultFolder);
    if (initialCropUrl) {
      setTab('crop');
      setPreviewUrl(initialCropUrl);
    } else {
      setTab('upload');
      setPreviewUrl('');
      setPendingFiles([]);
    }
    setZoomPct(100);
    setFocalX(50);
    setFocalY(50);
    void fetchLibrary();
  }, [open, defaultFolder, initialCropUrl, fetchLibrary]);

  useEffect(() => {
    if (!pendingFiles.length) return;
    const first = pendingFiles[0];
    setPreviewMime(first.type || 'image/png');
    setCustomTitle(first.name.replace(/\.[^.]+$/, ''));
    const objectUrl = URL.createObjectURL(first);
    setPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [pendingFiles]);

  const computeNormalizedCrop = useCallback((): CropAreaNormalized | undefined => {
    if (zoomPct <= 100 && aspectPreset === 'free') return undefined;
    const scale = 100 / Math.max(100, zoomPct);
    let w = scale;
    let h = scale;
    if (aspectPreset === '16:9') {
      h = Math.min(1, w * 0.5625);
    } else if (aspectPreset === '4:3') {
      h = Math.min(1, w * 0.75);
    } else if (aspectPreset === '1:1') {
      h = w;
    }
    const maxX = Math.max(0, 1 - w);
    const maxY = Math.max(0, 1 - h);
    return {
      x: Math.min(maxX, Math.max(0, (focalX / 100) * maxX)),
      y: Math.min(maxY, Math.max(0, (focalY / 100) * maxY)),
      w,
      h,
    };
  }, [zoomPct, aspectPreset, focalX, focalY]);

  const handleFilesPicked = (files: FileList | File[]) => {
    setError('');
    const valid = Array.from(files).filter((f) => {
      const m = f.type.toLowerCase();
      const name = f.name.toLowerCase();
      const isImg = m.startsWith('image/') || /\.(png|jpe?g|webp|svg)$/.test(name);
      const isVid = allowVideo && (m.startsWith('video/') || /\.(mp4|webm|mov)$/.test(name));
      return isImg || isVid;
    });
    if (valid.length === 0) {
      setError(
        allowVideo
          ? 'Please choose a PNG, JPG, SVG, WebP image or MP4/WebM video.'
          : 'Please choose a PNG, JPG, SVG, or WebP image file.',
      );
      return;
    }
    setPendingFiles(valid);
  };

  const handleUploadSubmit = async () => {
    if (tab === 'crop' && previewUrl) {
      setBusy(true);
      setError('');
      setProgressText('Cropping & optimizing Desktop + Mobile sizes...');
      setProgressPct(35);
      try {
        const crop = computeNormalizedCrop() || { x: 0, y: 0, w: 1, h: 1 };
        const pair = await cropExistingImageUrl(previewUrl, crop, isLogo);
        const uploaded = await uploadOptimizedMediaPair({
          adminToken,
          filename: `${customTitle || 'cropped-image'}.png`,
          title: customTitle || 'Cropped Website Graphic',
          folder: uploadFolder,
          desktopDataUrl: pair.desktopDataUrl,
          mobileDataUrl: pair.mobileDataUrl,
          width: pair.width,
          height: pair.height,
          objectPosition: `${focalX}% ${focalY}%`,
          allowVideo: false,
          replaceAssetId,
          onProgress: (pct, msg) => {
            setProgressPct(pct);
            if (msg) setProgressText(msg);
          },
        });
        setProgressPct(100);
        onSelect({
          url: uploaded.url,
          desktopUrl: uploaded.desktopUrl,
          mobileUrl: uploaded.mobileUrl,
          mediaType: uploaded.mediaType,
          asset: uploaded.asset,
        });
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Cropping failed.');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (pendingFiles.length === 0) {
      setError('Select or drop a file first.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      let lastSelection: MediaSelectionResult | null = null;
      const crop = pendingFiles.length === 1 ? computeNormalizedCrop() : undefined;

      for (let i = 0; i < pendingFiles.length; i += 1) {
        const file = pendingFiles[i];
        setProgressText(`Optimizing ${file.name} (${i + 1}/${pendingFiles.length})...`);
        setProgressPct(Math.round(((i + 0.15) / pendingFiles.length) * 100));

        const pair = await prepareMediaForUpload(file, { isLogo, crop });
        const uploaded = await uploadOptimizedMediaPair({
          adminToken,
          filename: file.name,
          title:
            pendingFiles.length === 1 && customTitle.trim()
              ? customTitle.trim()
              : file.name.replace(/\.[^.]+$/, ''),
          folder: uploadFolder,
          desktopDataUrl: pair.desktopDataUrl,
          mobileDataUrl: pair.mobileDataUrl,
          width: pair.width,
          height: pair.height,
          objectPosition: `${focalX}% ${focalY}%`,
          allowVideo: allowVideo || pair.mediaType === 'video',
          replaceAssetId: pendingFiles.length === 1 ? replaceAssetId : undefined,
          onProgress: (pct, msg) => {
            const overall = Math.round(((i + pct / 100) / pendingFiles.length) * 100);
            setProgressPct(overall);
            if (msg) setProgressText(`${msg} (${i + 1}/${pendingFiles.length})`);
          },
        });

        lastSelection = {
          url: uploaded.url,
          desktopUrl: uploaded.desktopUrl,
          mobileUrl: uploaded.mobileUrl,
          mediaType: uploaded.mediaType,
          asset: uploaded.asset,
        };
      }

      setProgressPct(100);
      setProgressText('Upload complete');
      if (lastSelection) {
        onSelect(lastSelection);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setBusy(false);
    }
  };

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((a) => {
      if (!allowVideo && a.mediaType === 'video') return false;
      if (folderFilter !== 'ALL' && a.folder !== folderFilter) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.originalFilename.toLowerCase().includes(q) ||
        a.folder.toLowerCase().includes(q)
      );
    });
  }, [assets, allowVideo, folderFilter, search]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-[#D4AF37]/60 shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 bg-[#075C2A] text-white flex items-center justify-between border-b border-[#D4AF37]/50">
          <div>
            <h3 className="text-base font-bold">{title}</h3>
            <p className="text-[11px] text-[#E8D5A3]">
              Supports PNG (transparent), JPG, SVG, WebP{allowVideo ? ', MP4/WebM' : ''} · Auto-optimized for Desktop &amp; Mobile
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-emerald-100 hover:bg-white/10"
            aria-label="Close media modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-6 pt-3 pb-2 border-b border-slate-200 flex flex-wrap items-center gap-2 bg-[#F5F7F5]">
          <button
            type="button"
            onClick={() => setTab('upload')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
              tab === 'upload'
                ? 'bg-[#075C2A] text-[#E8D5A3] border-[#D4AF37]'
                : 'bg-white text-slate-700 border-slate-200 hover:border-[#16A629]'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload New Media</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('library')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
              tab === 'library'
                ? 'bg-[#075C2A] text-[#E8D5A3] border-[#D4AF37]'
                : 'bg-white text-slate-700 border-slate-200 hover:border-[#16A629]'
            }`}
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Select from Media Library ({assets.length})</span>
          </button>
          {initialCropUrl && (
            <button
              type="button"
              onClick={() => setTab('crop')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                tab === 'crop'
                  ? 'bg-[#075C2A] text-[#E8D5A3] border-[#D4AF37]'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-[#16A629]'
              }`}
            >
              <Crop className="w-3.5 h-3.5" />
              <span>Crop &amp; Position Current Image</span>
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl">
              {error}
            </div>
          )}

          {(tab === 'upload' || tab === 'crop') && (
            <div className="space-y-5">
              {tab === 'upload' && (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    if (e.dataTransfer.files?.length) {
                      handleFilesPicked(e.dataTransfer.files);
                    }
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-colors ${
                    dragging
                      ? 'border-[#16A629] bg-emerald-50'
                      : 'border-[#D4AF37]/70 bg-[#F5F7F5] hover:border-[#16A629]'
                  }`}
                >
                  <Upload className="w-8 h-8 text-[#075C2A] mx-auto mb-2" />
                  <p className="text-sm font-bold text-[#075C2A]">
                    Drag &amp; Drop {allowVideo ? 'Images or Videos' : 'Images'} Here, or Click to Browse
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {isLogo
                      ? 'PNG with transparent background, SVG vector, JPG or WebP. Original logo proportions preserved.'
                      : 'Upload single or multiple files at once. Transparent PNG, JPG, SVG, and WebP supported.'}
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple={!isLogo && !replaceAssetId}
                    accept={allowVideo ? ALLOWED_MEDIA_ACCEPT : ALLOWED_IMAGE_ACCEPT}
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) handleFilesPicked(e.target.files);
                    }}
                  />
                </div>
              )}

              {/* Preview + Crop / Focal Position Controls */}
              {previewUrl && (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-5 bg-slate-50 border border-slate-200 rounded-2xl p-4">
                  <div className="md:col-span-6 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[#075C2A]">Preview Before Publishing</span>
                      {pendingFiles.length > 1 && (
                        <span className="text-[11px] font-semibold text-emerald-700">
                          +{pendingFiles.length - 1} more queued
                        </span>
                      )}
                    </div>
                    <div
                      className="relative h-56 rounded-xl border border-slate-300 overflow-hidden flex items-center justify-center"
                      style={{
                        backgroundImage:
                          'linear-gradient(45deg, #e5e7eb 25%, transparent 25%), linear-gradient(-45deg, #e5e7eb 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e5e7eb 75%), linear-gradient(-45deg, transparent 75%, #e5e7eb 75%)',
                        backgroundSize: '16px 16px',
                        backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                      }}
                    >
                      {previewMime.startsWith('video/') ? (
                        <video src={previewUrl} controls className="w-full h-full object-contain" />
                      ) : (
                        <img
                          src={previewUrl}
                          alt="Media preview"
                          className={`w-full h-full transition-transform ${
                            isLogo ? 'object-contain p-3' : 'object-cover'
                          }`}
                          style={{
                            objectPosition: `${focalX}% ${focalY}%`,
                            transform: `scale(${zoomPct / 100})`,
                          }}
                        />
                      )}
                    </div>
                  </div>

                  <div className="md:col-span-6 space-y-3 text-xs">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Media Title</label>
                      <input
                        type="text"
                        value={customTitle}
                        onChange={(e) => setCustomTitle(e.target.value)}
                        placeholder="e.g. Official Plug Me Logo"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Folder</label>
                      <select
                        value={uploadFolder}
                        onChange={(e) => setUploadFolder(e.target.value as MediaFolder)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                      >
                        {MEDIA_FOLDERS.map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </select>
                    </div>

                    {!previewMime.startsWith('video/') && !previewMime.includes('svg') && (
                      <>
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">
                            Crop Frame / Aspect Ratio
                          </label>
                          <div className="flex flex-wrap gap-1.5">
                            {(
                              [
                                ['free', 'Original'],
                                ['16:9', '16:9 Banner'],
                                ['4:3', '4:3 Product'],
                                ['1:1', '1:1 Square'],
                              ] as const
                            ).map(([preset, lbl]) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setAspectPreset(preset)}
                                className={`px-2.5 py-1 rounded-md border font-medium ${
                                  aspectPreset === preset
                                    ? 'bg-[#075C2A] text-[#E8D5A3] border-[#D4AF37]'
                                    : 'bg-white text-slate-700 border-slate-200'
                                }`}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Zoom ({zoomPct}%)
                            </label>
                            <input
                              type="range"
                              min={100}
                              max={200}
                              step={5}
                              value={zoomPct}
                              onChange={(e) => setZoomPct(Number(e.target.value))}
                              className="w-full accent-[#16A629]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Focal X ({focalX}%)
                            </label>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              value={focalX}
                              onChange={(e) => setFocalX(Number(e.target.value))}
                              className="w-full accent-[#16A629]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Focal Y ({focalY}%)
                            </label>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              value={focalY}
                              onChange={(e) => setFocalY(Number(e.target.value))}
                              className="w-full accent-[#16A629]"
                            />
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {busy && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 space-y-2">
                  <div className="flex justify-between text-xs font-semibold text-[#075C2A]">
                    <span>{progressText || 'Uploading...'}</span>
                    <span className="tabular-nums">{progressPct}%</span>
                  </div>
                  <div className="h-2 bg-emerald-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#16A629] transition-all"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'library' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFolderFilter('ALL')}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md border ${
                      folderFilter === 'ALL'
                        ? 'bg-[#075C2A] text-[#E8D5A3] border-[#D4AF37]'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    All Folders
                  </button>
                  {MEDIA_FOLDERS.map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFolderFilter(f)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md border ${
                        folderFilter === f
                          ? 'bg-[#075C2A] text-[#E8D5A3] border-[#D4AF37]'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search media..."
                    className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              {loadingLib ? (
                <p className="text-xs text-slate-500 py-8 text-center">Loading uploaded media library...</p>
              ) : filteredAssets.length === 0 ? (
                <div className="border border-dashed border-slate-200 rounded-2xl p-10 text-center space-y-2">
                  <ImageIcon className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="text-sm font-semibold text-slate-700">No media in this folder yet</p>
                  <p className="text-xs text-slate-500">
                    Switch to &ldquo;Upload New Media&rdquo; to upload logos, banners, or product graphics.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {filteredAssets.map((asset) => (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => {
                        onSelect({
                          url: asset.url,
                          desktopUrl: asset.desktopUrl,
                          mobileUrl: asset.mobileUrl,
                          mediaType: asset.mediaType,
                          asset,
                        });
                        onClose();
                      }}
                      className="group text-left bg-white border border-slate-200 hover:border-[#16A629] rounded-xl overflow-hidden transition-all flex flex-col"
                    >
                      <div className="aspect-[4/3] bg-slate-100 relative overflow-hidden">
                        {asset.mediaType === 'video' ? (
                          <div className="w-full h-full flex flex-col items-center justify-center bg-[#05441F] text-[#E8D5A3]">
                            <Video className="w-6 h-6 mb-1" />
                            <span className="text-[10px] font-mono">VIDEO</span>
                          </div>
                        ) : (
                          <ResilientImage
                            src={asset.url}
                            alt={asset.title}
                            showAdminError
                            className="w-full h-full object-contain p-1.5 group-hover:scale-105 transition-transform"
                          />
                        )}
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 text-[10px] font-semibold bg-[#075C2A]/90 text-[#E8D5A3] rounded">
                          {asset.folder}
                        </span>
                      </div>
                      <div className="p-2.5 space-y-1">
                        <p className="text-xs font-semibold text-slate-900 truncate">{asset.title}</p>
                        <p className="text-[10px] text-slate-500 truncate">
                          {asset.inUseLocations && asset.inUseLocations.length > 0
                            ? `Used in ${asset.inUseLocations.length} place(s)`
                            : 'Unused in library'}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Desktop &amp; mobile sizes are generated automatically while preserving PNG alpha &amp; SVG vectors.</span>
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold bg-white border border-slate-200 text-slate-700 rounded-lg"
            >
              Cancel
            </button>
            {(tab === 'upload' || tab === 'crop') && (
              <button
                type="button"
                disabled={busy || (tab === 'upload' && pendingFiles.length === 0)}
                onClick={() => void handleUploadSubmit()}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold green-cta rounded-lg disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5 text-[#E8D5A3]" />
                <span>{busy ? 'Processing...' : tab === 'crop' ? 'Save Cropped Image' : 'Upload & Select'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
