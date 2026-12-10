'use client';

import { Field, Select } from '@rentflow/ui';
import { useActiveBranches } from '@/components/inventory/use-active-branches';
import { useAuth } from '@/lib/auth';
import { useAllProductOptions, useCategories } from '@/lib/queries';

type Named = { id: string; name: string } | null;

/** What something applies to, as it is chosen: everything, one category, or one product. */
export interface ScopeDraft {
  kind: 'all' | 'category' | 'product';
  /** The chosen category or product. Empty until one is picked. */
  id: string;
  /** The name of the saved choice, so it can be shown even when it is not in the picker's list. */
  name?: string;
}

export function toScopeDraft(
  scope?: { category: Named; product: Named },
  fallback: ScopeDraft['kind'] = 'all',
): ScopeDraft {
  if (scope?.product) return { kind: 'product', ...scope.product };
  if (scope?.category) return { kind: 'category', ...scope.category };
  return { kind: fallback, id: '' };
}

/** The ids to send. Null while a category or product still has to be picked. */
export function scopeIds(
  draft: ScopeDraft,
): { categoryId: string | null; productId: string | null } | null {
  if (draft.kind === 'all') return { categoryId: null, productId: null };
  if (!draft.id) return null;
  return draft.kind === 'category'
    ? { categoryId: draft.id, productId: null }
    : { categoryId: null, productId: draft.id };
}

export function scopeMissingMessage(draft: ScopeDraft): string {
  return draft.kind === 'product' ? 'Choose a product' : 'Choose a category';
}

interface ScopeFieldsProps {
  value: ScopeDraft;
  onChange: (value: ScopeDraft) => void;
  /** What the "everything" choice is called. Leave out to require a category or product. */
  allLabel?: string;
  /** Shown under the category or product picker. */
  error?: string;
}

/** Chooses everything, one category, or one product. */
export function ScopeFields({ value, onChange, allLabel, error }: ScopeFieldsProps) {
  const { can } = useAuth();
  const allowed = can('catalog.read');
  const categories = useCategories({ enabled: allowed && value.kind === 'category' });
  const products = useAllProductOptions({ enabled: allowed && value.kind === 'product' });

  const listed =
    value.kind === 'category'
      ? (categories.data ?? []).filter((item) => item.status === 'ACTIVE' || item.id === value.id)
      : value.kind === 'product'
        ? (products.data?.items ?? []).filter(
            (item) => item.status !== 'ARCHIVED' || item.id === value.id,
          )
        : [];
  // A saved choice stays selectable when it is archived or beyond the first hundred.
  const options =
    value.id && value.name && !listed.some((item) => item.id === value.id)
      ? [{ id: value.id, name: value.name }, ...listed]
      : listed;
  const loading = value.kind === 'category' ? categories.isLoading : products.isLoading;

  return (
    <div className="grid items-start gap-4 sm:grid-cols-2">
      <Field label="Applies to">
        {(control) => (
          <Select
            {...control}
            value={value.kind}
            onChange={(event) =>
              onChange({ kind: event.target.value as ScopeDraft['kind'], id: '' })
            }
          >
            {allLabel && <option value="all">{allLabel}</option>}
            <option value="category">One category</option>
            <option value="product">One product</option>
          </Select>
        )}
      </Field>
      {value.kind !== 'all' && (
        <Field
          label={value.kind === 'category' ? 'Category' : 'Product'}
          hint={
            !allowed
              ? 'Your role cannot see the catalogue, so there is nothing to choose from.'
              : value.kind === 'product' && (products.data?.pagination.totalPages ?? 1) > 1
                ? 'The first 100 products by name are listed.'
                : undefined
          }
          error={error}
        >
          {(control) => (
            <Select
              // The options arrive after the first render; remounting lets the saved choice show.
              // The key comes before the spread so React does not warn about the fixed option.
              key={options.length}
              {...control}
              value={value.id}
              disabled={loading}
              onChange={(event) => {
                const chosen = options.find((item) => item.id === event.target.value);
                onChange({ kind: value.kind, id: chosen?.id ?? '', name: chosen?.name });
              }}
            >
              <option value="">{loading ? 'Loading…' : 'Choose…'}</option>
              {options.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
    </div>
  );
}

interface BranchFieldProps {
  /** Empty means every branch. */
  value: string;
  onChange: (value: string) => void;
  /** The saved branch, kept selectable when it is no longer active. */
  saved?: Named;
  hint?: string;
  error?: string;
}

/** Chooses one branch, or all of them. */
export function BranchField({ value, onChange, saved, hint, error }: BranchFieldProps) {
  const { branches } = useActiveBranches();
  const options =
    saved && !branches.some((branch) => branch.id === saved.id) ? [saved, ...branches] : branches;
  return (
    <Field label="Branch" hint={hint} error={error}>
      {(control) => (
        <Select
          key={options.length}
          {...control}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">All branches</option>
          {options.map((branch) => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}
