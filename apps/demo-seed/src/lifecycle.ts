/**
 * Carries the plan out through the API, the way the business's own staff
 * would: a manager books, the cashier takes the money, the agreement is
 * issued and acknowledged, the rental is handed over and taken back.
 *
 * Two passes. First every booking is made, in the order it would have been
 * made, so reference numbers rise with the dates. Then the rentals are handed
 * over and returned in the order they started, so a unit is always back
 * before its next rental goes out.
 */
import { ApiError, newIdempotencyKey } from '@rentflow/sdk';
import {
  BookingErrorCodes,
  type BookingDetail,
  type BookingFinance,
  type RentalDetail,
} from '@rentflow/types';
import type { BookingCreateBody, CheckInBody, PaymentCreateBody } from '@rentflow/validation';
import type { Team } from './accounts.js';
import type { Catalogue, SeededUnit } from './catalogue.js';
import { DAY_MS, HOUR_MS, MINUTE_MS, createRandom, type Clock } from './clock.js';
import type { SeedConfig } from './config.js';
import type { Customers, SeededCustomer } from './customers.js';
import type { Session } from './http.js';
import { describeError, note, say } from './log.js';
import { inOrderMade, type BookingPlan, type Plan } from './plan.js';
import type { Platform } from './platform.js';

export interface World {
  config: SeedConfig;
  platform: Platform;
  team: Team;
  catalogue: Catalogue;
  customers: Customers;
  clock: Clock;
}

export interface SeededBooking {
  plan: BookingPlan;
  id: string;
  reference: string;
  /** Every booking of the series, this one included. */
  ids: string[];
  rentalId?: string;
}

// --- Money, in centavos, so nothing is ever rounded by a float --------------------------------

const cents = (amount: string): number => {
  const [whole = '0', fraction = ''] = amount.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2));
};
const money = (value: number): string =>
  `${Math.floor(value / 100)}.${String(value % 100).padStart(2, '0')}`;
/** A share of an amount, rounded down to whole pesos. */
const share = (amount: number, divisor: number): number => Math.floor(amount / divisor / 100) * 100;

type Method = 'CASH' | 'BANK_TRANSFER' | 'E_WALLET';

class Desk {
  private receiptNumber = 0;
  private readonly random = createRandom(7);

  constructor(private readonly world: World) {}

  customer(plan: BookingPlan): SeededCustomer {
    const { customers } = this.world;
    if (plan.customer === 'portal') return customers.portal;
    const found = customers.list[plan.customer];
    if (!found) throw new Error(`The plan names customer ${plan.customer}, who does not exist`);
    return found;
  }

  manager(plan: BookingPlan): Session {
    const { staff } = this.world.team;
    return plan.branch === 'main' ? staff.managerMain : staff.managerSecond;
  }

  finance(plan: BookingPlan, bookingId: string): Promise<BookingFinance> {
    return this.manager(plan).api.payments.forBooking(bookingId);
  }

  /**
   * Records money received. Cash is taken by the cashier. A transfer or
   * e-wallet payment is entered by the cashier and then checked against the
   * statement by the branch manager, unless `verify` is false.
   */
  async receive(
    plan: BookingPlan,
    bookingId: string,
    method: Method,
    amount: number,
    when: Date,
    options: { depositOnly?: boolean; verify?: boolean; note?: string } = {},
  ): Promise<void> {
    if (amount <= 0) return;
    this.receiptNumber += 1;
    const number = String(100_000 + this.receiptNumber * 37).slice(-6);
    const body: PaymentCreateBody = {
      bookingId,
      method,
      amount: money(amount),
      reference: method === 'CASH' ? '' : `${method === 'E_WALLET' ? 'GC' : 'BT'}-${number}`,
      ...(options.note ? { note: options.note } : {}),
      // Only when asked for. Otherwise the payment, like its ledger entry, is dated now.
      ...(this.world.config.historicPayments ? { receivedAt: when.toISOString() } : {}),
      ...(options.depositOnly
        ? { allocations: [{ targetType: 'DEPOSIT', amount: money(amount) }] }
        : {}),
    };
    const payment = await this.world.team.staff.cashier.api.payments.record(
      body,
      newIdempotencyKey(),
    );
    if (method !== 'CASH' && options.verify !== false) {
      await this.manager(plan).api.payments.verify(payment.id);
    }
  }

