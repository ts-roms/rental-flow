/**
 * What happens at the demo business: every booking of the last three months
 * and the next one, decided before anything is sent to the API.
 *
 * The plan is pure. Given the same clock it is the same list every time: a
 * seeded generator stands in for chance, and every date is an offset from the
 * moment the seed runs. It also keeps its own diary of each car, gown and
 * court, so that no unit is ever in two places, in the past as much as in the
 * future. (The API guards the future itself; it has no reason to guard a
 * period that is already over.)
 */
import type { AddOnKey } from './catalogue.js';
import { DAY_MS, HOUR_MS, MINUTE_MS, createRandom, type Clock, type Random } from './clock.js';
import {
  CUSTOMERS,
  PRODUCTS,
  type BranchKey,
  type ProductKey,
  type ProductSpec,
} from './content.js';

export type PayMode =
  | 'none'
  /** Everything in cash at the counter when the rental starts. */
  | 'full-cash'
  /** The deposit (or half) by e-wallet when booking, the rest in cash at the counter. */
  | 'deposit-then-cash'
  /** Everything by e-wallet when booking. */
  | 'full-ewallet'
  /** Everything by bank transfer when booking. */
  | 'full-transfer'
  /** Only the deposit (or a third), by e-wallet. The rest is still owed. */
  | 'deposit-only'
  /** A bank transfer the customer says they made, not yet checked against the statement. */
  | 'transfer-unverified';

export interface PlanItem {
  product: ProductKey;
  quantity: number;
  /** Which assets or resources, by their position in the product's list. Empty for stock. */
  units: number[];
  addOns: AddOnKey[];
}

export interface ReturnPlan {
  /** Minutes after the due time. Negative: early. */
  lateMinutes: number;
  /** Charge no late fee, for this reason. */
  waiveLateFee?: string;
  damage?: {
    severity: 'MINOR' | 'MODERATE' | 'MAJOR';
    description: string;
    estimatedCost: string;
    charge: string;
    /** What the unit is marked as afterwards. */
    assetStatus: 'DAMAGED' | 'MAINTENANCE';
  };
  /** Counted stock that came back broken or not at all. */
  shortfall?: { product: ProductKey; damaged: number; missing: number; charge: string };
  /** How charges added at the return are settled. */
  extras: 'cash' | 'deposit-then-cash' | 'unpaid';
  /** What happens to the deposit that is left. */
  deposit: 'refund-cash' | 'refund-transfer' | 'keep-held';
  notes?: string;
}

export type Outcome =
  'completed' | 'out' | 'cancelled' | 'rejected' | 'no-show' | 'expired' | 'upcoming' | 'pending';

export interface BookingPlan {
  key: string;
  outcome: Outcome;
  branch: BranchKey;
  /** Position in `CUSTOMERS`, or 'portal' for the customer who signed up online. */
  customer: number | 'portal';
  channel: 'STAFF' | 'WALK_IN';
  start: Date;
  end: Date;
  /** When the booking was made. */
  createdAt: Date;
  items: PlanItem[];
  discountCode?: string;
  note?: string;
  pay: PayMode;
  /** For a completed rental. */
  return?: ReturnPlan;
  /** For a rental that is out: move its return time this many days later. */
  extendDays?: number;
  /** For cancelled, rejected and no-show: when and why. */
  closedAt?: Date;
  reason?: string;
  /** Pay everything back after cancelling. */
  refund?: boolean;
  /** Repeat weekly this many times in all. */
  repeatWeekly?: number;
  /** Issue the agreement but leave it unacknowledged. */
  agreementPending?: boolean;
}

/** A request the online customer makes from the public site. Units are chosen by the API. */
export interface OnlinePlan {
  key: string;
  product: ProductKey;
  quantity: number;
  start: Date;
  end: Date;
  createdAt: Date;
  note: string;
  then: 'leave-pending' | 'confirm' | 'customer-cancels';
}

