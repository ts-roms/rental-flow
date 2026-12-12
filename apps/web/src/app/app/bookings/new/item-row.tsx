'use client';

import { INVENTORY_MODEL_LABELS, type ProductSummary } from '@rentflow/types';
import { Alert, Button, Checkbox, Field, Input, Select } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Package, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { AvailabilityNote, useAvailability } from '@/components/bookings/availability';
import { SlotPicker } from '@/components/bookings/slot-picker';
import { AddOnChoices } from '@/components/pricing/add-on-choices';
import type { FieldErrors } from '@/components/pricing/form-issues';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { useProduct } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';
import { quantityOf, type ItemDraft } from './draft';

interface ItemRowProps {
  /** The row's place in the list, starting at 0. */
  index: number;
  item: ItemDraft;
  products: readonly ProductSummary[];
  branchId: string;
  /** The booking period as ISO instants, once it is entered and in order. */
  period: { startsAt: string; endsAt: string } | null;
  /** The date the slot helper opens on, "YYYY-MM-DD". */
  slotDate: string;
  /** Messages for this row, keyed without the "items.N." prefix. "" is the row as a whole. */
  errors: FieldErrors;
  onChange: (patch: Partial<ItemDraft>) => void;
  onRemove: () => void;
  /** Sets the booking period, when a slot is picked. */
  onPickPeriod: (startsAt: string, endsAt: string) => void;
}

