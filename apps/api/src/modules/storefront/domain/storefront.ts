import type {
  AttributeDefinition,
  AttributeValue,
  StoreAttribute,
  StoreDayAvailability,
} from '@rentflow/types';

/** The start of a description, cut at a word, for a product card. */
export function summarize(description: string, max = 160): string {
  const flat = description.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:!?-]+$/, '')}…`;
}

/** One attribute as a visitor reads it. Null when there is nothing to show. */
export function displayAttribute(
  definition: Pick<AttributeDefinition, 'label' | 'dataType' | 'unit'>,
  value: AttributeValue | undefined,
): StoreAttribute | null {
  if (value === undefined || value === null) return null;
  let text: string;
  if (Array.isArray(value)) text = value.join(', ');
  else if (typeof value === 'boolean') text = value ? 'Yes' : 'No';
  else text = String(value).trim();
  if (text === '') return null;
  const unit = definition.dataType === 'NUMBER' && definition.unit ? ` ${definition.unit}` : '';
  return { label: definition.label, value: `${text}${unit}` };
}

/**
 * How many are free, as much as a visitor needs to know: enough to tell
 * whether the request fits and whether stock is short, never the whole count.
 */
export function capAvailable(available: number, requested: number): number {
  return Math.max(0, Math.min(available, Math.max(requested, 5)));
}

export function dayStatus(day: {
  past: boolean;
  closed: boolean;
  total: number;
  available: number;
}): StoreDayAvailability['status'] {
  if (day.past) return 'PAST';
  if (day.closed) return 'CLOSED';
  if (day.total <= 0 || day.available <= 0) return 'FULL';
  return day.available < day.total ? 'LIMITED' : 'FREE';
}

/** Every local date of a month, "YYYY-MM-DD". */
export function datesOfMonth(month: string): string[] {
  const [year, monthNumber] = month.split('-').map(Number);
  const days = new Date(Date.UTC(year ?? 1970, monthNumber ?? 1, 0)).getUTCDate();
  return Array.from(
    { length: days },
    (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`,
  );
}

export const VERIFY_RECORD_PREFIX = '_rentflow-verify';
export const VERIFY_VALUE_PREFIX = 'rentflow-verify=';

/** The DNS record a business adds to prove it controls a domain. */
export function domainRecord(domain: string, token: string) {
  return {
    type: 'TXT' as const,
    name: `${VERIFY_RECORD_PREFIX}.${domain}`,
    value: `${VERIFY_VALUE_PREFIX}${token}`,
  };
}

/**
 * Whether the TXT records found prove control. A record may be split into
 * chunks by DNS, and resolvers return each record as a list of chunks.
 */
export function provesControl(records: readonly (readonly string[])[], token: string): boolean {
  const wanted = `${VERIFY_VALUE_PREFIX}${token}`;
  return records.some((chunks) => chunks.join('').trim() === wanted);
}

export const imagePath = (slug: string, imageId: string): string =>
  `/api/v1/store/${slug}/images/${imageId}`;

/** The cheapest rate, for "from ₱…". Fixed prices compare by amount like the rest. */
export function lowestPrice<T extends { amount: { toFixed(digits: number): string } }>(
  rates: readonly T[],
): T | null {
  let lowest: T | null = null;
  for (const rate of rates) {
    if (lowest === null || Number(rate.amount.toFixed(2)) < Number(lowest.amount.toFixed(2))) {
      lowest = rate;
    }
  }
  return lowest;
}
