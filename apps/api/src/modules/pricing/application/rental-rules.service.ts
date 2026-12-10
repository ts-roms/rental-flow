import { Injectable } from '@nestjs/common';
import { Prisma } from '@rentflow/database';
import type { BlackoutInfo, EffectiveRentalRules, RentalRuleSetInfo } from '@rentflow/types';
import type { BlackoutInput, RentalRuleSetInput } from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { notFound } from '../../catalog/application/catalog.support.js';
import { resolveRentalRules } from '../domain/rental-rules.js';
import {
  asJson,
  dateOnly,
  loadPricedProduct,
  named,
  requireAllBranches,
  requireBranchReach,
  requireScope,
  toDateColumn,
  toRuleValues,
  type PricedProduct,
} from './pricing.support.js';

const setInclude = { category: named, product: named } as const;
type SetRow = Prisma.RentalRuleSetGetPayload<{ include: typeof setInclude }>;

const toSet = (row: SetRow): RentalRuleSetInfo => ({
  id: row.id,
  category: row.category,
  product: row.product,
  values: toRuleValues(row),
});

const blackoutInclude = { category: named, product: named, branch: named } as const;
type BlackoutRow = Prisma.BlackoutDateGetPayload<{ include: typeof blackoutInclude }>;

const toBlackout = (row: BlackoutRow): BlackoutInfo => ({
  id: row.id,
  startDate: dateOnly(row.startDate),
  endDate: dateOnly(row.endDate),
  reason: row.reason,
  category: row.category,
  product: row.product,
  branch: row.branch,
});

/**
 * The rule sets that apply to a product, most specific first: the product's
 * own, its category's, the parent category's, the business default.
 */
export async function loadEffectiveRules(
  tx: TenantTx,
  tenantId: string,
  product: PricedProduct,
): Promise<EffectiveRentalRules> {
  const rows = await tx.rentalRuleSet.findMany({
    where: {
      tenantId,
      OR: [
        { productId: product.id },
        { productId: null, categoryId: { in: product.categoryIds } },
        { productId: null, categoryId: null },
      ],
    },
  });
  const ordered = [
    rows.find((row) => row.productId === product.id),
    ...product.categoryIds.map((categoryId) =>
      rows.find((row) => row.productId === null && row.categoryId === categoryId),
    ),
    rows.find((row) => row.productId === null && row.categoryId === null),
  ];
  return resolveRentalRules(ordered.map((row) => (row ? toRuleValues(row) : null)));
}

/** Rental rule sets and blackout dates. */
@Injectable()
export class RentalRulesService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  list(): Promise<RentalRuleSetInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const rows = await tx.rentalRuleSet.findMany({ where: { tenantId }, include: setInclude });
      const rank = (row: SetRow) => (row.product ? 2 : row.category ? 1 : 0);
      const label = (row: SetRow) => row.product?.name ?? row.category?.name ?? '';
      return rows.sort((a, b) => rank(a) - rank(b) || label(a).localeCompare(label(b))).map(toSet);
    });
  }

  effective(productId: string): Promise<EffectiveRentalRules> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const product = await loadPricedProduct(tx, tenantId, productId);
      if (!product) throw notFound('product');
      return loadEffectiveRules(tx, tenantId, product);
    });
  }

  /** Creates or replaces the rule set of one scope. */
  save(principal: Principal, input: RentalRuleSetInput): Promise<RentalRuleSetInfo> {
    requireAllBranches(principal);
    return this.tenantDb.run(async (tx, tenantId) => {
      await requireScope(tx, tenantId, input);
      const { values } = input;
      const data = {
        ...values,
        depositValue: values.depositValue === null ? null : new Prisma.Decimal(values.depositValue),
        lateFeeAmount:
          values.lateFeeAmount === null ? null : new Prisma.Decimal(values.lateFeeAmount),
        lateFeeCap: values.lateFeeCap === null ? null : new Prisma.Decimal(values.lateFeeCap),
        cancellationTiers:
          values.cancellationTiers === null ? Prisma.DbNull : asJson(values.cancellationTiers),
      };
      const scope = { tenantId, categoryId: input.categoryId, productId: input.productId };
      const existing = await tx.rentalRuleSet.findFirst({ where: scope, select: { id: true } });
      if (existing) {
        await tx.rentalRuleSet.updateMany({ where: { tenantId, id: existing.id }, data });
      }
      const id =
        existing?.id ?? (await tx.rentalRuleSet.create({ data: { ...scope, ...data } })).id;
      await this.audit.record(tx, {
        action: existing ? 'pricing.rental_rules_updated' : 'pricing.rental_rules_created',
        entityType: 'rental_rule_set',
        entityId: id,
        metadata: { categoryId: input.categoryId, productId: input.productId, values },
      });
      const row = await tx.rentalRuleSet.findFirstOrThrow({
        where: { tenantId, id },
        include: setInclude,
      });
      return toSet(row);
    });
  }

  /** Removes a rule set, so its scope inherits everything again. */
  remove(principal: Principal, id: string): Promise<void> {
    requireAllBranches(principal);
    return this.tenantDb.run(async (tx, tenantId) => {
      const existing = await tx.rentalRuleSet.findFirst({ where: { tenantId, id } });
      if (!existing) throw notFound('rule set');
      await tx.rentalRuleSet.deleteMany({ where: { tenantId, id } });
      await this.audit.record(tx, {
        action: 'pricing.rental_rules_deleted',
        entityType: 'rental_rule_set',
        entityId: id,
        metadata: { categoryId: existing.categoryId, productId: existing.productId },
      });
    });
  }

  // --- Blackout dates ---------------------------------------------------------------

  listBlackouts(): Promise<BlackoutInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const rows = await tx.blackoutDate.findMany({
        where: { tenantId },
        include: blackoutInclude,
        orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
      });
      return rows.map(toBlackout);
    });
  }

  createBlackout(principal: Principal, input: BlackoutInput): Promise<BlackoutInfo> {
    requireBranchReach(principal, input.branchId);
    return this.tenantDb.run(async (tx, tenantId) => {
      await requireScope(tx, tenantId, input);
      const row = await tx.blackoutDate.create({
        data: {
          tenantId,
          startDate: toDateColumn(input.startDate),
          endDate: toDateColumn(input.endDate),
          reason: input.reason,
          categoryId: input.categoryId,
          productId: input.productId,
          branchId: input.branchId,
        },
        include: blackoutInclude,
      });
      await this.audit.record(tx, {
        action: 'pricing.blackout_created',
        entityType: 'blackout_date',
        entityId: row.id,
        metadata: { startDate: input.startDate, endDate: input.endDate, reason: input.reason },
      });
      return toBlackout(row);
    });
  }

  removeBlackout(principal: Principal, id: string): Promise<void> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const existing = await tx.blackoutDate.findFirst({ where: { tenantId, id } });
      if (!existing) throw notFound('blackout');
      requireBranchReach(principal, existing.branchId);
      await tx.blackoutDate.deleteMany({ where: { tenantId, id } });
      await this.audit.record(tx, {
        action: 'pricing.blackout_deleted',
        entityType: 'blackout_date',
        entityId: id,
        metadata: {
          startDate: dateOnly(existing.startDate),
          endDate: dateOnly(existing.endDate),
        },
      });
    });
  }
}
