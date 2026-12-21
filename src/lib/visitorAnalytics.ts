import type { AnalyticsEventName, TrafficSourceCategory } from '../types';

export const GA4_DEFAULT_MEASUREMENT_ID = 'G-SNWDQCG0X2';
const CONSENT_KEY = 'plugme_analytics_consent_v1';
const VISITOR_ID_KEY = 'plugme_anon_visitor_id_v1';
const SESSION_ID_KEY = 'plugme_anon_session_id_v1';
const SESSION_START_KEY = 'plugme_anon_session_start_v1';
const SESSION_COUNTED_KEY = 'plugme_anon_session_started_flag_v1';

export type AnalyticsConsentState = 'unset' | 'accepted' | 'declined';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    __plugmeGaLoaded?: boolean;
  }
}

export function getAnalyticsMeasurementId(): string {
  const envId = (import.meta.env.VITE_GA4_MEASUREMENT_ID || '').trim();
  return envId || GA4_DEFAULT_MEASUREMENT_ID;
}

export function getAnalyticsConsent(): AnalyticsConsentState {
  if (typeof window === 'undefined') return 'unset';
  try {
    const val = localStorage.getItem(CONSENT_KEY);
    if (val === 'accepted' || val === 'declined') return val;
  } catch {}
  return 'unset';
}

export function setAnalyticsConsent(state: 'accepted' | 'declined'): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CONSENT_KEY, state);
  } catch {}
  window.dispatchEvent(new CustomEvent('plugme-consent-changed', { detail: state }));
  if (state === 'accepted') {
    ensureGa4Initialized();
    updateGaConsent(true);
  } else {
    updateGaConsent(false);
  }
}

function updateGaConsent(granted: boolean): void {
  if (typeof window === 'undefined' || typeof window.gtag !== 'function') return;
  window.gtag('consent', 'update', {
    analytics_storage: granted ? 'granted' : 'denied',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  });
}

export function ensureGa4Initialized(): void {
  if (typeof window === 'undefined') return;
  if (getAnalyticsConsent() !== 'accepted') return;
  if (window.__plugmeGaLoaded) return;

  const measurementId = getAnalyticsMeasurementId();
  if (!measurementId) return;

  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag(...args: unknown[]) {
    window.dataLayer?.push(args);
  };
  window.gtag('consent', 'default', {
    analytics_storage: 'granted',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  });
  window.gtag('js', new Date());
  window.gtag('config', measurementId, {
    anonymize_ip: true,
    send_page_view: false,
  });

  const existingScript = document.querySelector(`script[data-plugme-ga4="${measurementId}"]`);
  if (!existingScript) {
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    script.dataset.plugmeGa4 = measurementId;
    document.head.appendChild(script);
  }
  window.__plugmeGaLoaded = true;
}

