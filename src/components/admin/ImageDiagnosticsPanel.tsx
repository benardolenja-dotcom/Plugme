import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Link2,
  RefreshCw,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { ResilientImage } from '../ResilientImage';
import { broadcastStoreSync } from '../../lib/mediaUpload';

interface DiagnosticRecord {
  id: string;
  title: string;
  folder: string;
  originalFilename: string;
  url: string;
  desktopUrl: string;
  mobileUrl: string;
  inUseLocations: string[];
  connected: boolean;
  validUrl: boolean;
  diskExists: boolean;
  createdAt: string;
}

interface DiagnosticsResponse {
  summary: {
    totalUploadedImages: number;
    connectedImagesCount: number;
    unlinkedImagesCount: number;
    missingDbReferencesCount: number;
    invalidUrlsCount: number;
    brokenReferencesCount: number;
    storageErrorsCount: number;
    lastSuccessfulUpload: {
      id: string;
      title: string;
      filename: string;
      url: string;
      createdAt: string;
    } | null;
  };
  records: DiagnosticRecord[];
  missingDbReferences: Array<{ filename: string; url: string; sizeBytes: number; createdAt: string }>;
  invalidUrls: Array<{ source: string; field: string; url: string }>;
  brokenReferences: Array<{ source: string; field: string; url: string }>;
  storageErrors: Array<{
    id: string;
    stage: string;
    message: string;
    filename?: string;
    actor?: string;
    createdAt: string;
  }>;
}

function probeBrowserImage(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!url || (!url.startsWith('/') && !/^https?:\/\//i.test(url))) {
      resolve(false);
      return;
    }
    if (/\.(mp4|webm|mov)(\?|$)/i.test(url)) {
      resolve(true);
      return;
    }
    const img = new window.Image();
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    const timer = window.setTimeout(() => finish(false), 8000);
    img.onload = () => {
      window.clearTimeout(timer);
      finish(img.naturalWidth > 0);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      finish(false);
    };
    img.referrerPolicy = 'no-referrer';
    img.src = url;
  });
}

