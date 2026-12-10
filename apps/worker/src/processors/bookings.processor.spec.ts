import type { Logger } from '@rentflow/config/logger';
import type { PrismaClient } from '@rentflow/database';
import { describe, expect, it, vi } from 'vitest';
import { processBookingJob } from './bookings.processor.js';

const logger = { info: vi.fn(), debug: vi.fn() } as unknown as Logger;
const dbReturning = (expired: number) =>
  ({ $queryRaw: vi.fn().mockResolvedValue([{ expired }]) }) as unknown as Pick<
    PrismaClient,
    '$queryRaw'
  >;

describe('processBookingJob', () => {
  it('reports how many holds were expired', async () => {
    await expect(
      processBookingJob({ name: 'expire-holds' }, dbReturning(3), logger),
    ).resolves.toEqual({ expired: 3 });
  });

  it('refuses a job it does not know', async () => {
    await expect(processBookingJob({ name: 'other' }, dbReturning(0), logger)).rejects.toThrow(
      /Unknown booking job/,
    );
  });
});
