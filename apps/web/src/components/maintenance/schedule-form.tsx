'use client';

import type { MaintenanceScheduleInfo, WorkOrderType } from '@rentflow/types';
import { Alert, Dialog, Field, Input, Select, Textarea, useToast } from '@rentflow/ui';
import { maintenanceScheduleSchema, maintenanceScheduleUpdateSchema } from '@rentflow/validation';
import { useState } from 'react';
import { useForm, type Path } from 'react-hook-form';
import { FormFooter } from '@/components/inventory/form-footer';
import { issueErrors, wholeNumber } from '@/components/pricing/form-issues';
import { Switch } from '@/components/storefront-admin/switch';
import { api } from '@/lib/api';
import { reportFormError } from '@/lib/errors';
import { WORK_ORDER_TYPE_LABELS, WORK_ORDER_TYPES } from './labels';
import { pickedFrom, unitBody, UnitPicker, type PickedUnit } from './unit-picker';
import { useMaintenanceChanged } from './use-maintenance';

interface Values {
  title: string;
  instructions: string;
  type: WorkOrderType;
  /** Numbers are typed as text and checked when the form is sent. */
  intervalDays: string;
  durationMinutes: string;
  leadDays: string;
  nextDueOn: string;
}

const FIELDS: readonly Path<Values>[] = [
  'title',
  'instructions',
  'type',
  'intervalDays',
  'durationMinutes',
  'leadDays',
  'nextDueOn',
];

