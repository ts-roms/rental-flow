/**
 * Time and chance for the demo.
 *
 * Every date in the demo is an offset from the moment the seed runs, so the
 * data always looks current. The demo business keeps Philippine time, which is
 * UTC+8 the whole year, so a fixed offset is exact.
 */
export const DEMO_TIMEZONE = 'Asia/Manila';
const OFFSET = '+08:00';
const OFFSET_MS = 8 * 3_600_000;

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

export interface Clock {
  /** The moment the seed started. */
  readonly now: Date;
  /** Today's date in the demo business's timezone, as YYYY-MM-DD. */
  readonly today: string;
  /** The local date `dayOffset` days from today. */
  date(dayOffset: number): string;
  /** The instant of a local time of day, `dayOffset` days from today. */
  at(dayOffset: number, time?: string): Date;
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function createClock(now = new Date()): Clock {
  const today = new Date(now.getTime() + OFFSET_MS).toISOString().slice(0, 10);
  return {
    now,
    today,
    date: (dayOffset) => addDays(today, dayOffset),
    at: (dayOffset, time = '09:00') => new Date(`${addDays(today, dayOffset)}T${time}:00${OFFSET}`),
  };
}

/** The local date of an instant at the demo business. */
export const localDateOf = (instant: Date): string =>
  new Date(instant.getTime() + OFFSET_MS).toISOString().slice(0, 10);

export const plusMinutes = (instant: Date, minutes: number): Date =>
  new Date(instant.getTime() + minutes * MINUTE_MS);

export const plusHours = (instant: Date, hours: number): Date =>
  new Date(instant.getTime() + hours * HOUR_MS);

/**
 * A small seeded generator (mulberry32). The same seed gives the same demo
 * every time; nothing here needs to be unpredictable.
 */
export interface Random {
  /** A number from 0 (included) to 1 (excluded). */
  next(): number;
  /** A whole number from `min` to `max`, both included. */
  int(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
}

export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
  const int = (min: number, max: number): number => min + Math.floor(next() * (max - min + 1));
  return {
    next,
    int,
    pick: <T>(items: readonly T[]): T => {
      const item = items[int(0, items.length - 1)];
      if (item === undefined) throw new Error('Cannot pick from an empty list');
      return item;
    },
  };
}
