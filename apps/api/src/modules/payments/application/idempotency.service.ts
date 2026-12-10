import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PaymentErrorCodes } from '@rentflow/types';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';

const KEEP_DAYS = 7;

/** A stable fingerprint of a request: the same content always hashes the same. */
export function requestHash(scope: string, body: unknown): string {
  const stable = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .filter(([, each]) => each !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([key, each]) => [key, stable(each)]),
      );
    }
    return value;
  };
  return createHash('sha256')
    .update(`${scope}\n${JSON.stringify(stable(body))}`)
    .digest('hex');
}

/**
 * Makes a money-moving request safe to send twice.
 *
 * The key is claimed inside the same transaction as the work. A second request
 * with the same key waits for the first to finish, then gets the first one's
 * answer and does nothing. If the first fails, its claim is rolled back with
 * it, so the request can be tried again.
 */
@Injectable()
export class IdempotencyService {
  constructor(private readonly tenantDb: TenantDb) {}

  async run<T extends object>(
    key: string,
    scope: string,
    body: unknown,
    work: (tx: TenantTx, tenantId: string) => Promise<T>,
    now = new Date(),
  ): Promise<{ result: T; replayed: boolean }> {
    const hash = requestHash(scope, body);
    return this.tenantDb.run(
      async (tx, tenantId) => {
        const expiresAt = new Date(now.getTime() + KEEP_DAYS * 86_400_000);
        // An expired key is free to use again.
        await tx.$executeRaw`
          DELETE FROM idempotency_keys
           WHERE tenant_id = ${tenantId}::uuid AND key = ${key} AND expires_at < ${now}`;
        const claimed = await tx.$executeRaw`
          INSERT INTO idempotency_keys (tenant_id, key, scope, request_hash, expires_at)
          VALUES (${tenantId}::uuid, ${key}, ${scope}, ${hash}, ${expiresAt})
          ON CONFLICT (tenant_id, key) DO NOTHING`;
        if (claimed === 0) {
          const earlier = await tx.idempotencyKey.findUnique({
            where: { tenantId_key: { tenantId, key } },
          });
          if (!earlier || earlier.scope !== scope || earlier.requestHash !== hash) {
            throw new AppException(
              422,
              PaymentErrorCodes.IDEMPOTENCY_KEY_REUSED,
              'This Idempotency-Key was already used for a different request.',
            );
          }
          return { result: earlier.response as T, replayed: true };
        }
        const result = await work(tx, tenantId);
        await tx.idempotencyKey.update({
          where: { tenantId_key: { tenantId, key } },
          data: { response: result },
        });
        return { result, replayed: false };
      },
      { timeoutMs: 20_000 },
    );
  }
}
