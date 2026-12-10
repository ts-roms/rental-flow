/**
 * Dates for the journeys, worked out from today so the suite never goes stale.
 * Tenants registered by the tests keep the default time zone, Asia/Manila
 * (UTC+8, no daylight saving), and the browser is set to the same zone.
 */
const TIMEZONE = 'Asia/Manila';
const DAY_MS = 86_400_000;

export interface DayAhead {
  /** YYYY-MM-DD in Manila. */
  iso: string;
  /** The value for a `datetime-local` field, for example 2026-12-13T09:00. */
  at(time: string): string;
  /** The date as the app shows it, for example "Dec 13, 2026". */
  shown: string;
  /** The label of the day in the public site's calendar, without its state. */
  calendarLabel: string;
}

/** The day `offset` days after today, in Manila. */
export function daysAhead(offset: number): DayAhead {
  const instant = new Date(Date.now() + offset * DAY_MS);
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(instant);
  const noon = new Date(`${iso}T12:00:00+08:00`);
  return {
    iso,
    at: (time) => `${iso}T${time}`,
    shown: new Intl.DateTimeFormat('en-US', { timeZone: TIMEZONE, dateStyle: 'medium' }).format(
      noon,
    ),
    calendarLabel: new Intl.DateTimeFormat('en-US', {
      timeZone: TIMEZONE,
      dateStyle: 'full',
    }).format(noon),
  };
}
