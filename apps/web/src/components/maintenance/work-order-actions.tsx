'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { AssetCondition, WorkOrderDetail, WorkOrderOutcome } from '@rentflow/types';
import { Alert, Button, Dialog, Field, RadioGroup, Select, Textarea, useToast } from '@rentflow/ui';
import {
  workOrderCancelSchema,
  workOrderCompleteSchema,
  type WorkOrderCancelInput,
} from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import type { z } from 'zod';
import { CONDITION_LABELS } from '@/components/catalog/labels';
import { FormFooter } from '@/components/inventory/form-footer';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { reportFormError } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { useMaintenanceChanged } from './use-maintenance';

/**
 * Stores a work order the API sent back after a change and refreshes what
 * shows it. Pass `units` when the unit's own status may have changed.
 */
export function useWorkOrderSaved() {
  const queryClient = useQueryClient();
  const changed = useMaintenanceChanged();
  return useCallback(
    (saved: WorkOrderDetail, options: { units?: boolean; calendar?: boolean } = {}) => {
      queryClient.setQueryData(queryKeys.maintenance.workOrder(saved.id), saved);
      changed(options);
    },
    [queryClient, changed],
  );
}

const CONDITIONS = Object.keys(CONDITION_LABELS) as AssetCondition[];

interface CompleteValues {
  /** Empty until a choice is made, so nothing is recorded by accident. */
  outcome: WorkOrderOutcome | '';
  workDone: string;
  /** "" leaves the asset's condition as it is. */
  conditionAfter: AssetCondition | '';
}

function CompleteForm({ order, onDone }: { order: WorkOrderDetail; onDone: () => void }) {
  const { toast } = useToast();
  const saved = useWorkOrderSaved();
  const changed = useMaintenanceChanged();
  const isAsset = order.unit.kind === 'ASSET';
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<CompleteValues>({
    defaultValues: { outcome: '', workDone: '', conditionAfter: '' },
  });
  const outcome = watch('outcome');

  const onSubmit = handleSubmit(async (values) => {
    const parsed = workOrderCompleteSchema.safeParse({
      outcome: values.outcome,
      workDone: values.workDone,
      ...(isAsset && values.conditionAfter ? { conditionAfter: values.conditionAfter } : {}),
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === 'outcome') {
          setError('outcome', { message: 'Choose how the work ended.' });
        } else if (issue.path[0] === 'workDone') {
          setError('workDone', { message: issue.message });
        } else if (issue.path[0] === 'conditionAfter') {
          setError('conditionAfter', { message: issue.message });
        }
      }
      return;
    }
    try {
      const result = await api.maintenance.workOrders.complete(order.id, parsed.data);
      toast({ title: 'Work completed', description: `${result.number} · ${result.unit.label}` });
      saved(result, { units: true });
      onDone();
    } catch (error) {
      reportFormError(error, setError, { fields: ['outcome', 'workDone', 'conditionAfter'] });
      changed({ calendar: false });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <div className="flex flex-col gap-1.5">
        <RadioGroup<WorkOrderOutcome | ''>
          legend={`What happens to ${order.unit.label} now?`}
          showLegend
          disabled={isSubmitting}
          value={outcome}
          onChange={(value) => setValue('outcome', value, { shouldDirty: true })}
          options={[
            {
              value: 'RETURNED_TO_SERVICE',
              label: 'Back in service',
              description: 'It can be rented out again.',
            },
            {
              value: 'STILL_OUT_OF_SERVICE',
              label: 'Still out of service',
              description:
                'This work is done but the unit is not ready. It stays in maintenance until more work is completed.',
            },
            ...(isAsset
              ? [
                  {
                    value: 'RETIRED' as const,
                    label: 'Retire the asset',
                    description:
                      'It is beyond repair and will never be rented again. This cannot be undone.',
                  },
                ]
              : []),
          ]}
        />
        {errors.outcome?.message && (
          <p role="alert" className="text-xs font-medium text-destructive">
            {errors.outcome.message}
          </p>
        )}
      </div>
      <Field
        label="What was done"
        hint="Kept in the unit’s maintenance history."
        error={errors.workDone?.message}
      >
        {(props) => (
          <Textarea
            rows={4}
            maxLength={4000}
            disabled={isSubmitting}
            {...props}
            {...register('workDone')}
          />
        )}
      </Field>
      {isAsset && outcome !== 'RETIRED' && (
        <Field
          label="Condition after the work (optional)"
          hint="Recorded in the asset’s condition history."
          error={errors.conditionAfter?.message}
        >
          {(props) => (
            <Select disabled={isSubmitting} {...props} {...register('conditionAfter')}>
              <option value="">Leave as it is</option>
              {CONDITIONS.map((condition) => (
                <option key={condition} value={condition}>
                  {CONDITION_LABELS[condition]}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      <FormFooter pending={isSubmitting} onCancel={onDone} destructive={outcome === 'RETIRED'}>
        {outcome === 'RETIRED' ? 'Complete and retire the asset' : 'Complete the work'}
      </FormFooter>
    </form>
  );
}

/** Finishes work in progress and says what becomes of the unit. */
export function CompleteWorkDialog({
  order,
  open,
  onClose,
}: {
  order: WorkOrderDetail;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={`Complete ${order.number}`}
      description={order.title}
    >
      {open && <CompleteForm order={order} onDone={onClose} />}
    </Dialog>
  );
}

function CancelForm({ order, onDone }: { order: WorkOrderDetail; onDone: () => void }) {
  const { toast } = useToast();
  const saved = useWorkOrderSaved();
  const changed = useMaintenanceChanged();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof workOrderCancelSchema>, unknown, WorkOrderCancelInput>({
    resolver: zodResolver(workOrderCancelSchema) as Resolver<
      z.input<typeof workOrderCancelSchema>,
      unknown,
      WorkOrderCancelInput
    >,
    defaultValues: { reason: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const result = await api.maintenance.workOrders.cancel(order.id, values);
      toast({ title: 'Work order cancelled', description: result.number });
      saved(result, { units: true });
      onDone();
    } catch (error) {
      reportFormError(error, setError, { fields: ['reason'] });
      changed({ calendar: false });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <p className="text-sm text-muted-foreground">
        {order.outOfService
          ? 'The time kept for this work becomes bookable again.'
          : 'Nothing changes for bookings; this work did not hold the unit’s time.'}
        {order.status === 'IN_PROGRESS' &&
          ' The work has started: check the unit’s status afterwards.'}
      </p>
      <Field label="Why is it cancelled?" error={errors.reason?.message}>
        {(props) => (
          <Textarea
            rows={3}
            maxLength={500}
            disabled={isSubmitting}
            {...props}
            {...register('reason')}
          />
        )}
      </Field>
      {/* "Cancel" would be read two ways here, so the buttons say what each does. */}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone} disabled={isSubmitting}>
          Keep the work order
        </Button>
        <SubmitButton pending={isSubmitting} variant="destructive">
          Cancel the work order
        </SubmitButton>
      </div>
    </form>
  );
}

/** Calls off work that is scheduled or in progress, with the reason. */
export function CancelWorkDialog({
  order,
  open,
  onClose,
}: {
  order: WorkOrderDetail;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Cancel ${order.number}?`}
      description={order.title}
    >
      {open && <CancelForm order={order} onDone={onClose} />}
    </Dialog>
  );
}
