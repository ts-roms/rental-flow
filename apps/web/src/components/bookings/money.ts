/**
 * Adds amounts given as decimal strings ("1250.00") in whole centavos, so the
 * sum of what is shown is exact. Returns null when an amount cannot be read.
 */
export function sumMoney(amounts: readonly string[]): string | null {
  let cents = 0;
  for (const amount of amounts) {
    const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
    if (!match) return null;
    const value = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
    cents += match[1] ? -value : value;
  }
  const absolute = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`;
}
