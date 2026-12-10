/**
 * Whole centavos of an amount written as "1500" or "1500.50". Sums and
 * comparisons are done on these, never on floating-point numbers. Null when
 * the text is not an amount.
 */
export function toCents(amount: string): number | null {
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

/** Centavos back to the text the API takes: "1500.50". */
export function fromCents(cents: number): string {
  const absolute = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`;
}

/** Centavos of an amount the API sent. Zero when it cannot be read, so nothing is offered for it. */
export function centsOf(amount: string): number {
  return toCents(amount) ?? 0;
}

/** True when the amount is above zero. */
export function isPositive(amount: string): boolean {
  return centsOf(amount) > 0;
}
