import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/client.js';

export { Prisma, PrismaClient } from './generated/client.js';
export { provisionSystemRoles, syncAccessCatalogue } from './access-sync.js';
export * from './saas/index.js';
export { expireBookingHolds } from './bookings/holds.js';
export * from './notifications/notify.js';
export * from './notifications/dispatch.js';
export * from './notifications/events.js';
export * from './notifications/reminders.js';
export * from './maintenance/schedules.js';
export * from './system/cleanup.js';
export type * from './generated/models.js';

/**
 * Creates a Prisma client bound to one connection string.
 *
 * Pass the `rentflow_app` URL for tenant-scoped work (row-level security is
 * enforced) and the `rentflow_platform` URL only for identity and platform
 * administration.
 */
export function createPrismaClient(connectionString: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}
