import type { Prisma } from '@rentflow/database';
import type { MovementInfo } from '@rentflow/types';
import type { TenantTx } from '../../../common/database/tenant-db.service.js';

export const movementInclude = {
  product: { select: { id: true, name: true } },
  variant: { select: { id: true, name: true } },
  asset: { select: { id: true, assetTag: true } },
  branch: { select: { id: true, name: true } },
} as const;

type MovementRow = Prisma.InventoryMovementGetPayload<{ include: typeof movementInclude }>;

/** Display names of users, for "recorded by" columns. */
export async function userNames(
  tx: TenantTx,
  ids: readonly (string | null)[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => id !== null))];
  if (unique.length === 0) return new Map();
  const users = await tx.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, email: true, firstName: true, lastName: true },
  });
  return new Map(
    users.map((user) => [user.id, `${user.firstName} ${user.lastName}`.trim() || user.email]),
  );
}

export async function toMovements(
  tx: TenantTx,
  rows: readonly MovementRow[],
): Promise<MovementInfo[]> {
  const names = await userNames(
    tx,
    rows.map((row) => row.performedById),
  );
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    product: row.product,
    variant: row.variant,
    asset: row.asset,
    branch: row.branch,
    quantityDelta: row.quantityDelta,
    unavailableDelta: row.unavailableDelta,
    reason: row.reason,
    performedBy: row.performedById ? (names.get(row.performedById) ?? null) : null,
    createdAt: row.createdAt.toISOString(),
  }));
}
