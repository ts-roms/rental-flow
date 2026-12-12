import { Injectable } from '@nestjs/common';
import type {
  BusinessTypeAllowance,
  BusinessTypeInfo,
  CategoryDetail,
  CategoryInfo,
  CategorySettings,
  CategoryTemplateInfo,
} from '@rentflow/types';
import {
  attributeKeyFromLabel,
  type CatalogStatusInput,
  type CategoryFromTemplateInput,
  type CategoryInput,
  type CreateAttributeInput,
  type UpdateAttributeInput,
} from '@rentflow/validation';
import {
  entitlementsAreLicensed,
  extraCategoryPrice,
  loadPlatformSettings,
  money,
} from '@rentflow/database';
import { PlatformPrismaService } from '../../../common/database/platform-prisma.service.js';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { EntitlementsService } from '../../entitlements/entitlements.service.js';
import {
  asJson,
  conflict,
  inUse,
  invalid,
  loadDefinitions,
  notFound,
  uniqueSlug,
} from './catalog.support.js';
import { createCategoryFromTemplate, findCategoryTemplate } from './apply-category-template.js';
import { CATEGORY_TEMPLATES } from './category-templates.js';

const MAX_ATTRIBUTES_PER_CATEGORY = 60;

const readSettings = (value: unknown): CategorySettings => {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<CategorySettings>;
  return {
    inspectionRequired: raw.inspectionRequired === true,
    requiredDocuments: Array.isArray(raw.requiredDocuments)
      ? raw.requiredDocuments.filter((item): item is string => typeof item === 'string')
      : [],
  };
};

interface CategoryRow {
  id: string;
  parentId: string | null;
  slug: string;
  name: string;
  description: string;
  inventoryModel: CategoryInfo['inventoryModel'];
  status: CategoryInfo['status'];
  settings: unknown;
  sortOrder: number;
  _count: { products: number; attributes: number };
}

const counts = { _count: { select: { products: true, attributes: true } } } as const;

const toInfo = (row: CategoryRow): CategoryInfo => ({
  id: row.id,
  parentId: row.parentId,
  slug: row.slug,
  name: row.name,
  description: row.description,
  inventoryModel: row.inventoryModel,
  status: row.status,
  settings: readSettings(row.settings),
  sortOrder: row.sortOrder,
  productCount: row._count.products,
  attributeCount: row._count.attributes,
});

