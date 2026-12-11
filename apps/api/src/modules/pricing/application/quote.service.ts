import { Injectable } from '@nestjs/common';
import { Decimal, ZERO } from '@rentflow/database';
import { PricingErrorCodes, type QuoteInfo } from '@rentflow/types';
import type { QuoteInput } from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { invalid, requireBranch } from '../../catalog/application/catalog.support.js';
import { hoursOf } from '../../organization/application/business.service.js';
import {
  NoRateError,
  priceRental,
  type EngineAddOn,
  type EngineDiscountCode,
  type EngineRate,
} from '../domain/pricing-engine.js';
import { blockedWindow, checkPeriod } from '../domain/rental-rules.js';
import { addLocalDays, toLocal } from '../domain/zoned-time.js';
import {
  appliesToProduct,
  dateOnly,
  loadPricedProduct,
  readConditions,
  readTiers,
  toDateColumn,
  type PricedProduct,
} from './pricing.support.js';
import { loadEffectiveRules } from './rental-rules.service.js';

export interface QuoteOptions {
  /**
   * The discount an existing booking was made with. Its dates and use limit
   * are not checked again, so moving the booking does not lose the discount.
   */
  heldDiscountId?: string | null;
}

/**
 * Prices a rental from what is stored. Reads only: a quote changes nothing,
 * and in particular does not use up a discount code.
 */
@Injectable()
export class QuoteService {
  constructor(private readonly tenantDb: TenantDb) {}

  quote(principal: Principal, input: QuoteInput, now = new Date()): Promise<QuoteInfo> {
    return this.tenantDb.run((tx, tenantId) => this.quoteIn(tx, tenantId, principal, input, now));
  }

  /** For callers that are already inside a tenant transaction, such as booking. */
  async quoteIn(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    input: QuoteInput,
    now: Date,
    options: QuoteOptions = {},
  ): Promise<QuoteInfo> {
    const product = await loadPricedProduct(tx, tenantId, input.productId);
    if (!product) throw invalid('productId', 'That product was not found');
    if (product.status === 'ARCHIVED') throw invalid('productId', 'This product is archived');
    const variant = await this.variantOf(tx, tenantId, product.id, input.variantId);
    const branch = await requireBranch(tx, tenantId, principal, input.branchId);

    const tenant = await tx.tenant.findUnique({
      where: { id: tenantId },
      select: {
        currency: true,
        timezone: true,
        businessSettings: { select: { taxRate: true, taxInclusive: true, businessHours: true } },
      },
    });
    if (!tenant) throw invalid('productId', 'That product was not found');
    const branchRow = await tx.branch.findFirst({
      where: { tenantId, id: branch.id },
      select: { timezone: true },
    });
    const timezone = branchRow?.timezone ?? tenant.timezone;
    const start = new Date(input.start);
    const end = new Date(input.end);
    const firstDate = addLocalDays(toLocal(start, timezone).date, -1);
    const lastDate = addLocalDays(toLocal(end, timezone).date, 1);
    const atBranch = { OR: [{ branchId: null }, { branchId: branch.id }] };

    // Pricing rules and discount codes are a plan feature. A business whose
    // plan no longer includes them is priced from its plain rates: the rules
    // stay on record, unused, until the plan includes them again.
    const usesRules = principal.features.has('pricing_rules');
    const [rates, ruleRows, holidayRows, blackoutRows, rules, addOns] = await Promise.all([
      this.ratesFor(tx, tenantId, product.id, variant?.id ?? null, branch.id),
      usesRules
        ? tx.pricingRule.findMany({
            where: { tenantId, isActive: true, AND: [appliesToProduct(product), atBranch] },
          })
        : [],
      tx.holiday.findMany({
        where: {
          tenantId,
          date: { gte: toDateColumn(firstDate), lte: toDateColumn(lastDate) },
          ...atBranch,
        },
        select: { date: true },
      }),
      tx.blackoutDate.findMany({
        where: {
          tenantId,
          startDate: { lte: toDateColumn(lastDate) },
          endDate: { gte: toDateColumn(firstDate) },
          AND: [appliesToProduct(product), atBranch],
        },
        orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
      }),
      loadEffectiveRules(tx, tenantId, product),
      this.addOnsFor(tx, tenantId, product, input.addOns),
    ]);
    const holidays = new Set(holidayRows.map((row) => dateOnly(row.date)));
    const heldDiscountId = options.heldDiscountId ?? null;
    // A booking that already holds a code keeps it; no new code is taken without the feature.
    const code =
      usesRules || heldDiscountId !== null
        ? await this.discountFor(tx, tenantId, input.discountCode, now, heldDiscountId)
        : { usable: null, message: input.discountCode ? 'This code is not valid.' : null };

    let priced;
    try {
      priced = priceRental({
        currency: tenant.currency,
        timezone,
        start,
        end,
        quantity: input.quantity,
        rates,
        rules: ruleRows.map((row) => ({
          id: row.id,
          name: row.name,
          type: row.type,
          conditions: readConditions(row.conditions),
          percent: row.adjustmentPercent,
          priority: row.priority,
        })),
        holidays,
        customerTag: input.customerTag,
        addOns,
        discountCode: code.usable,
        tax: {
          rate: tenant.businessSettings?.taxRate ?? ZERO,
          inclusive: tenant.businessSettings?.taxInclusive ?? true,
        },
        deposit: { type: rules.depositType, value: new Decimal(rules.depositValue) },
      });
    } catch (error) {
      if (error instanceof NoRateError) {
        throw new AppException(
          422,
          PricingErrorCodes.NO_RATE,
          'This product has no rate for this branch yet. Add a rate before quoting it.',
        );
      }
      throw error;
    }

    const blocked = blockedWindow(rules, start, end);
    return {
      product: { id: product.id, name: product.name },
      variant,
      branch,
      start: start.toISOString(),
      end: end.toISOString(),
      timezone,
      breakdown: priced.breakdown,
      issues: checkPeriod({
        rules,
        start,
        end,
        now,
        timezone,
        businessHours: hoursOf(tenant.businessSettings?.businessHours),
        holidays,
        blackouts: blackoutRows.map((row) => ({
          startDate: dateOnly(row.startDate),
          endDate: dateOnly(row.endDate),
          reason: row.reason,
        })),
      }),
      blockedFrom: blocked.from.toISOString(),
      blockedUntil: blocked.until.toISOString(),
      discountCodeMessage:
        code.message ??
        (priced.discountCodeBelowMinimum && code.usable?.minSubtotal
          ? `This code needs a rental charge of at least ${code.usable.minSubtotal.toFixed(2)}.`
          : null),
    };
  }

