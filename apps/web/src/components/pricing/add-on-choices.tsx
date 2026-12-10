'use client';

import type { AddOnInfo } from '@rentflow/types';
import { Checkbox, Input } from '@rentflow/ui';
import { useId } from 'react';
import { useSession } from '@/lib/auth';
import type { FieldErrors } from './form-issues';
import { addOnPrice } from './labels';

/** Chosen add-ons and how many of each, as typed. */
export type ChosenAddOns = Readonly<Record<string, string>>;

/**
 * The optional extras of a product, each with how many, and the fees that are
 * always charged. Errors are read at `addOn.<id>`.
 */
export function AddOnChoices({
  addOns,
  chosen,
  errors,
  onChange,
}: {
  addOns: readonly AddOnInfo[];
  chosen: ChosenAddOns;
  errors: FieldErrors;
  onChange: (next: ChosenAddOns) => void;
}) {
  const baseId = useId();
  const currency = useSession().tenant?.currency ?? '';
  const active = addOns.filter((addOn) => addOn.isActive);
  const optional = active.filter((addOn) => !addOn.isMandatory);
  const fees = active.filter((addOn) => addOn.isMandatory);
  if (active.length === 0) return null;

  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="mb-2 text-sm font-medium">Add-ons</legend>
      {optional.length === 0 && (
        <p className="text-sm text-muted-foreground">This product has no optional extras.</p>
      )}
      {optional.map((addOn) => {
        const id = `${baseId}-${addOn.id}`;
        const quantity = chosen[addOn.id];
        const picked = quantity !== undefined;
        const error = errors[`addOn.${addOn.id}`];
        return (
          <div key={addOn.id} className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Checkbox
              id={id}
              checked={picked}
              onChange={(event) => {
                const { [addOn.id]: _removed, ...rest } = chosen;
                onChange(event.target.checked ? { ...rest, [addOn.id]: '1' } : rest);
              }}
            />
            <label htmlFor={id} className="min-w-0 flex-1 text-sm">
              <span className="font-medium">{addOn.name}</span>{' '}
              <span className="text-muted-foreground">· {addOnPrice(addOn, currency)}</span>
            </label>
            {picked && addOn.pricingType !== 'PERCENT' && (
              <Input
                type="number"
                min={1}
                max={1000}
                step={1}
                aria-label={`${addOn.name}: how many`}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? `${id}-error` : undefined}
                className="w-20 tabular-nums"
                value={quantity}
                onChange={(event) => onChange({ ...chosen, [addOn.id]: event.target.value })}
              />
            )}
            {error && (
              <p id={`${id}-error`} className="w-full text-xs font-medium text-destructive">
                {error}
              </p>
            )}
          </div>
        );
      })}
      {fees.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Always charged:{' '}
          {fees.map((fee) => `${fee.name} (${addOnPrice(fee, currency)})`).join(', ')}.
        </p>
      )}
    </fieldset>
  );
}
