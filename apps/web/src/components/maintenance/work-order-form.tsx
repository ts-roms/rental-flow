'use client';

import {
  MaintenanceErrorCodes,
  type MaintenancePriority,
  type MaintenanceRequestInfo,
  type WorkOrderDetail,
  type WorkOrderType,
} from '@rentflow/types';
import { Alert, Dialog, Field, Input, Select, Textarea, useToast } from '@rentflow/ui';
import { workOrderSchema, workOrderUpdateSchema } from '@rentflow/validation';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm, type Path } from 'react-hook-form';
import { viewerTimezone } from '@/components/bookings/time';
import { FormFooter } from '@/components/inventory/form-footer';
import { toZonedInputValue, zonedInputToIso } from '@/components/rentals/time';
import { Switch } from '@/components/storefront-admin/switch';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage, hasErrorCode, reportFormError } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { PRIORITIES, PRIORITY_LABELS, WORK_ORDER_TYPE_LABELS, WORK_ORDER_TYPES } from './labels';
import { pickedFrom, unitBody, UnitPicker, type PickedUnit } from './unit-picker';
import { useBranchTimezone, useMaintenanceChanged } from './use-maintenance';

interface Values {
  type: WorkOrderType;
  priority: MaintenancePriority;
  title: string;
  instructions: string;
  /** A user id, or "" for nobody yet. */
  assignedToId: string;
  /** `datetime-local` values, as a clock at the branch shows them. */
  plannedStart: string;
  plannedEnd: string;
}

const FIELDS: readonly Path<Values>[] = [
  'type',
  'priority',
  'title',
  'instructions',
  'assignedToId',
  'plannedStart',
  'plannedEnd',
];

const HOUR_MS = 60 * 60 * 1000;

/** The people work can be given to: active members, or only oneself without access to the team. */
function useAssignees(current: { id: string; name: string } | null) {
  const { can, session } = useAuth();
  const canList = can('members.read');
  const members = useQuery({
    queryKey: queryKeys.members,
    queryFn: ({ signal }) => api.members.list({ signal }),
    enabled: canList,
  });
  const options = new Map<string, string>();
  // Whoever has the work now stays selectable even if they cannot be listed.
  if (current) options.set(current.id, current.name);
  if (canList) {
    for (const member of members.data ?? []) {
      if (member.status !== 'ACTIVE') continue;
      const name = `${member.firstName} ${member.lastName}`.trim() || member.email;
      options.set(member.userId, member.isSelf ? `${name} (you)` : name);
    }
  } else if (session) {
    options.set(session.user.id, 'Me');
  }
  return {
    options: [...options].map(([id, name]) => ({ id, name })),
    loading: canList && members.isPending,
    hint: canList
      ? 'They are told about the work. Leave empty to decide later.'
      : 'Your role cannot see the team, so you can only take the work yourself.',
  };
}

