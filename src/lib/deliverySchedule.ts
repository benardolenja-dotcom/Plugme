import type {
  DayDeliveryHours,
  DayOfWeekKey,
  DeliveryHoursConfig,
  DeliverySpeedType,
  Order,
} from '../types';

export const NAIROBI_TIMEZONE = 'Africa/Nairobi' as const;

const WEEKDAY_NAMES: DayOfWeekKey[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

export const ORDERED_DAY_KEYS: Array<{ key: DayOfWeekKey; label: string; short: string }> = [
  { key: 'monday', label: 'Monday', short: 'Mon' },
  { key: 'tuesday', label: 'Tuesday', short: 'Tue' },
  { key: 'wednesday', label: 'Wednesday', short: 'Wed' },
  { key: 'thursday', label: 'Thursday', short: 'Thu' },
  { key: 'friday', label: 'Friday', short: 'Fri' },
  { key: 'saturday', label: 'Saturday', short: 'Sat' },
  { key: 'sunday', label: 'Sunday', short: 'Sun' },
];

export interface NairobiNowParts {
  nowMs: number;
  ymd: string;
  dayKey: DayOfWeekKey;
  hours: number;
  minutes: number;
  seconds: number;
  minutesOfDay: number;
  timeFormatted: string;
  dateFormatted: string;
  weekdayLabel: string;
}

export function parseTimeToMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return 0;
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return h * 60 + min;
}

