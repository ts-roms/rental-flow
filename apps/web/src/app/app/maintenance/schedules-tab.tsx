'use client';

import type { MaintenanceScheduleInfo } from '@rentflow/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from '@rentflow/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CalendarClock, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import {
  formatDuration,
  WORK_ORDER_STATUS_LABELS,
  WORK_ORDER_TYPE_LABELS,
} from '@/components/maintenance/labels';
import { ScheduleDialog } from '@/components/maintenance/schedule-form';
import { useMaintenanceChanged } from '@/components/maintenance/use-maintenance';
import { Switch } from '@/components/storefront-admin/switch';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatCalendarDate } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

const QUERY = {};

export function SchedulesTab({ canManage }: { canManage: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const changed = useMaintenanceChanged();
  const [editing, setEditing] = useState<MaintenanceScheduleInfo | 'new' | null>(null);
  const [removing, setRemoving] = useState<MaintenanceScheduleInfo | null>(null);

  const schedules = useQuery({
    queryKey: queryKeys.maintenance.schedules(QUERY),
    queryFn: ({ signal }) => api.maintenance.schedules.list(QUERY, { signal }),
  });

  const setActive = useMutation({
    mutationFn: ({ schedule, active }: { schedule: MaintenanceScheduleInfo; active: boolean }) =>
      api.maintenance.schedules.update(schedule.id, { active }),
    onSuccess: (saved) => {
      toast({
        title: saved.active ? 'Schedule switched on' : 'Schedule paused',
        description: `${saved.title} · ${saved.unit.label}`,
      });
      changed({ calendar: false });
    },
    onError: (error) =>
      toast({
        variant: 'error',
        title: 'The schedule was not changed',
        description: errorMessage(error),
      }),
  });

  const raise = useMutation({
    mutationFn: (schedule: MaintenanceScheduleInfo) => api.maintenance.schedules.raise(schedule.id),
    onSuccess: (order) => {
      toast(
        order.notReserved
          ? {
              variant: 'error',
              title: `${order.number} raised, but its time is not kept free`,
              description: 'The unit is booked then. Move the work to another time.',
            }
          : { title: 'Work order raised', description: order.number },
      );
      changed();
      router.push(`/app/maintenance/work-orders/${order.id}`);
    },
    onError: (error) => {
      toast({
        variant: 'error',
        title: 'The work order was not raised',
        description: errorMessage(error),
      });
      changed({ calendar: false });
    },
  });

  const list = schedules.data ?? [];

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-sm font-semibold">Preventive schedules</h2>
          <p className="text-xs text-muted-foreground">
            Regular work, such as servicing. A work order is raised ahead of each due date.
          </p>
        </div>
        {canManage && (
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus aria-hidden="true" />
            Add schedule
          </Button>
        )}
      </div>

      {schedules.isPending ? (
        <RowsSkeleton label="Loading the schedules" rows={6} />
      ) : schedules.isError && !schedules.data ? (
        <ErrorState
          subject="the schedules"
          error={schedules.error}
          onRetry={() => void schedules.refetch()}
          retrying={schedules.isFetching}
        />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<CalendarClock />}
          title="No schedules yet"
          description="Add one for work that comes round regularly, so it is planned before customers book the unit."
          action={
            canManage && (
              <Button variant="outline" onClick={() => setEditing('new')}>
                Add schedule
              </Button>
            )
          }
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Schedule</TableHead>
              <TableHead>Unit</TableHead>
              <TableHead>Repeats</TableHead>
              <TableHead>Next due</TableHead>
              <TableHead>Last done</TableHead>
              <TableHead>Work order</TableHead>
              <TableHead>Active</TableHead>
              {canManage && <TableHead className="text-right">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((schedule) => {
              const name = `${schedule.title} for ${schedule.unit.label}`;
              const busy =
                (raise.isPending && raise.variables.id === schedule.id) ||
                (setActive.isPending && setActive.variables.schedule.id === schedule.id);
              return (
                <TableRow key={schedule.id}>
                  <TableCell className="max-w-xs">
                    <span className="flex flex-col gap-0.5">
                      <span className="break-words font-medium">{schedule.title}</span>
                      <span className="text-xs text-muted-foreground">
                        {WORK_ORDER_TYPE_LABELS[schedule.type]} · takes{' '}
                        {formatDuration(schedule.durationMinutes)}
                      </span>
                      <span>
                        <Badge variant={schedule.outOfService ? 'warning' : 'neutral'}>
                          {schedule.outOfService ? 'Out of service' : 'Stays bookable'}
                        </Badge>
                      </span>
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="flex flex-col">
                      <span className="font-medium">{schedule.unit.label}</span>
                      <span className="text-xs text-muted-foreground">
                        {schedule.unit.productName} · {schedule.branch.name}
                      </span>
                    </span>
                  </TableCell>
                  <TableCell className="text-sm">
                    Every {schedule.intervalDays.toLocaleString()}{' '}
                    {schedule.intervalDays === 1 ? 'day' : 'days'}
                    <span className="block text-xs text-muted-foreground">
                      Raised {schedule.leadDays} {schedule.leadDays === 1 ? 'day' : 'days'} ahead
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatCalendarDate(schedule.nextDueOn)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {schedule.lastDoneOn ? (
                      formatCalendarDate(schedule.lastDoneOn)
                    ) : (
                      <span className="text-muted-foreground">Never</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {schedule.openWorkOrder ? (
                      <span className="flex flex-col">
                        <TextLink
                          href={`/app/maintenance/work-orders/${schedule.openWorkOrder.id}`}
                        >
                          {schedule.openWorkOrder.number}
                        </TextLink>
                        <span className="text-xs text-muted-foreground">
                          {WORK_ORDER_STATUS_LABELS[schedule.openWorkOrder.status]}
                        </span>
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Not raised yet</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {canManage ? (
                      <Switch
                        label={`${name} is active`}
                        checked={schedule.active}
                        disabled={busy}
                        onChange={(active) => setActive.mutate({ schedule, active })}
                      />
                    ) : (
                      <Badge variant={schedule.active ? 'success' : 'neutral'}>
                        {schedule.active ? 'Active' : 'Paused'}
                      </Badge>
                    )}
                  </TableCell>
                  {canManage && (
                    <TableCell className="text-right">
                      <span className="flex flex-wrap justify-end gap-1.5">
                        {!schedule.openWorkOrder && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy || raise.isPending}
                            aria-label={`Raise the work order now: ${name}`}
                            onClick={() => raise.mutate(schedule)}
                          >
                            {raise.isPending && raise.variables.id === schedule.id && <Spinner />}
                            Raise now
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={`Change ${name}`}
                          onClick={() => setEditing(schedule)}
                        >
                          Change
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-destructive"
                          aria-label={`Remove ${name}`}
                          onClick={() => setRemoving(schedule)}
                        >
                          Remove
                        </Button>
                      </span>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <ScheduleDialog
        open={editing !== null}
        schedule={editing === 'new' ? null : editing}
        onClose={() => setEditing(null)}
      />
      <ConfirmAction
        target={removing}
        onClose={() => setRemoving(null)}
        title="Remove this schedule?"
        description={(schedule) =>
          `“${schedule.title}” will no longer be raised for ${schedule.unit.label}. Work orders it already raised are kept.`
        }
        confirmLabel="Remove schedule"
        action={(schedule) => api.maintenance.schedules.remove(schedule.id)}
        success={(schedule) => ({ title: 'Schedule removed', description: schedule.title })}
        invalidate={queryKeys.maintenance.all}
      />
    </Card>
  );
}