  /** What is paid when the booking is made. */
  async payOnBooking(plan: BookingPlan, bookingId: string): Promise<void> {
    if (plan.pay === 'none' || plan.pay === 'full-cash') return;
    const finance = await this.finance(plan, bookingId);
    const deposit = cents(finance.deposit.outstanding);
    const charges = cents(finance.charges.outstanding);
    const when = new Date(plan.createdAt.getTime() + 25 * MINUTE_MS);
    switch (plan.pay) {
      case 'full-ewallet':
        return this.receive(plan, bookingId, 'E_WALLET', cents(finance.totalOutstanding), when);
      case 'full-transfer':
        return this.receive(
          plan,
          bookingId,
          'BANK_TRANSFER',
          cents(finance.totalOutstanding),
          when,
        );
      case 'transfer-unverified':
        return this.receive(
          plan,
          bookingId,
          'BANK_TRANSFER',
          cents(finance.totalOutstanding),
          when,
          {
            verify: false,
            note: 'Customer sent a photo of the deposit slip.',
          },
        );
      case 'deposit-then-cash':
      case 'deposit-only':
        if (deposit > 0) {
          return this.receive(plan, bookingId, 'E_WALLET', deposit, when, { depositOnly: true });
        }
        // Nothing to hold for this kind of item: a down payment instead.
        return this.receive(
          plan,
          bookingId,
          'E_WALLET',
          share(charges, plan.pay === 'deposit-only' ? 3 : 2),
          when,
          { note: 'Down payment' },
        );
    }
  }

  /** What is paid at the counter when the rental starts. */
  async payAtCounter(plan: BookingPlan, bookingId: string): Promise<void> {
    if (plan.pay !== 'full-cash' && plan.pay !== 'deposit-then-cash') return;
    const finance = await this.finance(plan, bookingId);
    await this.receive(plan, bookingId, 'CASH', cents(finance.totalOutstanding), plan.start);
  }

  /** A number that is the same on every run, for readings and the like. */
  between(low: number, high: number): number {
    return this.random.int(low, high);
  }
}

// --- First pass: the bookings -----------------------------------------------------------------

const isApiError = (error: unknown, code: string): error is ApiError =>
  error instanceof ApiError && error.code === code;

