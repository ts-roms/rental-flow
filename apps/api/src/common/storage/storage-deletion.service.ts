import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PlatformPrismaService } from '../database/platform-prisma.service.js';
import { StorageService } from './storage.service.js';

/** How often the queue is looked at. Purges are rare, so this is unhurried. */
const INTERVAL_MS = 10 * 60_000;
const BATCH = 200;

/**
 * Deletes files whose business has been removed for good. The database's
 * purge routine cannot reach object storage, so it leaves the keys in
 * `storage_deletions`; this works through them. A key leaves the queue only
 * after its file is gone, so a failure is simply tried again later.
 */
@Injectable()
export class StorageDeletionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StorageDeletionService.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly platform: PlatformPrismaService,
    private readonly storage: StorageService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      this.drain().catch((error: unknown) => {
        this.logger.warn(`Could not work through queued file deletions: ${String(error)}`);
      });
    }, INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Deletes what is queued, a batch at a time. Returns how many files were removed. */
  async drain(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let removed = 0;
    try {
      for (;;) {
        const batch = await this.platform.client.storageDeletion.findMany({
          orderBy: { queuedAt: 'asc' },
          take: BATCH,
          select: { storageKey: true },
        });
        if (batch.length === 0) break;
        let done = 0;
        for (const { storageKey } of batch) {
          try {
            await this.storage.remove(storageKey);
          } catch {
            // Storage is unavailable: leave this and the rest for the next run.
            return removed;
          }
          await this.platform.client.storageDeletion.delete({ where: { storageKey } });
          done += 1;
          removed += 1;
        }
        if (done < BATCH) break;
      }
      if (removed > 0) this.logger.log(`Deleted ${removed} files of removed businesses.`);
      return removed;
    } finally {
      this.running = false;
    }
  }
}
