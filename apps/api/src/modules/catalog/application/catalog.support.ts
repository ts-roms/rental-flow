import type { Prisma } from '@rentflow/database';
import {
  CatalogErrorCodes,
  ErrorCodes,
  type AttributeDefinition,
  type AttributeScope,
  type AttributeValidation,
  type AttributeValues,
  type InventoryModel,
} from '@rentflow/types';
import { slugify, validateAttributeValues } from '@rentflow/validation';
import type { TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';

// --- Errors -------------------------------------------------------------------

export const notFound = (what: string) =>
  new AppException(404, ErrorCodes.NOT_FOUND, `That ${what} was not found.`);

export const conflict = (message: string) => new AppException(409, ErrorCodes.CONFLICT, message);

/** The record is referenced by others, so this change cannot be made. */
export const inUse = (message: string) => new AppException(409, CatalogErrorCodes.IN_USE, message);

export const invalid = (path: string, message: string) =>
  new AppException(422, ErrorCodes.VALIDATION_FAILED, 'The request is invalid.', [
    { path, message },
  ]);

// --- Attribute definitions --------------------------------------------------------

interface AttributeRow {
  id: string;
  key: string;
  label: string;
  dataType: AttributeDefinition['dataType'];
  scope: AttributeScope;
  isRequired: boolean;
  options: unknown;
  validation: unknown;
  unit: string;
  helpText: string;
  sortOrder: number;
}

export const toDefinition = (row: AttributeRow): AttributeDefinition => ({
  id: row.id,
  key: row.key,
  label: row.label,
  dataType: row.dataType,
  scope: row.scope,
  isRequired: row.isRequired,
  options: Array.isArray(row.options)
    ? row.options.filter((o): o is string => typeof o === 'string')
    : [],
  validation: (row.validation ?? {}) as AttributeValidation,
  unit: row.unit,
  helpText: row.helpText,
  sortOrder: row.sortOrder,
});

const attributeOrder = [{ sortOrder: 'asc' as const }, { label: 'asc' as const }];

/**
 * Every attribute that applies to a category: those of its parent first, then
 * its own. Keys never collide between the two (enforced when attributes are
 * created).
 */
export async function loadDefinitions(
  tx: TenantTx,
  tenantId: string,
  categoryId: string,
): Promise<{ own: AttributeDefinition[]; inherited: AttributeDefinition[] }> {
  const category = await tx.rentalCategory.findFirst({
    where: { tenantId, id: categoryId },
    select: { parentId: true },
  });
  if (!category) throw notFound('category');
  const rows = await tx.categoryAttribute.findMany({
    where: {
      tenantId,
      categoryId: { in: category.parentId ? [categoryId, category.parentId] : [categoryId] },
    },
    orderBy: attributeOrder,
  });
  return {
    own: rows.filter((row) => row.categoryId === categoryId).map(toDefinition),
    inherited: rows.filter((row) => row.categoryId !== categoryId).map(toDefinition),
  };
}

export async function applicableDefinitions(
  tx: TenantTx,
  tenantId: string,
  categoryId: string,
): Promise<AttributeDefinition[]> {
  const { own, inherited } = await loadDefinitions(tx, tenantId, categoryId);
  return [...inherited, ...own];
}

/** Validates attribute values, or throws 422 with one detail per bad attribute. */
export function checkAttributes(
  definitions: readonly AttributeDefinition[],
  scope: AttributeScope,
  input: Readonly<Record<string, unknown>>,
): AttributeValues {
  const result = validateAttributeValues(definitions, scope, input);
  if (result.ok) return result.values;
  throw new AppException(
    422,
    ErrorCodes.VALIDATION_FAILED,
    'The request is invalid.',
    result.issues.map((issue) => ({ path: `attributes.${issue.key}`, message: issue.message })),
  );
}

export const readValues = (value: unknown): AttributeValues =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as AttributeValues) : {};

export const asJson = (value: unknown) => value as Prisma.InputJsonValue;

