import type { CategoryInfo } from '@rentflow/types';

/** Non-breaking spaces: a select collapses ordinary leading spaces. */
const INDENT = String.fromCharCode(0xa0).repeat(3);

export interface CategoryOption {
  value: string;
  label: string;
}

/**
 * Categories as select options: each top-level category followed by its
 * subcategories, which are indented. Archived categories are left out unless
 * `keep` names one, so a record's current category stays selectable.
 */
export function categoryOptions(
  categories: readonly CategoryInfo[],
  { activeOnly = false, keep }: { activeOnly?: boolean; keep?: string } = {},
): CategoryOption[] {
  const shown = categories.filter(
    (category) => !activeOnly || category.status === 'ACTIVE' || category.id === keep,
  );
  const ids = new Set(shown.map((category) => category.id));
  return shown
    .filter((category) => category.parentId === null || !ids.has(category.parentId))
    .flatMap((parent) => [
      { value: parent.id, label: parent.name },
      ...shown
        .filter((category) => category.parentId === parent.id)
        .map((child) => ({ value: child.id, label: `${INDENT}${child.name}` })),
    ]);
}
