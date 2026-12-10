import { notificationEvent, type NotificationEventKey } from '@rentflow/types';
import type { Prisma, PrismaClient } from '../generated/client.js';
import { notify } from './notify.js';

type Db = PrismaClient | Prisma.TransactionClient;

const TIME: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
};

/** A moment as people at the branch would say it. */
export const spokenInstant = (instant: Date, timezone: string): string =>
  new Intl.DateTimeFormat('en-PH', { ...TIME, timeZone: timezone }).format(instant);

/** A calendar date, such as "12 Jan 2027". */
export const spokenDate = (date: Date): string =>
  new Intl.DateTimeFormat('en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);

/** "PHP 1,250.00". Works on the digits, so no amount passes through a float. */
export function moneyText(currency: string, amount: Prisma.Decimal | string): string {
  const fixed = typeof amount === 'string' ? amount : amount.toFixed(2);
  const [whole = '0', cents = '00'] = fixed.split('.');
  const sign = whole.startsWith('-') ? '-' : '';
  const digits = whole.replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${currency} ${sign}${digits}.${cents.padEnd(2, '0')}`;
}

const customerName = (row: { firstName: string; lastName: string; companyName: string }): string =>
  [row.firstName, row.lastName].filter(Boolean).join(' ').trim() || row.companyName;

const CHANNEL_WORDS: Record<string, string> = {
  ONLINE: 'booked online',
  STAFF: 'made by staff',
  WALK_IN: 'walk-in',
  API: 'through the API',
};

/**
 * Raises one event about a booking. Who receives it follows from the event:
 * the booking's customer, or the staff who reach its branch. The usual facts
 * about the booking are filled in; `extra` adds what only the caller knows.
 */
export async function notifyBooking(
  db: Db,
  tenantId: string,
  bookingId: string,
  event: NotificationEventKey,
  extra: Readonly<Record<string, string>> = {},
  options: { occurrence?: string; now?: Date } = {},
): Promise<number> {
  const definition = notificationEvent(event);
  if (!definition) throw new Error(`Unknown notification event "${event}"`);
  const booking = await db.booking.findFirst({
    where: { tenantId, id: bookingId },
    select: {
      id: true,
      reference: true,
      customerId: true,
      branchId: true,
      channel: true,
      startsAt: true,
      endsAt: true,
      currency: true,
      totalAmount: true,
      customer: { select: { firstName: true, lastName: true, companyName: true } },
      branch: { select: { name: true, timezone: true } },
      tenant: { select: { slug: true, timezone: true } },
      items: {
        select: { quantity: true, product: { select: { name: true } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      },
      rental: { select: { dueAt: true, returnedAt: true } },
    },
  });
  if (!booking) return 0;
  const timezone = booking.branch.timezone ?? booking.tenant.timezone;
  const items = booking.items
    .map((item) =>
      item.quantity > 1 ? `${item.quantity} × ${item.product.name}` : item.product.name,
    )
    .join(', ');
  const forCustomer = definition.audience === 'CUSTOMER';
  return notify(db, {
    tenantId,
    event,
    to: forCustomer ? { customerId: booking.customerId } : { branchId: booking.branchId },
    entityType: 'booking',
    entityId: booking.id,
    link: forCustomer
      ? `/${booking.tenant.slug}/account/bookings/${booking.id}`
      : `/app/bookings/${booking.id}`,
    variables: {
      customerName: customerName(booking.customer),
      reference: booking.reference,
      items,
      startsAt: spokenInstant(booking.startsAt, timezone),
      endsAt: spokenInstant(booking.endsAt, timezone),
      total: moneyText(booking.currency, booking.totalAmount),
      branch: booking.branch.name,
      channel: CHANNEL_WORDS[booking.channel] ?? booking.channel.toLowerCase(),
      ...(booking.rental
        ? {
            dueAt: spokenInstant(booking.rental.dueAt, timezone),
            ...(booking.rental.returnedAt
              ? { returnedAt: spokenInstant(booking.rental.returnedAt, timezone) }
              : {}),
          }
        : {}),
      ...extra,
    },
    ...(options.occurrence ? { occurrence: options.occurrence } : {}),
    ...(options.now ? { now: options.now } : {}),
  });
}
