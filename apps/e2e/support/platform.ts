import { loadRootEnvFile } from '@rentflow/config/env';
import { createPrismaClient } from '@rentflow/database';
import { Redis } from 'ioredis';

/**
 * Platform-level setup that has no screen a test may use: the super-admin
 * pages need the platform administrator's password, which tests must not read.
 * This does what the API integration harness does (apps/api/test/harness.ts):
 * it talks to the database as the platform role and to Redis directly, with
 * the environment the project's own loader provides. No value is logged.
 */
function env(name: 'DATABASE_PLATFORM_URL' | 'REDIS_URL'): string {
  loadRootEnvFile();
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Copy .env.example to .env first.`);
  return value;
}

/** The key prefix the API's rate limiter writes (apps/api/src/common/security/rate-limit.guard.ts). */
const RATE_LIMIT_KEY_PREFIX = 'rl:';

/** Forgets every rate-limit counter, as `resetRateLimits` in the API harness does. */
export async function resetRateLimits(): Promise<void> {
  const redis = new Redis(env('REDIS_URL'), { maxRetriesPerRequest: 1 });
  try {
    const keys = await redis.keys(`${RATE_LIMIT_KEY_PREFIX}*`);
    if (keys.length > 0) await redis.del(...keys);
  } finally {
    redis.disconnect();
  }
}

/** Puts a business on a plan, as a platform administrator would from /admin. */
export async function usePlan(
  tenantSlug: string,
  planKey: 'STARTER' | 'BASIC' | 'PROFESSIONAL' | 'ENTERPRISE',
): Promise<void> {
  const platform = createPrismaClient(env('DATABASE_PLATFORM_URL'));
  try {
    const tenant = await platform.tenant.findFirstOrThrow({ where: { slug: tenantSlug } });
    const plan = await platform.subscriptionPlan.findFirstOrThrow({ where: { key: planKey } });
    await platform.subscription.update({
      where: { tenantId: tenant.id },
      data: { planId: plan.id },
    });
  } finally {
    await platform.$disconnect();
  }
}

const HOUR_MS = 3_600_000;

/**
 * Makes a rental that is out look as if it went out a day ago and is now in
 * its `hours`-th late hour, as `makeLate` in the API's rentals integration
 * test does. There is no screen for this: only the clock can make a rental
 * late, and a test cannot wait for it.
 */
export async function makeRentalLate(rentalId: string, hours: number): Promise<void> {
  const platform = createPrismaClient(env('DATABASE_PLATFORM_URL'));
  try {
    const now = Date.now();
    await platform.rental.update({
      where: { id: rentalId },
      data: {
        checkedOutAt: new Date(now - 24 * HOUR_MS),
        dueAt: new Date(now - (hours - 0.5) * HOUR_MS),
      },
    });
  } finally {
    await platform.$disconnect();
  }
}
