import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import type { ImportResult } from '@rentflow/types';
import {
  createAssetSchema,
  toCsv,
  validateAttributeValues,
  type CsvImportInput,
} from '@rentflow/validation';
import { TenantDb } from '../../../common/database/tenant-db.service.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  asJson,
  branchScope,
  canUseBranch,
  money,
  readValues,
  toDefinition,
} from '../../catalog/application/catalog.support.js';
import {
  ATTRIBUTE_PREFIX,
  ImportErrors,
  attributeCells,
  readCsvTable,
} from '../../catalog/application/csv-table.js';

const COLUMNS = [
  'asset_tag',
  'product_sku',
  'variant',
  'branch_code',
  'serial_number',
  'barcode',
  'condition',
  'status',
  'purchase_date',
  'purchase_cost',
  'replacement_value',
  'notes',
] as const;
const REQUIRED = ['asset_tag', 'product_sku', 'branch_code'] as const;

const FIELD_COLUMNS: Record<string, string> = {
  assetTag: 'asset_tag',
  serialNumber: 'serial_number',
  purchaseDate: 'purchase_date',
  purchaseCost: 'purchase_cost',
  replacementValue: 'replacement_value',
};

const cellText = (value: unknown): string =>
  Array.isArray(value) ? value.join('; ') : value === undefined ? '' : String(value);

/**
 * CSV export and import of serialized assets. Import registers new assets,
 * always as AVAILABLE; the `status` column of an export is ignored on import.
 */
