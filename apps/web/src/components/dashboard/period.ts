import { addDays, zonedInstant } from '@/components/bookings/time';

/** The periods the dashboard reports on. */
export const PERIODS = ['7d', '30d', 'month', '90d', '12m'] as const;
export type PeriodKey = (typeof PERIODS)[number];

export const PERIOD_LABELS: Record<PeriodKey, string> = {
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  month: 'This month',
  '90d': 'Last 90 days',
  '12m': 'Last 12 months',
};

/** The rolling periods offered as quick range buttons, shortest first. */
export const RANGES = ['7d', '30d', '90d', '12m'] as const satisfies readonly PeriodKey[];
export type RangeKey = (typeof RANGES)[number];

export const RANGE_SHORT_LABELS: Record<RangeKey, string> = {
  '7d': '7D',
  '30d': '30D',
  '90d': '90D',
  '12m': '1Y',
};

/** Calendar dates, both ends included, written "YYYY-MM-DD". */
export interface DateRange {
  from: string;
  to: string;
}

export interface Period extends DateRange {
  key: PeriodKey;
  label: string;
  /** The stretch figures are compared with. */
  previous: DateRange;
  /** Completes "vs …": "the previous 7 days". */
  previousLabel: string;
}

const ROLLING: Record<Exclude<PeriodKey, 'month'>, { days: number; previousLabel: string }> = {
  '7d': { days: 7, previousLabel: 'the previous 7 days' },
  '30d': { days: 30, previousLabel: 'the previous 30 days' },
  '90d': { days: 90, previousLabel: 'the previous 90 days' },
  '12m': { days: 365, previousLabel: 'the previous 12 months' },
};

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The dates a period covers, ending today in the business's calendar. */
export function periodOf(key: PeriodKey, today: string): Period {
  if (key === 'month') {
    const [year = 1970, month = 1, day = 1] = today.split('-').map(Number);
    const lastYear = month === 1 ? year - 1 : year;
    const lastMonth = month === 1 ? 12 : month - 1;
    const lastMonthKey = `${lastYear}-${String(lastMonth).padStart(2, '0')}`;
    // The same days of last month, so a partial month is compared with a partial month.
    const lastDay = Math.min(day, daysInMonth(lastYear, lastMonth));
    return {
      key,
      label: PERIOD_LABELS[key],
      from: `${today.slice(0, 7)}-01`,
      to: today,
      previous: {
        from: `${lastMonthKey}-01`,
        to: `${lastMonthKey}-${String(lastDay).padStart(2, '0')}`,
      },
      previousLabel: 'the same days last month',
    };
  }
  const { days, previousLabel } = ROLLING[key];
  const from = addDays(today, -(days - 1));
  return {
    key,
    label: PERIOD_LABELS[key],
    from,
    to: today,
    previous: { from: addDays(from, -days), to: addDays(from, -1) },
    previousLabel,
  };
}

function formatKey(dateKey: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-PH', { ...options, timeZone: 'UTC' }).format(
    new Date(`${dateKey}T00:00:00Z`),
  );
}

/** "Dec 4". */
export const formatDay = (dateKey: string) =>
  formatKey(dateKey, { month: 'short', day: 'numeric' });
/** "Dec 4, 2026". */
export const formatFullDay = (dateKey: string) => formatKey(dateKey, { dateStyle: 'medium' });
/** "Dec" or "December 2026". */
export const formatMonthOf = (dateKey: string, length: 'short' | 'long') =>
  formatKey(
    `${dateKey.slice(0, 7)}-01`,
    length === 'short' ? { month: 'short' } : { month: 'long', year: 'numeric' },
  );

/** "Dec 1 – Dec 10, 2026", saying the year of the first date only when it differs. */
export function formatRange(range: DateRange): string {
  if (range.from === range.to) return formatFullDay(range.from);
  const first =
    range.from.slice(0, 4) === range.to.slice(0, 4)
      ? formatDay(range.from)
      : formatFullDay(range.from);
  return `${first} – ${formatFullDay(range.to)}`;
}

/** The period inside a sentence: "this month", "in the last 7 days". */
export function periodPhrase(period: Period): string {
  return period.key === 'month' ? 'this month' : `in the ${period.label.toLowerCase()}`;
}

/** The moments a range of dates spans in the time zone: from its first midnight to the one after it. */
export function instantsOf(range: DateRange, timeZone: string | undefined) {
  return {
    from: zonedInstant(range.from, 0, timeZone).toISOString(),
    to: zonedInstant(addDays(range.to, 1), 0, timeZone).toISOString(),
  };
}

/** Every date in a range, in order. */
export function datesOf(range: DateRange): string[] {
  const dates: string[] = [];
  for (let date = range.from; date <= range.to; date = addDays(date, 1)) dates.push(date);
  return dates;
}

export interface Change {
  /** Whole percent, signed. Null when there was nothing to compare with. */
  percent: number | null;
  direction: 'up' | 'down' | 'flat';
}

/** How a figure moved from the earlier period to this one. */
export function changeOf(current: number, previous: number): Change {
  if (current === previous) return { percent: 0, direction: 'flat' };
  const direction = current > previous ? 'up' : 'down';
  if (previous === 0) return { percent: null, direction };
  return { percent: Math.round(((current - previous) / previous) * 100), direction };
}
