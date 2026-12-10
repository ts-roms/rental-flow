'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { BalanceInfo } from '@rentflow/types';
import { Alert, Checkbox, Field, Input, Select, useToast } from '@rentflow/ui';
import {
  stockAdjustSchema,
  stockAvailabilitySchema,
  stockReceiveSchema,
  stockTransferSchema,
  stockWriteOffSchema,
  type StockAdjustInput,
  type StockAvailabilityInput,
  type StockReceiveInput,
  type StockTransferInput,
  type StockWriteOffInput,
} from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { useForm, useWatch, type FieldError, type UseFormRegisterReturn } from 'react-hook-form';
import type { z } from 'zod';
import { api } from '@/lib/api';
import { numberFieldMessage, reportFormError } from '@/lib/errors';
import { asNumber } from '@/lib/form';
import { useProduct, useProductOptions } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';
import { FormFooter } from './form-footer';
import { useActiveBranches } from './use-active-branches';

export type StockRowAction = 'adjust' | 'hold' | 'release' | 'writeOff' | 'transfer';

export const STOCK_ACTION_TITLES: Record<StockRowAction, string> = {
  adjust: 'Count and adjust',
  hold: 'Hold back from renting',
  release: 'Return to renting',
  writeOff: 'Write off stock',
  transfer: 'Transfer to another branch',
};

/** What a stock form does once the API accepted the change. */
function useStockSaved(onDone: () => void) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  return async (title: string, description: string) => {
    toast({ title, description });
    onDone();
    await queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
  };
}

