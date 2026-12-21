import React, { useEffect, useState } from 'react';
import { Check, ShieldCheck, X } from 'lucide-react';
import {
  getAnalyticsConsent,
  setAnalyticsConsent,
  trackVisitorEvent,
  type AnalyticsConsentState,
} from '../lib/visitorAnalytics';
import { useStore } from '../context/StoreContext';

export const AnalyticsConsentBanner: React.FC = () => {
  const { navigate } = useStore();
  const [consent, setConsent] = useState<AnalyticsConsentState>(() => getAnalyticsConsent());
  const [open, setOpen] = useState<boolean>(() => getAnalyticsConsent() === 'unset');

  useEffect(() => {
    const onOpen = () => {
      setConsent(getAnalyticsConsent());
      setOpen(true);
    };
    window.addEventListener('plugme-open-consent', onOpen);
    return () => window.removeEventListener('plugme-open-consent', onOpen);
  }, []);

  if (!open) return null;

  const accept = () => {
    setAnalyticsConsent('accepted');
    setConsent('accepted');
    setOpen(false);
    trackVisitorEvent({
      eventName: 'page_view',
      path: window.location.pathname || '/',
    });
  };

  const decline = () => {
    setAnalyticsConsent('declined');
    setConsent('declined');
    setOpen(false);
  };

  return (
    <div
      role="dialog"
      aria-label="Visitor analytics privacy consent"
      className="fixed bottom-4 left-4 right-4 md:right-auto md:max-w-md z-50 bg-[#05441F] text-white border-2 border-[#D4AF37]/80 rounded-2xl shadow-2xl p-4 sm:p-5 space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-[#16A629]/25 border border-[#D4AF37]/60 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4 text-[#E8D5A3]" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">Privacy &amp; Visitor Analytics</h3>
            <p className="text-[11px] text-[#E8D5A3]">Kenya Data Protection Act Compliant</p>
          </div>
        </div>
        {consent !== 'unset' && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close privacy preferences"
            className="p-1 text-emerald-200 hover:text-white rounded"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <p className="text-xs text-emerald-100/90 leading-relaxed">
        Plug Me Accessories uses anonymous visitor analytics (including Google Analytics 4) to understand regional demand across Kenya, device compatibility, and page speed. No raw IP addresses or personal details are stored.{' '}
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            navigate('/privacy-policy');
          }}
          className="underline text-[#E8D5A3] hover:text-white font-semibold"
        >
          Read Privacy Policy
        </button>
        .
      </p>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          onClick={accept}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-[#16A629] hover:bg-[#149324] text-white border border-[#D4AF37]"
        >
          <Check className="w-3.5 h-3.5 text-[#E8D5A3]" />
          <span>Accept Analytics</span>
        </button>
        <button
          type="button"
          onClick={decline}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#075C2A] hover:bg-white/10 text-emerald-100 border border-white/25"
        >
          Decline
        </button>
        {consent !== 'unset' && (
          <span className="text-[11px] text-emerald-200/80 ml-auto">
            Current: <strong className="text-[#E8D5A3] capitalize">{consent}</strong>
          </span>
        )}
      </div>
    </div>
  );
};
