import {
  checkIsFirebaseAdminUser,
  syncMediaAssetToFirestore,
  uploadDataUrlToFirebaseStorage,
} from './firebase';
import { prepareMediaForUpload, type CropAreaNormalized } from './imageTools';
import type { MediaAsset, MediaFolder } from '../types';

export const ALLOWED_IMAGE_ACCEPT =
  'image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp,.svg';

export const ALLOWED_MEDIA_ACCEPT =
  'image/png,image/jpeg,image/webp,image/svg+xml,video/mp4,video/webm,.png,.jpg,.jpeg,.webp,.svg,.mp4,.webm';

export function isInvalidTransientUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim().toLowerCase();
  return (
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('file:') ||
    trimmed.startsWith('data:') ||
    trimmed.includes('fakepath') ||
    /^[a-z]:\\/.test(trimmed)
  );
}

export function sanitizePersistentImageUrl(url?: string | null, fallback = ''): string {
  if (!url) return fallback;
  const trimmed = url.trim();
  if (!trimmed || isInvalidTransientUrl(trimmed)) return fallback;
  return trimmed;
}

export function broadcastStoreSync(scope: string): void {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('plugme_store_sync');
      channel.postMessage({ scope, timestamp: Date.now() });
      channel.close();
    }
  } catch {
    // BroadcastChannel unavailable in restricted browser context
  }
}

export interface UnifiedUploadResult {
  url: string;
  desktopUrl: string;
  mobileUrl: string;
  mediaType: 'image' | 'video';
  asset: MediaAsset;
  storageProvider: 'firebase' | 'server';
  storageWarning?: string;
}

export async function reportMediaUploadError(
  adminToken: string,
  details: { stage: string; message: string; filename?: string },
): Promise<void> {
  try {
    await fetch('/api/admin/media/diagnostics/report-error', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify(details),
    });
  } catch {
    // Non-blocking error telemetry
  }
}

