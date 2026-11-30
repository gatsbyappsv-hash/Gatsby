import type { AppSettings, PeriodMode } from './types';

/**
 * Cálculo de periodos (quincenal o mensual) y fechas calendario para America/El_Salvador (UTC-6 sin horario de verano).
 * Fuente única de verdad para Resumen, Reportes, Dashboard, Presupuesto, Metas y sincronización.
 */

export interface YMD {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

export interface PaydayConfig {
  mode?: PeriodMode; // 'biweekly' (por defecto) | 'monthly'
  start1: number; // 1..31
  start2: number; // 1..31
  monthlyStartDay?: number; // 1..31 (por defecto 1)
}

export interface PayPeriod {
  key: string; // 'YYYY-MM-DD_YYYY-MM-DD'
  start: YMD;
  end: YMD;
}

export function getPayPeriodConfigFromSettings(
  settings: Pick<AppSettings, 'periodMode' | 'paydayStart1' | 'paydayStart2' | 'monthlyStartDay'>,
): PaydayConfig {
  return {
    mode: settings.periodMode === 'monthly' ? 'monthly' : 'biweekly',
    start1: settings.paydayStart1,
    start2: settings.paydayStart2,
    monthlyStartDay: settings.monthlyStartDay ?? 1,
  };
}

const EL_SALVADOR_OFFSET_MINUTES = -360; // UTC-6 todo el año

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month < 1 || month > 12) {
    throw new Error(`Mes inválido: ${month}`);
  }
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function clampDayToMonth(year: number, month: number, day: number): number {
  const maxDay = daysInMonth(year, month);
  return Math.max(1, Math.min(day, maxDay));
}

export function normalizePaydayConfig(start1: number, start2: number): PaydayConfig {
  const s1 = Math.max(1, Math.min(31, Math.trunc(start1)));
  const s2 = Math.max(1, Math.min(31, Math.trunc(start2)));
  if (s1 === s2) {
    const adjusted = s1 === 1 ? 16 : s1 < 31 ? s1 + 1 : 1;
    return adjusted < s1 ? { start1: adjusted, start2: s1 } : { start1: s1, start2: adjusted };
  }
  return s1 < s2 ? { start1: s1, start2: s2 } : { start1: s2, start2: s1 };
}

export function ymdToEpochDay(ymd: YMD): number {
  return Math.floor(Date.UTC(ymd.year, ymd.month - 1, ymd.day) / 86_400_000);
}