async function book(world: World, desk: Desk, plan: BookingPlan): Promise<SeededBooking> {
  const { catalogue, clock } = world;
  const future = plan.start.getTime() > clock.now.getTime();
  // Staff at the front desk can ask for a booking; a manager confirms it.
  const asked = plan.outcome === 'pending' || plan.outcome === 'rejected';
  const author = asked ? world.team.staff.frontDesk : desk.manager(plan);
  const held = asked || plan.outcome === 'rejected' || plan.outcome === 'expired';
  const end = new Date(plan.end.getTime() - (plan.extendDays ?? 0) * DAY_MS);

  const body = (shiftDays: number, overrideRules: boolean, discountCode: string | null) =>
    ({
      customerId: desk.customer(plan).id,
      branchId: catalogue.branches[plan.branch].id,
      startsAt: new Date(plan.start.getTime() + shiftDays * DAY_MS).toISOString(),
      endsAt: new Date(end.getTime() + shiftDays * DAY_MS).toISOString(),
      channel: plan.channel,
      status: held ? 'PENDING' : 'CONFIRMED',
      ...(plan.outcome === 'expired' ? { holdMinutes: 60 } : {}),
      discountCode,
      customerNote: plan.note ?? '',
      overrideRules,
      items: plan.items.map((item) => {
        const product = catalogue.products[item.product];
        return {
          productId: product.id,
          quantity: item.quantity,
          // A shifted booking lets the API choose: the diary no longer vouches for these units.
          unitIds: shiftDays === 0 ? item.units.map((unit) => product.units[unit]!.id) : [],
          addOns: item.addOns.map((key) => ({ addOnId: catalogue.addOns[key] })),
        };
      }),
      ...(plan.repeatWeekly ? { repeat: { every: 'WEEK', count: plan.repeatWeekly } } : {}),
    }) satisfies BookingCreateBody;

  // A period in the past is outside the rules by definition, so a manager books it as an exception.
  let overrideRules = !future;
  let discountCode = plan.discountCode ?? null;
  let shiftDays = 0;
  let created: BookingDetail | undefined;
  for (let attempt = 0; attempt < 8 && !created; attempt += 1) {
    try {
      created = await author.api.bookings.create(body(shiftDays, overrideRules, discountCode));
    } catch (error) {
      if (isApiError(error, BookingErrorCodes.RULES_BROKEN) && !overrideRules && !asked) {
        overrideRules = true;
      } else if (
        future &&
        (isApiError(error, BookingErrorCodes.RULES_BROKEN) ||
          isApiError(error, BookingErrorCodes.NOT_AVAILABLE))
      ) {
        // A closed day or a holiday, which depends on the day the seed runs: try the next day.
        shiftDays += 1;
      } else if (discountCode && error instanceof ApiError && /code/i.test(describeError(error))) {
        discountCode = null;
      } else {
        throw error;
      }
    }
  }
  if (!created) throw new Error('no period could be booked');
  if (shiftDays > 0) {
    plan.start = new Date(plan.start.getTime() + shiftDays * DAY_MS);
    plan.end = new Date(plan.end.getTime() + shiftDays * DAY_MS);
  }
  const booking: SeededBooking = {
    plan,
    id: created.id,
    reference: created.reference,
    ids: [created.id, ...created.series.map((other) => other.id)],
  };
  const manager = desk.manager(plan).api;
  let closedAt: Date | null = null;

  switch (plan.outcome) {
    case 'cancelled': {
      await desk.payOnBooking(plan, booking.id);
      await manager.bookings.cancel(booking.id, { reason: plan.reason ?? '' });
      if (plan.refund) await refundEverything(world, desk, booking);
      closedAt = plan.closedAt ?? plan.start;
      break;
    }
    case 'rejected':
      await manager.bookings.reject(booking.id, { reason: plan.reason ?? '' });
      closedAt = plan.closedAt ?? plan.start;
      break;
    case 'no-show':
      await manager.bookings.noShow(booking.id, { reason: plan.reason ?? '' });
      closedAt = plan.closedAt ?? plan.start;
      break;
    case 'expired':
      // The hold is ended; the worker's own sweep then expires the booking.
      await world.platform.endHold(world.team.tenantId, booking.id);
      closedAt = plan.closedAt ?? plan.start;
      break;
    case 'upcoming':
      await desk.payOnBooking(plan, booking.id);
      if (plan.agreementPending) await manager.contracts.issue(booking.id);
      break;
    case 'completed':
    case 'out':
      await desk.payOnBooking(plan, booking.id);
      break;
    case 'pending':
      break;
  }

  if (plan.outcome !== 'expired') {
    for (const id of booking.ids) {
      await world.platform.dateBooking(world.team.tenantId, id, {
        createdAt: plan.createdAt,
        confirmedAt: held ? null : plan.createdAt,
        closedAt,
      });
    }
  }
  return booking;
}

/** After a cancellation: the deposit and the rental charges go back to the customer. */
async function refundEverything(world: World, desk: Desk, booking: SeededBooking): Promise<void> {
  const manager = desk.manager(booking.plan).api;
  const finance = await desk.finance(booking.plan, booking.id);
  const reason = 'Cancelled well ahead of the rental; refunded in full';
  if (cents(finance.deposit.held) > 0) {
    await manager.refunds.create(
      {
        bookingId: booking.id,
        targetType: 'DEPOSIT',
        amount: finance.deposit.held,
        method: 'BANK_TRANSFER',
        reason,
      },
      newIdempotencyKey(),
    );
  }
  for (const payment of finance.payments) {
    for (const part of payment.allocations) {
      const left = cents(part.amount) - cents(part.refunded);
      if (part.targetType !== 'BOOKING' || left <= 0) continue;
      await manager.refunds.create(
        {
          bookingId: booking.id,
          targetType: 'BOOKING',
          paymentId: payment.id,
          amount: money(left),
          reason,
        },
        newIdempotencyKey(),
      );
    }
  }
}

/** Waits for the worker to expire the held booking whose hold was ended, then dates it. */
async function settleExpired(world: World, desk: Desk, booking: SeededBooking): Promise<void> {
  const manager = desk.manager(booking.plan).api;
  const deadline = Date.now() + 150_000;
  let status = 'PENDING';
  while (status === 'PENDING' && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    status = (await manager.bookings.get(booking.id)).status;
  }
  if (status !== 'EXPIRED') {
    note(
      `${booking.reference}: the hold was ended but the worker had not expired the booking after 150 seconds. It expires on the worker's next sweep.`,
    );
  }
  await world.platform.dateBooking(world.team.tenantId, booking.id, {
    createdAt: booking.plan.createdAt,
    closedAt: status === 'EXPIRED' ? (booking.plan.closedAt ?? booking.plan.start) : null,
  });
}

// --- Second pass: hand-over and return ------------------------------------------------------------

