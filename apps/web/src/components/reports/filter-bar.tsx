'use client';

import { INVENTORY_MODEL_LABELS, INVENTORY_MODELS, type CategoryInfo } from '@rentflow/types';
import { Button, Field, Input, Select } from '@rentflow/ui';
import { useState, type FormEvent } from 'react';
import { useBranchFilterOptions } from '@/components/inventory/use-active-branches';
import type { FieldErrors } from '@/components/pricing/form-issues';
import { useAuth } from '@/lib/auth';
import { useCategories } from '@/lib/queries';
import { parseChoice, parseId } from '@/lib/url-state';
import {
  periodErrors,
  PRESET_LABELS,
  presetOf,
  presetRange,
  PRESETS,
  type ReportFilters,
} from './filters';

/** Categories as choices, each subcategory under its parent and named with it. */
function categoryOptions(categories: readonly CategoryInfo[]): { value: string; label: string }[] {
  const byName = (a: CategoryInfo, b: CategoryInfo) => a.name.localeCompare(b.name);
  const tops = categories.filter((category) => category.parentId === null).sort(byName);
  const known = new Set(tops.map((category) => category.id));
  const options = tops.flatMap((top) => [
    { value: top.id, label: top.name },
    ...categories
      .filter((category) => category.parentId === top.id)
      .sort(byName)
      .map((child) => ({ value: child.id, label: `${top.name} › ${child.name}` })),
  ]);
  // A subcategory whose parent is not in the list still has to be choosable.
  const orphans = categories
    .filter((category) => category.parentId !== null && !known.has(category.parentId))
    .sort(byName)
    .map((category) => ({ value: category.id, label: category.name }));
  return [...options, ...orphans];
}

/**
 * The period and the narrowing every report shares. Nothing changes until the
 * form is sent, so a half-typed date never asks the server for a report.
 */
export function ReportFilterBar({
  filters,
  today,
  onApply,
}: {
  filters: ReportFilters;
  /** Today in the business's calendar, which the ready-made periods count from. */
  today: string;
  onApply: (filters: ReportFilters) => void;
}) {
  const { can } = useAuth();
  const branchOptions = useBranchFilterOptions();
  const seesCatalog = can('catalog.read');
  const categories = useCategories({ enabled: seesCatalog });
  const [from, setFrom] = useState(filters.from);
  const [to, setTo] = useState(filters.to);
  const [branch, setBranch] = useState(filters.branch ?? '');
  const [category, setCategory] = useState(filters.category ?? '');
  const [type, setType] = useState<string>(filters.type ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const preset = presetOf(from, to, today);

  function choosePreset(value: string) {
    const key = parseChoice(value, PRESETS);
    if (!key) return;
    const range = presetRange(key, today);
    setFrom(range.from);
    setTo(range.to);
    setErrors({});
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = periodErrors(from, to);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    onApply({
      from,
      to,
      branch: parseId(branch),
      category: parseId(category),
      type: parseChoice(type, INVENTORY_MODELS),
    });
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-wrap items-start gap-3 p-5">
      <Field label="Period" className="basis-full sm:w-44 sm:basis-auto">
        {(props) => (
          <Select
            {...props}
            value={preset ?? 'custom'}
            onChange={(event) => choosePreset(event.target.value)}
          >
            {PRESETS.map((key) => (
              <option key={key} value={key}>
                {PRESET_LABELS[key]}
              </option>
            ))}
            <option value="custom" disabled={preset !== undefined}>
              Custom dates
            </option>
          </Select>
        )}
      </Field>
      <Field label="From" error={errors.from} className="basis-full sm:w-44 sm:basis-auto">
        {(props) => (
          <Input
            type="date"
            max={to || undefined}
            {...props}
            value={from}
            onChange={(event) => setFrom(event.target.value)}
          />
        )}
      </Field>
      <Field label="To" error={errors.to} className="basis-full sm:w-44 sm:basis-auto">
        {(props) => (
          <Input
            type="date"
            min={from || undefined}
            {...props}
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
        )}
      </Field>
      {branchOptions.length > 0 && (
        <Field label="Branch" className="basis-full sm:w-48 sm:basis-auto">
          {(props) => (
            <Select {...props} value={branch} onChange={(event) => setBranch(event.target.value)}>
              <option value="">All branches</option>
              {branchOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      {seesCatalog && (categories.data?.length ?? 0) > 0 && (
        <Field label="Category" className="basis-full sm:w-56 sm:basis-auto">
          {(props) => (
            <Select
              {...props}
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              <option value="">All categories</option>
              {categoryOptions(categories.data ?? []).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      <Field label="Rental type" className="basis-full sm:w-56 sm:basis-auto">
        {(props) => (
          <Select {...props} value={type} onChange={(event) => setType(event.target.value)}>
            <option value="">All rental types</option>
            {INVENTORY_MODELS.map((model) => (
              <option key={model} value={model}>
                {INVENTORY_MODEL_LABELS[model]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {/* Lines the button up with the inputs, under a label's height of space. */}
      <div className="flex basis-full flex-col gap-1.5 sm:basis-auto">
        <span aria-hidden="true" className="hidden h-5 sm:block" />
        <Button type="submit" variant="outline">
          Show report
        </Button>
      </div>
    </form>
  );
}
