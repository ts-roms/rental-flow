/**
 * Calendar arithmetic in a named time zone, for the calendar and timeline.
 * A "date key" is a calendar date written "YYYY-MM-DD".
 */

interface WallTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function wallFormatter(timeZone: string | undefined): Intl.DateTimeFormat {
  const key = timeZone ?? '';
  let formatter = formatters.get(key);
  if (!formatter) {
    const options: Intl.DateTimeFormatOptions = {
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    };
    try {
      formatter = new Intl.DateTimeFormat('en-CA', { ...options, timeZone });
    } catch {
      // An unknown time zone name; fall back to the viewer's own.
      formatter = new Intl.DateTimeFormat('en-CA', options);
    }
    formatters.set(key, formatter);
  }
  return formatter;
}

/** What a clock on the wall shows in the time zone at this moment. */
function wallTime(date: Date, timeZone: string | undefined): WallTime {
  const parts: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const part of wallFormatter(timeZone).formatToParts(date)) parts[part.type] = part.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

const pad = (value: number) => String(value).padStart(2, '0');

export function isDateKey(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** The calendar date of a moment in the time zone. */
export function dateKeyOf(date: Date, timeZone: string | undefined): string {
  const wall = wallTime(date, timeZone);
  return `${wall.year}-${pad(wall.month)}-${pad(wall.day)}`;
}

/** Minutes since midnight of a moment in the time zone. */
export function minutesOfDay(date: Date, timeZone: string | undefined): number {
  const wall = wallTime(date, timeZone);
  return wall.hour * 60 + wall.minute;
}

export function addDays(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The first day of the month `months` away from the month of this date. */
export function addMonths(dateKey: string, months: number): string {
  const date = new Date(`${dateKey.slice(0, 7)}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayOf(dateKey: string): number {
  return (new Date(`${dateKey}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** The moment a wall clock in the time zone shows this date and time of day. */
export function zonedInstant(dateKey: string, minutes: number, timeZone: string | undefined): Date {
  const [year = 1970, month = 1, day = 1] = dateKey.split('-').map(Number);
  const wall = Date.UTC(year, month - 1, day, 0, minutes);
  const offsetAt = (time: number) => {
    const shown = wallTime(new Date(time), timeZone);
    return (
      Date.UTC(shown.year, shown.month - 1, shown.day, shown.hour, shown.minute) -
      Math.floor(time / 60_000) * 60_000
    );
  };
  // The offset at the guess can differ from the offset at the answer around a clock change.
  const first = wall - offsetAt(wall);
  return new Date(wall - offsetAt(first));
}

/** The column headings of every calendar: weeks run Sunday to Saturday. */
export const CALENDAR_DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/** The Sunday that starts the week of this date. */
export function weekStart(dateKey: string): string {
  // weekdayOf counts from Monday (0) to Sunday (6), as the API does.
  return addDays(dateKey, -((weekdayOf(dateKey) + 1) % 7));
}

/** The six-week grid (Sunday first) that shows the month of this date. */
export function monthGrid(dateKey: string): string[] {
  const first = `${dateKey.slice(0, 7)}-01`;
  const start = weekStart(first);
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

function formatKey(dateKey: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-PH', { ...options, timeZone: 'UTC' }).format(
    new Date(`${dateKey}T00:00:00Z`),
  );
}

/** "December 2026". */
export function formatMonth(dateKey: string): string {
  return formatKey(dateKey, { month: 'long', year: 'numeric' });
}

/** "Wednesday, December 9, 2026". */
export function formatLongDate(dateKey: string): string {
  return formatKey(dateKey, { dateStyle: 'full' });
}

/** A time of day, such as "9:00 AM", in the time zone. */
export function formatTime(iso: string, timeZone: string | undefined): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('en-PH', { timeStyle: 'short', timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-PH', { timeStyle: 'short' }).format(date);
  }
}

/** The viewer's own time zone, as the browser reports it. */
export function viewerTimezone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}
