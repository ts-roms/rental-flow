import type { CategorySettings } from '@rentflow/types';
import { attributeKeyFromLabel } from '@rentflow/validation';
import type { TenantTx } from '../../../common/database/tenant-db.service.js';
import { asJson, uniqueSlug } from './catalog.support.js';
import { CATEGORY_TEMPLATES, type CategoryTemplate } from './category-templates.js';

/** The template with this key, if there is one. */
export function findCategoryTemplate(key: string): CategoryTemplate | undefined {
  return CATEGORY_TEMPLATES.find((candidate) => candidate.key === key);
}

/**
 * Creates a category and its attributes from a template, inside the caller's
 * transaction. Used when a business adds a template to its catalogue and when
 * a new business picks what it rents out at sign-up.
 */
export async function createCategoryFromTemplate(
  tx: TenantTx,
  tenantId: string,
  template: CategoryTemplate,
): Promise<{ id: string; name: string }> {
  const row = await tx.rentalCategory.create({
    data: {
      tenantId,
      slug: await uniqueSlug(
        template.name,
        'category',
        async (slug) => (await tx.rentalCategory.count({ where: { tenantId, slug } })) > 0,
      ),
      name: template.name,
      description: template.description,
      inventoryModel: template.inventoryModel,
      templateKey: template.key,
      settings: asJson({
        inspectionRequired: template.inspectionRequired,
        requiredDocuments: template.requiredDocuments,
      } satisfies CategorySettings),
    },
    select: { id: true, name: true },
  });
  await tx.categoryAttribute.createMany({
    data: template.attributes.map((attribute, index) => ({
      tenantId,
      categoryId: row.id,
      key: attributeKeyFromLabel(attribute.label),
      label: attribute.label,
      dataType: attribute.dataType,
      scope: attribute.scope,
      isRequired: attribute.isRequired ?? false,
      options: asJson(attribute.options ?? []),
      validation: asJson({
        ...(attribute.min !== undefined ? { min: attribute.min } : {}),
        ...(attribute.max !== undefined ? { max: attribute.max } : {}),
      }),
      unit: attribute.unit ?? '',
      sortOrder: index * 10,
    })),
  });
  return row;
}
