'use client';

import type { WorkOrderDetail } from '@rentflow/types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Spinner,
  useToast,
} from '@rentflow/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { CONDITION_LABELS } from '@/components/catalog/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { Detail, DetailList } from '@/components/detail-list';
import { CostsCard } from '@/components/maintenance/costs-card';
import {
  formatDowntime,
  formatWindow,
  OUTCOME_LABELS,
  PriorityBadge,
  unitHref,
  WORK_ORDER_TYPE_LABELS,
  WorkOrderStatusBadge,
} from '@/components/maintenance/labels';
import { PhotosCard } from '@/components/maintenance/photos-card';
import { useMaintenanceChanged } from '@/components/maintenance/use-maintenance';
import {
  CancelWorkDialog,
  CompleteWorkDialog,
  useWorkOrderSaved,
} from '@/components/maintenance/work-order-actions';
import { EditWorkOrderDialog } from '@/components/maintenance/work-order-form';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

const PARENTS = [{ href: '/app/maintenance', label: 'Maintenance' }];

type Action = 'edit' | 'complete' | 'cancel';

function TextBlock({ title, children }: { title: string; children: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="whitespace-pre-wrap break-words rounded-md border border-border bg-muted px-3 py-2 text-sm">
        {children}
      </p>
    </div>
  );
}

