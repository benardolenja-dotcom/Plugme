export interface OptimizedImagePair {
  desktopDataUrl: string;
  mobileDataUrl: string;
  width?: number;
  height?: number;
  mediaType: 'image' | 'video';
}

export interface CropAreaNormalized {
  x: number; // 0..1 left
  y: number; // 0..1 top
  w: number; // 0..1 width
  h: number; // 0..1 height
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Could not read file "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image decoding failed. Check that the file is a valid PNG, JPG, SVG, or WebP.'));
    img.src = src;
  });
}

function renderResizedDataUrl(
  img: HTMLImageElement,
  maxWidth: number,
  outputMime: 'image/png' | 'image/jpeg' | 'image/webp',
  quality: number,
  crop?: CropAreaNormalized,
): { dataUrl: string; width: number; height: number } {
  const natW = img.naturalWidth || img.width || 1;
  const natH = img.naturalHeight || img.height || 1;
  const sx = Math.max(0, Math.round((crop?.x ?? 0) * natW));
  const sy = Math.max(0, Math.round((crop?.y ?? 0) * natH));
  const sw = Math.max(1, Math.min(natW - sx, Math.round((crop?.w ?? 1) * natW)));
  const sh = Math.max(1, Math.min(natH - sy, Math.round((crop?.h ?? 1) * natH)));

  const scale = sw > maxWidth ? maxWidth / sw : 1;
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas unavailable.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
  return {
    dataUrl: canvas.toDataURL(outputMime, quality),
    width: dw,
    height: dh,
  };
}

export async function prepareMediaForUpload(
  file: File,
  options?: {
    isLogo?: boolean;
    crop?: CropAreaNormalized;
  },
): Promise<OptimizedImagePair> {
  const rawDataUrl = await readFileAsDataUrl(file);
  const mime = file.type.toLowerCase();

  if (mime.startsWith('video/')) {
    return {
      desktopDataUrl: rawDataUrl,
      mobileDataUrl: rawDataUrl,
      mediaType: 'video',
    };
  }

  // Keep SVG crisp without rasterization
  if (mime === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
    return {
      desktopDataUrl: rawDataUrl,
      mobileDataUrl: rawDataUrl,
      mediaType: 'image',
    };
  }

  const img = await loadImage(rawDataUrl);
  // Preserve alpha channel cleanly for PNG logos/transparent graphics; optimize JPEGs/WebP cleanly
  const outMime: 'image/png' | 'image/jpeg' | 'image/webp' =
    mime === 'image/png' || options?.isLogo
      ? 'image/png'
      : mime === 'image/webp'
        ? 'image/webp'
        : 'image/jpeg';

  const desktopMax = options?.isLogo ? 800 : 1800;
  const mobileMax = options?.isLogo ? 420 : 900;

  const desktop = renderResizedDataUrl(img, desktopMax, outMime, 0.9, options?.crop);
  const mobile = renderResizedDataUrl(img, mobileMax, outMime, 0.84, options?.crop);

  return {
    desktopDataUrl: desktop.dataUrl,
    mobileDataUrl: mobile.dataUrl,
    width: desktop.width,
    height: desktop.height,
    mediaType: 'image',
  };
}

export async function cropExistingImageUrl(
  imageUrl: string,
  crop: CropAreaNormalized,
  isLogo = false,
): Promise<OptimizedImagePair> {
  const img = await loadImage(imageUrl);
  const lower = imageUrl.toLowerCase();
  const outMime: 'image/png' | 'image/jpeg' | 'image/webp' =
    lower.endsWith('.png') || isLogo ? 'image/png' : lower.endsWith('.webp') ? 'image/webp' : 'image/jpeg';

  const desktop = renderResizedDataUrl(img, isLogo ? 800 : 1800, outMime, 0.9, crop);
  const mobile = renderResizedDataUrl(img, isLogo ? 420 : 900, outMime, 0.84, crop);
  return {
    desktopDataUrl: desktop.dataUrl,
    mobileDataUrl: mobile.dataUrl,
    width: desktop.width,
    height: desktop.height,
    mediaType: 'image',
  };
}
