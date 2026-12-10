/**
 * Local-time arithmetic in an IANA timezone without a date library. Local
 * dates are "YYYY-MM-DD" strings and times of day are minutes after midnight.
 */

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timezone: string): Intl.DateTimeFormat {
  let cached = formatters.get(timezone);
  if (!cached) {
    cached = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timezone, cached);
  }
  return cached;
}

function wallClock(ms: number, timezone: string) {
  const read: Record<string, number> = {};
  for (const part of formatter(timezone).formatToParts(new Date(ms))) {
    if (part.type !== 'literal') read[part.type] = Number(part.value);
  }
  return {
    year: read.year ?? 0,
    month: read.month ?? 1,
    day: read.day ?? 1,
    hour: read.hour ?? 0,
    minute: read.minute ?? 0,
    second: read.second ?? 0,
  };
}

/** How far local time is ahead of UTC at an instant, in milliseconds. */
function offsetAt(ms: number, timezone: string): number {
  const whole = Math.floor(ms / 1000) * 1000;
  const w = wallClock(whole, timezone);
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - whole;
}

const pad = (value: number, width = 2) => String(value).padStart(width, '0');

export interface LocalTime {
  /** "YYYY-MM-DD" */
  date: string;
  /** Minutes after local midnight, 0–1439. */
  minutes: number;
}

export function toLocal(instant: Date, timezone: string): LocalTime {
  const w = wallClock(instant.getTime(), timezone);
  return {
    date: `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}`,
    minutes: w.hour * 60 + w.minute,
  };
}

function splitDate(date: string): [number, number, number] {
  const [year, month, day] = date.split('-').map(Number);
  return [year ?? 0, month ?? 1, day ?? 1];
}

/** The instant at which the local clock shows `minutes` after midnight on `date`. */
export function fromLocal(date: string, minutes: number, timezone: string): number {
  const [year, month, day] = splitDate(date);
  const naive = Date.UTC(year, month - 1, day, 0, minutes);
  const first = naive - offsetAt(naive, timezone);
  const second = naive - offsetAt(first, timezone);
  // The two differ only next to a clock change; the second pass is the correct one.
  return second;
}

export function addLocalDays(date: string, days: number): string {
  const [year, month, day] = splitDate(date);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayOf(date: string): number {
  const [year, month, day] = splitDate(date);
  return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
}

/** Every local date a period touches. The end instant itself is excluded. */
export function localDatesIn(start: Date, end: Date, timezone: string): string[] {
  const first = toLocal(start, timezone).date;
  const last = toLocal(new Date(Math.max(start.getTime(), end.getTime() - 1)), timezone).date;
  const dates: string[] = [];
  for (let date = first; date <= last; date = addLocalDays(date, 1)) dates.push(date);
  return dates;
}

/** "HH:MM" to minutes; "24:00" is 1440. */
export function clockMinutes(clock: string): number {
  const [hours, minutes] = clock.split(':').map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
}