export interface Plan {
  bookings: BookingPlan[];
  online: OnlinePlan[];
  /** Units the story sets aside. */
  special: {
    /** The car that comes back damaged. */
    damagedCar: { product: ProductKey; unit: number };
    /** The lens that is in the workshop now. */
    lensInWorkshop: { product: ProductKey; unit: number };
    /** Time kept free on the basketball court for a tournament. */
    courtBlock: { product: ProductKey; unit: number; start: Date; end: Date };
  };
}

// --- The diary -----------------------------------------------------------------------------

const FOREVER = Number.MAX_SAFE_INTEGER;
const SPEC = Object.fromEntries(PRODUCTS.map((spec) => [spec.key, spec])) as Record<
  ProductKey,
  ProductSpec
>;

interface Span {
  from: number;
  until: number;
}

class Diary {
  private readonly units = new Map<string, Span[]>();
  private readonly stock = new Map<ProductKey, (Span & { quantity: number })[]>();

  private spans(product: ProductKey, unit: number): Span[] {
    const key = `${product}:${unit}`;
    let list = this.units.get(key);
    if (!list) this.units.set(key, (list = []));
    return list;
  }

  /** Keeps a unit out of every booking for a period. */
  block(product: ProductKey, unit: number, from: number, until: number): void {
    this.spans(product, unit).push({ from, until });
  }

  private unitFree(product: ProductKey, unit: number, span: Span): boolean {
    const gap = SPEC[product].gapHours * HOUR_MS;
    return this.spans(product, unit).every(
      (taken) => span.until + gap <= taken.from || taken.until + gap <= span.from,
    );
  }

  private stockFree(product: ProductKey, quantity: number, span: Span): boolean {
    const total = SPEC[product].stock ?? 0;
    const taken = (this.stock.get(product) ?? [])
      .filter((each) => each.from < span.until && span.from < each.until)
      .reduce((sum, each) => sum + each.quantity, 0);
    // A tenth is kept back: some stock is always away being cleaned or mended.
    return taken + quantity <= Math.floor(total * 0.9);
  }

  /**
   * Finds room for every item in the period, or returns null. `wanted` names
   * particular units for the items that need them.
   */
  find(
    items: readonly { product: ProductKey; quantity: number; units?: number[] }[],
    span: Span,
  ): number[][] | null {
    const chosen: number[][] = [];
    for (const item of items) {
      const spec = SPEC[item.product];
      if (!spec.units) {
        if (!this.stockFree(item.product, item.quantity, span)) return null;
        chosen.push([]);
        continue;
      }
      const candidates = item.units ?? spec.units.map((_, index) => index);
      const free = candidates
        .filter((unit) => this.unitFree(item.product, unit, span))
        // The least used first, so the work is spread over the fleet.
        .sort(
          (one, other) =>
            this.spans(item.product, one).length - this.spans(item.product, other).length,
        );
      if (free.length < item.quantity) return null;
      chosen.push(free.slice(0, item.quantity));
    }
    return chosen;
  }

  take(
    items: readonly { product: ProductKey; quantity: number }[],
    units: readonly number[][],
    span: Span,
  ): void {
    items.forEach((item, index) => {
      if (SPEC[item.product].units) {
        for (const unit of units[index] ?? [])
          this.block(item.product, unit, span.from, span.until);
      } else {
        const list = this.stock.get(item.product) ?? [];
        list.push({ ...span, quantity: item.quantity });
        this.stock.set(item.product, list);
      }
    });
  }
}

// --- Building the plan -------------------------------------------------------------------------

type Want = { product: ProductKey; quantity?: number; units?: number[]; addOns?: AddOnKey[] };

interface Draft extends Omit<BookingPlan, 'items' | 'start' | 'end' | 'createdAt' | 'branch'> {
  day: number;
  time: string;
  /** How long, in hours. */
  hours: number;
  wants: Want[];
  /** Days between booking and start. Left out: chosen by the kind of booking. */
  leadDays?: number;
  /** Do not move the booking to find room; fail instead. */
  fixed?: boolean;
}