function generateAnonToken(prefix: string): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${hex}`;
}

export function getOrCreateVisitorIdentity(): {
  visitorId: string;
  sessionId: string;
  isNewVisitor: boolean;
  sessionDurationSec: number;
} {
  if (typeof window === 'undefined') {
    return { visitorId: 'anon', sessionId: 'sess', isNewVisitor: true, sessionDurationSec: 0 };
  }
  let visitorId = '';
  let isNewVisitor = false;
  try {
    visitorId = localStorage.getItem(VISITOR_ID_KEY) || '';
    if (!visitorId) {
      visitorId = generateAnonToken('vis');
      localStorage.setItem(VISITOR_ID_KEY, visitorId);
      isNewVisitor = true;
    }
  } catch {
    visitorId = generateAnonToken('vis');
    isNewVisitor = true;
  }

  let sessionId = '';
  let sessionStartMs = Date.now();
  try {
    sessionId = sessionStorage.getItem(SESSION_ID_KEY) || '';
    const storedStart = Number(sessionStorage.getItem(SESSION_START_KEY) || 0);
    if (!sessionId) {
      sessionId = generateAnonToken('ses');
      sessionStartMs = Date.now();
      sessionStorage.setItem(SESSION_ID_KEY, sessionId);
      sessionStorage.setItem(SESSION_START_KEY, String(sessionStartMs));
    } else if (storedStart > 0) {
      sessionStartMs = storedStart;
    }
  } catch {
    sessionId = generateAnonToken('ses');
  }

  const sessionDurationSec = Math.max(0, Math.round((Date.now() - sessionStartMs) / 1000));
  return { visitorId, sessionId, isNewVisitor, sessionDurationSec };
}

export function detectClientDeviceTelemetry(): {
  deviceType: 'mobile' | 'tablet' | 'desktop' | 'other';
  deviceBrand: string;
  deviceModel: string;
  os: string;
  browser: string;
  browserVersion: string;
  screenResolution: string;
} {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      deviceType: 'desktop',
      deviceBrand: 'Unknown',
      deviceModel: 'Not exposed by browser',
      os: 'Unknown',
      browser: 'Other',
      browserVersion: '',
      screenResolution: '',
    };
  }

  const ua = navigator.userAgent || '';
  const w = window.innerWidth;
  const isIpad = /iPad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isTabletUa = isIpad || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || /Tablet/i.test(ua);
  const isMobileUa = !isTabletUa && (/Mobi|Android|iPhone|iPod/i.test(ua) || w < 640);

  let deviceType: 'mobile' | 'tablet' | 'desktop' | 'other' = 'desktop';
  if (isTabletUa || (w >= 640 && w < 1024 && 'ontouchstart' in window)) {
    deviceType = 'tablet';
  } else if (isMobileUa) {
    deviceType = 'mobile';
  } else if (/SmartTV|TV|Bot|Crawler/i.test(ua)) {
    deviceType = 'other';
  }

  // Honest OS detection
  let os = 'Unknown';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua) || isIpad) os = 'iOS';
  else if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  // Honest Browser & Version detection
  let browser = 'Other';
  let browserVersion = '';
  const edgeMatch = /Edg\/([0-9.]+)/.exec(ua);
  const samsungMatch = /SamsungBrowser\/([0-9.]+)/.exec(ua);
  const operaMatch = /(?:OPR|Opera)\/([0-9.]+)/.exec(ua);
  const chromeMatch = /(?:Chrome|CriOS)\/([0-9.]+)/.exec(ua);
  const firefoxMatch = /(?:Firefox|FxiOS)\/([0-9.]+)/.exec(ua);
  const safariMatch = /Version\/([0-9.]+).*Safari/.exec(ua);

  if (edgeMatch) {
    browser = 'Edge';
    browserVersion = edgeMatch[1];
  } else if (samsungMatch) {
    browser = 'Samsung Internet';
    browserVersion = samsungMatch[1];
  } else if (operaMatch) {
    browser = 'Opera';
    browserVersion = operaMatch[1];
  } else if (chromeMatch && !/Edg|OPR|SamsungBrowser/.test(ua)) {
    browser = 'Chrome';
    browserVersion = chromeMatch[1];
  } else if (firefoxMatch) {
    browser = 'Firefox';
    browserVersion = firefoxMatch[1];
  } else if (safariMatch || (/Safari/i.test(ua) && !/Chrome|CriOS/.test(ua))) {
    browser = 'Safari';
    browserVersion = safariMatch?.[1] || '';
  }

  // Never fabricate specific hardware models when browsers mask UA tokens
  let deviceBrand = 'Not exposed';
  let deviceModel = 'General device category only';
  if (/iPhone/i.test(ua)) {
    deviceBrand = 'Apple';
    deviceModel = 'iPhone';
  } else if (isIpad) {
    deviceBrand = 'Apple';
    deviceModel = 'iPad';
  } else if (/Macintosh/i.test(ua)) {
    deviceBrand = 'Apple';
    deviceModel = 'Mac';
  } else if (/Windows NT/i.test(ua)) {
    deviceBrand = 'PC / Windows';
    deviceModel = 'Windows Computer';
  } else if (/Android/i.test(ua)) {
    // Only extract concrete token if present and not frozen ("Android 10; K")
    const androidModelMatch = /Android [^;]+;\s*([^;\)]+?)\s*(?:Build\/|\))/i.exec(ua);
    const rawToken = androidModelMatch?.[1]?.trim() || '';
    if (rawToken && rawToken !== 'K' && rawToken !== 'Mobile' && rawToken.length >= 3) {
      if (/^SM-|^Galaxy|^SAMSUNG/i.test(rawToken)) deviceBrand = 'Samsung';
      else if (/^Pixel/i.test(rawToken)) deviceBrand = 'Google';
      else if (/^M\d|^2\d|Redmi|POCO|Mi\s/i.test(rawToken)) deviceBrand = 'Xiaomi';
      else if (/^TECNO/i.test(rawToken)) deviceBrand = 'TECNO';
      else if (/^Infinix/i.test(rawToken)) deviceBrand = 'Infinix';
      else if (/^CPH|^RMX/i.test(rawToken)) deviceBrand = 'OPPO / Realme';
      else deviceBrand = 'Android Manufacturer';
      deviceModel = rawToken;
    } else {
      deviceBrand = 'Android';
      deviceModel = 'Android Smartphone (model hidden by browser)';
    }
  }

  const screenResolution =
    window.screen?.width && window.screen?.height
      ? `${window.screen.width}x${window.screen.height}`
      : '';

  return {
    deviceType,
    deviceBrand,
    deviceModel,
    os,
    browser,
    browserVersion,
    screenResolution,
  };
}

export function detectTrafficAttribution(): {
  source: string;
  sourceCategory: TrafficSourceCategory;
  referrerUrl: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
} {
  if (typeof window === 'undefined') {
    return {
      source: 'direct',
      sourceCategory: 'Direct',
      referrerUrl: '',
      utmSource: '',
      utmMedium: '',
      utmCampaign: '',
    };
  }

  const params = new URLSearchParams(window.location.search);
  const utmSource = (params.get('utm_source') || '').trim();
  const utmMedium = (params.get('utm_medium') || '').trim();
  const utmCampaign = (params.get('utm_campaign') || '').trim();
  const hasPaidClickId = Boolean(params.get('gclid') || params.get('fbclid') || params.get('ttclid'));
  const referrerUrl = document.referrer || '';

  let refHost = '';
  try {
    if (referrerUrl) {
      const parsed = new URL(referrerUrl);
      if (parsed.hostname !== window.location.hostname) {
        refHost = parsed.hostname.toLowerCase();
      }
    }
  } catch {}

  const combined = `${utmSource} ${utmMedium} ${refHost}`.toLowerCase();
  let sourceCategory: TrafficSourceCategory = 'Direct';

  if (
    hasPaidClickId ||
    /\b(cpc|ppc|paid|ads|adwords|sponsored|display)\b/.test(utmMedium.toLowerCase())
  ) {
    sourceCategory = 'Paid Ads';
  } else if (/whatsapp|wa\.me|l\.whatsapp/.test(combined)) {
    sourceCategory = 'WhatsApp';
  } else if (/instagram|l\.instagram/.test(combined)) {
    sourceCategory = 'Instagram';
  } else if (/facebook|fb\.com|m\.facebook|l\.facebook/.test(combined)) {
    sourceCategory = 'Facebook';
  } else if (/tiktok/.test(combined)) {
    sourceCategory = 'TikTok';
  } else if (/google\./.test(combined) || utmSource.toLowerCase() === 'google') {
    sourceCategory = 'Google Search';
  } else if (/bing\.com|yahoo\.com|duckduckgo\.com|yandex\./.test(combined) || utmMedium.toLowerCase() === 'organic') {
    sourceCategory = 'Organic Search';
  } else if (refHost || utmSource) {
    sourceCategory = 'Referral';
  }

  const sourceLabel = utmSource || refHost || 'direct';

  return {
    source: sourceLabel,
    sourceCategory,
    referrerUrl: refHost ? referrerUrl.slice(0, 300) : '',
    utmSource: utmSource.slice(0, 80),
    utmMedium: utmMedium.slice(0, 80),
    utmCampaign: utmCampaign.slice(0, 120),
  };
}

let lastTrackedSignature = '';
let lastTrackedTime = 0;

export function trackVisitorEvent(payload: {
  eventName: AnalyticsEventName;
  path: string;
  productId?: string;
  productName?: string;
  value?: number;
  county?: string;
  pageTitle?: string;
}): void {
  if (typeof window === 'undefined') return;
  if (payload.path.startsWith('/admin')) return;
  if (getAnalyticsConsent() !== 'accepted') return;

  ensureGa4Initialized();

  const now = Date.now();
  const sig = `${payload.eventName}|${payload.path}|${payload.productId || ''}`;
  if (sig === lastTrackedSignature && now - lastTrackedTime < 1500) {
    return;
  }
  lastTrackedSignature = sig;
  lastTrackedTime = now;

  const { visitorId, sessionId, isNewVisitor, sessionDurationSec } = getOrCreateVisitorIdentity();
  const telemetry = detectClientDeviceTelemetry();
  const attribution = detectTrafficAttribution();

  // Send GA4 gtag event
  if (typeof window.gtag === 'function') {
    const gaEventName = payload.eventName === 'product_view' ? 'view_item' : payload.eventName;
    window.gtag('event', gaEventName, {
      page_path: payload.path,
      page_title: payload.pageTitle || document.title,
      currency: 'KES',
      value: payload.value ?? 0,
      item_id: payload.productId,
      item_name: payload.productName,
    });
  }

  const sendPayload = (eventName: AnalyticsEventName) => {
    fetch('/api/analytics/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventName,
        visitorId,
        sessionId,
        isNewVisitor,
        sessionDurationSec,
        path: payload.path.slice(0, 200),
        pageTitle: (payload.pageTitle || document.title || '').slice(0, 140),
        productId: payload.productId,
        productName: payload.productName?.slice(0, 160),
        value: payload.value,
        county: payload.county,
        ...telemetry,
        ...attribution,
      }),
    }).catch(() => {});
  };

  // Trigger session_start once per browser session
  try {
    if (!sessionStorage.getItem(SESSION_COUNTED_KEY)) {
      sessionStorage.setItem(SESSION_COUNTED_KEY, '1');
      if (payload.eventName !== 'session_start') {
        sendPayload('session_start');
      }
    }
  } catch {}

  sendPayload(payload.eventName);
}

export function sendVisitorHeartbeat(currentPath: string): void {
  if (typeof window === 'undefined') return;
  if (currentPath.startsWith('/admin')) return;
  if (getAnalyticsConsent() !== 'accepted') return;

  const { visitorId, sessionId, isNewVisitor } = getOrCreateVisitorIdentity();
  const telemetry = detectClientDeviceTelemetry();
  const attribution = detectTrafficAttribution();

  fetch('/api/analytics/heartbeat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      visitorId,
      sessionId,
      isNewVisitor,
      currentPath: currentPath.slice(0, 200),
      deviceType: telemetry.deviceType,
      os: telemetry.os,
      browser: telemetry.browser,
      sourceCategory: attribution.sourceCategory,
    }),
  }).catch(() => {});
}
