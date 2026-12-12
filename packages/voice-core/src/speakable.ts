/**
 * Turns an answer into something a speech voice reads naturally: markdown
 * marks and web addresses are dropped, and "PHP 1,500.00" is said as pesos.
 */
export function toSpeakable(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>]+/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\bPHP\s?([\d,]+(?:\.\d+)?)/g, (_m, amount: string) => {
      const whole = amount.replace(/,/g, '').replace(/\.00$/, '');
      return `${whole} pesos`;
    })
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
