import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import type { AttributeDefinition, ImportResult } from '@rentflow/types';
import {
  productSchema,
  slugify,
  toCsv,
  validateAttributeValues,
  type CsvImportInput,
} from '@rentflow/validation';
import { TenantDb } from '../../../common/database/tenant-db.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { asJson, money, readValues, toDefinition } from './catalog.support.js';
import { ATTRIBUTE_PREFIX, ImportErrors, attributeCells, readCsvTable } from './csv-table.js';

const COLUMNS = [
  'name',
  'sku',
  'category',
  'inventory_model',
  'status',
  'replacement_value',
  'description',
] as const;
const REQUIRED = ['name', 'category', 'inventory_model'] as const;

const cellText = (value: unknown): string =>
  Array.isArray(value) ? value.join('; ') : value === undefined ? '' : String(value);

/** CSV export and import of products. Import creates; it never changes existing products. */
@Injectable()
export class ProductsTransferService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  exportCsv(): Promise<{ filename: string; csv: string }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const [products, attributes] = await Promise.all([
        tx.rentalProduct.findMany({
          where: { tenantId },
          include: { category: { select: { slug: true } } },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
        }),
        tx.categoryAttribute.findMany({
          where: { tenantId, scope: 'PRODUCT' },
          select: { key: true },
          orderBy: { key: 'asc' },
        }),
      ]);
      const keys = [...new Set(attributes.map((attribute) => attribute.key))];
      const rows = products.map((product) => {
        const values = readValues(product.attributes);
        return [
          product.name,
          product.sku,
          product.category.slug,
          product.inventoryModel,
          product.status,
          money(product.replacementValue),
          product.description,
          ...keys.map((key) => cellText(values[key])),
        ];
      });
      return {
        filename: `products-${new Date().toISOString().slice(0, 10)}.csv`,
        csv: toCsv([[...COLUMNS, ...keys.map((key) => `${ATTRIBUTE_PREFIX}${key}`)], ...rows]),
      };
    });
  }

  /**
   * All or nothing. Every row is checked first; if any row is wrong nothing
   * is created and the errors say which rows and columns to fix.
   */
  importCsv(input: CsvImportInput): Promise<ImportResult> {
    const table = readCsvTable(input.csv, REQUIRED, COLUMNS);
    return this.tenantDb.run(
      async (tx, tenantId) => {
        const [categories, attributeRows, productSkus, variantSkus, slugRows] = await Promise.all([
          tx.rentalCategory.findMany({
            where: { tenantId },
            select: { id: true, slug: true, name: true, status: true, parentId: true },
          }),
          tx.categoryAttribute.findMany({ where: { tenantId } }),
          tx.rentalProduct.findMany({
            where: { tenantId, sku: { not: null } },
            select: { sku: true },
          }),
          tx.productVariant.findMany({
            where: { tenantId, sku: { not: null } },
            select: { sku: true },
          }),
          tx.rentalProduct.findMany({ where: { tenantId }, select: { slug: true } }),
        ]);
        const definitionsOf = (
          categoryId: string,
          parentId: string | null,
        ): AttributeDefinition[] =>
          attributeRows
            .filter((row) => row.categoryId === categoryId || row.categoryId === parentId)
            .map(toDefinition);
        const skus = new Set([...productSkus, ...variantSkus].map((row) => row.sku as string));
        const slugs = new Set(slugRows.map((row) => row.slug));
        const errors = new ImportErrors();
        const data: Prisma.RentalProductCreateManyInput[] = [];

        for (const row of table.rows) {
          const cell = row.cells;
          const wanted = (cell.category ?? '').toLowerCase();
          const matches = categories.filter(
            (category) => category.slug === wanted || category.name.toLowerCase() === wanted,
          );
          const category = matches.find((candidate) => candidate.slug === wanted) ?? matches[0];
          if (!category) {
            errors.add(row.number, 'category', `No category "${cell.category ?? ''}"`);
            continue;
          }
          if (matches.length > 1 && category.slug !== wanted) {
            errors.add(row.number, 'category', 'Several categories have this name; use the slug');
            continue;
          }
          if (category.status === 'ARCHIVED') {
            errors.add(row.number, 'category', 'This category is archived');
            continue;
          }
          const parsed = productSchema.safeParse({
            categoryId: category.id,
            name: cell.name,
            sku: cell.sku || null,
            description: cell.description ?? '',
            inventoryModel: (cell.inventory_model ?? '').toUpperCase(),
            replacementValue: cell.replacement_value || null,
            attributes: {},
          });
          if (!parsed.success) {
            for (const issue of parsed.error.issues) {
              const field = String(issue.path[0] ?? '');
              const column =
                { inventoryModel: 'inventory_model', replacementValue: 'replacement_value' }[
                  field
                ] ?? field;
              errors.add(row.number, column || null, issue.message);
            }
            continue;
          }
          const status = (cell.status || 'DRAFT').toUpperCase();
          if (status !== 'DRAFT' && status !== 'ACTIVE') {
            errors.add(row.number, 'status', 'Use DRAFT or ACTIVE');
            continue;
          }
          const product = parsed.data;
          if (product.sku) {
            if (skus.has(product.sku)) {
              errors.add(
                row.number,
                'sku',
                'This SKU is already used, in the file or in the catalogue',
              );
              continue;
            }
            skus.add(product.sku);
          }
          const attributes = validateAttributeValues(
            definitionsOf(category.id, category.parentId),
            'PRODUCT',
            attributeCells(row),
          );
          if (!attributes.ok) {
            for (const issue of attributes.issues) {
              errors.add(row.number, `${ATTRIBUTE_PREFIX}${issue.key}`, issue.message);
            }
            continue;
          }
          const base = slugify(product.name) || 'product';
          let slug = base;
          for (let attempt = 2; slugs.has(slug); attempt += 1) slug = `${base}-${attempt}`;
          slugs.add(slug);
          data.push({
            tenantId,
            categoryId: category.id,
            slug,
            sku: product.sku,
            name: product.name,
            description: product.description,
            inventoryModel: product.inventoryModel,
            replacementValue: product.replacementValue,
            status,
            attributes: asJson(attributes.values),
          });
        }

        if (errors.any) return { created: 0, errors: errors.list };
        await tx.rentalProduct.createMany({ data });
        await this.audit.record(tx, {
          action: 'product.imported',
          entityType: 'product',
          metadata: { count: data.length },
        });
        return { created: data.length, errors: [] };
      },
      { timeoutMs: 30_000 },
    );
  }
}