export function epochDayToYmd(epochDay: number): YMD {
  const d = new Date(epochDay * 86_400_000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

export function addDays(ymd: YMD, deltaDays: number): YMD {
  return epochDayToYmd(ymdToEpochDay(ymd) + deltaDays);
}

export function diffDays(from: YMD, to: YMD): number {
  return ymdToEpochDay(to) - ymdToEpochDay(from);
}

export function compareYmd(a: YMD, b: YMD): number {
  if (a.year !== b.year) return a.year - b.year;
  if (a.month !== b.month) return a.month - b.month;
  return a.day - b.day;
}

export function isYmdInPeriod(date: YMD, period: PayPeriod): boolean {
  return compareYmd(date, period.start) >= 0 && compareYmd(date, period.end) <= 0;
}

function prevMonth(year: number, month: number): { year: number; month: number } {
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

function nextMonth(year: number, month: number): { year: number; month: number } {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

export function formatYmdIso(ymd: YMD): string {
  const y = ymd.year.toString().padStart(4, '0');
  const m = ymd.month.toString().padStart(2, '0');
  const d = ymd.day.toString().padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatYmdDisplay(ymd: YMD): string {
  const d = ymd.day.toString().padStart(2, '0');
  const m = ymd.month.toString().padStart(2, '0');
  const y = ymd.year.toString().padStart(4, '0');
  return `${d}/${m}/${y}`;
}

export function parseYmdIso(iso: string): YMD {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!match) {
    throw new Error(`Fecha ISO inválida: ${iso}`);
  }
  return {
    year: Number.parseInt(match[1], 10),
    month: Number.parseInt(match[2], 10),
    day: Number.parseInt(match[3], 10),
  };
}

export function getPayPeriodForDate(date: YMD, rawConfig: PaydayConfig): PayPeriod {
  if (rawConfig.mode === 'monthly') {
    const startDayPref = Math.max(1, Math.min(31, Math.trunc(rawConfig.monthlyStartDay ?? 1)));
    const sCurrent = clampDayToMonth(date.year, date.month, startDayPref);

    let start: YMD;
    let nextStart: YMD;

    if (date.day >= sCurrent) {
      start = { year: date.year, month: date.month, day: sCurrent };
      const nm = nextMonth(date.year, date.month);
      nextStart = {
        year: nm.year,
        month: nm.month,
        day: clampDayToMonth(nm.year, nm.month, startDayPref),
      };
    } else {
      const pm = prevMonth(date.year, date.month);
      start = {
        year: pm.year,
        month: pm.month,
        day: clampDayToMonth(pm.year, pm.month, startDayPref),
      };
      nextStart = { year: date.year, month: date.month, day: sCurrent };
    }

    const end = addDays(nextStart, -1);
    return {
      key: `${formatYmdIso(start)}_${formatYmdIso(end)}`,
      start,
      end,
    };
  }

  const config = normalizePaydayConfig(rawConfig.start1, rawConfig.start2);
  const s1 = clampDayToMonth(date.year, date.month, config.start1);
  const s2 = clampDayToMonth(date.year, date.month, config.start2);

  let start: YMD;
  let nextStart: YMD;

  if (date.day >= s2) {
    start = { year: date.year, month: date.month, day: s2 };
    const nm = nextMonth(date.year, date.month);
    nextStart = {
      year: nm.year,
      month: nm.month,
      day: clampDayToMonth(nm.year, nm.month, config.start1),
    };
  } else if (date.day >= s1) {
    start = { year: date.year, month: date.month, day: s1 };
    nextStart = { year: date.year, month: date.month, day: s2 };
  } else {
    const pm = prevMonth(date.year, date.month);
    start = {
      year: pm.year,
      month: pm.month,
      day: clampDayToMonth(pm.year, pm.month, config.start2),
    };
    nextStart = { year: date.year, month: date.month, day: s1 };
  }

  const end = addDays(nextStart, -1);
  return {
    key: `${formatYmdIso(start)}_${formatYmdIso(end)}`,
    start,
    end,
  };
}

/**
 * Devuelve los últimos `count` periodos terminando en `latestPeriod` (orden cronológico ascendente).
 */
export function getRecentPayPeriods(
  latestPeriod: PayPeriod,
  config: PaydayConfig,
  count: number,
): PayPeriod[] {
  const safeCount = Math.max(1, Math.trunc(count));
  const out: PayPeriod[] = [latestPeriod];
  let cursor = latestPeriod;
  for (let i = 1; i < safeCount; i++) {
    cursor = getPreviousPayPeriod(cursor, config);
    out.unshift(cursor);
  }
  return out;
}

export function getPreviousPayPeriod(period: PayPeriod, config: PaydayConfig): PayPeriod {
  return getPayPeriodForDate(addDays(period.start, -1), config);
}

export function getNextPayPeriod(period: PayPeriod, config: PaydayConfig): PayPeriod {
  return getPayPeriodForDate(addDays(period.end, 1), config);
}

/**
 * Días restantes en la quincena incluyendo el día actual.
 * Si `today` es el último día de la quincena, devuelve 1.
 * Si `today` ya pasó el fin de la quincena, devuelve 0.
 */
export function getDaysRemainingInPeriod(today: YMD, period: PayPeriod): number {
  if (compareYmd(today, period.end) > 0) {
    return 0;
  }
  if (compareYmd(today, period.start) < 0) {
    return diffDays(period.start, period.end) + 1;
  }
  return diffDays(today, period.end) + 1;
}

export function formatPeriodRange(period: PayPeriod): string {
  return `${formatYmdDisplay(period.start)} – ${formatYmdDisplay(period.end)}`;
}

export function getElSalvadorDateParts(now: Date = new Date()): {
  ymd: YMD;
  hours: number;
  minutes: number;
  seconds: number;
} {
  const shifted = new Date(now.getTime() + EL_SALVADOR_OFFSET_MINUTES * 60_000);
  return {
    ymd: {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth() + 1,
      day: shifted.getUTCDate(),
    },
    hours: shifted.getUTCHours(),
    minutes: shifted.getUTCMinutes(),
    seconds: shifted.getUTCSeconds(),
  };
}

export function getTodayElSalvador(now: Date = new Date()): YMD {
  return getElSalvadorDateParts(now).ymd;
}

export function getNowIsoElSalvador(now: Date = new Date()): string {
  const { ymd, hours, minutes, seconds } = getElSalvadorDateParts(now);
  const hh = hours.toString().padStart(2, '0');
  const mm = minutes.toString().padStart(2, '0');
  const ss = seconds.toString().padStart(2, '0');
  return `${formatYmdIso(ymd)}T${hh}:${mm}:${ss}-06:00`;
}

export function buildElSalvadorIso(dateIso: string, timeHm: string): string {
  const ymd = parseYmdIso(dateIso);
  const timeMatch = /^(\d{2}):(\d{2})/.exec(timeHm.trim());
  const hh = timeMatch ? timeMatch[1] : '12';
  const mm = timeMatch ? timeMatch[2] : '00';
  return `${formatYmdIso(ymd)}T${hh}:${mm}:00-06:00`;
}

export function extractTimeHmFromIso(iso: string): string {
  const match = /T(\d{2}:\d{2})/.exec(iso);
  return match ? match[1] : '00:00';
}

export function formatIsoDateDisplay(iso: string): string {
  return formatYmdDisplay(parseYmdIso(iso));
}