export async function uploadOptimizedMediaPair(params: {
  adminToken: string;
  filename: string;
  title?: string;
  folder: MediaFolder;
  desktopDataUrl: string;
  mobileDataUrl: string;
  width?: number;
  height?: number;
  objectPosition?: string;
  allowVideo?: boolean;
  replaceAssetId?: string;
  onProgress?: (pct: number, statusText?: string) => void;
}): Promise<UnifiedUploadResult> {
  const {
    adminToken,
    filename,
    title,
    folder,
    desktopDataUrl,
    mobileDataUrl,
    width,
    height,
    objectPosition,
    allowVideo = false,
    replaceAssetId,
    onProgress,
  } = params;

  let storageWarning: string | undefined;
  const isFirebaseAdmin = await checkIsFirebaseAdminUser();
  if (isFirebaseAdmin) {
    try {
      onProgress?.(15, 'Uploading to Firebase Storage...');
      const stem = title || filename.replace(/\.[^.]+$/, '');
      const desktopUp = await uploadDataUrlToFirebaseStorage(
        desktopDataUrl,
        folder,
        stem,
        (pct) => onProgress?.(Math.min(60, 15 + Math.round(pct * 0.45)), 'Uploading desktop graphic to Firebase Storage...'),
      );

      let mobileUrl = desktopUp.downloadUrl;
      if (mobileDataUrl && mobileDataUrl !== desktopDataUrl) {
        onProgress?.(65, 'Uploading mobile graphic to Firebase Storage...');
        const mobileUp = await uploadDataUrlToFirebaseStorage(
          mobileDataUrl,
          folder,
          `${stem}_mobile`,
          (pct) => onProgress?.(Math.min(88, 65 + Math.round(pct * 0.23)), 'Uploading mobile graphic to Firebase Storage...'),
        );
        mobileUrl = mobileUp.downloadUrl;
      }

      onProgress?.(92, 'Saving permanent URL to media library...');
      const endpoint = replaceAssetId
        ? `/api/admin/media/${replaceAssetId}/replace`
        : '/api/admin/media/register';
      const regRes = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          filename,
          title: stem,
          folder,
          mimeType: desktopUp.contentType,
          mediaType: desktopUp.contentType.startsWith('video/') ? 'video' : 'image',
          url: desktopUp.downloadUrl,
          desktopUrl: desktopUp.downloadUrl,
          mobileUrl,
          width,
          height,
          sizeBytes: desktopUp.sizeBytes,
          objectPosition: objectPosition || 'center center',
        }),
      });
      const regData = await regRes.json();
      if (!regRes.ok) {
        throw new Error(regData.error || 'Could not register Firebase Storage URL.');
      }

      await syncMediaAssetToFirestore(regData.asset as MediaAsset).catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        void reportMediaUploadError(adminToken, {
          stage: 'firestore_media_sync',
          message: msg,
          filename,
        });
      });
      broadcastStoreSync('media');
      onProgress?.(100, 'Uploaded to Firebase Storage');
      return {
        url: regData.url,
        desktopUrl: regData.desktopUrl || regData.url,
        mobileUrl: regData.mobileUrl || regData.url,
        mediaType: regData.mediaType || 'image',
        asset: regData.asset,
        storageProvider: 'firebase',
      };
    } catch (fbErr) {
      const msg = fbErr instanceof Error ? fbErr.message : String(fbErr);
      storageWarning = `Firebase Storage fallback (${msg}). Saved to persistent server storage.`;
      void reportMediaUploadError(adminToken, {
        stage: 'firebase_storage_upload',
        message: msg,
        filename,
      });
    }
  }

  // Server persistent storage upload with real XHR upload progress
  const endpoint = replaceAssetId
    ? `/api/admin/media/${replaceAssetId}/replace`
    : allowVideo
      ? '/api/admin/upload-media'
      : '/api/admin/upload-image';

  const payload = JSON.stringify({
    filename,
    title: title || filename.replace(/\.[^.]+$/, ''),
    folder,
    desktopDataUrl,
    mobileDataUrl,
    width,
    height,
    objectPosition: objectPosition || 'center center',
  });

  const data = await new Promise<{
    url: string;
    desktopUrl?: string;
    mobileUrl?: string;
    mediaType?: 'image' | 'video';
    asset: MediaAsset;
  }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('Authorization', `Bearer ${adminToken}`);
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        const pct = Math.min(95, 20 + Math.round((evt.loaded / evt.total) * 75));
        onProgress(pct, `Uploading ${filename}...`);
      }
    };
    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && json.url) {
          if (isInvalidTransientUrl(json.url)) {
            void reportMediaUploadError(adminToken, {
              stage: 'server_upload_validation',
              message: 'Server returned invalid transient URL.',
              filename,
            });
            reject(new Error('Server returned invalid transient URL.'));
            return;
          }
          resolve(json);
        } else {
          const errMsg = json.error || `Upload failed (HTTP ${xhr.status}).`;
          void reportMediaUploadError(adminToken, {
            stage: 'server_upload',
            message: errMsg,
            filename,
          });
          reject(new Error(errMsg));
        }
      } catch {
        reject(new Error('Invalid server response during media upload.'));
      }
    };
    xhr.onerror = () => {
      void reportMediaUploadError(adminToken, {
        stage: 'server_upload_network',
        message: 'Network error while uploading image.',
        filename,
      });
      reject(new Error('Network error while uploading image.'));
    };
    xhr.send(payload);
  });

  broadcastStoreSync('media');
  onProgress?.(100, 'Upload complete');
  return {
    url: data.url,
    desktopUrl: data.desktopUrl || data.url,
    mobileUrl: data.mobileUrl || data.url,
    mediaType: data.mediaType || 'image',
    asset: data.asset,
    storageProvider: 'server',
    storageWarning,
  };
}

export async function uploadSingleFile(params: {
  file: File;
  adminToken: string;
  folder: MediaFolder;
  title?: string;
  isLogo?: boolean;
  allowVideo?: boolean;
  crop?: CropAreaNormalized;
  objectPosition?: string;
  replaceAssetId?: string;
  onProgress?: (pct: number, statusText?: string) => void;
}): Promise<UnifiedUploadResult> {
  const {
    file,
    adminToken,
    folder,
    title,
    isLogo = false,
    allowVideo = false,
    crop,
    objectPosition,
    replaceAssetId,
    onProgress,
  } = params;

  onProgress?.(10, `Optimizing ${file.name}...`);
  const pair = await prepareMediaForUpload(file, { isLogo, crop });
  return uploadOptimizedMediaPair({
    adminToken,
    filename: file.name,
    title,
    folder,
    desktopDataUrl: pair.desktopDataUrl,
    mobileDataUrl: pair.mobileDataUrl,
    width: pair.width,
    height: pair.height,
    objectPosition,
    allowVideo: allowVideo || pair.mediaType === 'video',
    replaceAssetId,
    onProgress,
  });
}