async function handOver(world: World, desk: Desk, booking: SeededBooking): Promise<RentalDetail> {
  const { plan } = booking;
  const { platform, team, clock } = world;
  const manager = desk.manager(plan).api;
  const customer = desk.customer(plan);

  await desk.payAtCounter(plan, booking.id);
  const contract = await manager.contracts.issue(booking.id);
  await manager.contracts.acknowledge(contract.id, {
    signerName: `${customer.spec.firstName} ${customer.spec.lastName ?? ''}`.trim(),
    method: 'IN_PERSON',
  });

  const bookedEnd = new Date(plan.end.getTime() - (plan.extendDays ?? 0) * DAY_MS);
  if (bookedEnd.getTime() < clock.now.getTime() + 30 * MINUTE_MS) {
    await platform.openForHandOver(team.tenantId, booking.id);
  }
  const units = byAsset(world);
  const readiness = await manager.rentals.readiness(booking.id);
  let rental: RentalDetail;
  try {
    rental = await manager.rentals.checkOut({
      bookingId: booking.id,
      units: readiness.units.map((unit) => {
        const known = unit.asset ? units.get(unit.asset.id) : undefined;
        return {
          allocationId: unit.allocationId,
          ...(known?.odometer != null
            ? { readings: { odometer: known.odometer, fuelPercent: 100 } }
            : {}),
          checklist: unit.asset ? [{ label: 'Complete and in working order', result: 'OK' }] : [],
        };
      }),
    });
  } finally {
    // Whatever happened, the booking gets its real end back.
    await platform.settleHandOver(
      team.tenantId,
      { bookingId: booking.id, checkedOutAt: handedOverAt(plan), dueAt: bookedEnd },
      bookedEnd,
    );
  }
  booking.rentalId = rental.id;
  return rental;
}

/** A few minutes into the booked period: the paperwork at the counter. A court starts on the hour. */
const handedOverAt = (plan: BookingPlan): Date => {
  const length = plan.end.getTime() - plan.start.getTime();
  const paperwork = plan.channel === 'WALK_IN' || length <= 6 * HOUR_MS ? 0 : 12 * MINUTE_MS;
  return new Date(plan.start.getTime() + paperwork);
};

const byAsset = (world: World): Map<string, SeededUnit> =>
  new Map(
    Object.values(world.catalogue.products).flatMap((product) =>
      product.units.map((unit) => [unit.id, unit] as const),
    ),
  );

