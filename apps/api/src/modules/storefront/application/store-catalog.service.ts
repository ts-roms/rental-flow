import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import {
  WEEKDAYS,
  type BusinessHours,
  type PaginationMeta,
  type StoreAddOn,
  type StoreBranch,
  type StoreCategory,
  type StoreInfo,
  type StoreProductCard,
  type StoreProductDetail,
} from '@rentflow/types';
import { totalPages, type StoreProductQuery } from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { StorageService } from '../../../common/storage/storage.service.js';
import { applicableDefinitions, readValues } from '../../catalog/application/catalog.support.js';
import { hoursOf } from '../../organization/application/business.service.js';
import { PaymentProviders } from '../../payments/providers/payment-providers.js';
import { loadPricedProduct } from '../../pricing/application/pricing.support.js';
import { loadEffectiveRules } from '../../pricing/application/rental-rules.service.js';
import { displayAttribute, imagePath, lowestPrice, summarize } from '../domain/storefront.js';
import { storeNotFound, type Store } from './store-access.service.js';

const branchSelect = {
  id: true,
  name: true,
  addressLine: true,
  city: true,
  province: true,
  phone: true,
  timezone: true,
} as const;

type BranchRow = Prisma.BranchGetPayload<{ select: typeof branchSelect }>;

const toBranch = (row: BranchRow, fallbackTimezone: string): StoreBranch => ({
  id: row.id,
  name: row.name,
  addressLine: row.addressLine,
  city: row.city,
  province: row.province,
  phone: row.phone,
  timezone: row.timezone ?? fallbackTimezone,
});

/** Products a visitor may see: active, in an active category. */
const visible = (tenantId: string): Prisma.RentalProductWhereInput => ({
  tenantId,
  status: 'ACTIVE',
  category: { status: 'ACTIVE' },
});

/** Products that have something to rent at a branch. */
const atBranch = (branchId: string): Prisma.RentalProductWhereInput => ({
  OR: [
    { assets: { some: { branchId, operationalStatus: 'AVAILABLE' } } },
    { resources: { some: { branchId, status: 'ACTIVE' } } },
    { balances: { some: { branchId, quantityTotal: { gt: 0 } } } },
  ],
});

const cardSelect = {
  id: true,
  slug: true,
  name: true,
  description: true,
  inventoryModel: true,
  category: { select: { id: true, slug: true, name: true } },
  rates: {
    where: { branchId: null },
    select: { unit: true, amount: true },
  },
  images: {
    where: { status: 'READY' },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    take: 1,
    select: { id: true },
  },
} satisfies Prisma.RentalProductSelect;

type CardRow = Prisma.RentalProductGetPayload<{ select: typeof cardSelect }>;

/**
 * What anyone may read about a business: its profile, catalogue and pictures.
 * Nothing here depends on who is asking, and nothing private is returned:
 * no stock counts, asset identities, costs, or staff names.
 */
