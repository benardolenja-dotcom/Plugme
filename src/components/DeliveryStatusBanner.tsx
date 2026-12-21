import React, { useEffect, useState } from 'react';
import { AlertTriangle, CalendarClock, Clock, PauseCircle, Truck } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  formatTimeDisplay,
  getLiveDeliveryStatus,
  type LiveDeliveryBadge,
} from '../lib/deliverySchedule';

interface DeliveryStatusBannerProps {
  variant?: 'strip' | 'compact' | 'card';
  zoneId?: string;
  zoneName?: string;
  className?: string;
}

const BADGE_STYLES: Record<
  LiveDeliveryBadge,
  { dot: string; text: string; bg: string; border: string }
> = {
  'Deliveries Open': {
    dot: 'bg-[#16A629]',
    text: 'text-[#075C2A]',
    bg: 'bg-emerald-50',
    border: 'border-[#16A629]/40',
  },
  'Deliveries Closing Soon': {
    dot: 'bg-amber-500',
    text: 'text-amber-900',
    bg: 'bg-amber-50',
    border: 'border-[#D4AF37]',
  },
  'Deliveries Closed': {
    dot: 'bg-slate-500',
    text: 'text-slate-700',
    bg: 'bg-slate-100',
    border: 'border-slate-300',
  },
};