export const ImageDiagnosticsPanel: React.FC<{
  adminToken: string;
  onRepaired: () => Promise<void>;
}> = ({ adminToken, onRepaired }) => {
  const [data, setData] = useState<DiagnosticsResponse | null>(null);
  const [probeStatus, setProbeStatus] = useState<Record<string, 'checking' | 'ok' | 'fail'>>({});
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const runLiveProbes = useCallback(async (records: DiagnosticRecord[]) => {
    const urls = Array.from(new Set(records.map((r) => r.url).filter(Boolean)));
    const initial: Record<string, 'checking' | 'ok' | 'fail'> = {};
    for (const u of urls) initial[u] = 'checking';
    setProbeStatus(initial);

    await Promise.all(
      urls.map(async (u) => {
        const ok = await probeBrowserImage(u);
        setProbeStatus((prev) => ({ ...prev, [u]: ok ? 'ok' : 'fail' }));
      }),
    );
  }, []);

  const loadDiagnostics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/media/diagnostics', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setNotice({ type: 'err', text: err.error || 'Failed to load image diagnostics.' });
        return;
      }
      const payload = (await res.json()) as DiagnosticsResponse;
      setData(payload);
      void runLiveProbes(payload.records || []);
    } finally {
      setLoading(false);
    }
  }, [adminToken, runLiveProbes]);

  useEffect(() => {
    void loadDiagnostics();
  }, [loadDiagnostics]);

  const handleRetryConnection = async () => {
    setRetrying(true);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/media/diagnostics/repair', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({}),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ type: 'err', text: payload.error || 'Retry connection repair failed.' });
        return;
      }
      if (payload.diagnostics) {
        setData(payload.diagnostics as DiagnosticsResponse);
        void runLiveProbes((payload.diagnostics as DiagnosticsResponse).records || []);
      } else {
        await loadDiagnostics();
      }
      broadcastStoreSync('website');
      broadcastStoreSync('media');
      await onRepaired();

      const actions: string[] = Array.isArray(payload.repairedActions) ? payload.repairedActions : [];
      setNotice({
        type: 'ok',
        text:
          actions.length > 0
            ? `Reconnected & repaired: ${actions.join(' | ')}`
            : 'Connection check complete: all uploaded media links verified and synced to storefront.',
      });
    } finally {
      setRetrying(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-sm text-slate-500 flex items-center gap-3">
        <RefreshCw className="w-4 h-4 animate-spin text-[#16A629]" />
        Scanning uploaded files, database references, and live storefront image rendering...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-sm text-red-700">
        {notice?.text || 'Unable to inspect media diagnostics.'}
      </div>
    );
  }

  const failedBrowserLoads = data.records.filter((r) => probeStatus[r.url] === 'fail').length;
  const totalFailingToLoad = Math.max(failedBrowserLoads, data.summary.brokenReferencesCount);

  return (
    <div className="space-y-6">
      {/* Header + RETRY CONNECTION */}
      <div className="bg-white border border-[#D4AF37]/60 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs">
        <div>
          <h2 className="text-base font-bold text-[#075C2A] flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#16A629]" />
            IMAGE DISPLAY DIAGNOSTICS
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            End-to-end health monitor across storage files, media library database references, URL validity, and live browser rendering.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadDiagnostics()}
            disabled={loading || retrying}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Re-Scan Images
          </button>
          <button
            type="button"
            onClick={() => void handleRetryConnection()}
            disabled={retrying}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold green-cta rounded-lg disabled:opacity-50"
          >
            <Wrench className={`w-3.5 h-3.5 text-[#E8D5A3] ${retrying ? 'animate-spin' : ''}`} />
            {retrying ? 'Reconnecting...' : 'RETRY CONNECTION'}
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-[#075C2A]'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[11px] font-bold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Diagnostic Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] font-semibold text-slate-500">Total Uploaded Images</p>
          <p className="text-2xl font-bold font-mono text-[#075C2A] mt-1 tabular-nums">
            {data.summary.totalUploadedImages}
          </p>
        </div>
        <div className="bg-white border border-emerald-200 rounded-xl p-4">
          <p className="text-[11px] font-semibold text-slate-500">Successfully Connected Images</p>
          <p className="text-2xl font-bold font-mono text-[#16A629] mt-1 tabular-nums">
            {data.summary.connectedImagesCount}
          </p>
        </div>
        <div
          className={`bg-white rounded-xl p-4 border ${
            data.summary.missingDbReferencesCount > 0 ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'
          }`}
        >
          <p className="text-[11px] font-semibold text-slate-500">Images Missing DB References</p>
          <p
            className={`text-2xl font-bold font-mono mt-1 tabular-nums ${
              data.summary.missingDbReferencesCount > 0 ? 'text-amber-700' : 'text-slate-800'
            }`}
          >
            {data.summary.missingDbReferencesCount}
          </p>
        </div>
        <div
          className={`bg-white rounded-xl p-4 border ${
            data.summary.invalidUrlsCount > 0 ? 'border-red-300 bg-red-50/40' : 'border-slate-200'
          }`}
        >
          <p className="text-[11px] font-semibold text-slate-500">Images With Invalid URLs</p>
          <p
            className={`text-2xl font-bold font-mono mt-1 tabular-nums ${
              data.summary.invalidUrlsCount > 0 ? 'text-red-600' : 'text-slate-800'
            }`}
          >
            {data.summary.invalidUrlsCount}
          </p>
        </div>
        <div
          className={`bg-white rounded-xl p-4 border ${
            totalFailingToLoad > 0 ? 'border-red-300 bg-red-50/40' : 'border-slate-200'
          }`}
        >
          <p className="text-[11px] font-semibold text-slate-500">Images Failing to Load</p>
          <p
            className={`text-2xl font-bold font-mono mt-1 tabular-nums ${
              totalFailingToLoad > 0 ? 'text-red-600' : 'text-slate-800'
            }`}
          >
            {totalFailingToLoad}
          </p>
        </div>
        <div
          className={`bg-white rounded-xl p-4 border ${
            data.summary.storageErrorsCount > 0 ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'
          }`}
        >
          <p className="text-[11px] font-semibold text-slate-500">Storage Upload Errors</p>
          <p
            className={`text-2xl font-bold font-mono mt-1 tabular-nums ${
              data.summary.storageErrorsCount > 0 ? 'text-amber-700' : 'text-slate-800'
            }`}
          >
            {data.summary.storageErrorsCount}
          </p>
        </div>
      </div>

      {/* Last Successful Image Upload */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-14 h-12 rounded-xl bg-[#F5F7F5] border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
            {data.summary.lastSuccessfulUpload ? (
              <ResilientImage
                src={data.summary.lastSuccessfulUpload.url}
                alt={data.summary.lastSuccessfulUpload.title}
                showAdminError
                className="w-full h-full object-contain p-1"
              />
            ) : (
              <Clock className="w-5 h-5 text-slate-400" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#075C2A]">Last Successful Image Upload</p>
            {data.summary.lastSuccessfulUpload ? (
              <>
                <p className="text-xs font-semibold text-slate-900 truncate">
                  {data.summary.lastSuccessfulUpload.title} ({data.summary.lastSuccessfulUpload.filename})
                </p>
                <p className="text-[11px] font-mono text-slate-500 truncate">
                  {new Date(data.summary.lastSuccessfulUpload.createdAt).toLocaleString()} · {data.summary.lastSuccessfulUpload.url}
                </p>
              </>
            ) : (
              <p className="text-xs text-slate-500">No media uploads recorded yet.</p>
            )}
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold bg-[#F5F7F5] border border-[#D4AF37]/60 text-[#075C2A]">
          <Link2 className="w-3.5 h-3.5 text-[#16A629]" />
          {data.summary.unlinkedImagesCount} Unlinked Upload(s) in Library
        </span>
      </div>

      {/* Actionable Issues Breakdown (only shown when issues exist) */}
      {(data.missingDbReferences.length > 0 ||
        data.invalidUrls.length > 0 ||
        data.brokenReferences.length > 0 ||
        data.storageErrors.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {data.missingDbReferences.length > 0 && (
            <div className="bg-amber-50/70 border border-amber-300 rounded-xl p-4 space-y-2">
              <h3 className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                Files on Disk Missing Database References ({data.missingDbReferences.length})
              </h3>
              <ul className="space-y-1 text-[11px] text-amber-900 font-mono max-h-40 overflow-y-auto">
                {data.missingDbReferences.map((m) => (
                  <li key={m.url} className="truncate">
                    {m.url} ({Math.round(m.sizeBytes / 1024)} KB)
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(data.invalidUrls.length > 0 || data.brokenReferences.length > 0) && (
            <div className="bg-red-50/70 border border-red-300 rounded-xl p-4 space-y-2">
              <h3 className="text-xs font-bold text-red-900 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4" />
                Invalid or Broken Image References ({data.invalidUrls.length + data.brokenReferences.length})
              </h3>
              <ul className="space-y-1 text-[11px] text-red-800 max-h-40 overflow-y-auto">
                {data.invalidUrls.map((item, idx) => (
                  <li key={`inv-${idx}`} className="truncate">
                    <strong>{item.source}</strong> [{item.field}]: invalid URL <span className="font-mono">{item.url}</span>
                  </li>
                ))}
                {data.brokenReferences.map((item, idx) => (
                  <li key={`brk-${idx}`} className="truncate">
                    <strong>{item.source}</strong> [{item.field}]: missing target <span className="font-mono">{item.url}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data.storageErrors.length > 0 && (
            <div className="bg-white border border-amber-300 rounded-xl p-4 space-y-2 lg:col-span-2">
              <h3 className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-amber-700" />
                Recent Storage / Upload Errors ({data.storageErrors.length})
              </h3>
              <div className="space-y-1.5 max-h-44 overflow-y-auto text-[11px]">
                {data.storageErrors.map((err) => (
                  <div key={err.id} className="p-2 rounded-lg bg-amber-50 border border-amber-200 flex flex-wrap justify-between gap-2">
                    <span className="text-amber-950">
                      <strong className="uppercase font-mono">[{err.stage}]</strong>{' '}
                      {err.filename ? `${err.filename}: ` : ''}
                      {err.message}
                    </span>
                    <span className="text-slate-500 font-mono">{new Date(err.createdAt).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Uploaded Media Verification Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 bg-[#075C2A] text-white flex items-center justify-between">
          <span className="text-xs font-bold">
            Uploaded Media Connection Matrix ({data.records.length} registered assets)
          </span>
          <span className="text-[11px] text-[#E8D5A3]">Live Browser Image Probe Active</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#F5F7F5] text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5">Preview</th>
                <th className="px-4 py-2.5">Title &amp; Folder</th>
                <th className="px-4 py-2.5">Permanent URL</th>
                <th className="px-4 py-2.5">Browser Render</th>
                <th className="px-4 py-2.5">Connected Website Sections</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.records.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    No uploaded assets in the Media Library yet. Upload logos, banners, or product photos via Website Media Manager.
                  </td>
                </tr>
              ) : (
                data.records.map((rec) => {
                  const status = probeStatus[rec.url] || 'checking';
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <div className="w-16 h-12 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center">
                          <ResilientImage
                            src={rec.url}
                            alt={rec.title}
                            showAdminError
                            className="w-full h-full object-contain p-1"
                          />
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-slate-900">{rec.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {rec.folder} · {new Date(rec.createdAt).toLocaleString()}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 max-w-[240px] truncate" title={rec.url}>
                        {rec.url}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        {status === 'ok' && rec.validUrl && rec.diskExists ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-[#075C2A] border border-emerald-200 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#16A629]" />
                            Loaded OK
                          </span>
                        ) : status === 'checking' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                            Checking...
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 font-semibold">
                            <AlertCircle className="w-3.5 h-3.5" />
                            Failed to Load
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {rec.inUseLocations.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {rec.inUseLocations.map((loc, i) => (
                              <span
                                key={i}
                                className="px-2 py-0.5 text-[10px] font-semibold bg-[#F5F7F5] text-[#075C2A] border border-[#D4AF37]/50 rounded"
                              >
                                {loc}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] text-amber-700 font-medium">
                            Uploaded, not assigned to a slot yet
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
