/**
 * `setValueAs` converters for React Hook Form, turning what an input holds
 * (always text) into what the schema expects.
 */

/** A required number. Empty stays undefined so the schema reports it as missing. */
export function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  return Number(value);
}

/** An optional number where empty means "none", for example an unlimited plan limit. */
export function asNumberOrNull(value: unknown): number | null {
  return asNumber(value) ?? null;
}

/** Optional text where empty means "none", for example a price agreed case by case. */
export function asTextOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text === '' ? null : text;
}
