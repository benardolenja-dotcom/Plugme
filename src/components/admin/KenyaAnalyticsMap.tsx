/// <reference types="@types/google.maps" />
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  useMap,
} from '@vis.gl/react-google-maps';
import { MarkerClusterer } from '@googlemaps/markerclusterer';
import {
  BarChart,
  Bar,
  CartesianGrid,
  Cell,
  PieChart,
  Pie,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  Download,
  FileSpreadsheet,
  Globe,
  Laptop,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import type { AnalyticsEvent, TrafficSourceCategory, VisitorHeartbeat } from '../../types';

interface VisitorLocationCluster {
  key: string;
  country: string;
  countryCode: string;
  county: string;
  city: string;
  lat: number;
  lng: number;
  uniqueVisitors: number;
  activeNow: number;
  pageViews: number;
  totalEvents: number;
  topDevice: string;
  topSource: string;
}

const CHART_COLORS = ['#16A629', '#075C2A', '#D4AF37', '#8BCF35', '#0284c7', '#64748b'];

function buildVisitorPinElement(cluster: VisitorLocationCluster): HTMLDivElement {
  const isActive = cluster.activeNow > 0;
  const countText = cluster.uniqueVisitors > 999 ? '999+' : String(cluster.uniqueVisitors);

  const root = document.createElement('div');
  root.style.display = 'flex';
  root.style.flexDirection = 'column';
  root.style.alignItems = 'center';
  root.style.cursor = 'pointer';

  const pill = document.createElement('div');
  pill.style.display = 'inline-flex';
  pill.style.alignItems = 'center';
  pill.style.gap = '4px';
  pill.style.padding = '4px 8px';
  pill.style.borderRadius = '9999px';
  pill.style.background = isActive ? '#16A629' : '#075C2A';
  pill.style.color = '#FFFFFF';
  pill.style.border = `2px solid ${isActive ? '#E8D5A3' : '#D4AF37'}`;
  pill.style.boxShadow = '0 4px 10px rgba(0, 0, 0, 0.28)';
  pill.style.fontFamily = 'Inter, system-ui, sans-serif';
  pill.style.fontSize = '11px';
  pill.style.fontWeight = '700';
  pill.style.lineHeight = '1';

  if (isActive) {
    const pulseDot = document.createElement('span');
    pulseDot.style.width = '6px';
    pulseDot.style.height = '6px';
    pulseDot.style.borderRadius = '9999px';
    pulseDot.style.background = '#E8D5A3';
    pill.appendChild(pulseDot);
  }

  const label = document.createElement('span');
  label.textContent = countText;
  pill.appendChild(label);

  const pointer = document.createElement('div');
  pointer.style.width = '0';
  pointer.style.height = '0';
  pointer.style.borderLeft = '5px solid transparent';
  pointer.style.borderRight = '5px solid transparent';
  pointer.style.borderTop = `6px solid ${isActive ? '#E8D5A3' : '#D4AF37'}`;

  root.appendChild(pill);
  root.appendChild(pointer);
  return root;
}

const ClusteredVisitorMarkers: React.FC<{
  locations: VisitorLocationCluster[];
  onSelect: (
    loc: VisitorLocationCluster | null,
    anchor?: google.maps.marker.AdvancedMarkerElement | null,
  ) => void;
}> = ({ locations, onSelect }) => {
  const map = useMap();
  const [markers, setMarkers] = useState<
    Record<string, google.maps.marker.AdvancedMarkerElement>
  >({});

  const clusterer = useMemo(() => {
    if (!map) return null;
    return new MarkerClusterer({ map });
  }, [map]);

  useEffect(() => {
    const g = (window as unknown as { google?: typeof google }).google;
    if (!map || !g?.maps?.marker) return;
    const nextMarkers: Record<string, google.maps.marker.AdvancedMarkerElement> = {};

    for (const loc of locations) {
      if (!Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) continue;
      const pinDom = buildVisitorPinElement(loc);
      const marker = new g.maps.marker.AdvancedMarkerElement({
        position: { lat: loc.lat, lng: loc.lng },
        title: `${loc.city} – ${loc.uniqueVisitors} visitor${loc.uniqueVisitors === 1 ? '' : 's'}`,
      });
      // Attach custom DOM content per AdvancedMarkerElement best practice
      marker.append(pinDom);
      marker.addListener('click', () => {
        onSelect(loc, marker);
      });
      nextMarkers[loc.key] = marker;
    }

    setMarkers(nextMarkers);
    return () => {
      Object.values(nextMarkers).forEach((m) => {
        m.map = null;
      });
    };
  }, [map, locations, onSelect]);

  useEffect(() => {
    if (!clusterer) return;
    clusterer.clearMarkers();
    clusterer.addMarkers(Object.values(markers) as unknown as google.maps.Marker[]);
  }, [clusterer, markers]);

  return null;
};

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '0m 00s';
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export const KenyaAnalyticsMap: React.FC<{
  adminToken: string;
}> = ({ adminToken }) => {
  const [events, setEvents] = useState<AnalyticsEvent[]>([]);
  const [activeVisitors, setActiveVisitors] = useState<VisitorHeartbeat[]>([]);
  const [ga4MeasurementId, setGa4MeasurementId] = useState('G-SNWDQCG0X2');
  const [ga4ApiSecretConfigured, setGa4ApiSecretConfigured] = useState(false);
  const [lastFetchedAt, setLastFetchedAt] = useState<string>('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filter Bar State
  const [dateRange, setDateRange] = useState<'today' | 'yesterday' | '7d' | '30d' | '90d' | 'custom'>('30d');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [regionFilter, setRegionFilter] = useState('ALL');
  const [deviceFilter, setDeviceFilter] = useState<'ALL' | 'mobile' | 'desktop' | 'tablet' | 'other'>('ALL');
  const [browserFilter, setBrowserFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState<TrafficSourceCategory | 'ALL'>('ALL');
  const [visitorTypeFilter, setVisitorTypeFilter] = useState<'ALL' | 'new' | 'returning'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Map InfoWindow State
  const [selectedLocation, setSelectedLocation] = useState<VisitorLocationCluster | null>(null);
  const [selectedAnchor, setSelectedAnchor] = useState<google.maps.marker.AdvancedMarkerElement | null>(null);

  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  const loadAnalytics = useCallback(async () => {
    setRefreshing(true);
    try {
      const r = await fetch('/api/admin/analytics', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (!r.ok) return;
      const data = await r.json();
      setEvents(Array.isArray(data.events) ? data.events : []);
      setActiveVisitors(Array.isArray(data.activeVisitors) ? data.activeVisitors : []);
      if (data.ga4MeasurementId) setGa4MeasurementId(data.ga4MeasurementId);
      setGa4ApiSecretConfigured(Boolean(data.ga4ApiSecretConfigured));
      setLastFetchedAt(new Date().toLocaleTimeString());
    } finally {
      setRefreshing(false);
    }
  }, [adminToken]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      void loadAnalytics();
    }, 15000);
    return () => window.clearInterval(id);
  }, [autoRefresh, loadAnalytics]);

  const inRange = useCallback(
    (iso: string) => {
      const ts = new Date(iso).getTime();
      if (Number.isNaN(ts)) return false;
      const now = Date.now();
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      if (dateRange === 'today') return ts >= todayStart.getTime();
      if (dateRange === 'yesterday') {
        const yStart = todayStart.getTime() - 86400000;
        return ts >= yStart && ts < todayStart.getTime();
      }
      if (dateRange === '7d') return ts >= now - 7 * 86400000;
      if (dateRange === '30d') return ts >= now - 30 * 86400000;
      if (dateRange === '90d') return ts >= now - 90 * 86400000;
      if (dateRange === 'custom') {
        const after = customStart ? ts >= new Date(customStart).getTime() : true;
        const before = customEnd ? ts <= new Date(customEnd).getTime() + 86400000 : true;
        return after && before;
      }
      return true;
    },
    [dateRange, customStart, customEnd],
  );

  // Filter option lists derived directly from real recorded events + heartbeats
  const filterOptions = useMemo(() => {
    const countries = new Set<string>();
    const regions = new Set<string>();
    const browsers = new Set<string>();
    for (const e of events) {
      if (e.country) countries.add(e.country);
      const regionLabel = e.city || e.county;
      if (regionLabel) regions.add(regionLabel);
      if (e.browser) browsers.add(e.browser);
    }
    for (const h of activeVisitors) {
      if (h.country) countries.add(h.country);
      const regionLabel = h.city || h.county;
      if (regionLabel) regions.add(regionLabel);
      if (h.browser) browsers.add(h.browser);
    }
    return {
      countries: Array.from(countries).sort(),
      regions: Array.from(regions).sort(),
      browsers: Array.from(browsers).sort(),
    };
  }, [events, activeVisitors]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((e) => {
      if (!inRange(e.createdAt)) return false;
      if (e.path.startsWith('/admin')) return false;
      if (countryFilter !== 'ALL' && (e.country || 'Kenya') !== countryFilter) return false;
      if (regionFilter !== 'ALL' && e.city !== regionFilter && e.county !== regionFilter) return false;
      if (deviceFilter !== 'ALL' && e.deviceType !== deviceFilter) return false;
      if (browserFilter !== 'ALL' && (e.browser || 'Other') !== browserFilter) return false;
      if (sourceFilter !== 'ALL' && (e.sourceCategory || 'Direct') !== sourceFilter) return false;
      if (visitorTypeFilter === 'new' && !e.isNewVisitor) return false;
      if (visitorTypeFilter === 'returning' && e.isNewVisitor) return false;
      if (q) {
        const hay = [
          e.city,
          e.county,
          e.country,
          e.path,
          e.utmCampaign,
          e.utmSource,
          e.source,
          e.browser,
          e.os,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    events,
    inRange,
    countryFilter,
    regionFilter,
    deviceFilter,
    browserFilter,
    sourceFilter,
    visitorTypeFilter,
    searchQuery,
  ]);

  const filteredActiveVisitors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeVisitors.filter((h) => {
      if (h.currentPath.startsWith('/admin')) return false;
      if (countryFilter !== 'ALL' && h.country !== countryFilter) return false;
      if (regionFilter !== 'ALL' && h.city !== regionFilter && h.county !== regionFilter) return false;
      if (deviceFilter !== 'ALL' && h.deviceType !== deviceFilter) return false;
      if (browserFilter !== 'ALL' && (h.browser || 'Other') !== browserFilter) return false;
      if (sourceFilter !== 'ALL' && (h.sourceCategory || 'Direct') !== sourceFilter) return false;
      if (visitorTypeFilter === 'new' && !h.isNewVisitor) return false;
      if (visitorTypeFilter === 'returning' && h.isNewVisitor) return false;
      if (q) {
        const hay = [h.city, h.county, h.country, h.currentPath, h.browser, h.os]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    activeVisitors,
    countryFilter,
    regionFilter,
    deviceFilter,
    browserFilter,
    sourceFilter,
    visitorTypeFilter,
    searchQuery,
  ]);

  // 1. Live Visitor Counters (KPI Grid)
  const kpiStats = useMemo(() => {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const weekAgo = Date.now() - 7 * 86400000;
    const monthAgo = Date.now() - 30 * 86400000;

    const uniqueVisitorsRange = new Set<string>();
    const newVisitorsSet = new Set<string>();
    const returningVisitorsSet = new Set<string>();
    const todaySet = new Set<string>();
    const weekSet = new Set<string>();
    const monthSet = new Set<string>();

    const sessionMaxDuration = new Map<string, number>();
    let pageViews = 0;

    for (const e of filteredEvents) {
      const vid = e.visitorId || e.id;
      uniqueVisitorsRange.add(vid);
      if (e.isNewVisitor) newVisitorsSet.add(vid);
      else returningVisitorsSet.add(vid);

      if (e.eventName === 'page_view') pageViews += 1;

      if (e.sessionId && typeof e.sessionDurationSec === 'number') {
        const prev = sessionMaxDuration.get(e.sessionId) || 0;
        if (e.sessionDurationSec > prev) {
          sessionMaxDuration.set(e.sessionId, e.sessionDurationSec);
        }
      }
    }

    for (const e of events) {
      if (e.path.startsWith('/admin')) continue;
      const vid = e.visitorId || e.id;
      const ts = new Date(e.createdAt).getTime();
      if (ts >= todayStart.getTime()) todaySet.add(vid);
      if (ts >= weekAgo) weekSet.add(vid);
      if (ts >= monthAgo) monthSet.add(vid);
    }

    for (const hb of filteredActiveVisitors) {
      uniqueVisitorsRange.add(hb.visitorId);
      todaySet.add(hb.visitorId);
      weekSet.add(hb.visitorId);
      monthSet.add(hb.visitorId);
    }

    const durations = Array.from(sessionMaxDuration.values()).filter((d) => d > 0);
    const avgSessionSec =
      durations.length > 0
        ? Math.round(durations.reduce((s, d) => s + d, 0) / durations.length)
        : 0;

    const totalUnique = uniqueVisitorsRange.size;
    const newPct = totalUnique > 0 ? Math.round((newVisitorsSet.size / totalUnique) * 100) : 0;

    return {
      activeNow: filteredActiveVisitors.length,
      totalVisitors: totalUnique,
      todayVisitors: todaySet.size,
      weekVisitors: weekSet.size,
      monthVisitors: monthSet.size,
      newCount: newVisitorsSet.size,
      returningCount: Math.max(0, totalUnique - newVisitorsSet.size),
      newPct,
      pageViews,
      avgSessionSec,
    };
  }, [filteredEvents, filteredActiveVisitors, events]);

  // 2. Geographic Visitor Clusters for Google Map & Regional Breakdown Table
  const locationClusters = useMemo(() => {
    const map = new Map<
      string,
      {
        country: string;
        countryCode: string;
        county: string;
        city: string;
        lat: number;
        lng: number;
        visitors: Set<string>;
        activeVisitors: Set<string>;
        pageViews: number;
        totalEvents: number;
        deviceCounts: Record<string, number>;
        sourceCounts: Record<string, number>;
      }
    >();

    const ensureBucket = (
      country: string,
      countryCode: string,
      county: string,
      city: string,
      lat: number,
      lng: number,
    ) => {
      const key = `${country}|${county}|${city}`;
      let b = map.get(key);
      if (!b) {
        b = {
          country,
          countryCode,
          county,
          city,
          lat,
          lng,
          visitors: new Set(),
          activeVisitors: new Set(),
          pageViews: 0,
          totalEvents: 0,
          deviceCounts: {},
          sourceCounts: {},
        };
        map.set(key, b);
      }
      return b;
    };

    for (const e of filteredEvents) {
      if (typeof e.lat !== 'number' || typeof e.lng !== 'number') continue;
      const country = e.country || 'Kenya';
      const countryCode = e.countryCode || 'KE';
      const county = e.county || 'Nairobi';
      const city = e.city || county;
      const b = ensureBucket(country, countryCode, county, city, e.lat, e.lng);
      b.visitors.add(e.visitorId || e.id);
      b.totalEvents += 1;
      if (e.eventName === 'page_view') b.pageViews += 1;
      b.deviceCounts[e.deviceType] = (b.deviceCounts[e.deviceType] || 0) + 1;
      const src = e.sourceCategory || 'Direct';
      b.sourceCounts[src] = (b.sourceCounts[src] || 0) + 1;
    }

    for (const h of filteredActiveVisitors) {
      const b = ensureBucket(
        h.country || 'Kenya',
        h.countryCode || 'KE',
        h.county || 'Nairobi',
        h.city || h.county || 'Nairobi',
        h.lat,
        h.lng,
      );
      b.visitors.add(h.visitorId);
      b.activeVisitors.add(h.visitorId);
      b.deviceCounts[h.deviceType] = (b.deviceCounts[h.deviceType] || 0) + 1;
      const src = h.sourceCategory || 'Direct';
      b.sourceCounts[src] = (b.sourceCounts[src] || 0) + 1;
    }

    const clusters: VisitorLocationCluster[] = [];
    for (const [key, b] of map.entries()) {
      const topDevice =
        Object.entries(b.deviceCounts).sort((a, c) => c[1] - a[1])[0]?.[0] || 'desktop';
      const topSource =
        Object.entries(b.sourceCounts).sort((a, c) => c[1] - a[1])[0]?.[0] || 'Direct';
      clusters.push({
        key,
        country: b.country,
        countryCode: b.countryCode,
        county: b.county,
        city: b.city,
        lat: b.lat,
        lng: b.lng,
        uniqueVisitors: b.visitors.size,
        activeNow: b.activeVisitors.size,
        pageViews: b.pageViews,
        totalEvents: b.totalEvents,
        topDevice,
        topSource,
      });
    }

    return clusters.sort(
      (a, b) => b.activeNow - a.activeNow || b.uniqueVisitors - a.uniqueVisitors,
    );
  }, [filteredEvents, filteredActiveVisitors]);

  const handleMarkerSelect = useCallback(
    (
      loc: VisitorLocationCluster | null,
      anchor?: google.maps.marker.AdvancedMarkerElement | null,
    ) => {
      setSelectedLocation(loc);
      setSelectedAnchor(anchor || null);
    },
    [],
  );

  // 3. Device, OS, Browser, Resolution & Model Analytics (deduplicated per visitorId where appropriate)
  const deviceAnalytics = useMemo(() => {
    const visitorMeta = new Map<
      string,
      {
        deviceType: string;
        os: string;
        browserLabel: string;
        resolution: string;
        brandModel: string;
      }
    >();

    for (const e of filteredEvents) {
      const vid = e.visitorId || e.id;
      if (!visitorMeta.has(vid)) {
        const browserLabel = e.browser
          ? `${e.browser}${e.browserVersion ? ` ${e.browserVersion.split('.')[0]}` : ''}`
          : 'Unknown Browser';
        const brandModel =
          e.deviceBrand && e.deviceModel
            ? `${e.deviceBrand} — ${e.deviceModel}`
            : e.deviceBrand || 'Not exposed by browser';
        visitorMeta.set(vid, {
          deviceType:
            e.deviceType === 'mobile'
              ? 'Mobile'
              : e.deviceType === 'tablet'
                ? 'Tablet'
                : e.deviceType === 'other'
                  ? 'Other'
                  : 'Desktop',
          os: e.os || 'Unknown',
          browserLabel,
          resolution: e.screenResolution || 'Unknown',
          brandModel,
        });
      }
    }

    const tally = (picker: (v: NonNullable<ReturnType<typeof visitorMeta.get>>) => string) => {
      const counts: Record<string, number> = {};
      for (const v of visitorMeta.values()) {
        const k = picker(v);
        counts[k] = (counts[k] || 0) + 1;
      }
      return Object.entries(counts)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count);
    };

    return {
      byCategory: tally((v) => v.deviceType),
      byOs: tally((v) => v.os),
      byBrowser: tally((v) => v.browserLabel).slice(0, 8),
      byResolution: tally((v) => v.resolution).slice(0, 8),
      byModel: tally((v) => v.brandModel).slice(0, 8),
    };
  }, [filteredEvents]);

  // 4. Traffic Source & UTM Campaign Analytics
  const trafficAnalytics = useMemo(() => {
    const sourceVisitors = new Map<string, Set<string>>();
    const utmRows = new Map<
      string,
      {
        sourceCategory: string;
        utmCampaign: string;
        utmSource: string;
        utmMedium: string;
        referrer: string;
        visitors: Set<string>;
        events: number;
      }
    >();

    for (const e of filteredEvents) {
      const vid = e.visitorId || e.id;
      const cat = e.sourceCategory || 'Direct';
      if (!sourceVisitors.has(cat)) sourceVisitors.set(cat, new Set());
      sourceVisitors.get(cat)!.add(vid);

      const refHost = e.referrerUrl
        ? (() => {
            try {
              return new URL(e.referrerUrl).hostname;
            } catch {
              return e.source;
            }
          })()
        : e.source || 'direct';
      const utmKey = `${cat}|${e.utmCampaign || '-'}|${e.utmSource || '-'}|${e.utmMedium || '-'}|${refHost}`;
      let row = utmRows.get(utmKey);
      if (!row) {
        row = {
          sourceCategory: cat,
          utmCampaign: e.utmCampaign || '—',
          utmSource: e.utmSource || '—',
          utmMedium: e.utmMedium || '—',
          referrer: refHost,
          visitors: new Set(),
          events: 0,
        };
        utmRows.set(utmKey, row);
      }
      row.visitors.add(vid);
      row.events += 1;
    }

    const bySource = Array.from(sourceVisitors.entries())
      .map(([name, set]) => ({ name, visitors: set.size }))
      .sort((a, b) => b.visitors - a.visitors);

    const campaigns = Array.from(utmRows.values())
      .map((r) => ({ ...r, visitorCount: r.visitors.size }))
      .sort((a, b) => b.visitorCount - a.visitorCount || b.events - a.events)
      .slice(0, 12);

    return { bySource, campaigns };
  }, [filteredEvents]);

  // 5. Top Pages & Storefront Conversion Funnel
  const pagesAndFunnel = useMemo(() => {
    const pageMap = new Map<string, { path: string; title: string; views: number; visitors: Set<string> }>();
    const counts = {
      pageViews: 0,
      productViews: 0,
      addToCart: 0,
      beginCheckout: 0,
      purchase: 0,
      whatsappClick: 0,
    };

    for (const e of filteredEvents) {
      const vid = e.visitorId || e.id;
      if (e.eventName === 'page_view') {
        counts.pageViews += 1;
        const p = e.path || '/';
        const existing = pageMap.get(p) || {
          path: p,
          title: e.pageTitle || p,
          views: 0,
          visitors: new Set(),
        };
        existing.views += 1;
        existing.visitors.add(vid);
        pageMap.set(p, existing);
      } else if (e.eventName === 'view_item' || e.eventName === 'product_view') {
        counts.productViews += 1;
      } else if (e.eventName === 'add_to_cart') {
        counts.addToCart += 1;
      } else if (e.eventName === 'begin_checkout') {
        counts.beginCheckout += 1;
      } else if (e.eventName === 'purchase') {
        counts.purchase += 1;
      } else if (e.eventName === 'whatsapp_click') {
        counts.whatsappClick += 1;
      }
    }

    const topPages = Array.from(pageMap.values())
      .map((r) => ({ path: r.path, title: r.title, views: r.views, uniqueVisitors: r.visitors.size }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 10);

    return { topPages, counts };
  }, [filteredEvents]);

  // Exports (Strictly Anonymous Visitor Data — Zero Customer PII or IPs)
  const exportCsv = () => {
    const headers = [
      'Timestamp',
      'Anonymous Visitor ID',
      'Event',
      'Page Path',
      'Country',
      'County',
      'City',
      'Device Category',
      'OS',
      'Browser',
      'Screen Resolution',
      'Traffic Source',
      'UTM Campaign',
      'Visitor Type',
    ];
    const rows = filteredEvents.slice(0, 1000).map((e) => [
      e.createdAt,
      e.visitorId || 'anon',
      e.eventName,
      e.path,
      e.country || 'Kenya',
      e.county || '',
      e.city || '',
      e.deviceType,
      e.os || '',
      e.browser || '',
      e.screenResolution || '',
      e.sourceCategory || e.source || 'Direct',
      e.utmCampaign || '',
      e.isNewVisitor ? 'New' : 'Returning',
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `plugme-visitor-analytics-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    const locRows = locationClusters.map((l) => ({
      Country: l.country,
      County: l.county,
      City: l.city,
      'Active Now (<5m)': l.activeNow,
      'Unique Visitors': l.uniqueVisitors,
      'Page Views': l.pageViews,
      'Top Device': l.topDevice,
      'Top Traffic Source': l.topSource,
    }));
    const feedRows = filteredEvents.slice(0, 1000).map((e) => ({
      Timestamp: e.createdAt,
      Visitor: e.visitorId || 'anon',
      Event: e.eventName,
      Path: e.path,
      Country: e.country || 'Kenya',
      County: e.county || '',
      City: e.city || '',
      Device: e.deviceType,
      OS: e.os || '',
      Browser: e.browser || '',
      Source: e.sourceCategory || e.source,
      Campaign: e.utmCampaign || '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(locRows), 'Visitor Locations');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(feedRows), 'Visitor Activity');
    XLSX.writeFile(wb, `plugme-visitor-report-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-[#075C2A] text-[#E8D5A3] text-[11px] font-bold border border-[#D4AF37]">
              <span className="w-2 h-2 rounded-full bg-[#8BCF35] animate-pulse" />
              LIVE VISITOR TELEMETRY
            </span>
            {lastFetchedAt && (
              <span className="text-[11px] text-slate-400">Updated {lastFetchedAt}</span>
            )}
          </div>
          <h2 className="text-xl font-bold text-[#075C2A] mt-1">
            LIVE WEBSITE VISITORS &amp; CUSTOMER MAP
          </h2>
          <p className="text-xs text-slate-500">
            Real-time geographic map and device analytics for consented storefront visitors across Kenya and abroad (admin dashboard traffic excluded).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
              autoRefresh
                ? 'bg-[#075C2A] text-[#E8D5A3] border-[#D4AF37]'
                : 'bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Auto-Refresh: {autoRefresh ? 'ON (15s)' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => void loadAnalytics()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#F5F7F5] text-[#075C2A] border border-slate-200 rounded-lg hover:bg-emerald-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={exportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold green-cta rounded-lg"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#E8D5A3]" />
            <span>Excel (.xlsx)</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['today', 'yesterday', '7d', '30d', '90d', 'custom'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setDateRange(r)}
                className={`px-3 py-1.5 font-semibold rounded-lg transition-colors ${
                  dateRange === r
                    ? 'bg-[#075C2A] text-[#E8D5A3] border border-[#D4AF37]'
                    : 'bg-[#F5F7F5] text-slate-700 hover:bg-slate-200 border border-transparent'
                }`}
              >
                {r === 'today'
                  ? 'Today'
                  : r === 'yesterday'
                    ? 'Yesterday'
                    : r === '7d'
                      ? '7 Days'
                      : r === '30d'
                        ? '30 Days'
                        : r === '90d'
                          ? '90 Days'
                          : 'Custom'}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search city, county, page, UTM..."
            className="px-3 py-1.5 border border-slate-200 rounded-lg min-w-[220px]"
          />
        </div>

        {dateRange === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="font-semibold text-slate-600">From</span>
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-200 rounded-lg"
            />
            <span className="font-semibold text-slate-600">To</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-200 rounded-lg"
            />
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-1">
          <select
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
          >
            <option value="ALL">All Countries</option>
            {filterOptions.countries.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={regionFilter}
            onChange={(e) => setRegionFilter(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
          >
            <option value="ALL">All Counties / Cities</option>
            {filterOptions.regions.map((reg) => (
              <option key={reg} value={reg}>
                {reg}
              </option>
            ))}
          </select>

          <select
            value={deviceFilter}
            onChange={(e) => setDeviceFilter(e.target.value as typeof deviceFilter)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
          >
            <option value="ALL">All Devices</option>
            <option value="mobile">Mobile</option>
            <option value="desktop">Desktop</option>
            <option value="tablet">Tablet</option>
            <option value="other">Other</option>
          </select>

          <select
            value={browserFilter}
            onChange={(e) => setBrowserFilter(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
          >
            <option value="ALL">All Browsers</option>
            {filterOptions.browsers.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as typeof sourceFilter)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
          >
            <option value="ALL">All Traffic Sources</option>
            {[
              'Direct',
              'Google Search',
              'Facebook',
              'Instagram',
              'TikTok',
              'WhatsApp',
              'Paid Ads',
              'Organic Search',
              'Referral',
            ].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={visitorTypeFilter}
            onChange={(e) => setVisitorTypeFilter(e.target.value as typeof visitorTypeFilter)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
          >
            <option value="ALL">All Visitors</option>
            <option value="new">New Visitors</option>
            <option value="returning">Returning Visitors</option>
          </select>
        </div>
      </div>

      {/* Live Visitor Counters (KPI Grid) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
        <div className="bg-[#05441F] text-white border border-[#D4AF37] rounded-xl p-4">
          <p className="text-[11px] font-semibold text-[#E8D5A3]">Active Right Now</p>
          <p className="text-2xl font-bold tabular-nums mt-1 text-white">{kpiStats.activeNow}</p>
          <p className="text-[10px] text-emerald-200/80 mt-0.5">Seen &lt;5m ago</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 font-semibold">Total Visitors</p>
          <p className="text-2xl font-bold text-[#075C2A] tabular-nums mt-1">{kpiStats.totalVisitors}</p>
          <p className="text-[10px] text-slate-400 mt-0.5">Selected range</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 font-semibold">Today</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{kpiStats.todayVisitors}</p>
          <p className="text-[10px] text-slate-400 mt-0.5">Unique visitors</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 font-semibold">This Week / Month</p>
          <p className="text-lg font-bold text-slate-900 tabular-nums mt-1">
            {kpiStats.weekVisitors} <span className="text-xs font-normal text-slate-400">/ {kpiStats.monthVisitors}</span>
          </p>
          <p className="text-[10px] text-slate-400 mt-0.5">7d / 30d unique</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 font-semibold">New vs Returning</p>
          <p className="text-lg font-bold text-[#16A629] tabular-nums mt-1">
            {kpiStats.newCount} <span className="text-slate-400 font-normal">/ {kpiStats.returningCount}</span>
          </p>
          <p className="text-[10px] text-slate-400 mt-0.5">{kpiStats.newPct}% first-time</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 font-semibold">Page Views</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{kpiStats.pageViews}</p>
          <p className="text-[10px] text-slate-400 mt-0.5">Storefront loads</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 font-semibold">Avg Session Time</p>
          <p className="text-xl font-bold text-[#075C2A] tabular-nums mt-1 font-mono">
            {formatDuration(kpiStats.avgSessionSec)}
          </p>
          <p className="text-[10px] text-slate-400 mt-0.5">Engaged duration</p>
        </div>
      </div>

      {/* Interactive Live Visitor Google Map + Geographic Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#075C2A] inline-flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-[#D4AF37]" />
              Live Customer &amp; Website Visitor Map ({locationClusters.length} geographic clusters)
            </span>
            <div className="flex items-center gap-3 text-slate-600">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#16A629] border border-[#D4AF37]" /> Active Right Now
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#075C2A] border border-[#D4AF37]" /> Historical Visitors
              </span>
            </div>
          </div>

          <div className="h-[460px] w-full relative">
            {mapsApiKey ? (
              <APIProvider apiKey={mapsApiKey} libraries={['marker']} language="en" region="KE">
                <GoogleMap
                  mapId="DEMO_MAP_ID"
                  defaultCenter={{ lat: -0.5, lng: 37.5 }}
                  defaultZoom={6}
                  gestureHandling="greedy"
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  style={{ width: '100%', height: '100%' }}
                >
                  <ClusteredVisitorMarkers
                    locations={locationClusters}
                    onSelect={handleMarkerSelect}
                  />
                  {selectedLocation && selectedAnchor && (
                    <InfoWindow
                      anchor={selectedAnchor}
                      onCloseClick={() => handleMarkerSelect(null, null)}
                    >
                      <div className="p-1.5 text-xs text-slate-900 space-y-1 min-w-[190px]">
                        <p className="font-bold text-[#075C2A]">
                          {selectedLocation.city} – {selectedLocation.uniqueVisitors}{' '}
                          {selectedLocation.uniqueVisitors === 1 ? 'visitor' : 'visitors'}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {selectedLocation.county}, {selectedLocation.country}
                        </p>
                        <div className="pt-1 border-t border-slate-100 space-y-0.5 text-[11px]">
                          <p>
                            Active right now: <strong>{selectedLocation.activeNow}</strong>
                          </p>
                          <p>
                            Page views: <strong>{selectedLocation.pageViews}</strong>
                          </p>
                          <p>
                            Top device: <strong className="capitalize">{selectedLocation.topDevice}</strong>
                          </p>
                          <p>
                            Top source: <strong>{selectedLocation.topSource}</strong>
                          </p>
                        </div>
                      </div>
                    </InfoWindow>
                  )}
                </GoogleMap>
              </APIProvider>
            ) : (
              <div className="h-full flex items-center justify-center p-6 text-center text-sm text-slate-500">
                Google Maps API key (`VITE_GOOGLE_MAPS_API_KEY`) is required to display the live visitor map.
              </div>
            )}

            {locationClusters.length === 0 && (
              <div className="pointer-events-none absolute bottom-4 left-4 right-4 bg-white/95 border border-[#D4AF37]/60 rounded-xl px-4 py-3 text-xs text-slate-700 shadow-md">
                <p className="font-bold text-[#075C2A]">No consented website visitors recorded yet</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  When visitors browse the storefront and accept analytics cookies, their coarse city/county pins cluster here live. Zero sample markers are generated.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Country, County & City Table */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-[#075C2A] inline-flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-[#D4AF37]" />
              Visitors by Country, County &amp; City
            </h3>
            <span className="text-[11px] text-slate-400">{locationClusters.length} areas</span>
          </div>

          {locationClusters.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Waiting for storefront visitor traffic in this filter window.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs overflow-y-auto max-h-[410px] pr-1">
              {locationClusters.map((loc) => (
                <div key={loc.key} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">
                      {loc.city}
                      {loc.county && loc.county !== loc.city ? `, ${loc.county}` : ''}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {loc.country} · Top: <span className="capitalize">{loc.topDevice}</span> · {loc.topSource}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-bold text-[#075C2A] tabular-nums">
                      {loc.uniqueVisitors} {loc.uniqueVisitors === 1 ? 'visitor' : 'visitors'}
                    </p>
                    <p className="text-[10px] text-slate-500 tabular-nums">
                      {loc.activeNow > 0 ? (
                        <span className="text-[#16A629] font-semibold">{loc.activeNow} active</span>
                      ) : (
                        `${loc.pageViews} views`
                      )}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Device Analytics Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-5">
          <h3 className="text-sm font-bold text-[#075C2A] mb-3 inline-flex items-center gap-1.5">
            <Smartphone className="w-4 h-4 text-[#D4AF37]" />
            Devices Used (Mobile / Desktop / Tablet)
          </h3>
          {deviceAnalytics.byCategory.length === 0 ? (
            <p className="text-xs text-slate-500 py-14 text-center">No visitor device telemetry yet.</p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={deviceAnalytics.byCategory}
                    dataKey="count"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={78}
                    paddingAngle={3}
                  >
                    {deviceAnalytics.byCategory.map((entry, idx) => (
                      <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 mt-2 text-xs">
            {deviceAnalytics.byCategory.map((d, i) => (
              <div key={d.name} className="flex items-center justify-between px-2.5 py-1.5 bg-[#F5F7F5] rounded-lg">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }}
                  />
                  {d.name}
                </span>
                <span className="font-bold text-slate-900 tabular-nums">{d.count}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-5">
          <h3 className="text-sm font-bold text-[#075C2A] mb-3 inline-flex items-center gap-1.5">
            <Laptop className="w-4 h-4 text-[#D4AF37]" />
            Operating Systems &amp; Browsers
          </h3>
          {deviceAnalytics.byOs.length === 0 ? (
            <p className="text-xs text-slate-500 py-14 text-center">No OS/browser telemetry yet.</p>
          ) : (
            <div className="h-44 w-full mb-3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={deviceAnalytics.byOs} layout="vertical" margin={{ left: 10, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" tick={{ fontSize: 11 }} allowDecimals={false} />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={76} />
                  <Tooltip />
                  <Bar dataKey="count" name="Visitors" fill="#16A629" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="space-y-1.5 text-xs border-t border-slate-100 pt-3">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Top Browsers</p>
            {deviceAnalytics.byBrowser.slice(0, 5).map((b) => (
              <div key={b.name} className="flex justify-between">
                <span className="text-slate-700">{b.name}</span>
                <span className="font-bold text-slate-900 tabular-nums">{b.count}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-[#075C2A] mb-2">Screen Resolutions</h3>
            {deviceAnalytics.byResolution.length === 0 ? (
              <p className="text-xs text-slate-400">No resolution data recorded yet.</p>
            ) : (
              <div className="space-y-1.5 text-xs">
                {deviceAnalytics.byResolution.slice(0, 5).map((r) => (
                  <div key={r.name} className="flex justify-between">
                    <span className="font-mono text-slate-700">{r.name}</span>
                    <span className="font-bold text-slate-900 tabular-nums">{r.count}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-slate-100 pt-3">
            <h3 className="text-sm font-bold text-[#075C2A] mb-1">Device Brand / Model</h3>
            <p className="text-[10px] text-slate-400 mb-2">
              Honest browser-exposed UA tokens (masked mobile hardware is never fabricated).
            </p>
            {deviceAnalytics.byModel.length === 0 ? (
              <p className="text-xs text-slate-400">No device tokens recorded yet.</p>
            ) : (
              <div className="space-y-1.5 text-xs">
                {deviceAnalytics.byModel.slice(0, 5).map((m) => (
                  <div key={m.name} className="flex justify-between gap-2">
                    <span className="text-slate-700 truncate">{m.name}</span>
                    <span className="font-bold text-slate-900 tabular-nums shrink-0">{m.count}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Traffic Sources & UTM Campaigns */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5">
          <h3 className="text-sm font-bold text-[#075C2A] mb-3">Traffic Sources</h3>
          {trafficAnalytics.bySource.length === 0 ? (
            <p className="text-xs text-slate-500 py-14 text-center">No visitor referrals recorded yet.</p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trafficAnalytics.bySource}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="visitors" name="Unique Visitors" fill="#075C2A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5">
          <h3 className="text-sm font-bold text-[#075C2A] mb-3">
            UTM Campaigns, Referrers &amp; Social Channels
          </h3>
          {trafficAnalytics.campaigns.length === 0 ? (
            <p className="text-xs text-slate-500 py-14 text-center">
              Campaign attribution appears when visitors arrive via Direct, Google Search, WhatsApp, Instagram, TikTok, Facebook, or UTM links.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F5F7F5] text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2.5">Channel</th>
                    <th className="py-2 px-2.5">Referrer</th>
                    <th className="py-2 px-2.5">UTM Source / Medium</th>
                    <th className="py-2 px-2.5">Campaign</th>
                    <th className="py-2 px-2.5 text-right">Visitors</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {trafficAnalytics.campaigns.map((c, idx) => (
                    <tr key={`${c.sourceCategory}-${c.referrer}-${idx}`}>
                      <td className="py-2 px-2.5 font-semibold text-[#075C2A]">{c.sourceCategory}</td>
                      <td className="py-2 px-2.5 text-slate-600">{c.referrer}</td>
                      <td className="py-2 px-2.5 text-slate-600">
                        {c.utmSource} / {c.utmMedium}
                      </td>
                      <td className="py-2 px-2.5 text-slate-600">{c.utmCampaign}</td>
                      <td className="py-2 px-2.5 text-right font-bold text-slate-900 tabular-nums">
                        {c.visitorCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Most Visited Pages + Conversion Funnel + GA4 Integration Status */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5">
          <h3 className="text-sm font-bold text-[#075C2A] mb-3">Most Visited Storefront Pages</h3>
          {pagesAndFunnel.topPages.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No storefront page views recorded in this range.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F5F7F5] text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2.5">Path</th>
                    <th className="py-2 px-2.5 text-right">Page Views</th>
                    <th className="py-2 px-2.5 text-right">Unique Visitors</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagesAndFunnel.topPages.map((p) => (
                    <tr key={p.path}>
                      <td className="py-2 px-2.5 font-mono text-slate-800">{p.path}</td>
                      <td className="py-2 px-2.5 text-right font-bold text-[#075C2A] tabular-nums">{p.views}</td>
                      <td className="py-2 px-2.5 text-right text-slate-600 tabular-nums">{p.uniqueVisitors}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <h3 className="text-sm font-bold text-[#075C2A] mb-3">Visitor Action Funnel</h3>
            <div className="grid grid-cols-3 gap-2.5 text-xs">
              {[
                { label: 'Page Views', val: pagesAndFunnel.counts.pageViews },
                { label: 'Product Views', val: pagesAndFunnel.counts.productViews },
                { label: 'Add to Cart', val: pagesAndFunnel.counts.addToCart },
                { label: 'Begin Checkout', val: pagesAndFunnel.counts.beginCheckout },
                { label: 'Purchases', val: pagesAndFunnel.counts.purchase },
                { label: 'WhatsApp Clicks', val: pagesAndFunnel.counts.whatsappClick },
              ].map((item) => (
                <div key={item.label} className="p-2.5 rounded-xl bg-[#F5F7F5] border border-slate-200/70">
                  <p className="text-[11px] text-slate-500">{item.label}</p>
                  <p className="text-lg font-bold text-[#075C2A] tabular-nums">{item.val}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[#05441F] text-white border border-[#D4AF37]/80 rounded-2xl p-5 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#E8D5A3] inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
                GA4 &amp; Kenya DPA Compliance
              </span>
              <span className="px-2 py-0.5 rounded bg-[#16A629] text-white text-[10px] font-bold">
                ACTIVE
              </span>
            </div>
            <p className="text-emerald-100/90">
              GA4 Measurement ID: <strong className="font-mono text-[#E8D5A3]">{ga4MeasurementId}</strong>
            </p>
            <p className="text-emerald-100/80 text-[11px]">
              Server Measurement Protocol:{' '}
              {ga4ApiSecretConfigured
                ? 'Server forwarding active (`GA4_API_SECRET` configured)'
                : 'Client consent-gated `gtag.js` active (`GA4_API_SECRET` optional for server MP)'}
            </p>
            <p className="text-emerald-100/75 text-[11px]">
              Strict Privacy Mode: Visitor consent enforced, `anonymize_ip` active, raw IPs and customer PII are never saved or displayed.
            </p>
          </div>
        </div>
      </div>

      {/* Anonymous Live Visitor Activity Feed */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-bold text-[#075C2A] inline-flex items-center gap-1.5">
            <Users className="w-4 h-4 text-[#D4AF37]" />
            Live Anonymous Visitor Activity Feed
          </h3>
          <span className="text-[11px] text-slate-400">
            Showing latest {Math.min(40, filteredEvents.length)} consented storefront events (no IPs or PII)
          </span>
        </div>

        {filteredEvents.length === 0 ? (
          <p className="text-xs text-slate-500 py-8 text-center">
            No anonymous visitor events recorded for the selected filters yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#F5F7F5] text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-2.5">Time</th>
                  <th className="py-2 px-2.5">Visitor ID</th>
                  <th className="py-2 px-2.5">Location</th>
                  <th className="py-2 px-2.5">Device / OS / Browser</th>
                  <th className="py-2 px-2.5">Source</th>
                  <th className="py-2 px-2.5">Action &amp; Page</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEvents.slice(0, 40).map((e) => (
                  <tr key={e.id}>
                    <td className="py-2 px-2.5 text-slate-500 whitespace-nowrap">
                      {new Date(e.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 px-2.5 font-mono text-[11px] text-slate-700">
                      {e.visitorId || 'anon'}
                    </td>
                    <td className="py-2 px-2.5 text-slate-800">
                      {e.city || e.county || 'Nairobi'}, {e.country || 'Kenya'}
                    </td>
                    <td className="py-2 px-2.5 text-slate-600">
                      <span className="capitalize font-medium text-slate-800">{e.deviceType}</span> ·{' '}
                      {e.os || 'Unknown'} · {e.browser || 'Other'}
                    </td>
                    <td className="py-2 px-2.5 text-[#075C2A] font-medium">
                      {e.sourceCategory || 'Direct'}
                    </td>
                    <td className="py-2 px-2.5">
                      <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-50 text-[#075C2A] font-semibold text-[10px] mr-1.5">
                        {e.eventName}
                      </span>
                      <span className="font-mono text-slate-700">{e.path}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
