'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { MaintenancePriority, MaintenanceRequestInfo } from '@rentflow/types';
import { Alert, Dialog, Field, Input, RadioGroup, Select, Textarea, useToast } from '@rentflow/ui';
import {
  maintenanceRequestCloseSchema,
  maintenanceRequestSchema,
  type MaintenanceRequestCloseInput,
} from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import { FormFooter } from '@/components/inventory/form-footer';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { reportFormError } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { PRIORITIES, PRIORITY_LABELS } from './labels';
import { unitBody, UnitPicker, type PickedUnit } from './unit-picker';
import { useMaintenanceChanged } from './use-maintenance';

/** Damage found at a return, which a request can be raised from. */
export interface DamageSource {
  id: string;
  description: string;
  assetTag: string;
}

interface ReportValues {
  title: string;
  description: string;
  priority: MaintenancePriority;
}

function firstLine(text: string): string {
  const line = text.trim().split(/\r?\n/)[0] ?? '';
  return line.length > 120 ? `${line.slice(0, 119).trimEnd()}…` : line;
}

function ReportForm({
  fixedUnit,
  damage,
  onDone,
}: {
  fixedUnit?: PickedUnit;
  damage?: DamageSource;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const changed = useMaintenanceChanged();
  const [unit, setUnit] = useState<PickedUnit | null>(fixedUnit ?? null);
  const [unitError, setUnitError] = useState<string>();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ReportValues>({
    defaultValues: {
      title: damage ? firstLine(damage.description) : '',
      description: damage?.description.slice(0, 2000) ?? '',
      priority: 'NORMAL',
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setUnitError(undefined);
    if (!damage && !unit) {
      setUnitError('Choose the asset or resource that has the problem');
      return;
    }
    const parsed = maintenanceRequestSchema.safeParse({
      ...(damage ? { damageReportId: damage.id } : unit ? unitBody(unit) : {}),
      ...values,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = (['title', 'description', 'priority'] as const).find(
          (name) => name === issue.path[0],
        );
        if (field) setError(field, { message: issue.message });
        else setUnitError(issue.message);
      }
      return;
    }
    try {
      const saved = await api.maintenance.requests.create(parsed.data);
      toast({
        title: 'Maintenance request raised',
        description: `${saved.number} · ${saved.unit.label}`,
      });
      changed({ calendar: false });
      onDone();
    } catch (error) {
      // A request that already exists for this damage is answered with the API's own words.
      reportFormError(error, setError, { fields: ['title', 'description', 'priority'] });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && (
        <Alert variant="danger">
          <p>{errors.root.message}</p>
          {damage && (
            <p className="mt-1">
              <TextLink href="/app/maintenance?tab=requests">
                Open the maintenance requests
              </TextLink>
            </p>
          )}
        </Alert>
      )}
      {damage ? (
        <p className="rounded-md border border-border p-3 text-sm">
          <span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Asset
          </span>
          <span className="font-medium">{damage.assetTag}</span>
          <span className="block text-muted-foreground">Taken from the damage report.</span>
        </p>
      ) : (
        <UnitPicker
          value={unit}
          onChange={(next) => {
            setUnit(next);
            setUnitError(undefined);
          }}
          error={unitError}
          fixed={Boolean(fixedUnit)}
        />
      )}
      <Field label="What is wrong" hint="A short title." error={errors.title?.message}>
        {(props) => <Input maxLength={120} autoComplete="off" {...props} {...register('title')} />}
      </Field>
      <Field
        label="Details (optional)"
        hint="What you saw, and anything that helps whoever repairs it."
        error={errors.description?.message}
      >
        {(props) => <Textarea rows={4} maxLength={2000} {...props} {...register('description')} />}
      </Field>
      <Field label="Priority" error={errors.priority?.message}>
        {(props) => (
          <Select {...props} {...register('priority')}>
            {PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {PRIORITY_LABELS[priority]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <p className="text-xs text-muted-foreground">
        A request only records the problem. The unit stays bookable until work is planned for it.
      </p>
      <FormFooter pending={isSubmitting} onCancel={onDone}>
        {damage ? 'Raise maintenance request' : 'Report the problem'}
      </FormFooter>
    </form>
  );
}

/** Records a problem with a unit, optionally one fixed unit or a damage report. */
export function ReportProblemDialog({
  open,
  onClose,
  unit,
  damage,
}: {
  open: boolean;
  onClose: () => void;
  unit?: PickedUnit;
  damage?: DamageSource | null;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={damage ? 'Raise a maintenance request' : 'Report a problem'}
      description={
        damage
          ? 'Asks for the damage found at the return to be repaired.'
          : 'Tell the people who look after the units that something needs attention.'
      }
    >
      {open && (
        <ReportForm
          key={damage?.id ?? unit?.id ?? 'new'}
          fixedUnit={unit}
          damage={damage ?? undefined}
          onDone={onClose}
        />
      )}
    </Dialog>
  );
}

type Outcome = MaintenanceRequestCloseInput['outcome'];
interface CloseValues {
  /** Empty until a choice is made, so nothing is recorded by accident. */
  outcome: Outcome | '';
  resolution: string;
}

function CloseForm({ request, onDone }: { request: MaintenanceRequestInfo; onDone: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const changed = useMaintenanceChanged();
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<CloseValues, unknown, MaintenanceRequestCloseInput>({
    // The form starts with no outcome chosen, which the schema then refuses.
    resolver: zodResolver(maintenanceRequestCloseSchema) as unknown as Resolver<
      CloseValues,
      unknown,
      MaintenanceRequestCloseInput
    >,
    defaultValues: { outcome: '', resolution: '' },
  });
  const outcome = watch('outcome');

  const onSubmit = handleSubmit(async (values) => {
    try {
      await api.maintenance.requests.close(request.id, values);
      toast({
        title: values.outcome === 'RESOLVED' ? 'Request resolved' : 'Request rejected',
        description: request.number,
      });
      changed({ calendar: false });
      // Resolving a request raised from damage marks that damage as resolved on its rental.
      if (request.damageReportId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.rentals.all });
      }
      onDone();
    } catch (error) {
      reportFormError(error, setError, { fields: ['outcome', 'resolution'] });
      changed({ calendar: false });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <div className="flex flex-col gap-1.5">
        <RadioGroup<Outcome | ''>
          legend="How does it end?"
          showLegend
          disabled={isSubmitting}
          value={outcome}
          onChange={(value) =>
            setValue('outcome', value, { shouldDirty: true, shouldValidate: true })
          }
          options={[
            {
              value: 'RESOLVED',
              label: 'Resolved',
              description: 'The problem was dealt with.',
            },
            {
              value: 'REJECTED',
              label: 'Rejected',
              description: 'Nothing will be done, for example because it was not a real problem.',
            },
          ]}
        />
        {errors.outcome && (
          <p role="alert" className="text-xs font-medium text-destructive">
            Choose Resolved or Rejected.
          </p>
        )}
      </div>
      <Field label="What was decided" error={errors.resolution?.message}>
        {(props) => (
          <Textarea
            rows={3}
            maxLength={1000}
            disabled={isSubmitting}
            {...props}
            {...register('resolution')}
          />
        )}
      </Field>
      <FormFooter pending={isSubmitting} onCancel={onDone}>
        Close the request
      </FormFooter>
    </form>
  );
}

/** Ends a request as resolved or rejected, with what was decided. */
export function CloseRequestDialog({
  request,
  onClose,
}: {
  request: MaintenanceRequestInfo | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={request !== null}
      onClose={onClose}
      title={request ? `Close ${request.number}` : 'Close the request'}
      description={request ? `${request.title} · ${request.unit.label}` : undefined}
    >
      {request && <CloseForm key={request.id} request={request} onDone={onClose} />}
    </Dialog>
  );
}
