import { Injectable } from '@nestjs/common';
import { Prisma } from '@rentflow/database';
import type { AddOnInfo, DiscountCodeInfo, PricingRuleInfo, RateInfo } from '@rentflow/types';
import type {
  AddOnInput,
  AddOnQuery,
  DiscountCodeInput,
  PricingRuleInput,
  PricingRuleQuery,
  ProductRatesInput,
} from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { conflict, invalid, notFound } from '../../catalog/application/catalog.support.js';
import {
  amount,
  amountOrNull,
  appliesToProduct,
  asJson,
  loadPricedProduct,
  named,
  readConditions,
  readTiers,
  requireAllBranches,
  requireBranchReach,
  requireScope,
} from './pricing.support.js';

const rateInclude = { variant: named, branch: named } as const;
type RateRow = Prisma.RentalRateGetPayload<{ include: typeof rateInclude }>;
const UNIT_ORDER = ['FIXED', 'HALF_HOUR', 'HOUR', 'DAY', 'WEEK', 'MONTH'];

const toRate = (row: RateRow): RateInfo => ({
  id: row.id,
  variant: row.variant,
  branch: row.branch,
  unit: row.unit,
  amount: amount(row.amount),
  tiers: readTiers(row.tiers),
});

const ruleInclude = { category: named, product: named, branch: named } as const;
type RuleRow = Prisma.PricingRuleGetPayload<{ include: typeof ruleInclude }>;

const toRule = (row: RuleRow): PricingRuleInfo => ({
  id: row.id,
  name: row.name,
  type: row.type,
  category: row.category,
  product: row.product,
  branch: row.branch,
  conditions: readConditions(row.conditions),
  adjustmentPercent: amount(row.adjustmentPercent),
  priority: row.priority,
  isActive: row.isActive,
});

const addOnInclude = { category: named, product: named } as const;
type AddOnRow = Prisma.AddOnGetPayload<{ include: typeof addOnInclude }>;

const toAddOn = (row: AddOnRow): AddOnInfo => ({
  id: row.id,
  name: row.name,
  description: row.description,
  pricingType: row.pricingType,
  amount: amount(row.amount),
  isMandatory: row.isMandatory,
  category: row.category,
  product: row.product,
  isActive: row.isActive,
});

type DiscountRow = Prisma.DiscountGetPayload<object>;

const toDiscount = (row: DiscountRow): DiscountCodeInfo => ({
  id: row.id,
  code: row.code,
  description: row.description,
  type: row.type,
  value: amount(row.value),
  minSubtotal: amountOrNull(row.minSubtotal),
  maxUses: row.maxUses,
  usedCount: row.usedCount,
  validFrom: row.validFrom?.toISOString() ?? null,
  validTo: row.validTo?.toISOString() ?? null,
  isActive: row.isActive,
});