function WorkOrderView({ order }: { order: WorkOrderDetail }) {
  const { can } = useAuth();
  const { toast } = useToast();
  const saved = useWorkOrderSaved();
  const changed = useMaintenanceChanged();
  const [action, setAction] = useState<Action | null>(null);
  const canManage = can('maintenance.manage');
  const seesUnit = can('inventory.read');
  const seesBookings = can('bookings.read');
  const tz = order.timezone;
  const scheduled = order.status === 'SCHEDULED';
  const inProgress = order.status === 'IN_PROGRESS';
  const closed = !scheduled && !inProgress;

  const start = useMutation({
    mutationFn: () => api.maintenance.workOrders.start(order.id),
    onSuccess: (result) => {
      toast({ title: 'Work started', description: `${result.number} · ${result.unit.label}` });
      saved(result, { units: true });
    },
    onError: (error) => {
      toast({
        variant: 'error',
        title: 'The work was not started',
        description: errorMessage(error),
      });
      changed({ calendar: false });
    },
  });

  return (
    <>
      <PageHeader
        parents={PARENTS}
        title={order.number}
        description={order.title}
        badge={
          <span className="flex flex-wrap items-center gap-2">
            <WorkOrderStatusBadge status={order.status} />
            <PriorityBadge priority={order.priority} />
            <Badge variant="neutral">{WORK_ORDER_TYPE_LABELS[order.type]}</Badge>
          </span>
        }
        actions={
          canManage &&
          !closed && (
            <div className="flex flex-wrap gap-2">
              {scheduled && (
                <>
                  <Button disabled={start.isPending} onClick={() => start.mutate()}>
                    {start.isPending && <Spinner />}
                    Start work
                  </Button>
                  <Button variant="outline" onClick={() => setAction('edit')}>
                    Change
                  </Button>
                </>
              )}
              {inProgress && <Button onClick={() => setAction('complete')}>Complete</Button>}
              <Button
                variant="outline"
                className="text-destructive"
                onClick={() => setAction('cancel')}
              >
                Cancel work order
              </Button>
            </div>
          )
        }
      />

      {order.notReserved && !closed && (
        <Alert variant="warning" title="The time for this work is not kept free">
          <p>
            This work takes {order.unit.label} out of service, but the unit is booked during the
            planned time, so customers still have it then. Move the work to a time when the unit is
            free and it will be kept out of booking.
          </p>
          {canManage && scheduled && (
            <Button variant="outline" size="sm" className="mt-3" onClick={() => setAction('edit')}>
              Change the time
            </Button>
          )}
        </Alert>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>The work</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <DetailList>
              <Detail label="Unit">
                {seesUnit ? (
                  <TextLink href={unitHref(order.unit)}>{order.unit.label}</TextLink>
                ) : (
                  order.unit.label
                )}
                <span className="block text-xs font-normal text-muted-foreground">
                  {order.unit.kind === 'ASSET' ? 'Asset' : 'Resource'} · {order.unit.productName}
                </span>
              </Detail>
              <Detail label="Branch">{order.branch.name}</Detail>
              <Detail label="Planned">
                {formatWindow(order.plannedStart, order.plannedEnd, tz)}
              </Detail>
              <Detail label="Takes the unit out of service">
                {order.outOfService ? 'Yes' : 'No, it stays bookable'}
              </Detail>
              <Detail label="Assigned to">{order.assignedTo?.name ?? 'Nobody yet'}</Detail>
              <Detail label="Started">
                {order.startedAt ? formatDateTime(order.startedAt, tz) : 'Not yet'}
              </Detail>
              <Detail label={order.status === 'CANCELLED' ? 'Closed' : 'Completed'}>
                {order.completedAt ? (
                  <>
                    {formatDateTime(order.completedAt, tz)}
                    {order.completedBy && (
                      <span className="block text-xs font-normal text-muted-foreground">
                        by {order.completedBy.name}
                      </span>
                    )}
                  </>
                ) : (
                  'Not yet'
                )}
              </Detail>
              {order.downtimeMinutes !== null && (
                <Detail label={inProgress ? 'Out of service so far' : 'Time out of service'}>
                  {formatDowntime(order.downtimeMinutes)}
                </Detail>
              )}
              {order.request && (
                <Detail label="Answers request">
                  <TextLink href="/app/maintenance?tab=requests">{order.request.number}</TextLink>
                  <span className="block text-xs font-normal text-muted-foreground">
                    {order.request.title}
                  </span>
                </Detail>
              )}
              {order.schedule && (
                <Detail label="Raised by schedule">
                  <TextLink href="/app/maintenance?tab=schedules">{order.schedule.title}</TextLink>
                </Detail>
              )}
              <Detail label="Planned by">
                {order.createdBy?.name ?? (order.schedule ? 'The schedule' : '—')}
                <span className="block text-xs font-normal text-muted-foreground">
                  {formatDateTime(order.createdAt, tz)}
                </span>
              </Detail>
            </DetailList>
            <p className="text-xs text-muted-foreground">Times are shown in {tz} time.</p>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Instructions and result</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {order.instructions ? (
                <TextBlock title="Instructions">{order.instructions}</TextBlock>
              ) : (
                <p className="text-sm text-muted-foreground">No instructions were written.</p>
              )}
              {order.status === 'COMPLETED' && (
                <>
                  <DetailList>
                    <Detail label="Outcome">
                      {order.outcome ? OUTCOME_LABELS[order.outcome] : '—'}
                    </Detail>
                    {order.conditionAfter && (
                      <Detail label="Condition after the work">
                        {CONDITION_LABELS[order.conditionAfter]}
                      </Detail>
                    )}
                  </DetailList>
                  <TextBlock title="What was done">
                    {order.workDone || 'Nothing was written.'}
                  </TextBlock>
                </>
              )}
              {order.status === 'CANCELLED' && (
                <TextBlock title="Why it was cancelled">
                  {order.cancelReason || 'No reason was written.'}
                </TextBlock>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Upcoming bookings of this unit</CardTitle>
              <CardDescription>
                Bookings in the next 30 days. They need {order.unit.label} back in service in time.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {order.upcomingBookings.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No bookings need this unit in the next 30 days.
                </p>
              ) : (
                <ul className="flex flex-col divide-y divide-border">
                  {order.upcomingBookings.map((booking) => (
                    <li
                      key={booking.bookingId}
                      className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 text-sm first:pt-0 last:pb-0"
                    >
                      <span>
                        {seesBookings ? (
                          <TextLink href={`/app/bookings/${booking.bookingId}`}>
                            {booking.reference}
                          </TextLink>
                        ) : (
                          <span className="font-medium">{booking.reference}</span>
                        )}{' '}
                        <span className="text-muted-foreground">· {booking.customerName}</span>
                      </span>
                      <span className="text-muted-foreground">
                        {formatWindow(booking.startsAt, booking.endsAt, tz)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <CostsCard order={order} canManage={canManage} />
      <PhotosCard order={order} canManage={canManage} />

      <EditWorkOrderDialog order={order} open={action === 'edit'} onClose={() => setAction(null)} />
      <CompleteWorkDialog
        order={order}
        open={action === 'complete'}
        onClose={() => setAction(null)}
      />
      <CancelWorkDialog order={order} open={action === 'cancel'} onClose={() => setAction(null)} />
    </>
  );
}

function WorkOrderLoader({ id }: { id: string }) {
  const order = useQuery({
    queryKey: queryKeys.maintenance.workOrder(id),
    queryFn: ({ signal }) => api.maintenance.workOrders.get(id, { signal }),
  });
  // Data from an earlier load stays on screen if a background refresh fails.
  if (order.data) return <WorkOrderView key={order.data.id} order={order.data} />;
  return (
    <>
      <PageHeader parents={PARENTS} title="Work order" />
      <Card>
        {order.isPending ? (
          <RowsSkeleton label="Loading the work order" rows={8} />
        ) : (
          <ErrorState
            subject="this work order"
            error={order.error}
            onRetry={() => void order.refetch()}
            retrying={order.isFetching}
          />
        )}
      </Card>
    </>
  );
}

export function WorkOrderDetailPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="maintenance.read">
      <WorkOrderLoader id={id} />
    </RequirePermission>
  );
}
