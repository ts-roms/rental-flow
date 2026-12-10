import type { Prisma } from '@rentflow/database';
import {
  ErrorCodes,
  type CancellationTier,
  type PricingRuleConditions,
  type RateTier,
  type RentalRuleValues,
} from '@rentflow/types';
import type { TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { canUseBranch, invalid } from '../../catalog/application/catalog.support.js';

export const named = { select: { id: true, name: true } } as const;

type Decimalish = { toFixed(digits: number): string };
export const amount = (value: Decimalish): string => value.toFixed(2);
export const amountOrNull = (value: Decimalish | null): string | null =>
  value === null ? null : value.toFixed(2);

// --- Who may change what -----------------------------------------------------------

const forbidden = (message: string) => new AppException(403, ErrorCodes.FORBIDDEN, message);

/**
 * Pricing that applies to every branch can only be changed by someone who is
 * not limited to particular branches.
 */
export function requireAllBranches(principal: Principal): void {
  if (principal.branchIds) {
    throw forbidden('Only someone with access to every branch can change this.');
  }
}

/** A record tied to one branch (or to all, when null) can be changed only from within its reach. */
export function requireBranchReach(principal: Principal, branchId: string | null): void {
  if (branchId === null) requireAllBranches(principal);
  else if (!canUseBranch(principal, branchId)) {
    throw forbidden('This belongs to a branch you do not have access to.');
  }
}

// --- Scope ---------------------------------------------------------------------------

export interface ScopeInput {
  categoryId?: string | null;
  productId?: string | null;
  branchId?: string | null;
}

/** Every record a scope points at must exist in this tenant. */
export async function requireScope(tx: TenantTx, tenantId: string, scope: ScopeInput) {
  if (scope.categoryId) {
    const found = await tx.rentalCategory.count({ where: { tenantId, id: scope.categoryId } });
    if (!found) throw invalid('categoryId', 'That category was not found');
  }
  if (scope.productId) {
    const found = await tx.rentalProduct.count({ where: { tenantId, id: scope.productId } });
    if (!found) throw invalid('productId', 'That product was not found');
  }
  if (scope.branchId) {
    const found = await tx.branch.count({ where: { tenantId, id: scope.branchId } });
    if (!found) throw invalid('branchId', 'That branch was not found');
  }
}

export interface PricedProduct {
  id: string;
  name: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  categoryId: string;
  /** The category and, when it is a subcategory, its parent. */
  categoryIds: string[];
}

export async function loadPricedProduct(
  tx: TenantTx,
  tenantId: string,
  productId: string,
): Promise<PricedProduct | null> {
  const product = await tx.rentalProduct.findFirst({
    where: { tenantId, id: productId },
    select: {
      id: true,
      name: true,
      status: true,
      categoryId: true,
      category: { select: { parentId: true } },
    },
  });
  if (!product) return null;
  return {
    id: product.id,
    name: product.name,
    status: product.status,
    categoryId: product.categoryId,
    categoryIds: product.category.parentId
      ? [product.categoryId, product.category.parentId]
      : [product.categoryId],
  };
}

/** Rows that apply to a product: its own, its category's, and the business-wide ones. */
export const appliesToProduct = (product: PricedProduct) => ({
  OR: [
    { productId: product.id },
    { productId: null, categoryId: { in: product.categoryIds } },
    { productId: null, categoryId: null },
  ],
});

// --- JSON columns ----------------------------------------------------------------------

export const asJson = (value: unknown) => value as Prisma.InputJsonValue;

export function readTiers(value: unknown): RateTier[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (tier): tier is RateTier =>
        typeof tier === 'object' &&
        tier !== null &&
        typeof (tier as RateTier).fromUnits === 'number' &&
        typeof (tier as RateTier).amount === 'string',
    )
    .sort((a, b) => a.fromUnits - b.fromUnits);
}

export const readConditions = (value: unknown): PricingRuleConditions =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as PricingRuleConditions)
    : {};

function readCancellationTiers(value: unknown): CancellationTier[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter(
    (tier): tier is CancellationTier =>
      typeof tier === 'object' &&
      tier !== null &&
      typeof (tier as CancellationTier).hoursBefore === 'number' &&
      typeof (tier as CancellationTier).refundPercent === 'number',
  );
}

type RuleSetRow = Prisma.RentalRuleSetGetPayload<object>;

export const toRuleValues = (row: RuleSetRow): RentalRuleValues => ({
  minDurationMinutes: row.minDurationMinutes,
  maxDurationMinutes: row.maxDurationMinutes,
  durationStepMinutes: row.durationStepMinutes,
  minLeadMinutes: row.minLeadMinutes,
  maxAdvanceDays: row.maxAdvanceDays,
  preparationMinutes: row.preparationMinutes,
  cleaningMinutes: row.cleaningMinutes,
  returnBufferMinutes: row.returnBufferMinutes,
  withinBusinessHours: row.withinBusinessHours,
  depositType: row.depositType,
  depositValue: amountOrNull(row.depositValue),
  lateFeeGraceMinutes: row.lateFeeGraceMinutes,
  lateFeeUnit: row.lateFeeUnit,
  lateFeeAmount: amountOrNull(row.lateFeeAmount),
  lateFeeCap: amountOrNull(row.lateFeeCap),
  cancellationTiers: readCancellationTiers(row.cancellationTiers),
  extensionAllowed: row.extensionAllowed,
});

/** "YYYY-MM-DD" of a DATE column. */
export const dateOnly = (value: Date): string => value.toISOString().slice(0, 10);
export const toDateColumn = (value: string): Date => new Date(`${value}T00:00:00Z`);
