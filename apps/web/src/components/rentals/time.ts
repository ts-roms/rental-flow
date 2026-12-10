import { dateKeyOf, isDateKey, minutesOfDay, zonedInstant } from '@/components/bookings/time';

const pad = (value: number) => String(value).padStart(2, '0');

/** The value a `datetime-local` input needs to show this moment as a clock at the branch shows it. */
export function toZonedInputValue(iso: string, timeZone: string | undefined): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const minutes = minutesOfDay(date, timeZone);
  return `${dateKeyOf(date, timeZone)}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** The moment a `datetime-local` value names at the branch, as an ISO string. Null when unreadable. */
export function zonedInputToIso(value: string, timeZone: string | undefined): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!match) return null;
  const [, dateKey = '', hours, minutes] = match;
  if (!isDateKey(dateKey)) return null;
  const instant = zonedInstant(dateKey, Number(hours) * 60 + Number(minutes), timeZone);
  return Number.isNaN(instant.getTime()) ? null : instant.toISOString();
}

/** How late, in words: "45 minutes", "3 hours 10 minutes", "2 days 4 hours". */
export function formatLateness(totalMinutes: number): string {
  const plural = (count: number, unit: string) => `${count} ${unit}${count === 1 ? '' : 's'}`;
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0)
    return hours > 0 ? `${plural(days, 'day')} ${plural(hours, 'hour')}` : plural(days, 'day');
  if (hours > 0) {
    return minutes > 0
      ? `${plural(hours, 'hour')} ${plural(minutes, 'minute')}`
      : plural(hours, 'hour');
  }
  return plural(minutes, 'minute');
}
