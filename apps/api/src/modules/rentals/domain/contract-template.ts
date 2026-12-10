import { CONTRACT_FIELDS, type ContractFieldKey } from '@rentflow/types';

export type ContractValues = Record<ContractFieldKey, string>;

const KNOWN = new Set<string>(CONTRACT_FIELDS.map((field) => field.key));
const PLACEHOLDER = /\{\{\s*([a-zA-Z.]+)\s*\}\}/g;

/**
 * The wording a business starts with. Lines beginning with "# " are headings.
 * It is deliberately plain: a business should have its own terms reviewed.
 */
export const DEFAULT_CONTRACT_NAME = 'Standard rental agreement';
export const DEFAULT_CONTRACT_BODY = `# Rental agreement {{contract.number}}

Date: {{contract.date}}
Booking: {{booking.reference}}

# Parties

Owner: {{business.name}}, {{business.address}}
Branch: {{branch.name}}
Renter: {{customer.name}} ({{customer.phone}} {{customer.email}})

# What is rented

{{items}}

From: {{rental.start}}
Until: {{rental.end}}

# Charges

Rental charges: {{charges.total}}
Refundable deposit: {{deposit.total}}
Total to pay: {{total}}

# Terms

1. The renter receives the items in the condition recorded at hand-over and returns them in the same condition, fair wear and tear excepted.
2. The items are returned to the branch named above by the end of the rental. {{lateFee}}
3. The renter pays for loss of, or damage to, the items while they are in the renter's care, as assessed at return.
4. The deposit is returned after the items are back and inspected, less any amount owed under this agreement.
5. The renter does not lend, sublet, or sell the items, and uses them lawfully and with reasonable care.
6. Either party may end the rental early by returning or recovering the items. Charges already due remain payable.

# Acknowledgment

By acknowledging this agreement the renter confirms having read and accepted it.`;

/** Placeholders in a template that are not ones the system can fill. */
export function unknownFields(body: string): string[] {
  const unknown = new Set<string>();
  for (const match of body.matchAll(PLACEHOLDER)) {
    const key = match[1];
    if (key && !KNOWN.has(key)) unknown.add(key);
  }
  return [...unknown].sort();
}

/** Fills the placeholders. An unknown one is left as written, so it is noticed. */
export function renderTemplate(body: string, values: ContractValues): string {
  return body.replace(PLACEHOLDER, (whole, key: string) =>
    KNOWN.has(key) ? values[key as ContractFieldKey] : whole,
  );
}

/** "PHP 1,234.50": spelled with the code, which every PDF font can show. */
export function contractMoney(amount: string, currency: string): string {
  const [whole = '0', cents = '00'] = amount.split('.');
  return `${currency} ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${cents.padEnd(2, '0')}`;
}