/** Rates, pricing rules, add-ons, and discount codes: everything the pricing engine reads. */
@Injectable()
export class PricingConfigService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  // --- Rates ---------------------------------------------------------------------

  listRates(productId: string): Promise<RateInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      if (!(await loadPricedProduct(tx, tenantId, productId))) throw notFound('product');
      return this.ratesOf(tx, tenantId, productId);
    });
  }

  /** Replaces every rate of a product in one step. */
  replaceRates(
    principal: Principal,
    productId: string,
    input: ProductRatesInput,
  ): Promise<RateInfo[]> {
    requireAllBranches(principal);
    return this.tenantDb.run(async (tx, tenantId) => {
      if (!(await loadPricedProduct(tx, tenantId, productId))) throw notFound('product');
      const [variants, branches] = await Promise.all([
        tx.productVariant.findMany({ where: { tenantId, productId }, select: { id: true } }),
        tx.branch.findMany({ where: { tenantId }, select: { id: true } }),
      ]);
      const variantIds = new Set(variants.map((variant) => variant.id));
      const branchIds = new Set(branches.map((branch) => branch.id));
      input.rates.forEach((rate, index) => {
        if (rate.variantId && !variantIds.has(rate.variantId)) {
          throw invalid(`rates.${index}.variantId`, 'That variant does not belong to this product');
        }
        if (rate.branchId && !branchIds.has(rate.branchId)) {
          throw invalid(`rates.${index}.branchId`, 'That branch was not found');
        }
      });

      const before = await tx.rentalRate.count({ where: { tenantId, productId } });
      await tx.rentalRate.deleteMany({ where: { tenantId, productId } });
      if (input.rates.length > 0) {
        await tx.rentalRate.createMany({
          data: input.rates.map((rate) => ({
            tenantId,
            productId,
            variantId: rate.variantId,
            branchId: rate.branchId,
            unit: rate.unit,
            amount: new Prisma.Decimal(rate.amount),
            // Stored with two decimals, like every other amount.
            tiers: asJson(
              rate.tiers.map((tier) => ({
                fromUnits: tier.fromUnits,
                amount: new Prisma.Decimal(tier.amount).toFixed(2),
              })),
            ),
          })),
        });
      }
      await this.audit.record(tx, {
        action: 'pricing.rates_replaced',
        entityType: 'rental_product',
        entityId: productId,
        metadata: {
          before,
          rates: input.rates.map((rate) => ({
            unit: rate.unit,
            amount: rate.amount,
            variantId: rate.variantId,
            branchId: rate.branchId,
            tiers: rate.tiers.length,
          })),
        },
      });
      return this.ratesOf(tx, tenantId, productId);
    });
  }

  private async ratesOf(tx: TenantTx, tenantId: string, productId: string): Promise<RateInfo[]> {
    const rows = await tx.rentalRate.findMany({
      where: { tenantId, productId },
      include: rateInclude,
    });
    const scope = (row: RateRow) => `${row.variant?.name ?? ''}\u0000${row.branch?.name ?? ''}`;
    return rows
      .sort(
        (a, b) =>
          scope(a).localeCompare(scope(b)) ||
          UNIT_ORDER.indexOf(a.unit) - UNIT_ORDER.indexOf(b.unit),
      )
      .map(toRate);
  }

  // --- Pricing rules ---------------------------------------------------------------

  listRules(query: PricingRuleQuery): Promise<PricingRuleInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      let where: Prisma.PricingRuleWhereInput = { tenantId };
      if (query.productId) {
        const product = await loadPricedProduct(tx, tenantId, query.productId);
        if (!product) throw notFound('product');
        where = { tenantId, ...appliesToProduct(product) };
      } else if (query.categoryId) {
        where = { tenantId, categoryId: query.categoryId };
      }
      const rows = await tx.pricingRule.findMany({
        where,
        include: ruleInclude,
        orderBy: [{ priority: 'desc' }, { name: 'asc' }, { id: 'asc' }],
      });
      return rows.map(toRule);
    });
  }

  createRule(principal: Principal, input: PricingRuleInput): Promise<PricingRuleInfo> {
    requireBranchReach(principal, input.branchId);
    return this.tenantDb.run(async (tx, tenantId) => {
      await requireScope(tx, tenantId, input);
      const row = await tx.pricingRule.create({
        data: { tenantId, ...this.ruleData(input) },
        include: ruleInclude,
      });
      await this.audit.record(tx, {
        action: 'pricing.rule_created',
        entityType: 'pricing_rule',
        entityId: row.id,
        metadata: { name: row.name, type: row.type, adjustmentPercent: input.adjustmentPercent },
      });
      return toRule(row);
    });
  }

  updateRule(principal: Principal, id: string, input: PricingRuleInput): Promise<PricingRuleInfo> {
    requireBranchReach(principal, input.branchId);
    return this.tenantDb.run(async (tx, tenantId) => {
      const existing = await tx.pricingRule.findFirst({ where: { tenantId, id } });
      if (!existing) throw notFound('pricing rule');
      requireBranchReach(principal, existing.branchId);
      await requireScope(tx, tenantId, input);
      await tx.pricingRule.updateMany({ where: { tenantId, id }, data: this.ruleData(input) });
      await this.audit.record(tx, {
        action: 'pricing.rule_updated',
        entityType: 'pricing_rule',
        entityId: id,
        metadata: {
          name: input.name,
          type: input.type,
          adjustmentPercent: input.adjustmentPercent,
          previousPercent: amount(existing.adjustmentPercent),
          isActive: input.isActive,
        },
      });
      const row = await tx.pricingRule.findFirstOrThrow({
        where: { tenantId, id },
        include: ruleInclude,
      });
      return toRule(row);
    });
  }

  removeRule(principal: Principal, id: string): Promise<void> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const existing = await tx.pricingRule.findFirst({ where: { tenantId, id } });
      if (!existing) throw notFound('pricing rule');
      requireBranchReach(principal, existing.branchId);
      await tx.pricingRule.deleteMany({ where: { tenantId, id } });
      await this.audit.record(tx, {
        action: 'pricing.rule_deleted',
        entityType: 'pricing_rule',
        entityId: id,
        metadata: { name: existing.name, type: existing.type },
      });
    });
  }

  private ruleData(input: PricingRuleInput) {
    return {
      name: input.name,
      type: input.type,
      categoryId: input.categoryId,
      productId: input.productId,
      branchId: input.branchId,
      conditions: asJson(input.conditions),
      adjustmentPercent: new Prisma.Decimal(input.adjustmentPercent),
      priority: input.priority,
      isActive: input.isActive,
    };
  }

  // --- Add-ons -----------------------------------------------------------------------

  listAddOns(query: AddOnQuery): Promise<AddOnInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      let where: Prisma.AddOnWhereInput = { tenantId };
      if (query.productId) {
        const product = await loadPricedProduct(tx, tenantId, query.productId);
        if (!product) throw notFound('product');
        where = { tenantId, isActive: true, ...appliesToProduct(product) };
      }
      const rows = await tx.addOn.findMany({
        where,
        include: addOnInclude,
        orderBy: [{ name: 'asc' }],
      });
      return rows.map(toAddOn);
    });
  }

  createAddOn(principal: Principal, input: AddOnInput): Promise<AddOnInfo> {
    requireAllBranches(principal);
    return this.tenantDb.run(async (tx, tenantId) => {
      await requireScope(tx, tenantId, input);
      await this.requireFreeAddOnName(tx, tenantId, input.name, null);
      const row = await tx.addOn.create({
        data: { tenantId, ...input, amount: new Prisma.Decimal(input.amount) },
        include: addOnInclude,
      });
      await this.audit.record(tx, {
        action: 'pricing.add_on_created',
        entityType: 'add_on',
        entityId: row.id,
        metadata: { name: row.name, pricingType: row.pricingType, amount: input.amount },
      });
      return toAddOn(row);
    });
  }

  updateAddOn(principal: Principal, id: string, input: AddOnInput): Promise<AddOnInfo> {
    requireAllBranches(principal);
    return this.tenantDb.run(async (tx, tenantId) => {
      const existing = await tx.addOn.findFirst({ where: { tenantId, id } });
      if (!existing) throw notFound('add-on');
      await requireScope(tx, tenantId, input);
      await this.requireFreeAddOnName(tx, tenantId, input.name, id);
      await tx.addOn.updateMany({
        where: { tenantId, id },
        data: { ...input, amount: new Prisma.Decimal(input.amount) },
      });
      await this.audit.record(tx, {
        action: 'pricing.add_on_updated',
        entityType: 'add_on',
        entityId: id,
        metadata: {
          name: input.name,
          amount: input.amount,
          previousAmount: amount(existing.amount),
          isActive: input.isActive,
        },
      });
      const row = await tx.addOn.findFirstOrThrow({
        where: { tenantId, id },
        include: addOnInclude,
      });
      return toAddOn(row);
    });
  }

  removeAddOn(principal: Principal, id: string): Promise<void> {
    requireAllBranches(principal);
    return this.tenantDb.run(async (tx, tenantId) => {
      const existing = await tx.addOn.findFirst({ where: { tenantId, id } });
      if (!existing) throw notFound('add-on');
      await tx.addOn.deleteMany({ where: { tenantId, id } });
      await this.audit.record(tx, {
        action: 'pricing.add_on_deleted',
        entityType: 'add_on',
        entityId: id,
        metadata: { name: existing.name },
      });
    });
  }

  private async requireFreeAddOnName(
    tx: TenantTx,
    tenantId: string,
    name: string,
    exceptId: string | null,
  ) {
    const taken = await tx.addOn.count({
      where: {
        tenantId,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { NOT: { id: exceptId } } : {}),
      },
    });
    if (taken) throw conflict('Another add-on already has this name.');
  }

  // --- Discount codes ------------------------------------------------------------------

  listDiscounts(): Promise<DiscountCodeInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const rows = await tx.discount.findMany({ where: { tenantId }, orderBy: [{ code: 'asc' }] });
      return rows.map(toDiscount);
    });
  }

  createDiscount(principal: Principal, input: DiscountCodeInput): Promise<DiscountCodeInfo> {
    requireAllBranches(principal);
    return this.tenantDb.run(async (tx, tenantId) => {
      if (await tx.discount.count({ where: { tenantId, code: input.code } })) {
        throw conflict('This code already exists.');
      }
      const row = await tx.discount.create({
        data: { tenantId, ...this.discountData(input) },
      });
      await this.audit.record(tx, {
        action: 'pricing.discount_created',
        entityType: 'discount',
        entityId: row.id,
        metadata: { code: row.code, type: row.type, value: input.value },
      });
      return toDiscount(row);
    });
  }

  updateDiscount(
    principal: Principal,
    id: string,
    input: DiscountCodeInput,
  ): Promise<DiscountCodeInfo> {
    requireAllBranches(principal);
    return this.tenantDb.run(async (tx, tenantId) => {
      const existing = await tx.discount.findFirst({ where: { tenantId, id } });
      if (!existing) throw notFound('discount code');
      if (
        input.code !== existing.code &&
        (await tx.discount.count({ where: { tenantId, code: input.code } }))
      ) {
        throw conflict('This code already exists.');
      }
      if (input.maxUses !== null && input.maxUses < existing.usedCount) {
        throw invalid('maxUses', `This code has already been used ${existing.usedCount} times`);
      }
      await tx.discount.updateMany({ where: { tenantId, id }, data: this.discountData(input) });
      await this.audit.record(tx, {
        action: 'pricing.discount_updated',
        entityType: 'discount',
        entityId: id,
        metadata: {
          code: input.code,
          value: input.value,
          previousValue: amount(existing.value),
          isActive: input.isActive,
        },
      });
      return toDiscount(await tx.discount.findFirstOrThrow({ where: { tenantId, id } }));
    });
  }

  removeDiscount(principal: Principal, id: string): Promise<void> {
    requireAllBranches(principal);
    return this.tenantDb.run(async (tx, tenantId) => {
      const existing = await tx.discount.findFirst({ where: { tenantId, id } });
      if (!existing) throw notFound('discount code');
      if (existing.usedCount > 0) {
        throw conflict('This code has been used. Deactivate it instead of deleting it.');
      }
      await tx.discount.deleteMany({ where: { tenantId, id } });
      await this.audit.record(tx, {
        action: 'pricing.discount_deleted',
        entityType: 'discount',
        entityId: id,
        metadata: { code: existing.code },
      });
    });
  }

  private discountData(input: DiscountCodeInput) {
    return {
      code: input.code,
      description: input.description,
      type: input.type,
      value: new Prisma.Decimal(input.value),
      minSubtotal: input.minSubtotal === null ? null : new Prisma.Decimal(input.minSubtotal),
      maxUses: input.maxUses,
      validFrom: input.validFrom === null ? null : new Date(input.validFrom),
      validTo: input.validTo === null ? null : new Date(input.validTo),
      isActive: input.isActive,
    };
  }
}
