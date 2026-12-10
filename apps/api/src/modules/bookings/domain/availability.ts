import { addLocalDays, fromLocal, toLocal, weekdayOf } from '../../pricing/domain/zoned-time.js';

const MINUTE = 60_000;

export interface Span {
  /** Epoch milliseconds. The end is exclusive. */
  start: number;
  end: number;
}

export interface QuantitySpan extends Span {
  quantity: number;
}

/** Half-open overlap: a span ending at 10:00 does not touch one starting at 10:00. */
export const overlaps = (a: Span, b: Span): boolean => a.start < b.end && b.start < a.end;

/**
 * The most units in use at any one moment inside `window`.
 *
 * Usage only rises where an allocation starts, so it is enough to look at the
 * window's start and at every allocation start inside the window.
 */
export function peakUsage(allocations: readonly QuantitySpan[], window: Span): number {
  const relevant = allocations.filter((allocation) => overlaps(allocation, window));
  const moments = [window.start, ...relevant.map((a) => a.start).filter((s) => s > window.start)];
  let peak = 0;
  for (const moment of moments) {
    let inUse = 0;
    for (const allocation of relevant) {
      if (allocation.start <= moment && moment < allocation.end) inUse += allocation.quantity;
    }
    if (inUse > peak) peak = inUse;
  }
  return peak;
}

export interface ScheduleWindow {
  /** 0 = Monday … 6 = Sunday. */
  dayOfWeek: number;
  /** Minutes after local midnight. */
  opensMinute: number;
  closesMinute: number;
  slotMinutes: number;
}

const clock = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/**
 * Why a period does not fit a resource's opening times. Empty when it fits, or
 * when the resource has no opening times of its own (it then follows the
 * rental rules alone).
 *
 * A period fits when it lies inside one opening window of its local day,
 * starts on a slot boundary of that window, and is a whole number of slots.
 */
export function scheduleIssues(
  schedule: readonly ScheduleWindow[],
  start: Date,
  end: Date,
  timezone: string,
): string[] {
  if (schedule.length === 0) return [];
  const from = toLocal(start, timezone);
  const to = toLocal(end, timezone);
  // An end at local midnight belongs to the day that is ending.
  const endsAtMidnight = to.minutes === 0 && to.date === addLocalDays(from.date, 1);
  if (to.date !== from.date && !endsAtMidnight) {
    return ['This can only be booked within one day at a time.'];
  }
  const endMinutes = endsAtMidnight ? 1440 : to.minutes;
  const windows = schedule.filter((window) => window.dayOfWeek === weekdayOf(from.date));
  if (windows.length === 0) return ['It is not open on this day.'];
  const inside = windows.find(
    (window) => from.minutes >= window.opensMinute && endMinutes <= window.closesMinute,
  );
  if (!inside) {
    const hours = windows
      .map((window) => `${clock(window.opensMinute)} to ${clock(window.closesMinute)}`)
      .join(', ');
    return [`It is open ${hours} on this day.`];
  }
  const issues: string[] = [];
  if ((from.minutes - inside.opensMinute) % inside.slotMinutes !== 0) {
    issues.push(
      `Bookings start every ${inside.slotMinutes} minutes from ${clock(inside.opensMinute)}.`,
    );
  }
  if ((endMinutes - from.minutes) % inside.slotMinutes !== 0) {
    issues.push(`Bookings are made in slots of ${inside.slotMinutes} minutes.`);
  }
  return issues;
}

/** The bookable slots of one local day, in time order. */
export function daySlots(
  windows: readonly Omit<ScheduleWindow, 'dayOfWeek'>[],
  date: string,
  timezone: string,
): Span[] {
  const slots: Span[] = [];
  const ordered = [...windows].sort((a, b) => a.opensMinute - b.opensMinute);
  for (const window of ordered) {
    if (window.slotMinutes <= 0) continue;
    for (
      let minute = window.opensMinute;
      minute + window.slotMinutes <= window.closesMinute;
      minute += window.slotMinutes
    ) {
      const start = fromLocal(date, minute, timezone);
      slots.push({ start, end: start + window.slotMinutes * MINUTE });
    }
  }
  return slots;
}

/**
 * The same wall-clock time `days` local days later. Differs from adding
 * 24-hour days only across a clock change.
 */
export function shiftLocalDays(instant: Date, days: number, timezone: string): Date {
  const local = toLocal(instant, timezone);
  const seconds = instant.getTime() % MINUTE;
  return new Date(fromLocal(addLocalDays(local.date, days), local.minutes, timezone) + seconds);
}

/** A reference such as BK-7F3K9Q: no look-alike characters, easy to read out. */
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export function bookingReference(randomBytes: Uint8Array): string {
  let code = '';
  for (const byte of randomBytes.subarray(0, 6)) code += ALPHABET[byte % ALPHABET.length];
  return `BK-${code}`;
}