export function formatMinutesToHHmm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatTimeDisplay(hhmm: string): string {
  const mins = parseTimeToMinutes(hhmm);
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export function getNairobiNow(nowMs = Date.now()): NairobiNowParts {
  const dt = new Date(nowMs);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: NAIROBI_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(dt);

  const pick = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  const weekdayRaw = pick('weekday').toLowerCase() as DayOfWeekKey;
  const rawHour = Number(pick('hour')) % 24;
  const minutes = Number(pick('minute'));
  const seconds = Number(pick('second'));

  const ymd = `${year}-${month}-${day}`;
  const dayKey = WEEKDAY_NAMES.includes(weekdayRaw) ? weekdayRaw : getDayKeyForYmd(ymd);
  const dateFormatted = new Intl.DateTimeFormat('en-KE', {
    timeZone: NAIROBI_TIMEZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(dt);

  const timeFormatted = `${String(rawHour).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return {
    nowMs,
    ymd,
    dayKey,
    hours: rawHour,
    minutes,
    seconds,
    minutesOfDay: rawHour * 60 + minutes,
    timeFormatted,
    dateFormatted,
    weekdayLabel: dayKey.charAt(0).toUpperCase() + dayKey.slice(1),
  };
}

export function getDayKeyForYmd(ymd: string): DayOfWeekKey {
  const [y, m, d] = ymd.split('-').map(Number);
  const utc = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return WEEKDAY_NAMES[utc.getUTCDay()] || 'monday';
}

export function addDaysToYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const utc = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  utc.setUTCDate(utc.getUTCDate() + deltaDays);
  const yy = utc.getUTCFullYear();
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utc.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function formatYmdNice(ymd: string, todayYmd?: string): string {
  if (todayYmd && ymd === todayYmd) return 'Today';
  if (todayYmd && ymd === addDaysToYmd(todayYmd, 1)) return 'Tomorrow';
  const [y, m, d] = ymd.split('-').map(Number);
  const utc = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  return new Intl.DateTimeFormat('en-KE', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(utc);
}

/** Converts an Africa/Nairobi date (YYYY-MM-DD) and HH:mm into epoch milliseconds (EAT is UTC+3 year-round, no DST). */
export function nairobiDateTimeToMs(ymd: string, hhmm: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  const mins = parseTimeToMinutes(hhmm);
  const hh = Math.floor(mins / 60);
  const mm = mins % 60;
  return Date.UTC(y, (m || 1) - 1, d || 1, hh - 3, mm, 0, 0);
}

export interface EffectiveDaySchedule {
  ymd: string;
  dayKey: DayOfWeekKey;
  enabled: boolean;
  sameDayAvailable: boolean;
  openTime: string;
  closeTime: string;
  sameDayCutoff: string;
  preparationMinutes: number;
  estimatedWindowText: string;
  specialLabel?: string;
  isPublicHoliday: boolean;
}

export function getEffectiveDaySchedule(
  config: DeliveryHoursConfig,
  ymd: string,
  zoneId?: string,
): EffectiveDaySchedule {
  const dayKey = getDayKeyForYmd(ymd);
  const baseDay: DayDeliveryHours = config.weeklyHours[dayKey] || {
    enabled: true,
    openTime: '08:00',
    closeTime: '19:00',
    sameDayCutoff: '16:00',
  };

  const special = (config.specialDates || []).find((sd) => sd.date === ymd);
  let enabled = special ? special.enabled : baseDay.enabled;
  let openTime = special ? special.openTime : baseDay.openTime;
  let closeTime = special ? special.closeTime : baseDay.closeTime;
  let sameDayCutoff = special ? special.sameDayCutoff : baseDay.sameDayCutoff;
  let sameDayAvailable = true;
  let preparationMinutes = config.preparationMinutes || 45;
  let estimatedWindowText = config.serviceOptions?.standard?.estimatedWindow || 'Same / Next Day';

  const zoneOverride = zoneId ? (config.zoneOverrides || []).find((z) => z.zoneId === zoneId) : undefined;
  if (zoneOverride) {
    if (!zoneOverride.enabled) {
      enabled = false;
    } else {
      sameDayAvailable = zoneOverride.sameDayAvailable;
      if (zoneOverride.openTime) {
        openTime =
          parseTimeToMinutes(zoneOverride.openTime) > parseTimeToMinutes(openTime)
            ? zoneOverride.openTime
            : openTime;
      }
      if (zoneOverride.closeTime) {
        closeTime =
          parseTimeToMinutes(zoneOverride.closeTime) < parseTimeToMinutes(closeTime)
            ? zoneOverride.closeTime
            : closeTime;
      }
      if (zoneOverride.sameDayCutoff) {
        sameDayCutoff =
          parseTimeToMinutes(zoneOverride.sameDayCutoff) < parseTimeToMinutes(sameDayCutoff)
            ? zoneOverride.sameDayCutoff
            : sameDayCutoff;
      }
      if (zoneOverride.preparationMinutes > 0) {
        preparationMinutes = zoneOverride.preparationMinutes;
      }
      if (zoneOverride.estimatedWindowText) {
        estimatedWindowText = zoneOverride.estimatedWindowText;
      }
    }
  }

  if (parseTimeToMinutes(closeTime) <= parseTimeToMinutes(openTime)) {
    enabled = false;
  }

  return {
    ymd,
    dayKey,
    enabled,
    sameDayAvailable,
    openTime,
    closeTime,
    sameDayCutoff,
    preparationMinutes,
    estimatedWindowText,
    specialLabel: special?.label,
    isPublicHoliday: Boolean(special?.isPublicHoliday),
  };
}

export type LiveDeliveryBadge = 'Deliveries Open' | 'Deliveries Closing Soon' | 'Deliveries Closed';

export interface LiveDeliveryStatusInfo {
  nairobi: NairobiNowParts;
  status: LiveDeliveryBadge;
  paused: boolean;
  pauseNotice: string;
  todaySchedule: EffectiveDaySchedule;
  todayHoursLabel: string;
  countdownLabel: string;
  countdownSeconds: number | null;
  countdownFormatted: string;
  nextOpenDisplay: string | null;
  cutoffPassedToday: boolean;
}

export function formatCountdownHMS(totalSeconds: number | null): string {
  if (totalSeconds === null || totalSeconds <= 0) return '00:00:00';
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const hms = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return days > 0 ? `${days}d ${hms}` : hms;
}

export function getLiveDeliveryStatus(
  config: DeliveryHoursConfig,
  zoneId?: string,
  nowMs = Date.now(),
): LiveDeliveryStatusInfo {
  const nairobi = getNairobiNow(nowMs);
  const todaySchedule = getEffectiveDaySchedule(config, nairobi.ymd, zoneId);
  const todayHoursLabel = todaySchedule.enabled
    ? `${formatTimeDisplay(todaySchedule.openTime)} – ${formatTimeDisplay(todaySchedule.closeTime)}`
    : todaySchedule.specialLabel
      ? `Closed (${todaySchedule.specialLabel})`
      : 'Closed Today';

  const cutoffPassedToday =
    !todaySchedule.enabled || nairobi.minutesOfDay >= parseTimeToMinutes(todaySchedule.sameDayCutoff);

  if (config.paused) {
    return {
      nairobi,
      status: 'Deliveries Closed',
      paused: true,
      pauseNotice:
        config.pauseNotice || 'Deliveries are temporarily paused. Scheduled slots will reopen shortly.',
      todaySchedule,
      todayHoursLabel: 'Temporarily Paused',
      countdownLabel: 'Deliveries Paused',
      countdownSeconds: null,
      countdownFormatted: 'Paused',
      nextOpenDisplay: 'Temporarily paused by dispatch',
      cutoffPassedToday: true,
    };
  }

  const openMin = parseTimeToMinutes(todaySchedule.openTime);
  const closeMin = parseTimeToMinutes(todaySchedule.closeTime);

  if (todaySchedule.enabled && nairobi.minutesOfDay >= openMin && nairobi.minutesOfDay < closeMin) {
    const closeMs = nairobiDateTimeToMs(nairobi.ymd, todaySchedule.closeTime);
    const secondsLeft = Math.max(0, Math.floor((closeMs - nowMs) / 1000));
    const thresholdSec = (config.closingSoonThresholdMinutes || 60) * 60;
    const status: LiveDeliveryBadge =
      secondsLeft <= thresholdSec ? 'Deliveries Closing Soon' : 'Deliveries Open';

    return {
      nairobi,
      status,
      paused: false,
      pauseNotice: '',
      todaySchedule,
      todayHoursLabel,
      countdownLabel: 'Closing in',
      countdownSeconds: secondsLeft,
      countdownFormatted: formatCountdownHMS(secondsLeft),
      nextOpenDisplay: null,
      cutoffPassedToday,
    };
  }

  // Deliveries Closed: search forward up to 14 days in Africa/Nairobi for next opening instant
  let nextOpenMs: number | null = null;
  let nextOpenDisplay: string | null = null;

  for (let offset = 0; offset <= 14; offset += 1) {
    const candidateYmd = addDaysToYmd(nairobi.ymd, offset);
    const sched = getEffectiveDaySchedule(config, candidateYmd, zoneId);
    if (!sched.enabled) continue;
    if (offset === 0 && nairobi.minutesOfDay >= parseTimeToMinutes(sched.openTime)) {
      continue;
    }
    const candidateMs = nairobiDateTimeToMs(candidateYmd, sched.openTime);
    if (candidateMs > nowMs) {
      nextOpenMs = candidateMs;
      nextOpenDisplay = `${formatYmdNice(candidateYmd, nairobi.ymd)} at ${formatTimeDisplay(sched.openTime)} EAT`;
      break;
    }
  }

  const secondsUntilOpen = nextOpenMs !== null ? Math.max(0, Math.floor((nextOpenMs - nowMs) / 1000)) : null;

  return {
    nairobi,
    status: 'Deliveries Closed',
    paused: false,
    pauseNotice: '',
    todaySchedule,
    todayHoursLabel,
    countdownLabel: 'Opens in',
    countdownSeconds: secondsUntilOpen,
    countdownFormatted: formatCountdownHMS(secondsUntilOpen),
    nextOpenDisplay: nextOpenDisplay || 'Check upcoming dates in checkout',
    cutoffPassedToday,
  };
}

export interface GeneratedDeliverySlot {
  label: string;
  startTime: string;
  endTime: string;
  bookedCount: number;
  capacity: number;
  remaining: number;
  available: boolean;
  unavailableReason?: string;
}

export interface DaySlotsResult {
  dateYmd: string;
  schedule: EffectiveDaySchedule;
  dayBookable: boolean;
  unavailableReason?: string;
  slots: GeneratedDeliverySlot[];
}

export function buildSlotOccupancyMap(orders: Order[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (const o of orders) {
    if (!o.scheduledDeliveryDate || !o.scheduledDeliverySlot) continue;
    if (
      o.orderStatus === 'Cancelled' ||
      o.orderStatus === 'Refunded' ||
      o.deliveryScheduleStatus === 'Cancelled' ||
      o.deliveryScheduleStatus === 'Failed'
    ) {
      continue;
    }
    const key = `${o.scheduledDeliveryDate}|${o.scheduledDeliverySlot}`;
    map[key] = (map[key] || 0) + 1;
  }
  return map;
}

export function generateAvailableSlotsForDate(
  config: DeliveryHoursConfig,
  dateYmd: string,
  options: {
    zoneId?: string;
    speed?: DeliverySpeedType;
    occupancyMap?: Record<string, number>;
    nowMs?: number;
  } = {},
): DaySlotsResult {
  const nowMs = options.nowMs ?? Date.now();
  const nairobi = getNairobiNow(nowMs);
  const schedule = getEffectiveDaySchedule(config, dateYmd, options.zoneId);

  if (config.paused) {
    return {
      dateYmd,
      schedule,
      dayBookable: false,
      unavailableReason: config.pauseNotice || 'Deliveries are temporarily paused.',
      slots: [],
    };
  }

  if (dateYmd < nairobi.ymd) {
    return {
      dateYmd,
      schedule,
      dayBookable: false,
      unavailableReason: 'Past dates cannot be scheduled.',
      slots: [],
    };
  }

  const maxYmd = addDaysToYmd(nairobi.ymd, Math.max(1, config.advanceBookingDays || 7));
  if (dateYmd > maxYmd) {
    return {
      dateYmd,
      schedule,
      dayBookable: false,
      unavailableReason: `Scheduling is open up to ${config.advanceBookingDays} days ahead.`,
      slots: [],
    };
  }

  if (!schedule.enabled) {
    return {
      dateYmd,
      schedule,
      dayBookable: false,
      unavailableReason: schedule.specialLabel
        ? `Closed for ${schedule.specialLabel}`
        : 'Deliveries are disabled on this day or zone.',
      slots: [],
    };
  }

  const isToday = dateYmd === nairobi.ymd;
  const cutoffMin = parseTimeToMinutes(schedule.sameDayCutoff);
  if (isToday && !schedule.sameDayAvailable) {
    return {
      dateYmd,
      schedule,
      dayBookable: false,
      unavailableReason: 'Same-day delivery is not enabled for this delivery zone.',
      slots: [],
    };
  }

  if (isToday && nairobi.minutesOfDay >= cutoffMin) {
    return {
      dateYmd,
      schedule,
      dayBookable: false,
      unavailableReason: `Same-day cut-off (${formatTimeDisplay(schedule.sameDayCutoff)} EAT) has passed.`,
      slots: [],
    };
  }

  const openMin = parseTimeToMinutes(schedule.openTime);
  const closeMin = parseTimeToMinutes(schedule.closeTime);
  const step = Math.max(30, Math.min(360, config.slotDurationMinutes || 120));
  const prep = Math.max(0, schedule.preparationMinutes || config.preparationMinutes || 45);
  const speedPrep = options.speed === 'express' ? Math.min(prep, 30) : prep;
  const capacity = Math.max(1, config.maxDeliveriesPerSlot || 8);
  const occupancy = options.occupancyMap || {};

  const slots: GeneratedDeliverySlot[] = [];
  for (let start = openMin; start < closeMin; start += step) {
    const end = Math.min(closeMin, start + step);
    if (end - start < 45 && slots.length > 0) break;
    const startTime = formatMinutesToHHmm(start);
    const endTime = formatMinutesToHHmm(end);
    const label = `${startTime} - ${endTime}`;
    const bookedCount = occupancy[`${dateYmd}|${label}`] || 0;
    const remaining = Math.max(0, capacity - bookedCount);

    let available = true;
    let unavailableReason: string | undefined;

    if (isToday && nairobi.minutesOfDay + speedPrep > end - 20) {
      available = false;
      unavailableReason = 'Window already closed or inside preparation buffer';
    } else if (remaining <= 0) {
      available = false;
      unavailableReason = 'Time slot capacity full';
    }

    slots.push({
      label,
      startTime,
      endTime,
      bookedCount,
      capacity,
      remaining,
      available,
      unavailableReason,
    });
  }

  const hasAvailable = slots.some((s) => s.available);
  return {
    dateYmd,
    schedule,
    dayBookable: hasAvailable,
    unavailableReason: hasAvailable ? undefined : 'All delivery slots for this date are unavailable or full.',
    slots,
  };
}

export function getBookableDatesSummary(
  config: DeliveryHoursConfig,
  options: {
    zoneId?: string;
    speed?: DeliverySpeedType;
    occupancyMap?: Record<string, number>;
    nowMs?: number;
  } = {},
): DaySlotsResult[] {
  const nowMs = options.nowMs ?? Date.now();
  const nairobi = getNairobiNow(nowMs);
  const daysCount = Math.max(1, Math.min(30, config.advanceBookingDays || 7));
  const results: DaySlotsResult[] = [];
  for (let i = 0; i <= daysCount; i += 1) {
    const dateYmd = addDaysToYmd(nairobi.ymd, i);
    results.push(generateAvailableSlotsForDate(config, dateYmd, options));
  }
  return results;
}