function WorkOrderForm({
  order,
  request,
  fixedUnit,
  onDone,
  onSaved,
}: {
  /** The work order to change. Leave out to plan a new one. */
  order?: WorkOrderDetail;
  /** The request the new work answers. Its unit is used. */
  request?: MaintenanceRequestInfo;
  fixedUnit?: PickedUnit;
  onDone: () => void;
  onSaved?: (saved: WorkOrderDetail) => void;
}) {
  const { toast } = useToast();
  const changed = useMaintenanceChanged();
  const branchTimezone = useBranchTimezone();
  const { session } = useAuth();
  const startingUnit = order
    ? pickedFrom(order.unit, order.branch)
    : request
      ? pickedFrom(request.unit, request.branch)
      : (fixedUnit ?? null);
  const [unit, setUnit] = useState<PickedUnit | null>(startingUnit);
  const [unitError, setUnitError] = useState<string>();
  const [outOfService, setOutOfService] = useState(order ? order.outOfService : true);
  const [booked, setBooked] = useState<string>();
  const unitFixed = Boolean(order || request || fixedUnit);
  const tz = order?.timezone ?? branchTimezone(unit?.branchId);
  const assignees = useAssignees(order?.assignedTo ?? null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    defaultValues: () => {
      if (order) {
        return Promise.resolve({
          type: order.type,
          priority: order.priority,
          title: order.title,
          instructions: order.instructions,
          assignedToId: order.assignedTo?.id ?? '',
          plannedStart: toZonedInputValue(order.plannedStart, order.timezone),
          plannedEnd: toZonedInputValue(order.plannedEnd, order.timezone),
        });
      }
      // The next full hour, for two hours, as a first suggestion.
      const start = Math.ceil(Date.now() / HOUR_MS) * HOUR_MS;
      const zone = branchTimezone(startingUnit?.branchId) ?? session?.tenant?.timezone;
      return Promise.resolve({
        type: 'REPAIR' as const,
        priority: request?.priority ?? ('NORMAL' as const),
        title: request?.title ?? '',
        instructions: '',
        assignedToId: '',
        plannedStart: toZonedInputValue(new Date(start).toISOString(), zone),
        plannedEnd: toZonedInputValue(new Date(start + 2 * HOUR_MS).toISOString(), zone),
      });
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setBooked(undefined);
    setUnitError(undefined);
    const plannedStart = zonedInputToIso(values.plannedStart, tz);
    const plannedEnd = zonedInputToIso(values.plannedEnd, tz);
    if (!plannedStart) setError('plannedStart', { message: 'Enter when the work starts' });
    if (!plannedEnd) setError('plannedEnd', { message: 'Enter when the work ends' });
    if (!order && !unit) setUnitError('Choose the asset or resource the work is on');
    if (!plannedStart || !plannedEnd || (!order && !unit)) return;

    const shared = {
      type: values.type,
      priority: values.priority,
      title: values.title,
      instructions: values.instructions,
      assignedToId: values.assignedToId || null,
    };
    const report = (issues: readonly { path: readonly PropertyKey[]; message: string }[]) => {
      for (const issue of issues) {
        const field = FIELDS.find((name) => name === issue.path[0]);
        if (field) setError(field, { message: issue.message });
        else if (issue.path[0] === 'assetId' || issue.path[0] === 'requestId') {
          setUnitError(issue.message);
        } else setError('root', { message: issue.message });
      }
    };

    try {
      let saved: WorkOrderDetail;
      if (order) {
        // The time is sent when it moved, or to try again to keep it free.
        const moved =
          order.notReserved ||
          new Date(plannedStart).getTime() !== new Date(order.plannedStart).getTime() ||
          new Date(plannedEnd).getTime() !== new Date(order.plannedEnd).getTime();
        const parsed = workOrderUpdateSchema.safeParse({
          ...shared,
          ...(moved ? { plannedStart, plannedEnd } : {}),
        });
        if (!parsed.success) return report(parsed.error.issues);
        saved = await api.maintenance.workOrders.update(order.id, parsed.data);
        toast({ title: 'Work order saved', description: saved.number });
      } else {
        const parsed = workOrderSchema.safeParse({
          ...(request ? { requestId: request.id } : unit ? unitBody(unit) : {}),
          ...shared,
          outOfService,
          plannedStart,
          plannedEnd,
        });
        if (!parsed.success) return report(parsed.error.issues);
        saved = await api.maintenance.workOrders.create(parsed.data);
        toast({ title: 'Work planned', description: `${saved.number} · ${saved.unit.label}` });
      }
      changed();
      onSaved?.(saved);
      onDone();
    } catch (error) {
      if (hasErrorCode(error, MaintenanceErrorCodes.UNIT_BOOKED)) {
        setBooked(errorMessage(error));
        return;
      }
      reportFormError(error, setError, { fields: FIELDS });
      // Someone else may have started or closed it meanwhile: show what is true now.
      if (order) changed({ calendar: false });
    }
  });

  const zoneHint =
    tz && tz !== viewerTimezone() ? ` In ${tz} time, the time at the branch.` : undefined;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      {booked && (
        <Alert variant="danger" title="The unit is booked at that time">
          <p>{booked}</p>
          <p className="mt-1">
            Choose another time
            {!order && ', or switch off “Takes the unit out of service” if it can still be rented'}.
          </p>
        </Alert>
      )}

      {request && (
        <p className="text-sm text-muted-foreground">
          This work answers request {request.number}: {request.title}
        </p>
      )}
      <UnitPicker
        value={unit}
        onChange={(next) => {
          setUnit(next);
          setUnitError(undefined);
        }}
        error={unitError}
        fixed={unitFixed}
      />

      <Field label="What needs doing" error={errors.title?.message}>
        {(props) => <Input maxLength={120} autoComplete="off" {...props} {...register('title')} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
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
      </div>
      <Field
        label="Instructions (optional)"
        hint="What the person doing the work should know."
        error={errors.instructions?.message}
      >
        {(props) => <Textarea rows={3} maxLength={4000} {...props} {...register('instructions')} />}
      </Field>

      <div className="flex items-start justify-between gap-4 rounded-md border border-border p-3">
        <div className="flex flex-col gap-0.5 text-sm">
          <span className="font-medium">Takes the unit out of service</span>
          <span className="text-muted-foreground">
            {order
              ? order.outOfService
                ? 'The planned time is kept out of booking. This cannot be changed after planning.'
                : 'The unit can still be rented during this work. This cannot be changed after planning.'
              : 'Keeps the planned time out of booking, so nobody can rent the unit then.'}
          </span>
        </div>
        <Switch
          label="Takes the unit out of service"
          checked={outOfService}
          onChange={setOutOfService}
          disabled={Boolean(order) || isSubmitting}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Planned start" hint={zoneHint} error={errors.plannedStart?.message}>
          {(props) => <Input type="datetime-local" {...props} {...register('plannedStart')} />}
        </Field>
        <Field label="Planned end" hint={zoneHint} error={errors.plannedEnd?.message}>
          {(props) => <Input type="datetime-local" {...props} {...register('plannedEnd')} />}
        </Field>
      </div>

      <Field label="Assigned to" hint={assignees.hint} error={errors.assignedToId?.message}>
        {(props) => (
          <Select
            // Members that arrive after the first render must not leave the saved choice unselected.
            key={assignees.options.length}
            disabled={assignees.loading}
            {...props}
            {...register('assignedToId')}
          >
            <option value="">Nobody yet</option>
            {assignees.options.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <FormFooter pending={isSubmitting} onCancel={onDone}>
        {order ? 'Save changes' : 'Plan work'}
      </FormFooter>
    </form>
  );
}

/** Plans a new work order: for any unit, for one fixed unit, or to answer a request. */
export function PlanWorkDialog({
  open,
  onClose,
  request,
  unit,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  request?: MaintenanceRequestInfo | null;
  unit?: PickedUnit;
  onSaved?: (saved: WorkOrderDetail) => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Plan work"
      description="A work order says what is done to a unit, when, and by whom."
    >
      {open && (
        <WorkOrderForm
          key={request?.id ?? unit?.id ?? 'new'}
          request={request ?? undefined}
          fixedUnit={unit}
          onDone={onClose}
          onSaved={onSaved}
        />
      )}
    </Dialog>
  );
}

/** Changes a work order that has not started, including moving its time. */
export function EditWorkOrderDialog({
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
      title={`Change ${order.number}`}
      description="Only work that has not started can be changed."
    >
      {open && <WorkOrderForm order={order} onDone={onClose} />}
    </Dialog>
  );
}
