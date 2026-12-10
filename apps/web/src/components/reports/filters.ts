import { INVENTORY_MODELS, type InventoryModel } from '@rentflow/types';
import { reportQuerySchema, type ReportQuery } from '@rentflow/validation';
import { addDays } from '@/components/bookings/time';
import { parseDay } from '@/components/payments/filter-date';
import { issueErrors, type FieldErrors } from '@/components/pricing/form-issues';
import { parseChoice, parseId } from '@/lib/url-state';

/** The filters every report takes, as the page keeps them in the query string. */
export interface ReportFilters {
  from: string;
  to: string;
  branch: string | undefined;
  category: string | undefined;
  type: InventoryModel | undefined;
}

export const PRESETS = ['month', 'last-month', '7d', '30d', 'year'] as const;
export type PresetKey = (typeof PRESETS)[number];

export const PRESET_LABELS: Record<PresetKey, string> = {
  month: 'This month',
  'last-month': 'Last month',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  year: 'This year so far',
};

/** The dates a ready-made period covers, counted back from today in the business's calendar. */
export function presetRange(key: PresetKey, today: string): { from: string; to: string } {
  switch (key) {
    case 'month':
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case 'last-month': {
      // The day before the first of this month is the last day of the one before.
      const end = addDays(`${today.slice(0, 7)}-01`, -1);
      return { from: `${end.slice(0, 7)}-01`, to: end };
    }
    case '7d':
      return { from: addDays(today, -6), to: today };
    case '30d':
      return { from: addDays(today, -29), to: today };
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
  }
}

/** The ready-made period these dates are, if any. */
export function presetOf(from: string, to: string, today: string): PresetKey | undefined {
  return PRESETS.find((key) => {
    const range = presetRange(key, today);
    return range.from === from && range.to === to;
  });
}

/** What is wrong with a period, by field. Empty when it can be reported on. */
export function periodErrors(from: string, to: string): FieldErrors {
  const parsed = reportQuerySchema.safeParse({ from, to });
  return parsed.success ? {} : issueErrors(parsed.error.issues);
}

/** Reads the filters from the query string; anything unusable falls back to this month. */
export function filtersFrom(params: URLSearchParams, today: string): ReportFilters {
  const fallback = presetRange('month', today);
  return {
    from: parseDay(params.get('from')) ?? fallback.from,
    to: parseDay(params.get('to')) ?? fallback.to,
    branch: parseId(params.get('branch')),
    category: parseId(params.get('category')),
    type: parseChoice(params.get('type'), INVENTORY_MODELS),
  };
}

/** The filters as the API takes them. */
export function queryOf(filters: ReportFilters): ReportQuery {
  return {
    from: filters.from,
    to: filters.to,
    branchId: filters.branch,
    categoryId: filters.category,
    inventoryModel: filters.type,
  };
}
