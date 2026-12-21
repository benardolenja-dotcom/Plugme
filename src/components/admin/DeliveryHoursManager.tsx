import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  Clock,
  MapPin,
  PauseCircle,
  PlayCircle,
  Plus,
  Save,
  Trash2,
  Truck,
} from 'lucide-react';
import { INITIAL_DELIVERY_HOURS } from '../../data/initialStoreData';
import {
  formatTimeDisplay,
  getLiveDeliveryStatus,
  ORDERED_DAY_KEYS,
} from '../../lib/deliverySchedule';
import type {
  DayOfWeekKey,
  DeliveryHoursConfig,
  DeliveryZone,
  SpecialDateHours,
} from '../../types';

export const DeliveryHoursManager: React.FC<{
  adminToken: string;
  deliveryZones: DeliveryZone[];
  onPublished: () => Promise<void>;
}> = ({ adminToken, deliveryZones, onPublished }) => {
  const [config, setConfig] = useState<DeliveryHoursConfig>(INITIAL_DELIVERY_HOURS);
  const [slotOccupancy, setSlotOccupancy] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // New special date form
  const [newDate, setNewDate] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newIsHoliday, setNewIsHoliday] = useState(true);
  const [newEnabled, setNewEnabled] = useState(false);
  const [newOpen, setNewOpen] = useState('10:00');
  const [newClose, setNewClose] = useState('16:00');
  const [newCutoff, setNewCutoff] = useState('13:00');

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/delivery-hours', {
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        if (!res.ok) return;
        const data = await res.json();
        if (active && data.deliveryHours) {
          setConfig(data.deliveryHours);
          if (data.slotOccupancy) setSlotOccupancy(data.slotOccupancy);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [adminToken]);

  const liveStatus = getLiveDeliveryStatus(config, undefined, nowMs);

  const updateDay = (key: DayOfWeekKey, patch: Partial<DeliveryHoursConfig['weeklyHours']['monday']>) => {
    setConfig((prev) => ({
      ...prev,
      weeklyHours: {
        ...prev.weeklyHours,
        [key]: { ...prev.weeklyHours[key], ...patch },
      },
    }));
  };

  const copyMondayToWeekdays = () => {
    const mon = config.weeklyHours.monday;
    setConfig((prev) => ({
      ...prev,
      weeklyHours: {
        ...prev.weeklyHours,
        tuesday: { ...mon },
        wednesday: { ...mon },
        thursday: { ...mon },
        friday: { ...mon },
      },
    }));
    setNotice({ type: 'ok', text: 'Copied Monday schedule across Tuesday–Friday.' });
  };

  const applyPublicHolidayTemplate = () => {
    setNewEnabled(config.publicHolidayHours.enabled);
    setNewOpen(config.publicHolidayHours.openTime);
    setNewClose(config.publicHolidayHours.closeTime);
    setNewCutoff(config.publicHolidayHours.sameDayCutoff);
  };

  const addSpecialDate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDate || !newLabel.trim()) return;
    const entry: SpecialDateHours = {
      id: `sd-${Date.now()}`,
      date: newDate,
      label: newLabel.trim(),
      isPublicHoliday: newIsHoliday,
      enabled: newEnabled,
      openTime: newOpen,
      closeTime: newClose,
      sameDayCutoff: newCutoff,
    };
    setConfig((prev) => ({
      ...prev,
      specialDates: [...prev.specialDates.filter((d) => d.date !== newDate), entry].sort((a, b) =>
        a.date.localeCompare(b.date),
      ),
    }));
    setNewDate('');
    setNewLabel('');
  };

  const syncMissingZones = () => {
    const existingIds = new Set(config.zoneOverrides.map((z) => z.zoneId));
    const missing = deliveryZones
      .filter((z) => !existingIds.has(z.id))
      .map((z) => ({
        zoneId: z.id,
        enabled: true,
        sameDayAvailable: true,
        openTime: '08:30',
        closeTime: '18:30',
        sameDayCutoff: '15:00',
        preparationMinutes: 45,
        estimatedWindowText: z.estimatedTime,
      }));
    if (missing.length > 0) {
      setConfig((prev) => ({ ...prev, zoneOverrides: [...prev.zoneOverrides, ...missing] }));
    }
  };

  useEffect(() => {
    if (!loading && deliveryZones.length > 0) syncMissingZones();
  }, [loading, deliveryZones.length]);

  const updateZoneOverride = (
    zoneId: string,
    patch: Partial<DeliveryHoursConfig['zoneOverrides'][number]>,
  ) => {
    setConfig((prev) => {
      const exists = prev.zoneOverrides.some((z) => z.zoneId === zoneId);
      const next = exists
        ? prev.zoneOverrides.map((z) => (z.zoneId === zoneId ? { ...z, ...patch } : z))
        : [
            ...prev.zoneOverrides,
            {
              zoneId,
              enabled: true,
              sameDayAvailable: true,
              openTime: '08:30',
              closeTime: '18:30',
              sameDayCutoff: '15:00',
              preparationMinutes: 45,
              estimatedWindowText: 'Same / Next Day',
              ...patch,
            },
          ];
      return { ...prev, zoneOverrides: next };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/delivery-hours', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(config),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: data.error || 'Failed to save delivery hours' });
        return;
      }
      setConfig(data.deliveryHours);
      await onPublished();
      setNotice({
        type: 'ok',
        text: 'Custom delivery hours, cut-off times, capacities, and zone schedules published live to the storefront.',
      });
    } finally {
      setSaving(false);
    }
  };

  const todayOccupancyEntries = Object.entries(slotOccupancy)
    .filter(([k]) => k.startsWith(liveStatus.nairobi.ymd))
    .sort(([a], [b]) => a.localeCompare(b));

  if (loading) {
    return <p className="text-sm text-slate-500">Loading Delivery Hours Manager...</p>;
  }

  return (
    <div className="space-y-6">
      {/* Header & Save */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#075C2A]">CUSTOM DELIVERY HOURS &amp; SCHEDULING</h2>
          <p className="text-xs text-slate-600">
            Configure daily EAT opening/closing times, public holidays, same-day cut-offs, slot capacities, and zone rules.
          </p>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold green-cta rounded-lg shadow-xs"
        >
          <Save className="w-4 h-4 text-[#E8D5A3]" />
          <span>{saving ? 'Publishing...' : 'Save & Publish Delivery Schedule'}</span>
        </button>
      </div>

      {notice && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {notice.type === 'ok' ? (
            <Check className="w-4 h-4 text-[#16A629] shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Live Nairobi Status Preview + Emergency Pause Control */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 bg-[#075C2A] text-white rounded-2xl p-5 border border-[#D4AF37]/70 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-bold text-[#E8D5A3]">
              <Clock className="w-4 h-4 text-[#D4AF37]" />
              LIVE NAIROBI TIME (AFRICA/NAIROBI · EAT)
            </span>
            <span
              className={`px-2.5 py-0.5 rounded text-[11px] font-bold ${
                liveStatus.status === 'Deliveries Open'
                  ? 'bg-[#16A629] text-white'
                  : liveStatus.status === 'Deliveries Closing Soon'
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-red-600 text-white'
              }`}
            >
              {liveStatus.status}
            </span>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <p className="text-2xl font-bold font-mono tabular-nums">{liveStatus.nairobi.timeFormatted} EAT</p>
            <p className="text-xs text-emerald-100">{liveStatus.nairobi.dateFormatted}</p>
          </div>
          <div className="pt-2 border-t border-white/15 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>Today&apos;s Hours: <strong>{liveStatus.todayHoursLabel}</strong></span>
            <span className="font-mono text-[#E8D5A3]">
              {liveStatus.countdownLabel}: {liveStatus.countdownFormatted}
            </span>
          </div>
          {liveStatus.nextOpenDisplay && (
            <p className="text-xs text-[#E8D5A3]">Next Available: {liveStatus.nextOpenDisplay}</p>
          )}
          {todayOccupancyEntries.length > 0 && (
            <div className="pt-2 border-t border-white/15 text-[11px] text-emerald-100">
              Today&apos;s Active Slot Bookings:{' '}
              {todayOccupancyEntries.map(([key, count]) => `${key.split('|')[1]} (${count}/${config.maxDeliveriesPerSlot})`).join(', ')}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Temporary Pause Control</h3>
              <p className="text-xs text-slate-500">
                Instantly pause customer delivery scheduling and display a custom notice across checkout and storefront.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setConfig((prev) => ({ ...prev, paused: !prev.paused }))}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg border transition-colors ${
                config.paused
                  ? 'bg-red-600 text-white border-red-700'
                  : 'bg-[#F5F7F5] text-[#075C2A] border-[#16A629]'
              }`}
            >
              {config.paused ? (
                <>
                  <PlayCircle className="w-4 h-4" />
                  <span>Paused (Click to Resume)</span>
                </>
              ) : (
                <>
                  <PauseCircle className="w-4 h-4" />
                  <span>Active (Click to Pause)</span>
                </>
              )}
            </button>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Customer Notice When Paused
            </label>
            <textarea
              rows={2}
              value={config.pauseNotice}
              onChange={(e) => setConfig((prev) => ({ ...prev, pauseNotice: e.target.value }))}
              placeholder="e.g. Deliveries are paused for annual inventory audit. Dispatch resumes tomorrow at 8:00 AM EAT."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
        </div>
      </div>

      {/* General Capacity, Preparation & Closing Soon Threshold */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <h3 className="text-sm font-bold text-[#075C2A]">Slot Duration, Capacity &amp; Preparation Rules</h3>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Max Deliveries / Slot</label>
            <input
              type="number"
              min={1}
              max={200}
              value={config.maxDeliveriesPerSlot}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, maxDeliveriesPerSlot: Math.max(1, Number(e.target.value)) }))
              }
              className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Slot Length (Mins)</label>
            <select
              value={config.slotDurationMinutes}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, slotDurationMinutes: Number(e.target.value) }))
              }
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value={60}>60 mins (1 Hour)</option>
              <option value={90}>90 mins (1.5 Hours)</option>
              <option value={120}>120 mins (2 Hours)</option>
              <option value={180}>180 mins (3 Hours)</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Prep Time (Mins)</label>
            <input
              type="number"
              min={0}
              max={480}
              value={config.preparationMinutes}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, preparationMinutes: Math.max(0, Number(e.target.value)) }))
              }
              className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Advance Booking (Days)</label>
            <input
              type="number"
              min={1}
              max={30}
              value={config.advanceBookingDays}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  advanceBookingDays: Math.min(30, Math.max(1, Number(e.target.value))),
                }))
              }
              className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">&ldquo;Closing Soon&rdquo; (Mins)</label>
            <input
              type="number"
              min={10}
              max={240}
              value={config.closingSoonThresholdMinutes}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  closingSoonThresholdMinutes: Math.max(10, Number(e.target.value)),
                }))
              }
              className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
            />
          </div>
        </div>
      </div>

      {/* Express / Standard / Scheduled Delivery Options */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Truck className="w-4 h-4 text-[#075C2A]" />
          <h3 className="text-sm font-bold text-[#075C2A]">Delivery Options (Express, Standard &amp; Scheduled)</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          {(['express', 'standard', 'scheduled'] as const).map((key) => {
            const opt = config.serviceOptions[key];
            return (
              <div key={key} className="p-4 border border-slate-200 rounded-xl space-y-2.5 bg-[#F5F7F5]/60">
                <div className="flex items-center justify-between">
                  <span className="font-bold uppercase text-[#075C2A]">{key} Option</span>
                  <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={opt.enabled}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          serviceOptions: {
                            ...prev.serviceOptions,
                            [key]: { ...opt, enabled: e.target.checked },
                          },
                        }))
                      }
                    />
                    <span>Enabled</span>
                  </label>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Display Label</label>
                  <input
                    type="text"
                    value={opt.label}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        serviceOptions: {
                          ...prev.serviceOptions,
                          [key]: { ...opt, label: e.target.value },
                        },
                      }))
                    }
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Estimated Delivery Window</label>
                  <input
                    type="text"
                    value={opt.estimatedWindow}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        serviceOptions: {
                          ...prev.serviceOptions,
                          [key]: { ...opt, estimatedWindow: e.target.value },
                        },
                      }))
                    }
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Priority Fee (KES)</label>
                  <input
                    type="number"
                    min={0}
                    value={opt.extraFee}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        serviceOptions: {
                          ...prev.serviceOptions,
                          [key]: { ...opt, extraFee: Math.max(0, Number(e.target.value)) },
                        },
                      }))
                    }
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Customer Description</label>
                  <input
                    type="text"
                    value={opt.description}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        serviceOptions: {
                          ...prev.serviceOptions,
                          [key]: { ...opt, description: e.target.value },
                        },
                      }))
                    }
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Weekly Opening, Closing & Same-Day Cut-Off Hours */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#075C2A]">Weekly Hours &amp; Public Holiday Template (EAT)</h3>
            <p className="text-xs text-slate-500">
              Set opening, closing, and same-day cut-off times per day. Disable any day to block deliveries.
            </p>
          </div>
          <button
            type="button"
            onClick={copyMondayToWeekdays}
            className="px-3 py-1.5 text-xs font-semibold border border-[#16A629] text-[#075C2A] rounded-lg hover:bg-emerald-50"
          >
            Copy Monday to Tue–Fri
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left whitespace-nowrap">
            <thead className="bg-[#075C2A] text-white">
              <tr>
                <th className="px-3 py-2.5">Day / Schedule</th>
                <th className="px-3 py-2.5">Deliveries Enabled</th>
                <th className="px-3 py-2.5">Opening Time</th>
                <th className="px-3 py-2.5">Closing Time</th>
                <th className="px-3 py-2.5">Same-Day Cut-Off</th>
                <th className="px-3 py-2.5">Preview Window</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ORDERED_DAY_KEYS.map(({ key, label }) => {
                const day = config.weeklyHours[key];
                return (
                  <tr key={key} className={!day.enabled ? 'bg-slate-50 text-slate-400' : ''}>
                    <td className="px-3 py-2.5 font-bold text-slate-900">{label}</td>
                    <td className="px-3 py-2.5">
                      <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700">
                        <input
                          type="checkbox"
                          checked={day.enabled}
                          onChange={(e) => updateDay(key, { enabled: e.target.checked })}
                        />
                        <span>{day.enabled ? 'Open' : 'Disabled'}</span>
                      </label>
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        type="time"
                        value={day.openTime}
                        onChange={(e) => updateDay(key, { openTime: e.target.value })}
                        className="px-2 py-1 border border-slate-300 rounded bg-white text-slate-900"
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        type="time"
                        value={day.closeTime}
                        onChange={(e) => updateDay(key, { closeTime: e.target.value })}
                        className="px-2 py-1 border border-slate-300 rounded bg-white text-slate-900"
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        type="time"
                        value={day.sameDayCutoff}
                        onChange={(e) => updateDay(key, { sameDayCutoff: e.target.value })}
                        className="px-2 py-1 border border-slate-300 rounded bg-white text-slate-900"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {day.enabled
                        ? `${formatTimeDisplay(day.openTime)} – ${formatTimeDisplay(day.closeTime)} (Cut-off ${formatTimeDisplay(day.sameDayCutoff)})`
                        : 'Closed'}
                    </td>
                  </tr>
                );
              })}

              {/* Public Holiday Default Hours Row */}
              <tr className="bg-amber-50/40">
                <td className="px-3 py-2.5 font-bold text-[#075C2A]">Public Holidays Default</td>
                <td className="px-3 py-2.5">
                  <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700">
                    <input
                      type="checkbox"
                      checked={config.publicHolidayHours.enabled}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          publicHolidayHours: { ...prev.publicHolidayHours, enabled: e.target.checked },
                        }))
                      }
                    />
                    <span>{config.publicHolidayHours.enabled ? 'Reduced Hours' : 'Closed'}</span>
                  </label>
                </td>
                <td className="px-3 py-2.5">
                  <input
                    type="time"
                    value={config.publicHolidayHours.openTime}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        publicHolidayHours: { ...prev.publicHolidayHours, openTime: e.target.value },
                      }))
                    }
                    className="px-2 py-1 border border-slate-300 rounded bg-white"
                  />
                </td>
                <td className="px-3 py-2.5">
                  <input
                    type="time"
                    value={config.publicHolidayHours.closeTime}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        publicHolidayHours: { ...prev.publicHolidayHours, closeTime: e.target.value },
                      }))
                    }
                    className="px-2 py-1 border border-slate-300 rounded bg-white"
                  />
                </td>
                <td className="px-3 py-2.5">
                  <input
                    type="time"
                    value={config.publicHolidayHours.sameDayCutoff}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        publicHolidayHours: { ...prev.publicHolidayHours, sameDayCutoff: e.target.value },
                      }))
                    }
                    className="px-2 py-1 border border-slate-300 rounded bg-white"
                  />
                </td>
                <td className="px-3 py-2.5 text-slate-600">Template for special holiday entries</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Special Dates & Public Holidays Overrides */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#075C2A]" />
            <h3 className="text-sm font-bold text-[#075C2A]">
              Special Delivery Dates &amp; Public Holidays ({config.specialDates.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={applyPublicHolidayTemplate}
            className="text-xs font-semibold text-[#075C2A] hover:underline"
          >
            Load Public Holiday Template into Form
          </button>
        </div>

        <form
          onSubmit={addSpecialDate}
          className="grid grid-cols-2 sm:grid-cols-7 gap-2 items-end p-3 bg-[#F5F7F5] rounded-xl text-xs"
        >
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Date *</label>
            <input
              type="date"
              required
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">Holiday / Event Name *</label>
            <input
              type="text"
              required
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="e.g. Madaraka Day / Flash Weekend"
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Status</label>
            <select
              value={newEnabled ? 'open' : 'closed'}
              onChange={(e) => setNewEnabled(e.target.value === 'open')}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
            >
              <option value="closed">Closed All Day</option>
              <option value="open">Special Hours</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Open / Close</label>
            <div className="flex gap-1">
              <input
                type="time"
                disabled={!newEnabled}
                value={newOpen}
                onChange={(e) => setNewOpen(e.target.value)}
                className="w-full px-1 py-1.5 border border-slate-300 rounded bg-white"
              />
              <input
                type="time"
                disabled={!newEnabled}
                value={newClose}
                onChange={(e) => setNewClose(e.target.value)}
                className="w-full px-1 py-1.5 border border-slate-300 rounded bg-white"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Cut-Off / Type</label>
            <div className="flex items-center gap-2">
              <input
                type="time"
                disabled={!newEnabled}
                value={newCutoff}
                onChange={(e) => setNewCutoff(e.target.value)}
                className="w-24 px-1 py-1.5 border border-slate-300 rounded bg-white"
              />
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIsHoliday}
                  onChange={(e) => setNewIsHoliday(e.target.checked)}
                />
                <span>Holiday</span>
              </label>
            </div>
          </div>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 px-3 py-2 font-bold green-cta rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" /> Add Date
          </button>
        </form>

        {config.specialDates.length > 0 && (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs text-left whitespace-nowrap">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Label</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Availability</th>
                  <th className="px-3 py-2 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {config.specialDates.map((sd) => (
                  <tr key={sd.id}>
                    <td className="px-3 py-2 font-mono font-semibold">{sd.date}</td>
                    <td className="px-3 py-2 font-semibold text-slate-900">{sd.label}</td>
                    <td className="px-3 py-2">{sd.isPublicHoliday ? 'Public Holiday' : 'Special Date'}</td>
                    <td className="px-3 py-2">
                      {sd.enabled
                        ? `${formatTimeDisplay(sd.openTime)} – ${formatTimeDisplay(sd.closeTime)} (Cut-off ${formatTimeDisplay(sd.sameDayCutoff)})`
                        : 'Closed All Day'}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            specialDates: prev.specialDates.filter((x) => x.id !== sd.id),
                          }))
                        }
                        className="p-1 text-red-600 hover:bg-red-50 rounded"
                        aria-label="Remove special date"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Location / Delivery Zone Specific Hours */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-[#075C2A]" />
          <h3 className="text-sm font-bold text-[#075C2A]">Location &amp; Delivery Zone Hours Overrides</h3>
        </div>
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-xs text-left whitespace-nowrap">
            <thead className="bg-[#075C2A] text-white">
              <tr>
                <th className="px-3 py-2.5">Delivery Zone</th>
                <th className="px-3 py-2.5">Active</th>
                <th className="px-3 py-2.5">Same-Day</th>
                <th className="px-3 py-2.5">Open</th>
                <th className="px-3 py-2.5">Close</th>
                <th className="px-3 py-2.5">Cut-Off</th>
                <th className="px-3 py-2.5">Prep (m)</th>
                <th className="px-3 py-2.5">Estimated Delivery Window</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {deliveryZones.map((zone) => {
                const ov = config.zoneOverrides.find((z) => z.zoneId === zone.id) || {
                  zoneId: zone.id,
                  enabled: true,
                  sameDayAvailable: true,
                  openTime: '08:30',
                  closeTime: '18:30',
                  sameDayCutoff: '15:00',
                  preparationMinutes: 45,
                  estimatedWindowText: zone.estimatedTime,
                };
                return (
                  <tr key={zone.id}>
                    <td className="px-3 py-2 font-semibold text-slate-900 max-w-[240px] truncate">{zone.name}</td>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={ov.enabled}
                        onChange={(e) => updateZoneOverride(zone.id, { enabled: e.target.checked })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={ov.sameDayAvailable}
                        onChange={(e) => updateZoneOverride(zone.id, { sameDayAvailable: e.target.checked })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="time"
                        value={ov.openTime}
                        onChange={(e) => updateZoneOverride(zone.id, { openTime: e.target.value })}
                        className="px-2 py-1 border border-slate-300 rounded"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="time"
                        value={ov.closeTime}
                        onChange={(e) => updateZoneOverride(zone.id, { closeTime: e.target.value })}
                        className="px-2 py-1 border border-slate-300 rounded"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="time"
                        value={ov.sameDayCutoff}
                        onChange={(e) => updateZoneOverride(zone.id, { sameDayCutoff: e.target.value })}
                        className="px-2 py-1 border border-slate-300 rounded"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min={0}
                        max={480}
                        value={ov.preparationMinutes}
                        onChange={(e) =>
                          updateZoneOverride(zone.id, { preparationMinutes: Math.max(0, Number(e.target.value)) })
                        }
                        className="w-16 px-2 py-1 border border-slate-300 rounded tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={ov.estimatedWindowText}
                        onChange={(e) => updateZoneOverride(zone.id, { estimatedWindowText: e.target.value })}
                        className="w-52 px-2 py-1 border border-slate-300 rounded"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
