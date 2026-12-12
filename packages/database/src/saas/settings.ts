import type { PlatformSettings } from '@rentflow/types';
import type { Prisma, PrismaClient } from '../generated/client.js';

type Db = PrismaClient | Prisma.TransactionClient;

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  tenantApprovalRequired: false,
  defaultPlanKey: 'PROFESSIONAL',
  invoiceDueDays: 7,
  gracePeriodDays: 7,
  taxRate: '0.00',
  trialArchiveDays: 1,
  trialPurgeDays: 30,
  // The starting prices are proposals. An administrator switches this off once they are final.
  demoPrices: true,
  // A proposal like the plan prices; an administrator sets the real one or clears it.
  extraCategoryPrice: '299.00',
};

const KEY = 'saas';

/** Platform settings, with defaults for anything not stored yet. */
export async function loadPlatformSettings(db: Db): Promise<PlatformSettings> {
  const row = await db.platformSetting.findUnique({ where: { key: KEY } });
  const stored =
    row && typeof row.value === 'object' && row.value !== null && !Array.isArray(row.value)
      ? (row.value as Partial<PlatformSettings>)
      : {};
  return { ...DEFAULT_PLATFORM_SETTINGS, ...stored };
}

export async function savePlatformSettings(db: Db, settings: PlatformSettings): Promise<void> {
  const value = { ...settings };
  await db.platformSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value },
    update: { value },
  });
}