@Injectable()
export class AssetsTransferService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  exportCsv(principal: Principal): Promise<{ filename: string; csv: string }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const [assets, attributes] = await Promise.all([
        tx.asset.findMany({
          where: { tenantId, ...branchScope(principal) },
          include: {
            product: { select: { sku: true } },
            variant: { select: { name: true } },
            branch: { select: { code: true } },
          },
          orderBy: [{ assetTag: 'asc' }, { id: 'asc' }],
        }),
        tx.categoryAttribute.findMany({
          where: { tenantId, scope: 'ASSET' },
          select: { key: true },
          orderBy: { key: 'asc' },
        }),
      ]);
      const keys = [...new Set(attributes.map((attribute) => attribute.key))];
      const rows = assets.map((asset) => {
        const values = readValues(asset.attributes);
        return [
          asset.assetTag,
          asset.product.sku,
          asset.variant?.name ?? '',
          asset.branch.code,
          asset.serialNumber,
          asset.barcode,
          asset.condition,
          asset.operationalStatus,
          asset.purchaseDate ? asset.purchaseDate.toISOString().slice(0, 10) : '',
          money(asset.purchaseCost),
          money(asset.replacementValue),
          asset.notes,
          ...keys.map((key) => cellText(values[key])),
        ];
      });
      return {
        filename: `assets-${new Date().toISOString().slice(0, 10)}.csv`,
        csv: toCsv([[...COLUMNS, ...keys.map((key) => `${ATTRIBUTE_PREFIX}${key}`)], ...rows]),
      };
    });
  }

  /** All or nothing: with any bad row, no asset is registered. */
  importCsv(principal: Principal, input: CsvImportInput): Promise<ImportResult> {
    const table = readCsvTable(input.csv, REQUIRED, COLUMNS);
    return this.tenantDb.run(
      async (tx, tenantId) => {
        const [products, branches, attributeRows, tagRows] = await Promise.all([
          tx.rentalProduct.findMany({
            where: { tenantId, sku: { not: null } },
            select: {
              id: true,
              sku: true,
              status: true,
              inventoryModel: true,
              categoryId: true,
              category: { select: { parentId: true } },
              variants: { select: { id: true, name: true, isActive: true } },
            },
          }),
          tx.branch.findMany({
            where: { tenantId },
            select: { id: true, code: true, status: true },
          }),
          tx.categoryAttribute.findMany({ where: { tenantId, scope: 'ASSET' } }),
          tx.asset.findMany({ where: { tenantId }, select: { assetTag: true } }),
        ]);
        const productBySku = new Map(products.map((product) => [product.sku as string, product]));
        const branchByCode = new Map(branches.map((branch) => [branch.code.toUpperCase(), branch]));
        const tags = new Set(tagRows.map((row) => row.assetTag.toLowerCase()));
        const errors = new ImportErrors();
        const data: Prisma.AssetCreateManyInput[] = [];

        for (const row of table.rows) {
          const cell = row.cells;
          const product = productBySku.get(cell.product_sku ?? '');
          if (!product) {
            errors.add(
              row.number,
              'product_sku',
              `No product has the SKU "${cell.product_sku ?? ''}"`,
            );
            continue;
          }
          if (product.inventoryModel !== 'SERIALIZED') {
            errors.add(
              row.number,
              'product_sku',
              'This product does not use individually tracked items',
            );
            continue;
          }
          if (product.status === 'ARCHIVED') {
            errors.add(row.number, 'product_sku', 'This product is archived');
            continue;
          }
          const branch = branchByCode.get((cell.branch_code ?? '').toUpperCase());
          if (!branch || !canUseBranch(principal, branch.id)) {
            errors.add(
              row.number,
              'branch_code',
              `No branch "${cell.branch_code ?? ''}" you have access to`,
            );
            continue;
          }
          if (branch.status !== 'ACTIVE') {
            errors.add(row.number, 'branch_code', 'This branch is inactive');
            continue;
          }
          let variantId: string | null = null;
          if (product.variants.length > 0) {
            const wanted = (cell.variant ?? '').toLowerCase();
            const variant = product.variants.find((v) => v.name.toLowerCase() === wanted);
            if (!variant) {
              errors.add(
                row.number,
                'variant',
                wanted ? `This product has no variant "${cell.variant ?? ''}"` : 'Choose a variant',
              );
              continue;
            }
            if (!variant.isActive) {
              errors.add(row.number, 'variant', 'This variant is inactive');
              continue;
            }
            variantId = variant.id;
          } else if (cell.variant) {
            errors.add(row.number, 'variant', 'This product has no variants');
            continue;
          }
          const parsed = createAssetSchema.safeParse({
            productId: product.id,
            branchId: branch.id,
            variantId,
            assetTag: cell.asset_tag,
            serialNumber: cell.serial_number || null,
            barcode: cell.barcode || null,
            condition: (cell.condition || 'GOOD').toUpperCase(),
            purchaseDate: cell.purchase_date || null,
            purchaseCost: cell.purchase_cost || null,
            replacementValue: cell.replacement_value || null,
            notes: cell.notes ?? '',
            attributes: {},
          });
          if (!parsed.success) {
            for (const issue of parsed.error.issues) {
              const field = String(issue.path[0] ?? '');
              errors.add(row.number, (FIELD_COLUMNS[field] ?? field) || null, issue.message);
            }
            continue;
          }
          const asset = parsed.data;
          if (tags.has(asset.assetTag.toLowerCase())) {
            errors.add(
              row.number,
              'asset_tag',
              'This tag is already used, in the file or in the inventory',
            );
            continue;
          }
          tags.add(asset.assetTag.toLowerCase());
          const attributes = validateAttributeValues(
            attributeRows
              .filter(
                (definition) =>
                  definition.categoryId === product.categoryId ||
                  definition.categoryId === product.category.parentId,
              )
              .map(toDefinition),
            'ASSET',
            attributeCells(row),
          );
          if (!attributes.ok) {
            for (const issue of attributes.issues) {
              errors.add(row.number, `${ATTRIBUTE_PREFIX}${issue.key}`, issue.message);
            }
            continue;
          }
          data.push({
            tenantId,
            productId: asset.productId,
            variantId: asset.variantId,
            branchId: asset.branchId,
            assetTag: asset.assetTag,
            serialNumber: asset.serialNumber,
            barcode: asset.barcode,
            condition: asset.condition,
            purchaseDate: asset.purchaseDate
              ? new Date(`${asset.purchaseDate}T00:00:00.000Z`)
              : null,
            purchaseCost: asset.purchaseCost,
            replacementValue: asset.replacementValue,
            notes: asset.notes,
            attributes: asJson(attributes.values),
          });
        }

        if (errors.any) return { created: 0, errors: errors.list };
        const created = await tx.asset.createManyAndReturn({
          data,
          select: { id: true, productId: true, variantId: true, branchId: true, condition: true },
        });
        await tx.assetConditionLog.createMany({
          data: created.map((asset) => ({
            tenantId,
            assetId: asset.id,
            condition: asset.condition,
            notes: 'Registered by import',
            recordedById: principal.userId,
          })),
        });
        await tx.inventoryMovement.createMany({
          data: created.map((asset) => ({
            tenantId,
            type: 'ASSET_REGISTERED' as const,
            productId: asset.productId,
            variantId: asset.variantId,
            assetId: asset.id,
            branchId: asset.branchId,
            quantityDelta: 1,
            reason: 'Import',
            performedById: principal.userId,
          })),
        });
        await this.audit.record(tx, {
          action: 'asset.imported',
          entityType: 'asset',
          metadata: { count: created.length },
        });
        return { created: created.length, errors: [] };
      },
      { timeoutMs: 30_000 },
    );
  }
}