async function takeBack(
  world: World,
  desk: Desk,
  booking: SeededBooking,
  rental: RentalDetail,
): Promise<void> {
  const { plan } = booking;
  const back = plan.return;
  if (!back) throw new Error('a completed rental needs a return');
  const { platform, team, clock, catalogue } = world;
  const manager = desk.manager(plan).api;
  const units = byAsset(world);
  const hours = (plan.end.getTime() - plan.start.getTime()) / HOUR_MS;

  const returnedAt = new Date(
    Math.max(
      handedOverAt(plan).getTime() + 20 * MINUTE_MS,
      Math.min(
        plan.end.getTime() + back.lateMinutes * MINUTE_MS,
        clock.now.getTime() - 2 * MINUTE_MS,
      ),
    ),
  );
  let damageGiven = false;
  const items: CheckInBody['items'] = rental.items.map((item) => {
    const known = item.asset ? units.get(item.asset.id) : undefined;
    let readings = {};
    if (known?.odometer != null) {
      known.odometer += Math.round(40 + hours * desk.between(3, 6));
      readings = { readings: { odometer: known.odometer, fuelPercent: desk.between(85, 100) } };
    }
    const damaged = back.damage && item.asset && !damageGiven;
    if (damaged) damageGiven = true;
    const short =
      back.shortfall && item.product.id === catalogue.products[back.shortfall.product].id
        ? back.shortfall
        : undefined;
    return {
      rentalItemId: item.id,
      ...readings,
      checklist: item.asset
        ? [
            damaged
              ? {
                  label: 'Complete and in working order',
                  result: 'ISSUE',
                  notes: back.damage!.description,
                }
              : { label: 'Complete and in working order', result: 'OK' },
          ]
        : [],
      ...(damaged
        ? {
            condition: 'DAMAGED',
            damages: [
              {
                severity: back.damage!.severity,
                description: back.damage!.description,
                estimatedCost: back.damage!.estimatedCost,
                chargeAmount: back.damage!.charge,
              },
            ],
            assetStatus: back.damage!.assetStatus,
          }
        : {}),
      ...(short
        ? {
            quantityDamaged: short.damaged,
            quantityMissing: short.missing,
            missingCharge: short.charge,
          }
        : {}),
    };
  });
  await manager.rentals.checkIn(rental.id, {
    returnedAt: returnedAt.toISOString(),
    notes: back.notes ?? '',
    ...(back.waiveLateFee ? { waiveLateFee: true, waiveReason: back.waiveLateFee } : {}),
    items,
  });
  await platform.dateReturn(team.tenantId, rental.id, returnedAt);
  for (const id of booking.ids) {
    await platform.dateBooking(team.tenantId, id, {
      createdAt: plan.createdAt,
      confirmedAt: plan.createdAt,
      closedAt: returnedAt,
    });
  }

  // Charges added at the return: late fee, damage, missing pieces.
  let finance = await desk.finance(plan, booking.id);
  if (back.extras === 'deposit-then-cash') {
    let held = cents(finance.deposit.held);
    for (const charge of finance.extraCharges) {
      const take = Math.min(held, cents(charge.outstanding));
      if (take <= 0) continue;
      await manager.payments.deductDeposit(
        booking.id,
        {
          amount: money(take),
          chargeId: charge.id,
          reason: `Taken from the deposit: ${charge.description}`.slice(0, 300),
        },
        newIdempotencyKey(),
      );
      held -= take;
    }
    finance = await desk.finance(plan, booking.id);
  }
  if (back.extras !== 'unpaid') {
    await desk.receive(plan, booking.id, 'CASH', cents(finance.totalOutstanding), returnedAt);
    finance = await desk.finance(plan, booking.id);
  }
  const held = cents(finance.deposit.held);
  if (back.deposit !== 'keep-held' && held > 0) {
    await manager.refunds.create(
      {
        bookingId: booking.id,
        targetType: 'DEPOSIT',
        amount: money(held),
        method: back.deposit === 'refund-cash' ? 'CASH' : 'BANK_TRANSFER',
        reason: 'Deposit returned after inspection',
      },
      newIdempotencyKey(),
    );
  }
  // Some customers ask for an official receipt.
  const paid = finance.payments.find((payment) => payment.status === 'SUCCEEDED');
  if (paid && desk.between(1, 3) === 1) await manager.payments.receipt(paid.id);
}

export interface LifecycleResult {
  bookings: SeededBooking[];
  failed: number;
}

/** Carries out every planned booking. One that fails is reported and the rest go on. */
export async function runBookings(world: World, plan: Plan): Promise<LifecycleResult> {
  const desk = new Desk(world);
  const bookings: SeededBooking[] = [];
  let failed = 0;
  const attempt = async (what: string, key: string, work: () => Promise<void>): Promise<void> => {
    try {
      await work();
    } catch (error) {
      failed += 1;
      note(`${what} "${key}" failed: ${describeError(error)}`);
    }
  };

  const ordered = inOrderMade(plan.bookings);
  for (const [index, each] of ordered.entries()) {
    await attempt('Booking', each.key, async () => {
      bookings.push(await book(world, desk, each));
    });
    if ((index + 1) % 15 === 0) say(`  ${index + 1} of ${ordered.length} bookings made...`);
  }
  say(`  ${bookings.length} bookings made by staff, with their payments on booking.`);

  const rentals = bookings
    .filter(({ plan: each }) => each.outcome === 'completed' || each.outcome === 'out')
    .sort((a, b) => a.plan.start.getTime() - b.plan.start.getTime());
  let done = 0;
  for (const booking of rentals) {
    await attempt('Rental', booking.plan.key, async () => {
      const rental = await handOver(world, desk, booking);
      if (booking.plan.outcome === 'completed') {
        await takeBack(world, desk, booking, rental);
      } else if (booking.plan.extendDays) {
        await desk.manager(booking.plan).api.rentals.extend(rental.id, {
          newDueAt: booking.plan.end.toISOString(),
          reason: 'Customer asked for one more day',
        });
      }
    });
    done += 1;
    if (done % 10 === 0) say(`  ${done} of ${rentals.length} rentals handed over...`);
  }
  say(`  ${rentals.length} rentals handed over; the finished ones returned and settled.`);

  for (const booking of bookings.filter(({ plan: each }) => each.outcome === 'expired')) {
    await attempt('Expiry', booking.plan.key, () => settleExpired(world, desk, booking));
  }
  return { bookings, failed };
}