function ScheduleForm({
  schedule,
  fixedUnit,
  onDone,
}: {
  schedule?: MaintenanceScheduleInfo;
  fixedUnit?: PickedUnit;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const changed = useMaintenanceChanged();
  const [unit, setUnit] = useState<PickedUnit | null>(
    schedule ? pickedFrom(schedule.unit, schedule.branch) : (fixedUnit ?? null),
  );
  const [unitError, setUnitError] = useState<string>();
  const [outOfService, setOutOfService] = useState(schedule?.outOfService ?? true);
  const [active, setActive] = useState(schedule?.active ?? true);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    defaultValues: {
      title: schedule?.title ?? '',
      instructions: schedule?.instructions ?? '',
      type: schedule?.type ?? 'PREVENTIVE',
      intervalDays: schedule ? String(schedule.intervalDays) : '',
      durationMinutes: String(schedule?.durationMinutes ?? 120),
      leadDays: String(schedule?.leadDays ?? 7),
      nextDueOn: schedule?.nextDueOn ?? '',
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setUnitError(undefined);
    if (!schedule && !unit) {
      setUnitError('Choose the asset or resource to look after');
      return;
    }
    const body = {
      title: values.title,
      instructions: values.instructions,
      type: values.type,
      intervalDays: wholeNumber(values.intervalDays) ?? undefined,
      durationMinutes: wholeNumber(values.durationMinutes) ?? undefined,
      leadDays: wholeNumber(values.leadDays) ?? undefined,
      nextDueOn: values.nextDueOn,
      outOfService,
      active,
    };
    const parsed = schedule
      ? maintenanceScheduleUpdateSchema.safeParse(body)
      : maintenanceScheduleSchema.safeParse({ ...(unit ? unitBody(unit) : {}), ...body });
    if (!parsed.success) {
      for (const [path, message] of Object.entries(issueErrors(parsed.error.issues))) {
        const field = FIELDS.find((name) => name === path);
        if (field) {
          setError(field, {
            message: field === 'nextDueOn' && !values.nextDueOn ? 'Choose a date' : message,
          });
        } else setUnitError(message);
      }
      return;
    }
    try {
      const saved = schedule
        ? await api.maintenance.schedules.update(schedule.id, parsed.data)
        : await api.maintenance.schedules.create(
            parsed.data as Parameters<typeof api.maintenance.schedules.create>[0],
          );
      toast({
        title: schedule ? 'Schedule saved' : 'Schedule added',
        description: `${saved.title} · ${saved.unit.label}`,
      });
      changed({ calendar: false });
      onDone();
    } catch (error) {
      reportFormError(error, setError, { fields: FIELDS });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <UnitPicker
        value={unit}
        onChange={(next) => {
          setUnit(next);
          setUnitError(undefined);
        }}
        error={unitError}
        fixed={Boolean(schedule || fixedUnit)}
      />
      <Field
        label="What is done"
        hint="Such as “Oil change” or “Deep clean”."
        error={errors.title?.message}
      >
        {(props) => <Input maxLength={120} autoComplete="off" {...props} {...register('title')} />}
      </Field>
      <Field label="Type of work" error={errors.type?.message}>
        {(props) => (
          <Select {...props} {...register('type')}>
            {WORK_ORDER_TYPES.map((type) => (
              <option key={type} value={type}>
                {WORK_ORDER_TYPE_LABELS[type]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field
        label="Instructions (optional)"
        hint="Copied onto every work order this schedule raises."
        error={errors.instructions?.message}
      >
        {(props) => <Textarea rows={3} maxLength={4000} {...props} {...register('instructions')} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Repeat every (days)"
          hint="30 is about monthly, 90 quarterly, 365 yearly."
          error={errors.intervalDays?.message}
        >
          {(props) => (
            <Input
              inputMode="numeric"
              maxLength={4}
              autoComplete="off"
              {...props}
              {...register('intervalDays')}
            />
          )}
        </Field>
        <Field
          label="Next due on"
          hint="The date at the unit’s branch."
          error={errors.nextDueOn?.message}
        >
          {(props) => <Input type="date" {...props} {...register('nextDueOn')} />}
        </Field>
        <Field
          label="How long it takes (minutes)"
          hint="120 is two hours; 1440 is a whole day."
          error={errors.durationMinutes?.message}
        >
          {(props) => (
            <Input
              inputMode="numeric"
              maxLength={5}
              autoComplete="off"
              {...props}
              {...register('durationMinutes')}
            />
          )}
        </Field>
        <Field
          label="Raise the work order this many days ahead"
          hint="So the time is kept free before customers book it."
          error={errors.leadDays?.message}
        >
          {(props) => (
            <Input
              inputMode="numeric"
              maxLength={2}
              autoComplete="off"
              {...props}
              {...register('leadDays')}
            />
          )}
        </Field>
      </div>
      <div className="flex items-start justify-between gap-4 rounded-md border border-border p-3">
        <div className="flex flex-col gap-0.5 text-sm">
          <span className="font-medium">Takes the unit out of service</span>
          <span className="text-muted-foreground">
            Keeps the time of each work order out of booking.
          </span>
        </div>
        <Switch
          label="Takes the unit out of service"
          checked={outOfService}
          onChange={setOutOfService}
          disabled={isSubmitting}
        />
      </div>
      <div className="flex items-start justify-between gap-4 rounded-md border border-border p-3">
        <div className="flex flex-col gap-0.5 text-sm">
          <span className="font-medium">Active</span>
          <span className="text-muted-foreground">
            A paused schedule raises no work orders until it is switched on again.
          </span>
        </div>
        <Switch
          label="Schedule is active"
          checked={active}
          onChange={setActive}
          disabled={isSubmitting}
        />
      </div>
      <FormFooter pending={isSubmitting} onCancel={onDone}>
        {schedule ? 'Save schedule' : 'Add schedule'}
      </FormFooter>
    </form>
  );
}

/** Adds a preventive maintenance schedule, or changes one. */
export function ScheduleDialog({
  open,
  schedule,
  onClose,
}: {
  open: boolean;
  /** The schedule to change. Null adds a new one. */
  schedule: MaintenanceScheduleInfo | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={schedule ? 'Change the schedule' : 'Add a schedule'}
      description="Work that comes round regularly, such as servicing or deep cleaning. A work order is raised ahead of each due date."
    >
      {open && (
        <ScheduleForm
          key={schedule?.id ?? 'new'}
          schedule={schedule ?? undefined}
          onDone={onClose}
        />
      )}
    </Dialog>
  );
}