@Injectable()
export class CategoriesService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
    private readonly platform: PlatformPrismaService,
  ) {}

  list(): Promise<CategoryInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const rows = await tx.rentalCategory.findMany({
        where: { tenantId },
        include: counts,
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
      return rows.map(toInfo);
    });
  }

  templates(): CategoryTemplateInfo[] {
    return CATEGORY_TEMPLATES.map((template) => ({
      key: template.key,
      name: template.name,
      description: template.description,
      inventoryModel: template.inventoryModel,
      attributes: template.attributes.map(({ label, dataType, scope }) => ({
        label,
        dataType,
        scope,
      })),
    }));
  }

  get(id: string): Promise<CategoryDetail> {
    return this.tenantDb.run((tx, tenantId) => this.detail(tx, tenantId, id));
  }

  create(input: CategoryInput): Promise<CategoryDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      if (input.parentId) await this.requireTopLevel(tx, tenantId, input.parentId);
      // A main category counts against the plan; a subcategory does not.
      else await this.entitlements.assertCanAddBusinessType(tx, tenantId);
      const row = await tx.rentalCategory.create({
        data: {
          tenantId,
          parentId: input.parentId,
          slug: await this.freeSlug(tx, tenantId, input.name),
          name: input.name,
          description: input.description,
          inventoryModel: input.inventoryModel,
          sortOrder: input.sortOrder,
          settings: asJson({
            inspectionRequired: input.inspectionRequired,
            requiredDocuments: input.requiredDocuments,
          } satisfies CategorySettings),
        },
      });
      await this.audit.record(tx, {
        action: 'category.created',
        entityType: 'category',
        entityId: row.id,
        metadata: { name: row.name },
      });
      return this.detail(tx, tenantId, row.id);
    });
  }

  /** What a new business can pick at sign-up: the templates, without their detail. */
  businessTypes(): BusinessTypeInfo[] {
    return CATEGORY_TEMPLATES.map(({ key, name, description }) => ({ key, name, description }));
  }

  /** How many main categories the business has, of how many it may have, and what one more costs. */
  async businessTypeAllowance(): Promise<BusinessTypeAllowance> {
    // Platform settings are not readable on the tenant connection.
    const settings = await loadPlatformSettings(this.platform.client);
    return this.tenantDb.run(async (tx, tenantId) => {
      const { limits, usage } = await this.entitlements.current(tx, tenantId);
      const subscription = await tx.subscription.findUniqueOrThrow({
        where: { tenantId },
        include: { plan: true },
      });
      const limit = limits.maxBusinessTypes;
      // On-premises the licence sets the limit and nothing is sold on top of it.
      const sold = limit !== null && !entitlementsAreLicensed();
      const extras = sold ? subscription.extraBusinessTypes : 0;
      const price = sold ? extraCategoryPrice(settings, subscription.interval) : null;
      return {
        used: usage.businessTypes,
        limit,
        included: limit === null ? null : limit - extras,
        extras,
        extraPrice: price === null ? null : money(price),
        interval: subscription.interval,
        currency: subscription.plan.currency,
      };
    });
  }

  createFromTemplate(input: CategoryFromTemplateInput): Promise<CategoryDetail> {
    const template = findCategoryTemplate(input.templateKey);
    if (!template) throw invalid('templateKey', 'That template does not exist');
    return this.tenantDb.run(async (tx, tenantId) => {
      await this.entitlements.assertCanAddBusinessType(tx, tenantId);
      const row = await createCategoryFromTemplate(tx, tenantId, template);
      await this.audit.record(tx, {
        action: 'category.created',
        entityType: 'category',
        entityId: row.id,
        metadata: { name: row.name, template: template.key },
      });
      return this.detail(tx, tenantId, row.id);
    });
  }

  update(id: string, input: CategoryInput): Promise<CategoryDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.require(tx, tenantId, id);
      if (input.parentId !== current.parentId) {
        await this.assertCanMove(tx, tenantId, id, input.parentId);
        // A subcategory that becomes a main one starts to count.
        if (input.parentId === null && current.status === 'ACTIVE') {
          await this.entitlements.assertCanAddBusinessType(tx, tenantId);
        }
      }
      await tx.rentalCategory.updateMany({
        where: { tenantId, id },
        data: {
          parentId: input.parentId,
          name: input.name,
          description: input.description,
          inventoryModel: input.inventoryModel,
          sortOrder: input.sortOrder,
          settings: asJson({
            inspectionRequired: input.inspectionRequired,
            requiredDocuments: input.requiredDocuments,
          } satisfies CategorySettings),
        },
      });
      await this.audit.record(tx, {
        action: 'category.updated',
        entityType: 'category',
        entityId: id,
        metadata: { name: input.name },
      });
      return this.detail(tx, tenantId, id);
    });
  }

  updateStatus(id: string, input: CatalogStatusInput): Promise<CategoryDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.require(tx, tenantId, id);
      if (current.status !== input.status) {
        // Restoring a main category brings it back into the count.
        if (input.status === 'ACTIVE' && current.parentId === null) {
          await this.entitlements.assertCanAddBusinessType(tx, tenantId);
        }
        await tx.rentalCategory.updateMany({
          where: { tenantId, id },
          data: { status: input.status },
        });
        await this.audit.record(tx, {
          action: input.status === 'ARCHIVED' ? 'category.archived' : 'category.restored',
          entityType: 'category',
          entityId: id,
          metadata: { name: current.name },
        });
      }
      return this.detail(tx, tenantId, id);
    });
  }

  remove(id: string): Promise<void> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.require(tx, tenantId, id);
      const [products, children] = await Promise.all([
        tx.rentalProduct.count({ where: { tenantId, categoryId: id } }),
        tx.rentalCategory.count({ where: { tenantId, parentId: id } }),
      ]);
      if (products > 0) {
        throw inUse('This category has products. Move or delete them first, or archive it.');
      }
      if (children > 0) throw inUse('This category has subcategories. Delete or move them first.');
      await tx.rentalCategory.deleteMany({ where: { tenantId, id } });
      await this.audit.record(tx, {
        action: 'category.deleted',
        entityType: 'category',
        entityId: id,
        metadata: { name: current.name },
      });
    });
  }

  // --- Attributes ---------------------------------------------------------------

  createAttribute(categoryId: string, input: CreateAttributeInput): Promise<CategoryDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await this.require(tx, tenantId, categoryId);
      const key = input.key ?? attributeKeyFromLabel(input.label);
      if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) {
        throw invalid('label', 'Use a label that contains letters or numbers');
      }
      const own = await tx.categoryAttribute.count({ where: { tenantId, categoryId } });
      if (own >= MAX_ATTRIBUTES_PER_CATEGORY) {
        throw conflict(`A category can have at most ${MAX_ATTRIBUTES_PER_CATEGORY} attributes.`);
      }
      if (await this.keyTaken(tx, tenantId, categoryId, key)) {
        throw invalid(
          input.key ? 'key' : 'label',
          'This category, its parent, or a subcategory already has an attribute with this name',
        );
      }
      const row = await tx.categoryAttribute.create({
        data: {
          tenantId,
          categoryId,
          key,
          label: input.label,
          dataType: input.dataType,
          scope: input.scope,
          isRequired: input.isRequired,
          options: asJson(input.options),
          validation: asJson(input.validation),
          unit: input.unit,
          helpText: input.helpText,
          sortOrder: input.sortOrder,
        },
      });
      await this.audit.record(tx, {
        action: 'category.attribute_created',
        entityType: 'category',
        entityId: categoryId,
        metadata: { attributeId: row.id, key, dataType: row.dataType, scope: row.scope },
      });
      return this.detail(tx, tenantId, categoryId);
    });
  }

  updateAttribute(
    categoryId: string,
    attributeId: string,
    input: UpdateAttributeInput,
  ): Promise<CategoryDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await tx.categoryAttribute.findFirst({
        where: { tenantId, categoryId, id: attributeId },
      });
      if (!current) throw notFound('attribute');
      // Stored values were written for this type and scope; changing either
      // would silently invalidate them.
      if (input.dataType !== current.dataType) {
        throw invalid(
          'dataType',
          'The type cannot change. Delete the attribute and add a new one.',
        );
      }
      if (input.scope !== current.scope) {
        throw invalid('scope', 'The scope cannot change. Delete the attribute and add a new one.');
      }
      await tx.categoryAttribute.updateMany({
        where: { tenantId, id: attributeId },
        data: {
          label: input.label,
          isRequired: input.isRequired,
          options: asJson(input.options),
          validation: asJson(input.validation),
          unit: input.unit,
          helpText: input.helpText,
          sortOrder: input.sortOrder,
        },
      });
      await this.audit.record(tx, {
        action: 'category.attribute_updated',
        entityType: 'category',
        entityId: categoryId,
        metadata: { attributeId, key: current.key },
      });
      return this.detail(tx, tenantId, categoryId);
    });
  }

  /**
   * Deletes the definition and removes its values from every product, asset,
   * and resource that carried them, so no value is left without a definition.
   */
  removeAttribute(categoryId: string, attributeId: string): Promise<CategoryDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await tx.categoryAttribute.findFirst({
        where: { tenantId, categoryId, id: attributeId },
      });
      if (!current) throw notFound('attribute');
      const children = await tx.rentalCategory.findMany({
        where: { tenantId, parentId: categoryId },
        select: { id: true },
      });
      const categoryIds = [categoryId, ...children.map((child) => child.id)];
      const key = current.key;

      if (current.scope === 'PRODUCT') {
        await tx.$executeRaw`
          UPDATE rental_products SET attributes = attributes - ${key}
           WHERE tenant_id = ${tenantId}::uuid AND category_id = ANY(${categoryIds}::uuid[])
             AND attributes ? ${key}`;
      } else if (current.scope === 'ASSET') {
        await tx.$executeRaw`
          UPDATE assets a SET attributes = a.attributes - ${key}
            FROM rental_products p
           WHERE a.tenant_id = ${tenantId}::uuid AND p.tenant_id = a.tenant_id AND p.id = a.product_id
             AND p.category_id = ANY(${categoryIds}::uuid[]) AND a.attributes ? ${key}`;
        await tx.$executeRaw`
          UPDATE bookable_resources r SET attributes = r.attributes - ${key}
            FROM rental_products p
           WHERE r.tenant_id = ${tenantId}::uuid AND p.tenant_id = r.tenant_id AND p.id = r.product_id
             AND p.category_id = ANY(${categoryIds}::uuid[]) AND r.attributes ? ${key}`;
      }
      await tx.categoryAttribute.deleteMany({ where: { tenantId, id: attributeId } });
      await this.audit.record(tx, {
        action: 'category.attribute_deleted',
        entityType: 'category',
        entityId: categoryId,
        metadata: { attributeId, key, scope: current.scope },
      });
      return this.detail(tx, tenantId, categoryId);
    });
  }

  // --- Internals ------------------------------------------------------------------

  private async require(tx: TenantTx, tenantId: string, id: string) {
    const row = await tx.rentalCategory.findFirst({ where: { tenantId, id } });
    if (!row) throw notFound('category');
    return row;
  }

  private async requireTopLevel(tx: TenantTx, tenantId: string, parentId: string): Promise<void> {
    const parent = await tx.rentalCategory.findFirst({
      where: { tenantId, id: parentId },
      select: { parentId: true },
    });
    if (!parent) throw invalid('parentId', 'That category was not found');
    if (parent.parentId) {
      throw invalid('parentId', 'A subcategory cannot have subcategories of its own');
    }
  }

  private async assertCanMove(
    tx: TenantTx,
    tenantId: string,
    id: string,
    parentId: string | null,
  ): Promise<void> {
    if (parentId === null) return;
    if (parentId === id) throw invalid('parentId', 'A category cannot be its own parent');
    await this.requireTopLevel(tx, tenantId, parentId);
    if ((await tx.rentalCategory.count({ where: { tenantId, parentId: id } })) > 0) {
      throw invalid('parentId', 'A category with subcategories cannot become a subcategory');
    }
    // Under the new parent, this category inherits the parent's attributes.
    const [own, inherited] = await Promise.all([
      tx.categoryAttribute.findMany({ where: { tenantId, categoryId: id }, select: { key: true } }),
      tx.categoryAttribute.findMany({
        where: { tenantId, categoryId: parentId },
        select: { key: true, label: true },
      }),
    ]);
    const clash = inherited.find((attribute) => own.some((mine) => mine.key === attribute.key));
    if (clash) {
      throw invalid(
        'parentId',
        `Both categories have an attribute named "${clash.label}". Rename or delete one first.`,
      );
    }
  }

  /** A key must be unique across a category, its parent, and its subcategories. */
  private async keyTaken(
    tx: TenantTx,
    tenantId: string,
    categoryId: string,
    key: string,
  ): Promise<boolean> {
    const category = await tx.rentalCategory.findFirst({
      where: { tenantId, id: categoryId },
      select: { parentId: true, children: { select: { id: true } } },
    });
    const related = [
      categoryId,
      ...(category?.parentId ? [category.parentId] : []),
      ...(category?.children.map((child) => child.id) ?? []),
    ];
    return (
      (await tx.categoryAttribute.count({
        where: { tenantId, key, categoryId: { in: related } },
      })) > 0
    );
  }

  private freeSlug(tx: TenantTx, tenantId: string, name: string): Promise<string> {
    return uniqueSlug(
      name,
      'category',
      async (slug) => (await tx.rentalCategory.count({ where: { tenantId, slug } })) > 0,
    );
  }

  private async detail(tx: TenantTx, tenantId: string, id: string): Promise<CategoryDetail> {
    const row = await tx.rentalCategory.findFirst({
      where: { tenantId, id },
      include: { ...counts, parent: { select: { id: true, name: true } } },
    });
    if (!row) throw notFound('category');
    const { own, inherited } = await loadDefinitions(tx, tenantId, id);
    return {
      ...toInfo(row),
      parent: row.parent,
      attributes: own,
      inheritedAttributes: inherited,
    };
  }
}
