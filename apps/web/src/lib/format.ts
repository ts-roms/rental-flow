function format(
  iso: string,
  timeZone: string | undefined,
  options: Intl.DateTimeFormatOptions,
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('en-PH', { ...options, timeZone }).format(date);
  } catch {
    // An unknown time zone name; show the viewer's local time instead of failing.
    return new Intl.DateTimeFormat('en-PH', options).format(date);
  }
}

export function formatDate(iso: string, timeZone: string | undefined): string {
  return format(iso, timeZone, { dateStyle: 'medium' });
}

export function formatTime(iso: string, timeZone: string | undefined): string {
  return format(iso, timeZone, { timeStyle: 'short' });
}

export function formatDateTime(iso: string, timeZone: string | undefined): string {
  return format(iso, timeZone, { dateStyle: 'medium', timeStyle: 'short' });
}

const BROWSERS: readonly [RegExp, string][] = [
  [/Edg(?:e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

const SYSTEMS: readonly [RegExp, string][] = [
  [/iPhone|iPad|iPod/, 'iOS'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Mac OS X|Macintosh/, 'macOS'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
];

function firstMatch(table: readonly [RegExp, string][], value: string): string | undefined {
  return table.find(([pattern]) => pattern.test(value))?.[1];
}

/** A short "Browser on System" label from a user-agent string. Order matters: Edge and Chrome also say "Safari". */
export function deviceLabel(userAgent: string | null): string {
  if (!userAgent) return 'Unknown device';
  const browser = firstMatch(BROWSERS, userAgent);
  const system = firstMatch(SYSTEMS, userAgent);
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? 'Unknown device';
}

/** A calendar date ("YYYY-MM-DD") that belongs to no time zone, such as a holiday. */
export function formatCalendarDate(date: string): string {
  return format(`${date}T00:00:00Z`, 'UTC', { dateStyle: 'medium' });
}

/**
 * Money for display. Amounts arrive as decimal strings and are never used for
 * arithmetic here; the number conversion only feeds the formatter.
 */
export function formatMoney(amount: string, currency: string): string {
  const value = Number(amount);
  if (Number.isNaN(value)) return `${currency} ${amount}`;
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(value);
  } catch {
    // An unknown currency code; show the code and amount as given.
    return `${currency} ${amount}`;
  }
}

/** A plan price. Null means the price is agreed case by case. */
export function formatPrice(amount: string | null, currency: string): string {
  return amount === null ? 'Custom pricing' : formatMoney(amount, currency);
}

/** A plan limit. Null means there is none. */
export function formatLimit(limit: number | null): string {
  return limit === null ? 'Unlimited' : limit.toLocaleString();
}

/** A percentage string such as "12.00", shown without trailing zeros. */
export function formatPercent(rate: string): string {
  const value = Number(rate);
  return Number.isNaN(value) ? `${rate}%` : `${value}%`;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** The value a `datetime-local` input needs to show this moment in the viewer's own time zone. */
export function toLocalInputValue(date: Date): string {
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Turns a `datetime-local` value into an ISO string. An unreadable value is returned as it is. */
export function localInputToIso(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}

/** Every IANA time zone this browser knows, for time zone pickers. */
export function supportedTimezones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone');
  } catch {
    return [];
  }
}