@Injectable()
export class StoreCatalogService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly storage: StorageService,
    private readonly providers: PaymentProviders,
  ) {}

  info(store: Store): Promise<StoreInfo> {
    return this.tenantDb.runAs(store.id, async (tx, tenantId) => {
      const [settings, branches, categories, counts, pictures] = await Promise.all([
        tx.businessSettings.findUnique({ where: { tenantId } }),
        tx.branch.findMany({
          where: { tenantId, status: 'ACTIVE' },
          select: branchSelect,
          orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
        }),
        tx.rentalCategory.findMany({
          where: { tenantId, status: 'ACTIVE' },
          select: { id: true, slug: true, name: true, description: true, parentId: true },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        }),
        tx.rentalProduct.groupBy({
          by: ['categoryId'],
          where: visible(tenantId),
          _count: { _all: true },
        }),
        tx.storeImage.findMany({
          where: { tenantId, status: 'READY', kind: { in: ['LOGO', 'BANNER'] } },
          select: { id: true, kind: true },
          orderBy: { createdAt: 'desc' },
        }),
      ]);
      const countOf = new Map(counts.map((row) => [row.categoryId, row._count._all]));
      const listed: StoreCategory[] = categories.map((category) => ({
        ...category,
        productCount: countOf.get(category.id) ?? 0,
      }));
      // A category is worth showing when it, or one below it, has something in it.
      const parentsWithProducts = new Set(
        listed.filter((category) => category.productCount > 0).map((category) => category.parentId),
      );
      const hours = hoursOf(settings?.businessHours);
      const picture = (kind: 'LOGO' | 'BANNER') => {
        const found = pictures.find((row) => row.kind === kind);
        return found ? imagePath(store.slug, found.id) : null;
      };
      return {
        slug: store.slug,
        name: store.name,
        tagline: settings?.storefrontTagline ?? '',
        about: settings?.storefrontAbout ?? '',
        currency: store.currency,
        timezone: store.timezone,
        contactEmail: settings?.contactEmail ?? '',
        contactPhone: settings?.contactPhone ?? '',
        addressLine: settings?.addressLine ?? '',
        city: settings?.city ?? '',
        province: settings?.province ?? '',
        businessHours: Object.fromEntries(
          WEEKDAYS.map((day) => [day, hours[day]]),
        ) as BusinessHours,
        bookingPolicy: settings?.bookingPolicy ?? '',
        rentalPolicy: settings?.rentalPolicy ?? '',
        cancellationPolicy: settings?.cancellationPolicy ?? '',
        logoPath: picture('LOGO'),
        bannerPath: picture('BANNER'),
        onlineBooking: store.canBook,
        onlinePayment: store.canBook && this.providers.active() !== null,
        branches: branches.map((row) => toBranch(row, store.timezone)),
        categories: listed.filter(
          (category) => category.productCount > 0 || parentsWithProducts.has(category.id),
        ),
      };
    });
  }

  products(
    store: Store,
    query: StoreProductQuery,
  ): Promise<{ items: StoreProductCard[]; pagination: PaginationMeta }> {
    return this.tenantDb.runAs(store.id, async (tx, tenantId) => {
      const filters: Prisma.RentalProductWhereInput[] = [visible(tenantId)];
      if (query.category) {
        const category = await tx.rentalCategory.findFirst({
          where: { tenantId, slug: query.category, status: 'ACTIVE' },
          select: { id: true, children: { where: { status: 'ACTIVE' }, select: { id: true } } },
        });
        // An unknown category has nothing in it; it is not an error to look.
        const ids = category ? [category.id, ...category.children.map((child) => child.id)] : [];
        filters.push({ categoryId: { in: ids } });
      }
      if (query.branchId) filters.push(atBranch(query.branchId));
      if (query.q) {
        const contains = { contains: query.q, mode: 'insensitive' as const };
        filters.push({ OR: [{ name: contains }, { description: contains }] });
      }
      const where: Prisma.RentalProductWhereInput = { AND: filters };

      // Sorting by price needs the lowest rate, which is not a column. The
      // catalogue of one business is small, so the order is worked out here
      // and only the page asked for is loaded in full.
      const light = await tx.rentalProduct.findMany({
        where,
        select: {
          id: true,
          name: true,
          createdAt: true,
          rates: { where: { branchId: null }, select: { amount: true } },
        },
      });
      const priceOf = (row: (typeof light)[number]): number | null => {
        const lowest = lowestPrice(row.rates);
        return lowest ? Number(lowest.amount.toFixed(2)) : null;
      };
      const byName = (a: (typeof light)[number], b: (typeof light)[number]) =>
        a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
      const sorted = [...light].sort((a, b) => {
        if (query.sort === 'newest') {
          return b.createdAt.getTime() - a.createdAt.getTime() || byName(a, b);
        }
        if (query.sort === 'price_asc' || query.sort === 'price_desc') {
          const [left, right] = [priceOf(a), priceOf(b)];
          // Products without a price go last whichever way prices run.
          if (left === null || right === null) {
            return left === right ? byName(a, b) : left === null ? 1 : -1;
          }
          return (query.sort === 'price_asc' ? left - right : right - left) || byName(a, b);
        }
        return byName(a, b);
      });
      const pageIds = sorted
        .slice((query.page - 1) * query.pageSize, query.page * query.pageSize)
        .map((row) => row.id);
      const rows = await tx.rentalProduct.findMany({
        where: { tenantId, id: { in: pageIds } },
        select: cardSelect,
      });
      const byId = new Map(rows.map((row) => [row.id, row]));
      return {
        items: pageIds.flatMap((id) => {
          const row = byId.get(id);
          return row ? [this.toCard(store, row)] : [];
        }),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total: sorted.length,
          totalPages: totalPages(sorted.length, query.pageSize),
        },
      };
    });
  }

  product(store: Store, slug: string): Promise<StoreProductDetail> {
    return this.tenantDb.runAs(store.id, async (tx, tenantId) => {
      const row = await tx.rentalProduct.findFirst({
        where: { ...visible(tenantId), slug },
        select: {
          ...cardSelect,
          attributes: true,
          categoryId: true,
          variants: {
            where: { isActive: true },
            select: { id: true, name: true },
            orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          },
          images: {
            where: { status: 'READY' },
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
            select: { id: true, altText: true },
          },
          rates: {
            where: { branchId: null, variantId: null },
            select: { unit: true, amount: true },
            orderBy: { amount: 'asc' },
          },
        },
      });
      if (!row) throw storeNotFound();
      const priced = await loadPricedProduct(tx, tenantId, row.id);
      if (!priced) throw storeNotFound();
      const [definitions, rules, addOns, branches] = await Promise.all([
        applicableDefinitions(tx, tenantId, row.categoryId),
        loadEffectiveRules(tx, tenantId, priced),
        this.addOnsFor(tx, tenantId, priced),
        tx.branch.findMany({
          where: {
            tenantId,
            status: 'ACTIVE',
            OR: [
              { assets: { some: { productId: row.id, operationalStatus: 'AVAILABLE' } } },
              { resources: { some: { productId: row.id, status: 'ACTIVE' } } },
              { balances: { some: { productId: row.id, quantityTotal: { gt: 0 } } } },
            ],
          },
          select: branchSelect,
          orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
        }),
      ]);
      const values = readValues(row.attributes);
      return {
        ...this.toCard(store, { ...row, images: row.images.slice(0, 1) }),
        description: row.description,
        attributes: definitions
          .filter((definition) => definition.scope === 'PRODUCT')
          .flatMap((definition) => {
            const shown = displayAttribute(definition, values[definition.key]);
            return shown ? [shown] : [];
          }),
        variants: row.variants,
        images: row.images.map((image) => ({
          id: image.id,
          path: imagePath(store.slug, image.id),
          altText: image.altText,
        })),
        prices: row.rates.map((rate) => ({ unit: rate.unit, amount: rate.amount.toFixed(2) })),
        addOns,
        branches: branches.map((branch) => toBranch(branch, store.timezone)),
        rules: {
          minDurationMinutes: rules.minDurationMinutes,
          maxDurationMinutes: rules.maxDurationMinutes,
          durationStepMinutes: rules.durationStepMinutes,
          minLeadMinutes: rules.minLeadMinutes,
          maxAdvanceDays: rules.maxAdvanceDays,
          withinBusinessHours: rules.withinBusinessHours,
          extensionAllowed: rules.extensionAllowed,
          cancellationTiers: rules.cancellationTiers,
        },
      };
    });
  }

  /** A short-lived link to a published picture. */
  async imageUrl(store: Store, imageId: string): Promise<string> {
    const image = await this.tenantDb.runAs(store.id, (tx, tenantId) =>
      tx.storeImage.findFirst({
        where: {
          tenantId,
          id: imageId,
          status: 'READY',
          // A picture of a product that is no longer shown is not shown either.
          OR: [{ productId: null }, { product: { status: 'ACTIVE' } }],
        },
        select: { storageKey: true, mimeType: true },
      }),
    );
    if (!image) throw storeNotFound();
    const signed = await this.storage.signView(image.storageKey, image.mimeType);
    return signed.url;
  }

  private async addOnsFor(
    tx: TenantTx,
    tenantId: string,
    product: { id: string; categoryIds: string[] },
  ): Promise<StoreAddOn[]> {
    const rows = await tx.addOn.findMany({
      where: {
        tenantId,
        isActive: true,
        OR: [
          { productId: product.id },
          { productId: null, categoryId: { in: product.categoryIds } },
          { productId: null, categoryId: null },
        ],
      },
      orderBy: [{ isMandatory: 'desc' }, { name: 'asc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      pricingType: row.pricingType,
      amount: row.amount.toFixed(2),
      mandatory: row.isMandatory,
    }));
  }

  private toCard(store: Store, row: CardRow): StoreProductCard {
    const lowest = lowestPrice(row.rates);
    const picture = row.images[0];
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      summary: summarize(row.description),
      category: row.category,
      inventoryModel: row.inventoryModel,
      imagePath: picture ? imagePath(store.slug, picture.id) : null,
      fromPrice: lowest ? { unit: lowest.unit, amount: lowest.amount.toFixed(2) } : null,
    };
  }
}