export const DeliveryStatusBanner: React.FC<DeliveryStatusBannerProps> = ({
  variant = 'strip',
  zoneId,
  zoneName,
  className = '',
}) => {
  const { deliveryHours } = useStore();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const live = getLiveDeliveryStatus(deliveryHours, zoneId, nowMs);
  const style = BADGE_STYLES[live.status];

  if (variant === 'strip') {
    return (
      <div
        className={`bg-white border-b border-[#D4AF37]/35 text-[#1F2923] ${className}`}
        aria-live="polite"
      >
        <div className="max-w-[1320px] mx-auto px-4 md:px-6 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border font-semibold ${style.bg} ${style.border} ${style.text}`}
            >
              <span className={`w-2 h-2 rounded-full ${style.dot} animate-pulse`} />
              <span>{live.paused ? 'Deliveries Paused' : live.status}</span>
            </span>

            <span className="text-slate-600 flex items-center gap-1.5 truncate">
              <Truck className="w-3.5 h-3.5 text-[#16A629] shrink-0" />
              {live.paused ? (
                <span className="text-amber-800 font-medium truncate">{live.pauseNotice}</span>
              ) : (
                <span>
                  Today: <strong className="text-[#075C2A]">{live.todayHoursLabel}</strong>
                  {live.todaySchedule.enabled && !live.cutoffPassedToday && (
                    <span className="hidden md:inline text-slate-500">
                      {' '}
                      · Same-day cut-off {formatTimeDisplay(live.todaySchedule.sameDayCutoff)}
                    </span>
                  )}
                </span>
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] md:text-xs">
            {!live.paused && live.countdownSeconds !== null && (
              <span className="inline-flex items-center gap-1.5 font-medium text-[#075C2A] bg-[#F5F7F5] border border-[#D4AF37]/40 px-2.5 py-0.5 rounded-md tabular-nums">
                <CalendarClock className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>{live.countdownLabel}</span>
                <span className="font-mono font-bold">{live.countdownFormatted}</span>
                {live.status === 'Deliveries Closed' && live.nextOpenDisplay && (
                  <span className="hidden xl:inline text-slate-600 font-normal">
                    · Next: {live.nextOpenDisplay}
                  </span>
                )}
              </span>
            )}

            <span className="inline-flex items-center gap-1.5 text-slate-600 tabular-nums">
              <Clock className="w-3.5 h-3.5 text-[#16A629]" />
              <span className="hidden sm:inline">{live.nairobi.dateFormatted} ·</span>
              <span className="font-mono font-semibold text-[#1F2923]">
                {live.nairobi.timeFormatted} EAT
              </span>
            </span>
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'compact') {
    return (
      <div
        className={`rounded-xl border p-3 text-xs space-y-1.5 ${
          live.paused
            ? 'bg-amber-50 border-amber-300 text-amber-950'
            : `${style.bg} ${style.border} text-[#1F2923]`
        } ${className}`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className={`inline-flex items-center gap-1.5 font-bold ${style.text}`}>
            <span className={`w-2 h-2 rounded-full ${style.dot}`} />
            <span>{live.paused ? 'Deliveries Paused' : live.status}</span>
          </span>
          <span className="font-mono text-[11px] font-semibold text-slate-600 tabular-nums">
            {live.nairobi.timeFormatted} EAT
          </span>
        </div>

        {live.paused ? (
          <p className="text-[11px] leading-snug">{live.pauseNotice}</p>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-600">
            <span>
              Hours: <strong className="text-[#075C2A]">{live.todayHoursLabel}</strong>
            </span>
            {live.countdownSeconds !== null && (
              <span className="font-mono font-semibold text-[#075C2A] tabular-nums">
                {live.countdownLabel} {live.countdownFormatted}
              </span>
            )}
          </div>
        )}
        {!live.paused && live.status === 'Deliveries Closed' && live.nextOpenDisplay && (
          <p className="text-[11px] text-slate-600">
            Next opening: <strong className="text-[#075C2A]">{live.nextOpenDisplay}</strong>
          </p>
        )}
      </div>
    );
  }

  // 'card' variant for Cart, Checkout & Delivery Policy pages
  return (
    <div
      className={`rounded-2xl border p-4 space-y-3 ${
        live.paused
          ? 'bg-amber-50/90 border-amber-300'
          : 'bg-[#F5F7F5] border-[#D4AF37]/45'
      } ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold ${style.bg} ${style.border} ${style.text}`}
          >
            {live.paused ? (
              <PauseCircle className="w-3.5 h-3.5 text-amber-700" />
            ) : (
              <span className={`w-2 h-2 rounded-full ${style.dot}`} />
            )}
            <span>{live.paused ? 'Deliveries Paused' : live.status}</span>
          </span>
          {zoneName && (
            <span className="text-xs font-semibold text-[#075C2A]">{zoneName}</span>
          )}
        </div>

        <div className="inline-flex items-center gap-1.5 text-xs text-slate-600 bg-white border border-slate-200 px-2.5 py-1 rounded-lg tabular-nums">
          <Clock className="w-3.5 h-3.5 text-[#16A629]" />
          <span>{live.nairobi.dateFormatted}</span>
          <span className="font-mono font-bold text-[#075C2A]">{live.nairobi.timeFormatted} EAT</span>
        </div>
      </div>

      {live.paused ? (
        <div className="flex items-start gap-2 text-xs text-amber-900 bg-white/80 border border-amber-200 rounded-xl p-3">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <p className="leading-relaxed">{live.pauseNotice}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div className="bg-white border border-slate-200 rounded-xl p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Today&apos;s Delivery Window
            </p>
            <p className="text-sm font-bold text-[#075C2A] mt-0.5">{live.todayHoursLabel}</p>
            <p className="text-[11px] text-slate-500 mt-1">
              {live.todaySchedule.enabled
                ? live.cutoffPassedToday
                  ? `Same-day cut-off (${formatTimeDisplay(live.todaySchedule.sameDayCutoff)}) passed · Next-day slots open`
                  : `Order before ${formatTimeDisplay(live.todaySchedule.sameDayCutoff)} EAT for same-day delivery`
                : 'Select an upcoming open delivery date in checkout'}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {live.status === 'Deliveries Closed' ? 'Next Delivery Opening' : 'Live Window Countdown'}
            </p>
            <p className="text-sm font-bold font-mono text-[#075C2A] mt-0.5 tabular-nums">
              {live.countdownLabel} {live.countdownFormatted}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              {live.status === 'Deliveries Closed' && live.nextOpenDisplay
                ? `Reopens ${live.nextOpenDisplay}`
                : `Est. dispatch prep: ~${live.todaySchedule.preparationMinutes} mins (${live.todaySchedule.estimatedWindowText})`}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