  private async variantOf(
    tx: TenantTx,
    tenantId: string,
    productId: string,
    variantId: string | null,
  ): Promise<{ id: string; name: string } | null> {
    if (variantId === null) return null;
    const variant = await tx.productVariant.findFirst({
      where: { tenantId, productId, id: variantId },
      select: { id: true, name: true },
    });
    if (!variant) throw invalid('variantId', 'That variant does not belong to this product');
    return variant;
  }

  /**
   * The most specific group of rates wins as a whole: variant at this branch,
   * then the variant anywhere, then the product at this branch, then the
   * product anywhere. Groups are never mixed.
   */
  private async ratesFor(
    tx: TenantTx,
    tenantId: string,
    productId: string,
    variantId: string | null,
    branchId: string,
  ): Promise<EngineRate[]> {
    const rows = await tx.rentalRate.findMany({
      where: {
        tenantId,
        productId,
        AND: [
          { OR: [{ variantId: null }, ...(variantId ? [{ variantId }] : [])] },
          { OR: [{ branchId: null }, { branchId }] },
        ],
      },
    });
    const groups: [string | null, string | null][] = [
      [variantId, branchId],
      [variantId, null],
      [null, branchId],
      [null, null],
    ];
    for (const [variant, branch] of groups) {
      const group = rows.filter((row) => row.variantId === variant && row.branchId === branch);
      if (group.length > 0) {
        return group.map((row) => ({
          unit: row.unit,
          amount: row.amount,
          tiers: readTiers(row.tiers).map((tier) => ({
            fromUnits: tier.fromUnits,
            amount: new Decimal(tier.amount),
          })),
        }));
      }
    }
    return [];
  }

  /** Mandatory fees that apply, then the add-ons the caller chose. */
  private async addOnsFor(
    tx: TenantTx,
    tenantId: string,
    product: PricedProduct,
    chosen: QuoteInput['addOns'],
  ): Promise<EngineAddOn[]> {
    const rows = await tx.addOn.findMany({
      where: { tenantId, isActive: true, ...appliesToProduct(product) },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    const quantities = new Map(chosen.map((item) => [item.addOnId, item.quantity]));
    chosen.forEach((item, index) => {
      const row = rows.find((candidate) => candidate.id === item.addOnId);
      if (!row) throw invalid(`addOns.${index}.addOnId`, 'This add-on is not offered here');
    });
    return rows
      .filter((row) => row.isMandatory || quantities.has(row.id))
      .map((row) => ({
        id: row.id,
        name: row.name,
        pricingType: row.pricingType,
        amount: row.amount,
        isMandatory: row.isMandatory,
        quantity: row.isMandatory ? 1 : (quantities.get(row.id) ?? 1),
      }));
  }

  private async discountFor(
    tx: TenantTx,
    tenantId: string,
    code: string | null,
    now: Date,
    heldDiscountId: string | null,
  ): Promise<{ usable: EngineDiscountCode | null; message: string | null }> {
    if (!code) return { usable: null, message: null };
    const refuse = (message: string) => ({ usable: null, message });
    const row = await tx.discount.findFirst({ where: { tenantId, code } });
    // One message for unknown and switched-off codes, so codes cannot be probed.
    if (!row || !row.isActive) return refuse('This code is not valid.');
    // A booking that already holds the code keeps it when it is re-priced.
    if (row.id !== heldDiscountId) {
      if (row.validFrom && now < row.validFrom) return refuse('This code is not active yet.');
      if (row.validTo && now >= row.validTo) return refuse('This code has expired.');
      if (row.maxUses !== null && row.usedCount >= row.maxUses) {
        return refuse('This code has been fully used.');
      }
    }
    return {
      usable: {
        id: row.id,
        code: row.code,
        type: row.type,
        value: row.value,
        minSubtotal: row.minSubtotal,
      },
      message: null,
    };
  }
}