// --- Slugs ----------------------------------------------------------------------------

/** A slug from the name, with -2, -3 … appended until `taken` says it is free. */
export async function uniqueSlug(
  name: string,
  fallback: string,
  taken: (slug: string) => Promise<boolean>,
): Promise<string> {
  const base = slugify(name) || fallback;
  for (let attempt = 1; attempt <= 200; attempt += 1) {
    const slug = attempt === 1 ? base : `${base}-${attempt}`;
    if (!(await taken(slug))) return slug;
  }
  throw conflict('Too many records share this name. Choose a different name.');
}

// --- Branches ---------------------------------------------------------------------------

/** A Prisma filter limiting rows to the branches the caller may work in. */
export const branchScope = (principal: Principal): { branchId?: { in: string[] } } =>
  principal.branchIds ? { branchId: { in: [...principal.branchIds] } } : {};

export const canUseBranch = (principal: Principal, branchId: string): boolean =>
  !principal.branchIds || principal.branchIds.includes(branchId);

/**
 * The branch must exist, be active, and be one the caller may work in. A
 * branch outside the caller's restriction is reported as not found, so its
 * existence is not revealed.
 */
export async function requireBranch(
  tx: TenantTx,
  tenantId: string,
  principal: Principal,
  branchId: string,
  path = 'branchId',
): Promise<{ id: string; name: string }> {
  const branch = canUseBranch(principal, branchId)
    ? await tx.branch.findFirst({
        where: { tenantId, id: branchId },
        select: { id: true, name: true, status: true },
      })
    : null;
  if (!branch) throw invalid(path, 'Choose a branch you have access to');
  if (branch.status !== 'ACTIVE') throw invalid(path, 'This branch is inactive');
  return { id: branch.id, name: branch.name };
}

// --- Products ---------------------------------------------------------------------------

export interface StockProduct {
  id: string;
  name: string;
  sku: string | null;
  categoryId: string;
  inventoryModel: InventoryModel;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
}

const MODEL_NOUN: Record<InventoryModel, string> = {
  SERIALIZED: 'individually tracked items',
  QUANTITY: 'counted stock',
  RESOURCE: 'bookable resources',
};

/** The product must exist, not be archived, and use the given inventory model. */
export async function requireProductOfModel(
  tx: TenantTx,
  tenantId: string,
  productId: string,
  model: InventoryModel,
  path = 'productId',
  allowArchived = false,
): Promise<StockProduct> {
  const product = await tx.rentalProduct.findFirst({
    where: { tenantId, id: productId },
    select: {
      id: true,
      name: true,
      sku: true,
      categoryId: true,
      inventoryModel: true,
      status: true,
    },
  });
  if (!product) throw invalid(path, 'That product was not found');
  if (product.inventoryModel !== model) {
    throw invalid(path, `This product does not use ${MODEL_NOUN[model]}`);
  }
  if (product.status === 'ARCHIVED' && !allowArchived)
    throw invalid(path, 'This product is archived');
  return product;
}

/** The variant, when given, must belong to the product and be active. */
export async function requireVariant(
  tx: TenantTx,
  tenantId: string,
  productId: string,
  variantId: string | null,
  path = 'variantId',
  allowInactive = false,
): Promise<void> {
  const variants = await tx.productVariant.findMany({
    where: { tenantId, productId },
    select: { id: true, isActive: true },
  });
  if (variantId === null) {
    // Stock of a product with variants must say which one, or the counts mean nothing.
    if (variants.length > 0) throw invalid(path, 'Choose a variant');
    return;
  }
  const variant = variants.find((candidate) => candidate.id === variantId);
  if (!variant) throw invalid(path, 'That variant does not belong to this product');
  if (!variant.isActive && !allowInactive) throw invalid(path, 'This variant is inactive');
}

export const money = (value: { toFixed(digits: number): string } | null): string | null =>
  value === null ? null : value.toFixed(2);
