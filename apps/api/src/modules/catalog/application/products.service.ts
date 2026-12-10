import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import type {
  InventoryModel,
  PaginationMeta,
  ProductDetail,
  ProductLinkInfo,
  ProductStock,
  ProductSummary,
} from '@rentflow/types';
import {
  PRODUCT_SORT_FIELDS,
  parseSort,
  totalPages,
  type ProductInput,
  type ProductLinksInput,
  type ProductQuery,
  type ProductStatusInput,
  type VariantInput,
} from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  applicableDefinitions,
  asJson,
  branchScope,
  checkAttributes,
  conflict,
  inUse,
  invalid,
  money,
  notFound,
  readValues,
  uniqueSlug,
} from './catalog.support.js';

const MAX_VARIANTS_PER_PRODUCT = 200;

const summaryInclude = {
  category: { select: { id: true, name: true } },
  _count: { select: { variants: true } },
} as const;

type SummaryRow = Prisma.RentalProductGetPayload<{ include: typeof summaryInclude }>;

const NO_STOCK: ProductStock = { total: 0, available: 0 };

@Injectable()
export class ProductsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  list(
    principal: Principal,
    query: ProductQuery,
  ): Promise<{ items: ProductSummary[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      // A category filter includes the category's subcategories.
      const categoryIds = query.categoryId
        ? [
            query.categoryId,
            ...(
              await tx.rentalCategory.findMany({
                where: { tenantId, parentId: query.categoryId },
                select: { id: true },
              })
            ).map((child) => child.id),
          ]
        : undefined;
      const where: Prisma.RentalProductWhereInput = {
        tenantId,
        ...(categoryIds ? { categoryId: { in: categoryIds } } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.inventoryModel ? { inventoryModel: query.inventoryModel } : {}),
        ...(query.q
          ? {
              OR: [
                { name: { contains: query.q, mode: 'insensitive' } },
                { sku: { contains: query.q, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const sort = parseSort(query.sort, PRODUCT_SORT_FIELDS);
      const orderBy: Prisma.RentalProductOrderByWithRelationInput[] = [
        ...sort.map((term) => ({ [term.field]: term.direction })),
        ...(sort.length === 0 ? [{ name: 'asc' as const }] : []),
        { id: 'asc' },
      ];
      const [total, rows] = await Promise.all([
        tx.rentalProduct.count({ where }),
        tx.rentalProduct.findMany({
          where,
          include: summaryInclude,
          orderBy,
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      const stock = await this.stockFor(tx, tenantId, principal, rows);
      return {
        items: rows.map((row) => this.toSummary(row, stock.get(row.id) ?? NO_STOCK)),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: totalPages(total, query.pageSize),
        },
      };
    });
  }

  get(principal: Principal, id: string): Promise<ProductDetail> {
    return this.tenantDb.run((tx, tenantId) => this.detail(tx, tenantId, principal, id));
  }

  create(principal: Principal, input: ProductInput): Promise<ProductDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const id = await this.createIn(tx, tenantId, input);
      return this.detail(tx, tenantId, principal, id);
    });
  }

  /** Creates a product inside an open transaction. Shared with the importer. */
  async createIn(tx: TenantTx, tenantId: string, input: ProductInput): Promise<string> {
    const category = await tx.rentalCategory.findFirst({
      where: { tenantId, id: input.categoryId },
      select: { status: true },
    });
    if (!category) throw invalid('categoryId', 'That category was not found');
    if (category.status === 'ARCHIVED') throw invalid('categoryId', 'This category is archived');
    if (input.sku && (await this.skuTaken(tx, tenantId, input.sku))) {
      throw invalid('sku', 'Another product or variant already uses this SKU');
    }
    const definitions = await applicableDefinitions(tx, tenantId, input.categoryId);
    const attributes = checkAttributes(definitions, 'PRODUCT', input.attributes);
    const row = await tx.rentalProduct.create({
      data: {
        tenantId,
        categoryId: input.categoryId,
        slug: await uniqueSlug(
          input.name,
          'product',
          async (slug) => (await tx.rentalProduct.count({ where: { tenantId, slug } })) > 0,
        ),
        sku: input.sku,
        name: input.name,
        description: input.description,
        inventoryModel: input.inventoryModel,
        replacementValue: input.replacementValue,
        attributes: asJson(attributes),
      },
    });
    await this.audit.record(tx, {
      action: 'product.created',
      entityType: 'product',
      entityId: row.id,
      metadata: { name: row.name, sku: row.sku, inventoryModel: row.inventoryModel },
    });
    return row.id;
  }

  update(principal: Principal, id: string, input: ProductInput): Promise<ProductDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.require(tx, tenantId, id);
      const stocked = await this.hasStock(tx, tenantId, id);

      if (input.inventoryModel !== current.inventoryModel) {
        if (stocked) {
          throw invalid(
            'inventoryModel',
            'This cannot change once the product has assets, stock, or resources',
          );
        }
        if (
          input.inventoryModel === 'RESOURCE' &&
          (await tx.productVariant.count({ where: { tenantId, productId: id } })) > 0
        ) {
          throw invalid('inventoryModel', 'Remove the variants first: resources have none');
        }
      }
      if (input.categoryId !== current.categoryId) {
        const category = await tx.rentalCategory.findFirst({
          where: { tenantId, id: input.categoryId },
          select: { status: true },
        });
        if (!category) throw invalid('categoryId', 'That category was not found');
        if (category.status === 'ARCHIVED')
          throw invalid('categoryId', 'This category is archived');
        // Assets and resources carry values for the old category's attributes.
        if (current.inventoryModel !== 'QUANTITY' && stocked) {
          throw invalid(
            'categoryId',
            'The category cannot change once assets or resources are registered',
          );
        }
      }
      if (
        input.sku &&
        input.sku !== current.sku &&
        (await this.skuTaken(tx, tenantId, input.sku))
      ) {
        throw invalid('sku', 'Another product or variant already uses this SKU');
      }
      const definitions = await applicableDefinitions(tx, tenantId, input.categoryId);
      const attributes = checkAttributes(definitions, 'PRODUCT', input.attributes);

      await tx.rentalProduct.updateMany({
        where: { tenantId, id },
        data: {
          categoryId: input.categoryId,
          sku: input.sku,
          name: input.name,
          description: input.description,
          inventoryModel: input.inventoryModel,
          replacementValue: input.replacementValue,
          attributes: asJson(attributes),
        },
      });
      await this.audit.record(tx, {
        action: 'product.updated',
        entityType: 'product',
        entityId: id,
        metadata: { name: input.name },
      });
      return this.detail(tx, tenantId, principal, id);
    });
  }

  updateStatus(
    principal: Principal,
    id: string,
    input: ProductStatusInput,
  ): Promise<ProductDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.require(tx, tenantId, id);
      if (current.status !== input.status) {
        await tx.rentalProduct.updateMany({
          where: { tenantId, id },
          data: { status: input.status },
        });
        await this.audit.record(tx, {
          action: 'product.status_changed',
          entityType: 'product',
          entityId: id,
          metadata: { from: current.status, to: input.status },
        });
      }
      return this.detail(tx, tenantId, principal, id);
    });
  }

  remove(id: string): Promise<void> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.require(tx, tenantId, id);
      const [stocked, movements] = await Promise.all([
        this.hasStock(tx, tenantId, id),
        tx.inventoryMovement.count({ where: { tenantId, productId: id } }),
      ]);
      if (stocked || movements > 0) {
        throw inUse(
          'This product has inventory history, so it cannot be deleted. Archive it instead.',
        );
      }
      await tx.rentalProduct.deleteMany({ where: { tenantId, id } });
      await this.audit.record(tx, {
        action: 'product.deleted',
        entityType: 'product',
        entityId: id,
        metadata: { name: current.name, sku: current.sku },
      });
    });
  }

  // --- Variants -------------------------------------------------------------------

  createVariant(
    principal: Principal,
    productId: string,
    input: VariantInput,
  ): Promise<ProductDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const product = await this.require(tx, tenantId, productId);
      if (product.inventoryModel === 'RESOURCE') {
        throw conflict('Products booked by time have no variants. Add resources instead.');
      }
      const existing = await tx.productVariant.count({ where: { tenantId, productId } });
      if (existing >= MAX_VARIANTS_PER_PRODUCT) {
        throw conflict(`A product can have at most ${MAX_VARIANTS_PER_PRODUCT} variants.`);
      }
      // Stock recorded before any variant existed has no variant to belong to.
      if (existing === 0 && (await this.hasStock(tx, tenantId, productId))) {
        throw conflict(
          'This product already has assets or stock without a variant. Variants must be added before stock.',
        );
      }
      await this.assertVariantFree(tx, tenantId, productId, input, null);
      const row = await tx.productVariant.create({ data: { tenantId, productId, ...input } });
      await this.audit.record(tx, {
        action: 'product.variant_created',
        entityType: 'product',
        entityId: productId,
        metadata: { variantId: row.id, name: row.name },
      });
      return this.detail(tx, tenantId, principal, productId);
    });
  }

  updateVariant(
    principal: Principal,
    productId: string,
    variantId: string,
    input: VariantInput,
  ): Promise<ProductDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await tx.productVariant.findFirst({
        where: { tenantId, productId, id: variantId },
      });
      if (!current) throw notFound('variant');
      await this.assertVariantFree(tx, tenantId, productId, input, current);
      await tx.productVariant.updateMany({ where: { tenantId, id: variantId }, data: input });
      await this.audit.record(tx, {
        action: 'product.variant_updated',
        entityType: 'product',
        entityId: productId,
        metadata: { variantId, name: input.name },
      });
      return this.detail(tx, tenantId, principal, productId);
    });
  }

  removeVariant(
    principal: Principal,
    productId: string,
    variantId: string,
  ): Promise<ProductDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await tx.productVariant.findFirst({
        where: { tenantId, productId, id: variantId },
      });
      if (!current) throw notFound('variant');
      const [assets, balances, movements] = await Promise.all([
        tx.asset.count({ where: { tenantId, variantId } }),
        tx.inventoryBalance.count({ where: { tenantId, variantId } }),
        tx.inventoryMovement.count({ where: { tenantId, variantId } }),
      ]);
      if (assets + balances + movements > 0) {
        throw inUse('This variant has inventory history. Make it inactive instead of deleting it.');
      }
      await tx.productVariant.deleteMany({ where: { tenantId, id: variantId } });
      await this.audit.record(tx, {
        action: 'product.variant_deleted',
        entityType: 'product',
        entityId: productId,
        metadata: { variantId, name: current.name },
      });
      return this.detail(tx, tenantId, principal, productId);
    });
  }

  // --- Bundles, accessories, add-ons ---------------------------------------------------

  setLinks(
    principal: Principal,
    productId: string,
    input: ProductLinksInput,
  ): Promise<ProductDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await this.require(tx, tenantId, productId);
      const linkedIds = [...new Set(input.links.map((link) => link.linkedProductId))];
      if (linkedIds.includes(productId)) {
        throw invalid('links', 'A product cannot be linked to itself');
      }
      const found = await tx.rentalProduct.findMany({
        where: { tenantId, id: { in: linkedIds } },
        select: { id: true, name: true },
      });
      if (found.length !== linkedIds.length)
        throw invalid('links', 'A linked product was not found');

      // Bundles do not nest: availability of a bundle is the availability of
      // its components, and one level keeps that calculation exact.
      const componentIds = input.links
        .filter((link) => link.type === 'BUNDLE_COMPONENT')
        .map((link) => link.linkedProductId);
      if (componentIds.length > 0) {
        const [nested, usedAsComponent] = await Promise.all([
          tx.productLink.findFirst({
            where: { tenantId, type: 'BUNDLE_COMPONENT', productId: { in: componentIds } },
            select: { product: { select: { name: true } } },
          }),
          tx.productLink.count({
            where: { tenantId, type: 'BUNDLE_COMPONENT', linkedProductId: productId },
          }),
        ]);
        if (nested) {
          throw invalid(
            'links',
            `"${nested.product.name}" is itself a bundle and cannot be a component`,
          );
        }
        if (usedAsComponent > 0) {
          throw invalid(
            'links',
            'This product is a component of another bundle, so it cannot be a bundle',
          );
        }
      }

      await tx.productLink.deleteMany({ where: { tenantId, productId } });
      if (input.links.length > 0) {
        await tx.productLink.createMany({
          data: input.links.map((link) => ({ tenantId, productId, ...link })),
        });
      }
      await this.audit.record(tx, {
        action: 'product.links_updated',
        entityType: 'product',
        entityId: productId,
        metadata: { count: input.links.length },
      });
      return this.detail(tx, tenantId, principal, productId);
    });
  }

  // --- Internals -------------------------------------------------------------------

  private async require(tx: TenantTx, tenantId: string, id: string) {
    const row = await tx.rentalProduct.findFirst({ where: { tenantId, id } });
    if (!row) throw notFound('product');
    return row;
  }

  /** SKUs are one namespace across products and variants: a scan must find one thing. */
  async skuTaken(tx: TenantTx, tenantId: string, sku: string): Promise<boolean> {
    const [products, variants] = await Promise.all([
      tx.rentalProduct.count({ where: { tenantId, sku } }),
      tx.productVariant.count({ where: { tenantId, sku } }),
    ]);
    return products + variants > 0;
  }

  private async assertVariantFree(
    tx: TenantTx,
    tenantId: string,
    productId: string,
    input: VariantInput,
    current: { id: string; sku: string | null } | null,
  ): Promise<void> {
    const sameName = await tx.productVariant.count({
      where: {
        tenantId,
        productId,
        name: { equals: input.name, mode: 'insensitive' },
        ...(current ? { id: { not: current.id } } : {}),
      },
    });
    if (sameName > 0) throw invalid('name', 'This product already has a variant with this name');
    if (input.sku && input.sku !== current?.sku && (await this.skuTaken(tx, tenantId, input.sku))) {
      throw invalid('sku', 'Another product or variant already uses this SKU');
    }
  }

  private async hasStock(tx: TenantTx, tenantId: string, productId: string): Promise<boolean> {
    const [assets, balances, resources] = await Promise.all([
      tx.asset.count({ where: { tenantId, productId } }),
      tx.inventoryBalance.count({ where: { tenantId, productId } }),
      tx.bookableResource.count({ where: { tenantId, productId } }),
    ]);
    return assets + balances + resources > 0;
  }

  /** Stock per product, counting only branches the caller may see. */
  private async stockFor(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    products: readonly { id: string; inventoryModel: InventoryModel }[],
  ): Promise<Map<string, ProductStock>> {
    const result = new Map<string, ProductStock>();
    const ids = (model: InventoryModel) =>
      products.filter((product) => product.inventoryModel === model).map((product) => product.id);
    const scope = branchScope(principal);
    const add = (productId: string, total: number, available: number) => {
      const stock = result.get(productId) ?? { total: 0, available: 0 };
      result.set(productId, {
        total: stock.total + total,
        available: stock.available + available,
      });
    };

    const serialized = ids('SERIALIZED');
    if (serialized.length > 0) {
      const groups = await tx.asset.groupBy({
        by: ['productId', 'operationalStatus'],
        where: { tenantId, productId: { in: serialized }, ...scope },
        _count: { _all: true },
      });
      for (const group of groups) {
        if (group.operationalStatus === 'RETIRED') continue;
        const count = group._count._all;
        add(group.productId, count, group.operationalStatus === 'AVAILABLE' ? count : 0);
      }
    }
    const quantity = ids('QUANTITY');
    if (quantity.length > 0) {
      const groups = await tx.inventoryBalance.groupBy({
        by: ['productId'],
        where: { tenantId, productId: { in: quantity }, ...scope },
        _sum: { quantityTotal: true, quantityUnavailable: true },
      });
      for (const group of groups) {
        const total = group._sum.quantityTotal ?? 0;
        add(group.productId, total, total - (group._sum.quantityUnavailable ?? 0));
      }
    }
    const resource = ids('RESOURCE');
    if (resource.length > 0) {
      const groups = await tx.bookableResource.groupBy({
        by: ['productId', 'status'],
        where: { tenantId, productId: { in: resource }, ...scope },
        _count: { _all: true },
      });
      for (const group of groups) {
        if (group.status === 'INACTIVE') continue;
        const count = group._count._all;
        add(group.productId, count, group.status === 'ACTIVE' ? count : 0);
      }
    }
    return result;
  }

  private toSummary(row: SummaryRow, stock: ProductStock): ProductSummary {
    return {
      id: row.id,
      slug: row.slug,
      sku: row.sku,
      name: row.name,
      status: row.status,
      inventoryModel: row.inventoryModel,
      category: row.category,
      replacementValue: money(row.replacementValue),
      stock,
      variantCount: row._count.variants,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async detail(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    id: string,
  ): Promise<ProductDetail> {
    const row = await tx.rentalProduct.findFirst({
      where: { tenantId, id },
      include: {
        ...summaryInclude,
        variants: { orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] },
        links: {
          include: { linkedProduct: { select: { id: true, name: true, sku: true, status: true } } },
          orderBy: [{ type: 'asc' }, { createdAt: 'asc' }],
        },
      },
    });
    if (!row) throw notFound('product');
    const [definitions, stock] = await Promise.all([
      applicableDefinitions(tx, tenantId, row.categoryId),
      this.stockFor(tx, tenantId, principal, [row]),
    ]);
    return {
      ...this.toSummary(row, stock.get(row.id) ?? NO_STOCK),
      description: row.description,
      attributes: readValues(row.attributes),
      attributeDefinitions: definitions.filter((definition) => definition.scope === 'PRODUCT'),
      assetAttributeDefinitions: definitions.filter((definition) => definition.scope === 'ASSET'),
      variants: row.variants.map((variant) => ({
        id: variant.id,
        name: variant.name,
        sku: variant.sku,
        barcode: variant.barcode,
        isActive: variant.isActive,
        sortOrder: variant.sortOrder,
      })),
      links: row.links.map((link): ProductLinkInfo => ({
        type: link.type,
        linkedProduct: link.linkedProduct,
        quantity: link.quantity,
        isRequired: link.isRequired,
      })),
    };
  }
}
