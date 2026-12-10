import type { PrismaClient } from '../generated/client.js';
import { notifyBooking, spokenDate } from './events.js';
import { notify } from './notify.js';

export interface ReminderResult {
  upcoming: number;
  due: number;
  overdue: number;
  documents: number;
  trials: number;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** An overdue rental is announced once; one that old has long been dealt with by hand. */
const OVERDUE_LOOKBACK_DAYS = 7;
const DOCUMENT_WARNING_DAYS = 14;
const TRIAL_WARNING_DAYS = 3;
const BATCH = 500;

const DOCUMENT_WORDS: Record<string, string> = {
  GOVERNMENT_ID: 'government ID',
  DRIVERS_LICENSE: "driver's licence",
  PASSPORT: 'passport',
  PROOF_OF_ADDRESS: 'proof of address',
  OTHER: 'document',
};

/**
 * Writes the reminders that have fallen due, for every active business:
 * bookings about to start, rentals about to be due, rentals that are overdue,
 * customer documents about to expire, and trials about to end.
 *
 * Safe to run as often as wanted: each reminder is written once. Rows already
 * reminded are left out of the search, so a run costs what is new.
 */
export async function queueReminders(
  db: PrismaClient,
  now = new Date(),
  /** Only this business. Every active business when left out. */
  only: { tenantId?: string } = {},
): Promise<ReminderResult> {
  const tenantId = only.tenantId ?? null;
  const result: ReminderResult = { upcoming: 0, due: 0, overdue: 0, documents: 0, trials: 0 };

  // Bookings about to start. One made inside the reminder window is not
  // reminded of what its customer has just been told.
  const upcoming = await db.$queryRaw<{ id: string; tenant_id: string }[]>`
    SELECT b.id, b.tenant_id
      FROM bookings b
      JOIN tenants t ON t.id = b.tenant_id AND t.status = 'ACTIVE'::"TenantStatus"
      LEFT JOIN business_settings s ON s.tenant_id = b.tenant_id
     WHERE b.status = 'CONFIRMED'::"BookingStatus"
       AND (${tenantId}::uuid IS NULL OR b.tenant_id = ${tenantId}::uuid)
       AND b.starts_at > ${now}
       AND b.starts_at <= ${now}::timestamptz + make_interval(hours => COALESCE(s.reminder_hours_before, 24))
       AND COALESCE(b.confirmed_at, b.created_at) <= ${new Date(now.getTime() - HOUR_MS)}
       AND NOT EXISTS (
             SELECT 1 FROM notifications n
              WHERE n.tenant_id = b.tenant_id AND n.entity_type = 'booking'
                AND n.entity_id = b.id AND n.event = 'rental.upcoming')
     ORDER BY b.starts_at
     LIMIT ${BATCH}`;
  for (const row of upcoming) {
    result.upcoming += await notifyBooking(
      db,
      row.tenant_id,
      row.id,
      'rental.upcoming',
      {},
      { now },
    );
  }

  // Rentals about to be due back. An extension moves the due time, and the new
  // one gets its own reminder.
  const rentals = await db.$queryRaw<
    { booking_id: string; tenant_id: string; due_at: Date; late: boolean }[]
  >`
    SELECT r.booking_id, r.tenant_id, r.due_at, r.due_at <= ${now} AS late
      FROM rental_transactions r
      JOIN tenants t ON t.id = r.tenant_id AND t.status = 'ACTIVE'::"TenantStatus"
      LEFT JOIN business_settings s ON s.tenant_id = r.tenant_id
     WHERE r.status = 'ACTIVE'::"RentalStatus"
       AND (${tenantId}::uuid IS NULL OR r.tenant_id = ${tenantId}::uuid)
       AND r.due_at > ${new Date(now.getTime() - OVERDUE_LOOKBACK_DAYS * DAY_MS)}
       AND r.due_at <= ${now}::timestamptz + make_interval(hours => COALESCE(s.reminder_hours_before, 24))
       AND NOT EXISTS (
             SELECT 1 FROM notifications n
              WHERE n.tenant_id = r.tenant_id AND n.entity_type = 'booking'
                AND n.entity_id = r.booking_id
                AND n.event = CASE WHEN r.due_at <= ${now} THEN 'rental.overdue_staff' ELSE 'rental.due' END
                AND n.dedupe_key LIKE '%:' || to_char(r.due_at AT TIME ZONE 'UTC', 'YYYYMMDDHH24MI') || ':%')
     ORDER BY r.due_at
     LIMIT ${BATCH}`;
  for (const row of rentals) {
    const occurrence = dueOccurrence(row.due_at);
    if (row.late) {
      const options = { occurrence, now };
      result.overdue += await notifyBooking(
        db,
        row.tenant_id,
        row.booking_id,
        'rental.overdue',
        {},
        options,
      );
      result.overdue += await notifyBooking(
        db,
        row.tenant_id,
        row.booking_id,
        'rental.overdue_staff',
        {},
        options,
      );
    } else {
      result.due += await notifyBooking(
        db,
        row.tenant_id,
        row.booking_id,
        'rental.due',
        {},
        {
          occurrence,
          now,
        },
      );
    }
  }

  // Customer documents about to expire.
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const documents = await db.customerDocument.findMany({
    where: {
      ...(tenantId ? { tenantId } : {}),
      expiresOn: { gte: today, lte: new Date(today.getTime() + DOCUMENT_WARNING_DAYS * DAY_MS) },
      customer: { status: { not: 'BLOCKED' }, tenant: { status: 'ACTIVE' } },
    },
    select: {
      id: true,
      tenantId: true,
      type: true,
      label: true,
      expiresOn: true,
      customer: {
        select: { id: true, firstName: true, lastName: true, companyName: true },
      },
    },
    orderBy: [{ expiresOn: 'asc' }, { id: 'asc' }],
    take: BATCH,
  });
  for (const document of documents) {
    if (!document.expiresOn) continue;
    const name =
      [document.customer.firstName, document.customer.lastName].filter(Boolean).join(' ').trim() ||
      document.customer.companyName;
    result.documents += await notify(db, {
      tenantId: document.tenantId,
      event: 'document.expiring',
      to: { branchId: null },
      entityType: 'customer_document',
      entityId: document.id,
      occurrence: document.expiresOn.toISOString().slice(0, 10),
      link: `/app/customers/${document.customer.id}`,
      variables: {
        customerName: name,
        document: document.label || (DOCUMENT_WORDS[document.type] ?? 'document'),
        expiresOn: spokenDate(document.expiresOn),
      },
      now,
    });
  }

  // Trials about to end.
  const trials = await db.subscription.findMany({
    where: {
      ...(tenantId ? { tenantId } : {}),
      status: 'TRIALING',
      trialEndsAt: { gt: now, lte: new Date(now.getTime() + TRIAL_WARNING_DAYS * DAY_MS) },
      tenant: { status: 'ACTIVE' },
    },
    select: { id: true, tenantId: true, trialEndsAt: true, tenant: { select: { name: true } } },
    take: BATCH,
  });
  for (const trial of trials) {
    if (!trial.trialEndsAt) continue;
    result.trials += await notify(db, {
      tenantId: trial.tenantId,
      event: 'subscription.expiring',
      to: { branchId: null },
      entityType: 'subscription',
      entityId: trial.id,
      occurrence: `trial-${trial.trialEndsAt.toISOString().slice(0, 10)}`,
      link: '/app/billing',
      variables: {
        detail: `The free trial of ${trial.tenant.name} ends on ${spokenDate(trial.trialEndsAt)}. Choose a plan before then to keep working without interruption.`,
      },
      now,
    });
  }

  return result;
}

/** Names one due time, so that an extended rental is reminded again. */
export function dueOccurrence(dueAt: Date): string {
  return dueAt.toISOString().replace(/[-:T]/g, '').slice(0, 12);
}
