import type { PrismaClient } from '../generated/client.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface CleanupResult {
  idempotencyKeys: number;
  webhookEvents: number;
  notificationLogs: number;
}

/**
 * Removes records that can no longer be used: idempotency keys past their
 * expiry, payment webhook events older than 90 days, and the delivery-attempt
 * log of messages older than a year. Nothing financial is touched.
 */
export async function cleanupExpired(db: PrismaClient, now = new Date()): Promise<CleanupResult> {
  const [keys, events, logs] = await Promise.all([
    db.idempotencyKey.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.webhookEvent.deleteMany({
      where: { receivedAt: { lt: new Date(now.getTime() - 90 * DAY_MS) } },
    }),
    db.notificationLog.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - 365 * DAY_MS) } },
    }),
  ]);
  return { idempotencyKeys: keys.count, webhookEvents: events.count, notificationLogs: logs.count };
}
