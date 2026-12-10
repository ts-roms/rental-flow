/**
 * An amount as typed, ready to send: trimmed text such as "1500" or "1500.50",
 * or null when nothing was typed. It is never turned into a number; the schema
 * checks its shape.
 */
export function moneyOrNull(text: string): string | null {
  const value = text.trim();
  return value === '' ? null : value;
}

/** True for an amount of zero however it is written: "0", "0.0", "0.00". */
export function isZeroMoney(amount: string): boolean {
  return /^0+(\.0+)?$/.test(amount.trim());
}