const branchOf = (wants: readonly Want[]): BranchKey => {
  const first = wants[0];
  if (!first) throw new Error('A booking needs at least one item');
  return SPEC[first.product].branch;
};

export function buildPlan(clock: Clock): Plan {
  const random = createRandom(20_260_101);
  const diary = new Diary();
  const now = clock.now.getTime();
  const bookings: BookingPlan[] = [];

  const special: Plan['special'] = {
    damagedCar: { product: 'vios', unit: 2 },
    lensInWorkshop: { product: 'lens', unit: 1 },
    courtBlock: {
      product: 'basketball',
      unit: 0,
      start: clock.at(9, '08:00'),
      end: clock.at(9, '12:00'),
    },
  };
  // The lens goes to the workshop today and stays there.
  diary.block('lens', special.lensInWorkshop.unit, now - 18 * HOUR_MS, FOREVER);
  diary.block(
    'basketball',
    special.courtBlock.unit,
    special.courtBlock.start.getTime(),
    special.courtBlock.end.getTime(),
  );

  /** When a booking of this kind is usually made: some time in a working day before it starts. */
  const madeAt = (draft: Draft, start: Date, r: Random): Date => {
    if (draft.channel === 'WALK_IN') return new Date(start.getTime() - r.int(15, 75) * MINUTE_MS);
    const lead = draft.leadDays ?? r.int(1, 9);
    // For a booking still ahead, the lead says how many days ago it was made.
    const around = (start.getTime() > now ? now : start.getTime()) - lead * DAY_MS;
    const localMidnight = Math.floor((around + 8 * HOUR_MS) / DAY_MS) * DAY_MS - 8 * HOUR_MS;
    const made = localMidnight + 9 * HOUR_MS + r.int(0, 9 * 60) * MINUTE_MS;
    return new Date(Math.min(made, start.getTime() - 2 * HOUR_MS, now - HOUR_MS));
  };

  const place = (draft: Draft): BookingPlan => {
    const past = draft.day < 0 && draft.outcome !== 'out';
    for (let attempt = 0; attempt < 21; attempt += 1) {
      // Look for room a day earlier each time for the past, later for the future.
      const day = draft.day + (past ? -attempt : attempt);
      const start = clock.at(day, draft.time);
      const end = new Date(start.getTime() + draft.hours * HOUR_MS);
      const occurrences = draft.repeatWeekly ?? 1;
      const items = draft.wants.map((want) => ({
        product: want.product,
        quantity: want.quantity ?? 1,
        ...(want.units ? { units: want.units } : {}),
      }));
      const spans = Array.from({ length: occurrences }, (_, index) => ({
        from: start.getTime() + index * 7 * DAY_MS,
        until: end.getTime() + index * 7 * DAY_MS,
      }));
      // A series keeps the same court every week, so room is needed on one unit for all of them.
      let units = diary.find(items, spans[0]!);
      if (units && occurrences > 1) {
        const pinned = items.map((item, index) => ({ ...item, units: units![index] ?? [] }));
        if (!spans.every((span) => diary.find(pinned, span))) units = null;
      }
      const finished = draft.outcome === 'completed' && end.getTime() > now - 3 * HOUR_MS;
      if (!units || finished) {
        if (draft.fixed) throw new Error(`The demo plan has no room for "${draft.key}"`);
        continue;
      }
      for (const span of spans) diary.take(items, units, span);
      const {
        day: _day,
        time: _time,
        hours: _hours,
        wants,
        leadDays: _lead,
        fixed: _fixed,
        ...rest
      } = draft;
      const createdAt = madeAt(draft, start, random);
      return {
        ...rest,
        branch: branchOf(wants),
        start,
        end,
        createdAt,
        items: items.map((item, index) => ({
          product: item.product,
          quantity: item.quantity,
          units: units[index] ?? [],
          addOns: wants[index]?.addOns ?? [],
        })),
      };
    }
    throw new Error(`The demo plan has no room for "${draft.key}"`);
  };
  const add = (draft: Draft): BookingPlan => {
    const plan = place(draft);
    bookings.push(plan);
    return plan;
  };

  // --- Stories: the bookings every screen needs an example of --------------------------------

  // A car comes back five hours late with a dented bumper. The deposit goes
  // towards the repair and the car stays off the road.
  const damaged = add({
    key: 'story-damaged-car',
    outcome: 'completed',
    customer: 5,
    channel: 'STAFF',
    day: -9,
    time: '09:00',
    hours: 72,
    leadDays: 3,
    fixed: true,
    wants: [{ product: 'vios', units: [special.damagedCar.unit], addOns: ['childSeat'] }],
    pay: 'deposit-then-cash',
    note: 'Family trip to Tagaytay. Needs a child seat.',
    return: {
      lateMinutes: 5 * 60,
      damage: {
        severity: 'MODERATE',
        description: 'Dent and deep scratches on the rear bumper, left side',
        estimatedCost: '6500',
        charge: '4500',
        assetStatus: 'DAMAGED',
      },
      extras: 'deposit-then-cash',
      deposit: 'refund-cash',
      notes: 'Customer says the car was hit while parked. Photos taken at the counter.',
    },
  });
  // From the day that trip was booked the car is spoken for, and after it, off the road.
  diary.block('vios', special.damagedCar.unit, damaged.createdAt.getTime() - 6 * HOUR_MS, FOREVER);

  add({
    key: 'story-late-fee-waived',
    outcome: 'completed',
    customer: 12,
    channel: 'STAFF',
    day: -21,
    time: '10:00',
    hours: 48,
    wants: [{ product: 'a7', addOns: ['battery'] }, { product: 'lens' }],
    pay: 'full-ewallet',
    note: 'Wedding shoot in Antipolo.',
    return: {
      lateMinutes: 3 * 60,
      waiveLateFee: 'Stuck in traffic on EDSA after the shoot; called ahead. First late return.',
      extras: 'cash',
      deposit: 'refund-transfer',
    },
  });

  add({
    key: 'story-missing-chairs',
    outcome: 'completed',
    customer: 8,
    channel: 'STAFF',
    day: -31,
    time: '08:00',
    hours: 34,
    leadDays: 12,
    wants: [
      { product: 'chairs', quantity: 150, addOns: ['delivery', 'setupCrew'] },
      { product: 'tables', quantity: 15 },
      { product: 'tent', quantity: 2 },
    ],
    discountCode: 'FIESTA500',
    pay: 'full-transfer',
    note: 'Company anniversary at the barangay covered court.',
    return: {
      lateMinutes: -45,
      shortfall: { product: 'chairs', damaged: 4, missing: 2, charge: '700' },
      extras: 'deposit-then-cash',
      deposit: 'refund-transfer',
      notes: 'Four chairs cracked, two not returned. Client agreed to the charge.',
    },
  });

  add({
    key: 'story-late-gown',
    outcome: 'completed',
    customer: 4,
    channel: 'STAFF',
    day: -15,
    time: '10:00',
    hours: 48,
    leadDays: 8,
    wants: [{ product: 'terno' }],
    pay: 'deposit-then-cash',
    note: 'For a debut. Fitting done on booking.',
    return: { lateMinutes: 26 * 60, extras: 'cash', deposit: 'refund-cash' },
  });

  // Returned two days late, late fee never paid: the customer is blocked afterwards.
  add({
    key: 'story-unpaid-late-fee',
    outcome: 'completed',
    customer: 18,
    channel: 'WALK_IN',
    day: -40,
    time: '08:00',
    hours: 48,
    wants: [{ product: 'hiace' }],
    pay: 'full-cash',
    return: {
      lateMinutes: 2 * 24 * 60,
      extras: 'unpaid',
      deposit: 'keep-held',
      notes: 'Returned two days late without notice. Late fee disputed and not paid.',
    },
  });

  add({
    key: 'story-cancelled-refunded',
    outcome: 'cancelled',
    customer: 6,
    channel: 'STAFF',
    day: -17,
    time: '09:00',
    hours: 72,
    leadDays: 9,
    wants: [{ product: 'innova' }],
    pay: 'full-transfer',
    reason: 'Trip postponed because of a typhoon warning',
    refund: true,
    note: 'Baguio trip with the family.',
  }).closedAt = clock.at(-21, '14:20');

  // --- Out right now ----------------------------------------------------------------------------

  add({
    key: 'out-online-customer-car',
    outcome: 'out',
    customer: 'portal',
    channel: 'STAFF',
    day: -2,
    time: '09:00',
    hours: 96,
    leadDays: 5,
    fixed: true,
    wants: [{ product: 'vios', units: [0] }],
    pay: 'deposit-then-cash',
    note: 'Out-of-town trip to La Union.',
  });
  add({
    key: 'out-van-extended',
    outcome: 'out',
    customer: 11,
    channel: 'STAFF',
    day: -1,
    time: '08:00',
    // Booked for three days; a fourth is added while it is out.
    hours: 72 + 24,
    leadDays: 6,
    fixed: true,
    wants: [{ product: 'hiace', units: [0] }],
    pay: 'full-transfer',
    extendDays: 1,
    note: 'Tour group, Manila to Bicol and back.',
  });
  add({
    key: 'out-party-equipment',
    outcome: 'out',
    customer: 14,
    channel: 'STAFF',
    day: -1,
    time: '08:00',
    hours: 58,
    leadDays: 7,
    fixed: true,
    wants: [
      { product: 'chairs', quantity: 120, addOns: ['delivery'] },
      { product: 'tables', quantity: 12 },
      { product: 'tent', quantity: 3 },
    ],
    pay: 'deposit-only',
    note: 'Catering for a baptism reception, two days.',
  });
  // Due back yesterday evening and still out.
  add({
    key: 'out-overdue-camera',
    outcome: 'out',
    customer: 13,
    channel: 'WALK_IN',
    day: -3,
    time: '10:00',
    hours: 56,
    fixed: true,
    wants: [{ product: 'a7', units: [1] }],
    pay: 'full-cash',
  });

  // --- The last three months: rentals that went as planned --------------------------------------

  const kits: readonly {
    wants: Want[];
    time: string;
    hours: number[];
    walkIn?: boolean;
    note?: string;
  }[] = [
    { wants: [{ product: 'vios' }], time: '09:00', hours: [24, 48, 72] },
    {
      wants: [{ product: 'badminton', addOns: ['rackets'] }],
      time: '18:00',
      hours: [1, 2, 2],
      walkIn: true,
    },
    {
      wants: [
        { product: 'chairs', quantity: 80, addOns: ['delivery'] },
        { product: 'tables', quantity: 10 },
      ],
      time: '08:00',
      hours: [34],
      note: 'Birthday party at home.',
    },
    { wants: [{ product: 'a7' }], time: '09:00', hours: [24, 48] },
    { wants: [{ product: 'innova' }], time: '09:00', hours: [48, 72, 96] },
    { wants: [{ product: 'badminton' }], time: '07:00', hours: [1, 2], walkIn: true },
    { wants: [{ product: 'barong' }], time: '10:00', hours: [48] },
    { wants: [{ product: 'basketball' }], time: '19:00', hours: [2, 3], note: 'League practice.' },
    { wants: [{ product: 'hiace' }], time: '08:00', hours: [24, 48], note: 'Company outing.' },
    { wants: [{ product: 'terno' }], time: '10:00', hours: [48, 72] },
    {
      wants: [
        { product: 'chairs', quantity: 160, addOns: ['delivery', 'setupCrew'] },
        { product: 'tables', quantity: 20 },
        { product: 'tent', quantity: 3 },
      ],
      time: '08:00',
      hours: [34, 58],
      note: 'Wedding reception.',
    },
    { wants: [{ product: 'a7' }, { product: 'lens' }], time: '09:00', hours: [24] },
    { wants: [{ product: 'vios', addOns: ['childSeat'] }], time: '09:00', hours: [120, 168] },
  ];
  const payModes: readonly PayMode[] = [
    'full-cash',
    'deposit-then-cash',
    'full-ewallet',
    'full-cash',
    'full-transfer',
  ];
  const ROUTINE = 32;
  /** Customers the business already knew `daysAgo` days ago, the blocked one left out. */
  const known = (daysAgo: number): number[] =>
    CUSTOMERS.map((customer, index) => ({ customer, index }))
      .filter(({ customer }) => !customer.blocked && customer.sinceDays > daysAgo + 1)
      .map(({ index }) => index);

  for (let index = 0; index < ROUTINE; index += 1) {
    const kit = kits[index % kits.length]!;
    const day = -87 + Math.round((index * 82) / (ROUTINE - 1));
    const walkIn = kit.walkIn === true && random.next() < 0.7;
    const candidates = known(-day + 10);
    // The online customer has rented in person before: twice in the last month.
    const customer =
      index === ROUTINE - 9 || index === ROUTINE - 3 ? 'portal' : random.pick(candidates);
    const recent = index >= ROUTINE - 3;
    const hours = random.pick(kit.hours);
    add({
      key: `routine-${String(index + 1).padStart(2, '0')}`,
      outcome: 'completed',
      customer,
      channel: walkIn ? 'WALK_IN' : 'STAFF',
      day,
      time: kit.time,
      hours,
      wants: kit.wants,
      pay: payModes[index % payModes.length]!,
      ...(kit.note ? { note: kit.note } : {}),
      ...(index % 9 === 4 ? { discountCode: 'WELCOME10' } : {}),
      return: {
        // A little early, never by more than a sixth of the rental.
        lateMinutes: -Math.min(random.int(5, 80), Math.floor(hours * 10)),
        extras: 'cash',
        // The newest returns still have their deposit waiting to be paid back.
        deposit: recent ? 'keep-held' : index % 2 === 0 ? 'refund-cash' : 'refund-transfer',
      },
    });
  }

  // --- Bookings that did not happen ---------------------------------------------------------------

  const closed = (
    key: string,
    outcome: Outcome,
    draft: Omit<Draft, 'key' | 'outcome' | 'pay' | 'channel'> & {
      closedDay: number;
      closedTime: string;
    },
  ): void => {
    const { closedDay, closedTime, ...rest } = draft;
    const plan = add({ key, outcome, pay: 'none', channel: 'STAFF', ...rest });
    plan.closedAt = clock.at(closedDay, closedTime);
  };
  closed('cancelled-gown', 'cancelled', {
    customer: 7,
    day: -36,
    time: '10:00',
    hours: 48,
    leadDays: 10,
    wants: [{ product: 'terno' }],
    reason: 'The wedding was moved to next year',
    closedDay: -40,
    closedTime: '11:05',
  });
  closed('cancelled-court', 'cancelled', {
    customer: 9,
    day: -8,
    time: '19:00',
    hours: 2,
    leadDays: 4,
    wants: [{ product: 'basketball' }],
    reason: 'Not enough players this week',
    closedDay: -9,
    closedTime: '16:40',
  });
  closed('cancelled-chairs', 'cancelled', {
    customer: 2,
    day: -52,
    time: '08:00',
    hours: 34,
    leadDays: 6,
    wants: [{ product: 'chairs', quantity: 60 }],
    reason: 'Customer found a venue that provides chairs',
    closedDay: -55,
    closedTime: '09:30',
  });
  // Asked for by front-desk staff for next week and turned down by the manager.
  closed('rejected-van', 'rejected', {
    customer: 1,
    day: 6,
    time: '08:00',
    hours: 48,
    leadDays: 4,
    wants: [{ product: 'hiace' }],
    reason: 'The driver named has no licence for a fifteen-seater van',
    note: 'Requested with own driver.',
    closedDay: -3,
    closedTime: '15:10',
  });
  closed('rejected-camera', 'rejected', {
    customer: 15,
    day: 11,
    time: '09:00',
    hours: 24,
    leadDays: 3,
    wants: [{ product: 'a7' }],
    reason: 'No valid ID could be presented for the deposit',
    closedDay: -2,
    closedTime: '13:45',
  });
  closed('no-show-court', 'no-show', {
    customer: 10,
    day: -19,
    time: '18:00',
    hours: 2,
    leadDays: 2,
    wants: [{ product: 'badminton' }],
    reason: 'Did not arrive and could not be reached by phone',
    closedDay: -19,
    closedTime: '18:45',
  });
  closed('no-show-car', 'no-show', {
    customer: 2,
    day: -44,
    time: '09:00',
    hours: 24,
    leadDays: 5,
    wants: [{ product: 'vios' }],
    reason: 'Did not arrive for pick-up; no answer to calls or text',
    closedDay: -44,
    closedTime: '12:00',
  });
  closed('expired-hold', 'expired', {
    customer: 3,
    day: -33,
    time: '09:00',
    hours: 48,
    leadDays: 4,
    wants: [{ product: 'innova' }],
    note: 'Will confirm after checking with the family.',
    closedDay: -36,
    closedTime: '09:00',
  });

  // --- The month ahead ------------------------------------------------------------------------------

  const ahead = (
    key: string,
    draft: Omit<Draft, 'key' | 'outcome' | 'channel'> & { outcome?: Outcome },
  ): BookingPlan => add({ key, outcome: 'upcoming', channel: 'STAFF', ...draft });

  ahead('upcoming-car-suki', {
    customer: 0,
    day: 1,
    time: '09:00',
    hours: 48,
    leadDays: 4,
    wants: [{ product: 'vios' }],
    pay: 'deposit-only',
    agreementPending: true,
    note: 'Regular customer. Usual pick-up at the main branch.',
  });
  ahead('upcoming-court-evening', {
    customer: 6,
    day: 1,
    time: '18:00',
    hours: 2,
    leadDays: 2,
    wants: [{ product: 'badminton', addOns: ['rackets'] }],
    pay: 'none',
  });
  ahead('upcoming-basketball', {
    customer: 9,
    day: 2,
    time: '19:00',
    hours: 2,
    leadDays: 3,
    wants: [{ product: 'basketball' }],
    pay: 'full-ewallet',
    note: 'Office league game.',
  });
  ahead('upcoming-court-morning', {
    customer: 3,
    day: 3,
    time: '07:00',
    hours: 2,
    leadDays: 1,
    wants: [{ product: 'badminton' }],
    pay: 'full-ewallet',
  });
  ahead('upcoming-weekly-court', {
    customer: 16,
    day: 4,
    time: '20:00',
    hours: 1,
    leadDays: 2,
    wants: [{ product: 'badminton' }],
    pay: 'none',
    repeatWeekly: 4,
    note: 'Weekly doubles night.',
  });
  ahead('upcoming-fiesta', {
    customer: 8,
    day: 5,
    time: '08:00',
    hours: 34,
    leadDays: 9,
    wants: [
      { product: 'chairs', quantity: 200, addOns: ['delivery', 'setupCrew'] },
      { product: 'tables', quantity: 25 },
      { product: 'tent', quantity: 4 },
    ],
    discountCode: 'FIESTA500',
    pay: 'deposit-only',
    agreementPending: true,
    note: 'Year-end party for 200 guests.',
  });
  ahead('upcoming-gown', {
    customer: 15,
    day: 8,
    time: '10:00',
    hours: 72,
    leadDays: 6,
    wants: [{ product: 'terno' }],
    pay: 'transfer-unverified',
    note: 'Fitting scheduled two days before pick-up.',
  });
  ahead('upcoming-week-long-mpv', {
    customer: 11,
    day: 10,
    time: '09:00',
    hours: 168,
    leadDays: 8,
    wants: [{ product: 'innova' }],
    pay: 'deposit-only',
    note: 'One-week tour charter.',
  });
  ahead('upcoming-camera-kit', {
    customer: 12,
    day: 12,
    time: '09:00',
    hours: 48,
    leadDays: 3,
    wants: [{ product: 'a7', addOns: ['battery'] }, { product: 'lens' }],
    pay: 'none',
    discountCode: 'WELCOME10',
  });
  ahead('upcoming-van', {
    customer: 1,
    day: 15,
    time: '08:00',
    hours: 48,
    leadDays: 5,
    wants: [{ product: 'hiace' }],
    pay: 'none',
    agreementPending: true,
  });
  ahead('upcoming-barongs', {
    customer: 17,
    day: 20,
    time: '10:00',
    hours: 48,
    leadDays: 7,
    wants: [{ product: 'barong', quantity: 2 }],
    pay: 'deposit-only',
    note: 'Two barongs for a wedding entourage.',
  });
  // Asked for at the counter by staff who cannot confirm bookings themselves.
  ahead('pending-car', {
    outcome: 'pending',
    customer: 17,
    day: 7,
    time: '09:00',
    hours: 24,
    leadDays: 1,
    wants: [{ product: 'vios' }],
    pay: 'none',
    note: 'Wants to confirm the rate with the manager first.',
  });
  ahead('pending-party', {
    outcome: 'pending',
    customer: 7,
    day: 14,
    time: '08:00',
    hours: 34,
    leadDays: 1,
    wants: [
      { product: 'chairs', quantity: 60 },
      { product: 'tent', quantity: 2 },
    ],
    pay: 'none',
    note: 'Asking whether delivery to Marikina is possible.',
  });

  // --- Requests from the public site ---------------------------------------------------------------
  // Room is kept for each in the diary; which unit the customer gets is the API's choice.
  const online: OnlinePlan[] = [];
  const request = (
    key: string,
    product: ProductKey,
    quantity: number,
    day: number,
    time: string,
    hours: number,
    hoursAgo: number,
    note: string,
    then: OnlinePlan['then'],
  ): void => {
    for (let attempt = 0; attempt < 14; attempt += 1) {
      const start = clock.at(day + attempt, time);
      const span = { from: start.getTime(), until: start.getTime() + hours * HOUR_MS };
      const items = [{ product, quantity }];
      const units = diary.find(items, span);
      if (!units) continue;
      diary.take(items, units, span);
      online.push({
        key,
        product,
        quantity,
        start,
        end: new Date(span.until),
        createdAt: new Date(now - hoursAgo * HOUR_MS),
        note,
        then,
      });
      return;
    }
    throw new Error(`The demo plan has no room for "${key}"`);
  };
  request('online-car', 'vios', 1, 9, '09:00', 48, 30, 'Weekend trip to Batangas.', 'confirm');
  request(
    'online-basketball',
    'basketball',
    1,
    13,
    '16:00',
    2,
    26,
    'Birthday game with friends.',
    'confirm',
  );
  request(
    'online-camera',
    'a7',
    1,
    22,
    '09:00',
    24,
    21,
    'For a product shoot.',
    'customer-cancels',
  );
  request('online-court', 'badminton', 1, 2, '18:00', 1, 6, '', 'leave-pending');
  request(
    'online-chairs',
    'chairs',
    50,
    18,
    '08:00',
    34,
    2,
    'Reunion at home. Is delivery possible?',
    'leave-pending',
  );

  return { bookings, online, special };
}

/** The bookings in the order they were made, which is the order they get their reference numbers. */
export const inOrderMade = (bookings: readonly BookingPlan[]): BookingPlan[] =>
  [...bookings].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
