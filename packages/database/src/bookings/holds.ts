import type { Prisma, PrismaClient } from '../generated/client.js';

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Expires PENDING bookings whose hold has run out, or whose period has ended
 * without anyone deciding, and gives their units back.
 *
 * One statement, so a booking is never left expired with its units still held.
 * Safe to run at any time and from several places at once: the API runs it for
 * one tenant before it reads or changes availability, and the worker runs it
 * for everyone on a schedule.
 *
 * Returns how many bookings were expired.
 */
export async function expireBookingHolds(
  db: Db,
  now: Date,
  tenantId: string | null = null,
): Promise<number> {
  const rows = await db.$queryRaw<{ expired: number }[]>`
    WITH due AS (
      UPDATE bookings
         SET status = 'EXPIRED'::"BookingStatus", closed_at = ${now}, updated_at = ${now}
       WHERE status = 'PENDING'::"BookingStatus"
         AND ((hold_expires_at IS NOT NULL AND hold_expires_at <= ${now}) OR ends_at <= ${now})
         AND (${tenantId}::uuid IS NULL OR tenant_id = ${tenantId}::uuid)
      RETURNING id, tenant_id
    ),
    history AS (
      INSERT INTO booking_status_history (tenant_id, booking_id, from_status, to_status, reason)
      SELECT tenant_id, id, 'PENDING'::"BookingStatus", 'EXPIRED'::"BookingStatus",
             'Not confirmed in time'
        FROM due
    ),
    released AS (
      UPDATE booking_allocations a
         SET active = false, released_at = ${now}
        FROM booking_items i
        JOIN due ON due.id = i.booking_id
       WHERE a.booking_item_id = i.id AND a.active
    )
    SELECT count(*)::int AS expired FROM due`;
  return rows[0]?.expired ?? 0;
}
