import type { BookingCreateBody } from '@rentflow/validation';
import type { ChosenAddOns } from '@/components/pricing/add-on-choices';
import { wholeNumber } from '@/components/pricing/form-issues';
import { localInputToIso } from '@/lib/format';

/** One product row of the booking form, as typed. */
export interface ItemDraft {
  /** Identifies the row while rows are added and removed. */
  key: number;
  productId: string;
  variantId: string;
  quantity: string;
  /** Whether particular assets or resources are picked, instead of leaving it to the system. */
  chooseUnits: boolean;
  unitIds: readonly string[];
  addOns: ChosenAddOns;
}

export interface BookingDraft {
  branchId: string;
  /** `datetime-local` values, in the viewer's own time. */
  start: string;
  end: string;
  items: readonly ItemDraft[];
  discountCode: string;
  customerNote: string;
  channel: BookingCreateBody['channel'] & string;
  repeatEvery: '' | 'DAY' | 'WEEK';
  repeatCount: string;
  status: 'PENDING' | 'CONFIRMED';
  holdMinutes: string;
  overrideRules: boolean;
}

export function emptyItem(key: number, patch: Partial<ItemDraft> = {}): ItemDraft {
  return {
    key,
    productId: '',
    variantId: '',
    quantity: '1',
    chooseUnits: false,
    unitIds: [],
    addOns: {},
    ...patch,
  };
}

/** The period as ISO instants, or null until both ends are entered and in order. */
export function periodOf(start: string, end: string): { startsAt: string; endsAt: string } | null {
  const from = new Date(start);
  const to = new Date(end);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) return null;
  return { startsAt: localInputToIso(start), endsAt: localInputToIso(end) };
}

/** The quantity typed, when it is a whole number the API accepts. */
export function quantityOf(item: ItemDraft): number | null {
  const quantity = wholeNumber(item.quantity);
  return quantity !== null && quantity >= 1 && quantity <= 10_000 ? quantity : null;
}

/** The add-ons to send. A quantity that cannot be read is sent as NaN, which the schema refuses. */
export function addOnsOf(item: ItemDraft): { addOnId: string; quantity: number }[] {
  return Object.entries(item.addOns).map(([addOnId, quantity]) => ({
    addOnId,
    quantity: wholeNumber(quantity) ?? Number.NaN,
  }));
}