const units = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'unit' : 'units'}`;

function stockLabel(balance: BalanceInfo): string {
  const item = balance.variant
    ? `${balance.product.name} (${balance.variant.name})`
    : balance.product.name;
  return `${item} at ${balance.branch.name}`;
}

const keyOf = (balance: BalanceInfo) => ({
  productId: balance.product.id,
  variantId: balance.variant?.id ?? null,
  branchId: balance.branch.id,
});

function QuantityField({
  label = 'Quantity',
  hint,
  error,
  registration,
}: {
  label?: string;
  hint?: string;
  error: FieldError | undefined;
  registration: UseFormRegisterReturn;
}) {
  return (
    <Field label={label} hint={hint} error={numberFieldMessage(error)} className="sm:max-w-48">
      {(props) => <Input type="number" min={0} step={1} {...props} {...registration} />}
    </Field>
  );
}

function ReasonField({
  required,
  error,
  registration,
}: {
  required: boolean;
  error: string | undefined;
  registration: UseFormRegisterReturn;
}) {
  return (
    <Field
      label={required ? 'Reason' : 'Reason (optional)'}
      hint="Kept in the inventory history."
      error={error}
    >
      {(props) => <Input autoComplete="off" maxLength={300} {...props} {...registration} />}
    </Field>
  );
}

// --- Receive -------------------------------------------------------------------

interface ReceiveStockFormProps {
  /** Fixes the product, on a product's own page. Leave out to let the user choose one. */
  product?: { id: string; name: string };
  onDone: () => void;
}

export function ReceiveStockForm({ product, onDone }: ReceiveStockFormProps) {
  const saved = useStockSaved(onDone);
  const { branches, ready } = useActiveBranches();
  const products = useProductOptions('QUANTITY', { enabled: !product });
  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof stockReceiveSchema>, unknown, StockReceiveInput>({
    resolver: zodResolver(stockReceiveSchema),
    defaultValues: { productId: product?.id ?? '', variantId: null, branchId: '', reason: '' },
  });
  const productId = useWatch({ control, name: 'productId' });
  const chosen = useProduct(productId || undefined);
  const variants = chosen.data?.variants.filter((variant) => variant.isActive) ?? [];
  const selectable = products.data?.items.filter((item) => item.status !== 'ARCHIVED') ?? [];

  const onSubmit = handleSubmit(async (values) => {
    try {
      const balance = await api.inventory.receive(values);
      await saved('Stock received', `${units(values.quantity)} of ${stockLabel(balance)}`);
    } catch (error) {
      reportFormError(error, setError, {
        fields: ['productId', 'variantId', 'branchId', 'quantity', 'reason'],
      });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      {!product && (
        <Field
          label="Product"
          hint={
            products.isSuccess && selectable.length === 0
              ? 'No product is tracked as counted stock yet.'
              : 'Products tracked as counted stock.'
          }
          error={errors.productId && 'Choose a product'}
        >
          {(props) => (
            <Select
              key={selectable.length}
              {...props}
              {...register('productId', { onChange: () => setValue('variantId', null) })}
            >
              <option value="">Choose…</option>
              {selectable.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.sku ? `${item.name} (${item.sku})` : item.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      {variants.length > 0 && (
        <Field label="Variant" error={errors.variantId?.message}>
          {(props) => (
            <Select
              {...props}
              {...register('variantId', {
                setValueAs: (value: string | null) => (value ? value : null),
              })}
            >
              <option value="">Choose…</option>
              {variants.map((variant) => (
                <option key={variant.id} value={variant.id}>
                  {variant.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      <Field
        label="Branch"
        hint={ready && branches.length === 0 ? 'No branch is available to you.' : undefined}
        error={
          errors.branchId &&
          (errors.branchId.type === 'server' ? errors.branchId.message : 'Choose a branch')
        }
      >
        {(props) => (
          <Select key={branches.length} {...props} {...register('branchId')}>
            <option value="">Choose…</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <QuantityField
        error={errors.quantity}
        registration={register('quantity', { setValueAs: asNumber })}
      />
      <ReasonField
        required={false}
        error={errors.reason?.message}
        registration={register('reason')}
      />
      <FormFooter pending={isSubmitting} onCancel={onDone}>
        Receive stock
      </FormFooter>
    </form>
  );
}

// --- Actions on one balance ------------------------------------------------------

interface RowFormProps {
  balance: BalanceInfo;
  onDone: () => void;
}

function AdjustForm({ balance, onDone }: RowFormProps) {
  const saved = useStockSaved(onDone);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof stockAdjustSchema>, unknown, StockAdjustInput>({
    resolver: zodResolver(stockAdjustSchema),
    defaultValues: { ...keyOf(balance), countedTotal: balance.quantityTotal, reason: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const next = await api.inventory.adjust(values);
      await saved('Stock adjusted', `${stockLabel(next)}: ${units(next.quantityTotal)}`);
    } catch (error) {
      reportFormError(error, setError, { fields: ['countedTotal', 'reason'] });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <QuantityField
        label="Counted total"
        hint={`Recorded now: ${units(balance.quantityTotal)}. The difference is logged as an adjustment.`}
        error={errors.countedTotal}
        registration={register('countedTotal', { setValueAs: asNumber })}
      />
      <ReasonField required error={errors.reason?.message} registration={register('reason')} />
      <FormFooter pending={isSubmitting} onCancel={onDone}>
        Save count
      </FormFooter>
    </form>
  );
}

function AvailabilityForm({ balance, onDone, available }: RowFormProps & { available: boolean }) {
  const saved = useStockSaved(onDone);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof stockAvailabilitySchema>, unknown, StockAvailabilityInput>({
    resolver: zodResolver(stockAvailabilitySchema),
    defaultValues: { ...keyOf(balance), available, reason: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const next = await api.inventory.setAvailability(values);
      await saved(
        available ? 'Stock returned to renting' : 'Stock held back',
        `${units(values.quantity)} of ${stockLabel(next)}`,
      );
    } catch (error) {
      reportFormError(error, setError, { fields: ['quantity', 'reason'] });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <QuantityField
        hint={
          available
            ? `${units(balance.quantityUnavailable)} held back now.`
            : `${units(balance.quantityRentable)} rentable now. Held-back units stay in the total but are not offered for rent.`
        }
        error={errors.quantity}
        registration={register('quantity', { setValueAs: asNumber })}
      />
      <ReasonField
        required={false}
        error={errors.reason?.message}
        registration={register('reason')}
      />
      <FormFooter pending={isSubmitting} onCancel={onDone}>
        {available ? 'Return to renting' : 'Hold back'}
      </FormFooter>
    </form>
  );
}

function WriteOffForm({ balance, onDone }: RowFormProps) {
  const saved = useStockSaved(onDone);
  const baseId = useId();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof stockWriteOffSchema>, unknown, StockWriteOffInput>({
    resolver: zodResolver(stockWriteOffSchema),
    defaultValues: { ...keyOf(balance), fromUnavailable: false, reason: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const next = await api.inventory.writeOff(values);
      await saved('Stock written off', `${units(values.quantity)} of ${stockLabel(next)}`);
    } catch (error) {
      reportFormError(error, setError, { fields: ['quantity', 'fromUnavailable', 'reason'] });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <p className="text-sm text-muted-foreground">
        Written-off units leave the total for good, for example when they are lost or beyond repair.
      </p>
      <QuantityField
        hint={`${units(balance.quantityRentable)} rentable and ${units(balance.quantityUnavailable)} held back now.`}
        error={errors.quantity}
        registration={register('quantity', { setValueAs: asNumber })}
      />
      <div className="flex items-start gap-3">
        <Checkbox
          id={`${baseId}-held`}
          className="mt-0.5"
          aria-describedby={`${baseId}-held-hint`}
          {...register('fromUnavailable')}
        />
        <div className="flex flex-col gap-0.5 text-sm">
          <label htmlFor={`${baseId}-held`} className="font-medium">
            From held-back units
          </label>
          <span id={`${baseId}-held-hint`} className="text-muted-foreground">
            Take the units from those already held back, such as broken ones.
          </span>
        </div>
      </div>
      <ReasonField required error={errors.reason?.message} registration={register('reason')} />
      <FormFooter pending={isSubmitting} onCancel={onDone} destructive>
        Write off
      </FormFooter>
    </form>
  );
}

function TransferForm({ balance, onDone }: RowFormProps) {
  const saved = useStockSaved(onDone);
  const { branches, ready } = useActiveBranches();
  const destinations = branches.filter((branch) => branch.id !== balance.branch.id);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof stockTransferSchema>, unknown, StockTransferInput>({
    resolver: zodResolver(stockTransferSchema),
    defaultValues: {
      productId: balance.product.id,
      variantId: balance.variant?.id ?? null,
      fromBranchId: balance.branch.id,
      toBranchId: '',
      reason: '',
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await api.inventory.transfer(values);
      const to = destinations.find((branch) => branch.id === values.toBranchId)?.name;
      await saved(
        'Stock transferred',
        `${units(values.quantity)} of ${stockLabel(balance)}${to ? ` to ${to}` : ''}`,
      );
    } catch (error) {
      reportFormError(error, setError, { fields: ['toBranchId', 'quantity', 'reason'] });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field
        label="To branch"
        hint={
          ready && destinations.length === 0
            ? 'There is no other branch available to you.'
            : undefined
        }
        error={
          errors.toBranchId &&
          (errors.toBranchId.type === 'server' ? errors.toBranchId.message : 'Choose a branch')
        }
      >
        {(props) => (
          <Select key={destinations.length} {...props} {...register('toBranchId')}>
            <option value="">Choose…</option>
            {destinations.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <QuantityField
        hint={`${units(balance.quantityRentable)} can be moved. Held-back units stay where they are.`}
        error={errors.quantity}
        registration={register('quantity', { setValueAs: asNumber })}
      />
      <ReasonField
        required={false}
        error={errors.reason?.message}
        registration={register('reason')}
      />
      <FormFooter pending={isSubmitting} onCancel={onDone} disabled={destinations.length === 0}>
        Transfer
      </FormFooter>
    </form>
  );
}

/** The form for one action on one line of stock. */
export function StockRowForm({
  action,
  balance,
  onDone,
}: RowFormProps & { action: StockRowAction }) {
  switch (action) {
    case 'adjust':
      return <AdjustForm balance={balance} onDone={onDone} />;
    case 'hold':
      return <AvailabilityForm balance={balance} onDone={onDone} available={false} />;
    case 'release':
      return <AvailabilityForm balance={balance} onDone={onDone} available />;
    case 'writeOff':
      return <WriteOffForm balance={balance} onDone={onDone} />;
    case 'transfer':
      return <TransferForm balance={balance} onDone={onDone} />;
  }
}

export { stockLabel };