/** One product of a booking: what, how many, which units, and which extras. */
export function ItemRow({
  index,
  item,
  products,
  branchId,
  period,
  slotDate,
  errors,
  onChange,
  onRemove,
  onPickPeriod,
}: ItemRowProps) {
  const { can } = useAuth();
  const baseId = useId();
  const [pickingSlot, setPickingSlot] = useState(false);
  const canSeeAvailability = can('bookings.read');
  const canSeeAddOns = can('pricing.read');

  const product = useProduct(item.productId || undefined);
  const addOns = useQuery({
    queryKey: queryKeys.pricing.addOns({ productId: item.productId }),
    queryFn: ({ signal }) => api.pricing.addOns.list({ productId: item.productId }, { signal }),
    enabled: canSeeAddOns && Boolean(item.productId),
  });

  const listed = products.find((option) => option.id === item.productId);
  const model = product.data?.inventoryModel ?? listed?.inventoryModel;
  const variants = product.data?.variants.filter((variant) => variant.isActive) ?? [];
  const needsVariant = model === 'QUANTITY' && variants.length > 0;
  const quantity = quantityOf(item);

  const availability = useAvailability(
    canSeeAvailability &&
      item.productId &&
      branchId &&
      period &&
      quantity !== null &&
      !(needsVariant && !item.variantId)
      ? {
          productId: item.productId,
          ...(item.variantId ? { variantId: item.variantId } : {}),
          branchId,
          ...period,
          quantity,
        }
      : null,
  );
  const units = model === 'QUANTITY' ? [] : (availability.data?.units ?? []);
  const name = product.data?.name ?? listed?.name ?? `Item ${index + 1}`;
  const sku = product.data?.sku ?? listed?.sku;

  function toggleUnit(unitId: string, checked: boolean) {
    onChange({
      unitIds: checked
        ? [...item.unitIds, unitId]
        : item.unitIds.filter((chosen) => chosen !== unitId),
    });
  }

  return (
    <fieldset className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-4 shadow-sm">
      <legend className="sr-only">Item {index + 1}</legend>
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
        >
          <Package className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate font-semibold">
            {product.isPending && !listed ? 'Loading the product…' : name}
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {[sku, model ? INVENTORY_MODEL_LABELS[model] : null].filter(Boolean).join(' · ')}
          </span>
          {errors.productId && (
            <span role="alert" className="text-xs font-medium text-destructive">
              {errors.productId}
            </span>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <div className="flex items-center gap-1.5">
            <label htmlFor={`${baseId}-quantity`} className="sr-only">
              Quantity
            </label>
            <Input
              id={`${baseId}-quantity`}
              type="number"
              min={1}
              step={1}
              placeholder="Qty"
              aria-invalid={errors.quantity ? true : undefined}
              aria-describedby={errors.quantity ? `${baseId}-quantity-error` : undefined}
              className="h-9 w-20 text-center tabular-nums"
              value={item.quantity}
              onChange={(event) => onChange({ quantity: event.target.value })}
            />
            <Button
              variant="ghost"
              size="sm"
              className="size-9 shrink-0 p-0 text-muted-foreground hover:text-destructive"
              aria-label={`Remove ${name}`}
              title="Remove"
              onClick={onRemove}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
          {errors.quantity && (
            <span
              id={`${baseId}-quantity-error`}
              role="alert"
              className="max-w-48 text-right text-xs font-medium text-destructive"
            >
              {errors.quantity}
            </span>
          )}
        </div>
      </div>
      {errors[''] && <Alert variant="danger">{errors['']}</Alert>}
      {variants.length > 0 && (
        <Field
          label="Variant"
          hint={needsVariant ? 'Stock is counted per variant.' : undefined}
          error={errors.variantId}
          className="sm:max-w-sm"
        >
          {(props) => (
            <Select
              key={variants.length}
              {...props}
              value={item.variantId}
              onChange={(event) => onChange({ variantId: event.target.value, unitIds: [] })}
            >
              <option value="">{needsVariant ? 'Choose…' : 'Any variant'}</option>
              {variants.map((variant) => (
                <option key={variant.id} value={variant.id}>
                  {variant.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      {product.isError && (
        <Alert variant="danger" title="We could not load this product">
          {errorMessage(product.error)}
        </Alert>
      )}

      {item.productId && (
        <div aria-live="polite">
          {!canSeeAvailability ? (
            <p className="text-sm text-muted-foreground">
              Your role cannot see availability. The booking is refused if the units are not free.
            </p>
          ) : !branchId || !period ? (
            <p className="text-sm text-muted-foreground">
              Choose a branch and a period to see what is free.
            </p>
          ) : needsVariant && !item.variantId ? (
            <p className="text-sm text-muted-foreground">Choose a variant to see what is free.</p>
          ) : quantity === null ? null : (
            <AvailabilityNote state={availability} />
          )}
        </div>
      )}

      {model === 'RESOURCE' && branchId && canSeeAvailability && (
        <div className="flex flex-col gap-3">
          <div>
            <Button
              variant="outline"
              size="sm"
              aria-expanded={pickingSlot}
              onClick={() => setPickingSlot((open) => !open)}
            >
              <CalendarClock aria-hidden="true" />
              {pickingSlot ? 'Hide the slots' : 'Pick a slot'}
            </Button>
          </div>
          {pickingSlot && (
            <SlotPicker
              productId={item.productId}
              branchId={branchId}
              defaultDate={slotDate}
              selected={
                period ? { startsAt: period.startsAt, resourceId: item.unitIds[0] } : undefined
              }
              onPick={(slot) => {
                onPickPeriod(slot.startsAt, slot.endsAt);
                onChange({ quantity: '1', chooseUnits: true, unitIds: [slot.resourceId] });
              }}
            />
          )}
        </div>
      )}

      {model && model !== 'QUANTITY' && (units.length > 0 || item.chooseUnits) && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${baseId}-choose`}
              checked={item.chooseUnits}
              onChange={(event) => onChange({ chooseUnits: event.target.checked, unitIds: [] })}
            />
            <label htmlFor={`${baseId}-choose`} className="text-sm font-medium">
              Choose specific units
            </label>
          </div>
          {!item.chooseUnits ? (
            <p className="text-xs text-muted-foreground">
              Left unticked, free units are chosen automatically.
            </p>
          ) : units.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {item.unitIds.length > 0
                ? `${item.unitIds.length.toLocaleString()} unit${item.unitIds.length === 1 ? '' : 's'} chosen. Set a branch and a period to see every unit.`
                : 'Set a branch and a period to see the units.'}
            </p>
          ) : (
            <fieldset className="flex min-w-0 flex-col gap-2">
              <legend className="mb-1 text-xs text-muted-foreground">
                Choose exactly {quantity?.toLocaleString() ?? 'as many as the quantity'}.{' '}
                {item.unitIds.length.toLocaleString()} chosen.
              </legend>
              <ul className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {units.map((unit) => {
                  const checked = item.unitIds.includes(unit.id);
                  const id = `${baseId}-unit-${unit.id}`;
                  return (
                    <li key={unit.id} className="flex items-center gap-2">
                      <Checkbox
                        id={id}
                        checked={checked}
                        // A taken unit can be unticked but not ticked.
                        disabled={!unit.free && !checked}
                        onChange={(event) => toggleUnit(unit.id, event.target.checked)}
                      />
                      <label htmlFor={id} className="min-w-0 text-sm">
                        {unit.label}
                        {!unit.free && <span className="text-muted-foreground"> · not free</span>}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          )}
          {errors.unitIds && (
            <p role="alert" className="text-xs font-medium text-destructive">
              {errors.unitIds}
            </p>
          )}
        </div>
      )}

      {item.productId &&
        canSeeAddOns &&
        (addOns.isError ? (
          <Alert variant="danger" title="We could not load the add-ons for this product">
            {errorMessage(addOns.error)}
          </Alert>
        ) : (
          addOns.data && (
            <AddOnChoices
              addOns={addOns.data}
              chosen={item.addOns}
              errors={errors}
              onChange={(next) => onChange({ addOns: next })}
            />
          )
        ))}
      {errors.addOns && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {errors.addOns}
        </p>
      )}
    </fieldset>
  );
}
