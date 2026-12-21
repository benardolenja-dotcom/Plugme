import React, { useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { sanitizePersistentImageUrl } from '../lib/mediaUpload';

export interface ResilientImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string | null;
  fallback?: React.ReactNode;
  showAdminError?: boolean;
  onLoadStatusChange?: (status: 'loading' | 'loaded' | 'error') => void;
}

export const ResilientImage: React.FC<ResilientImageProps> = ({
  src,
  alt = '',
  fallback = null,
  showAdminError = false,
  onLoadStatusChange,
  onError,
  onLoad,
  className = '',
  ...rest
}) => {
  const cleanSrc = sanitizePersistentImageUrl(src);
  const [hasError, setHasError] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setHasError(false);
    setLoaded(false);
    if (!cleanSrc) {
      onLoadStatusChange?.(src ? 'error' : 'loading');
    } else {
      onLoadStatusChange?.('loading');
    }
  }, [cleanSrc, src, onLoadStatusChange]);

  if (!cleanSrc || hasError) {
    if (showAdminError && src) {
      return (
        <div
          role="alert"
          className="inline-flex flex-col items-center justify-center gap-1 p-2 bg-red-50 border border-red-300 text-red-700 rounded-lg text-center max-w-full overflow-hidden"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="text-[11px] font-semibold leading-tight">
            {!cleanSrc ? 'Invalid image URL' : 'Image failed to load'}
          </span>
          <span className="text-[10px] font-mono text-red-600/80 truncate max-w-[180px]" title={String(src)}>
            {String(src)}
          </span>
        </div>
      );
    }
    return <>{fallback}</>;
  }

  return (
    <img
      {...rest}
      src={cleanSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      className={`${className} ${!loaded ? 'bg-slate-100/80 animate-pulse' : ''}`.trim()}
      onLoad={(e) => {
        setLoaded(true);
        onLoadStatusChange?.('loaded');
        onLoad?.(e);
      }}
      onError={(e) => {
        setLoaded(true);
        setHasError(true);
        onLoadStatusChange?.('error');
        onError?.(e);
      }}
    />
  );
};
