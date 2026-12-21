import React, { useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { sanitizePersistentImageUrl } from '../lib/mediaUpload';
import { ResilientImage } from './ResilientImage';

interface PlugMeLogoProps {
  text?: string;
  variant?: 'on-dark' | 'on-light';
  compact?: boolean;
  desktopLogoUrl?: string;
  mobileLogoUrl?: string;
  forceMode?: 'desktop' | 'mobile';
  showAdminError?: boolean;
}

export const PlugMeLogo: React.FC<PlugMeLogoProps> = ({
  text = 'PLUG ME ACCESSORIES',
  variant = 'on-dark',
  compact = false,
  desktopLogoUrl,
  mobileLogoUrl,
  forceMode,
  showAdminError = false,
}) => {
  const isDarkBg = variant === 'on-dark';
  const cleanDesktop = sanitizePersistentImageUrl(desktopLogoUrl);
  const cleanMobile = sanitizePersistentImageUrl(mobileLogoUrl);

  const resolvedDesktop =
    cleanDesktop || (forceMode === 'desktop' ? '' : cleanMobile);
  const resolvedMobile =
    cleanMobile || (forceMode === 'mobile' ? '' : cleanDesktop);

  const [desktopErr, setDesktopErr] = useState(false);
  const [mobileErr, setMobileErr] = useState(false);

  useEffect(() => {
    setDesktopErr(false);
  }, [resolvedDesktop]);

  useEffect(() => {
    setMobileErr(false);
  }, [resolvedMobile]);

  const showCustomDesktop =
    forceMode !== 'mobile' && Boolean(resolvedDesktop && !desktopErr);
  const showCustomMobile =
    forceMode !== 'desktop' && Boolean(resolvedMobile && !mobileErr);

  if (showAdminError && ((forceMode === 'desktop' && desktopErr) || (forceMode === 'mobile' && mobileErr))) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-red-50 border border-red-300 text-red-700 rounded-md text-[11px] font-semibold">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
        Logo image failed to load
      </span>
    );
  }

  if (showCustomDesktop || showCustomMobile) {
    return (
      <span className="inline-flex items-center whitespace-nowrap shrink-0 select-none">
        {showCustomDesktop && (
          <ResilientImage
            src={resolvedDesktop}
            alt={text}
            onError={() => setDesktopErr(true)}
            className={`${
              compact ? 'h-8 max-w-[155px]' : 'h-10 max-w-[205px]'
            } ${forceMode === 'desktop' ? 'block' : 'hidden md:block'} w-auto object-contain`}
          />
        )}
        {showCustomMobile && (
          <ResilientImage
            src={resolvedMobile}
            alt={text}
            onError={() => setMobileErr(true)}
            className={`${
              compact ? 'h-8 max-w-[140px]' : 'h-9 max-w-[170px]'
            } ${forceMode === 'mobile' ? 'block' : 'block md:hidden'} w-auto object-contain`}
          />
        )}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      {/* Official Plug Me Emblem (Vibrant Green + Forest Green + Metallic Gold touch) */}
      <svg
        width={compact ? 30 : 34}
        height={compact ? 30 : 34}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="plugme-green-grad" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#16A629" />
            <stop offset="100%" stopColor="#075C2A" />
          </linearGradient>
          <linearGradient id="plugme-gold-stroke" x1="6" y1="4" x2="34" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#E8D5A3" />
            <stop offset="50%" stopColor="#D4AF37" />
            <stop offset="100%" stopColor="#B88E1E" />
          </linearGradient>
        </defs>
        <rect
          x="2"
          y="2"
          width="36"
          height="36"
          rx="10"
          fill="url(#plugme-green-grad)"
          stroke="url(#plugme-gold-stroke)"
          strokeWidth="1.6"
        />
        {/* Prongs with subtle gold tips */}
        <rect x="14.5" y="8" width="3" height="6.5" rx="1.2" fill="#E8D5A3" />
        <rect x="22.5" y="8" width="3" height="6.5" rx="1.2" fill="#E8D5A3" />
        {/* Plug Head */}
        <path
          d="M12 15.5C12 14.6716 12.6716 14 13.5 14H26.5C27.3284 14 28 14.6716 28 15.5V19.5C28 23.6421 24.6421 27 20.5 27H19.5C15.3579 27 12 23.6421 12 19.5V15.5Z"
          fill="#FFFFFF"
        />
        {/* Energy Spark Accent in Lime + Gold */}
        <path
          d="M21 17.2L18.2 21H20.3L19.4 24.3L22.5 20.3H20.4L21 17.2Z"
          fill="#16A629"
        />
        {/* Cord Base */}
        <path
          d="M20 27V32.5"
          stroke="#8BCF35"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      </svg>

      <span className="font-display font-bold tracking-tight text-sm md:text-base leading-none">
        {text.toUpperCase() === 'PLUG ME ACCESSORIES' ? (
          <>
            <span className={isDarkBg ? 'text-white' : 'text-[#075C2A]'}>PLUG ME </span>
            <span className={isDarkBg ? 'text-[#E8D5A3]' : 'text-[#16A629]'}>ACCESSORIES</span>
          </>
        ) : (
          <span className={isDarkBg ? 'text-white' : 'text-[#075C2A]'}>{text}</span>
        )}
      </span>
    </span>
  );
};
