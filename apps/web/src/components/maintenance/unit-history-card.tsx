'use client';

import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { TriangleAlert, Wrench } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CardIconTile } from '@/components/icon-card-header';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import {
  formatDowntime,
  formatWindow,
  WORK_ORDER_TYPE_LABELS,
  WorkOrderStatusBadge,
} from './labels';
import { ReportProblemDialog } from './request-forms';
import { unitBody, type PickedUnit } from './unit-picker';
import { PlanWorkDialog } from './work-order-form';

const RECENT = 10;

/**
 * What was done to one asset or resource, what it cost, and how long it was
 * out of service. Shown only to people who may see maintenance.
 */
export function UnitMaintenanceCard({
  unit,
  /** False for a unit nothing more can be done to, such as a retired asset. */
  actionable = true,
}: {
  unit: PickedUnit;
  actionable?: boolean;
}) {
  const { can } = useAuth();
  const router = useRouter();
  const canRead = can('maintenance.read');
  const canManage = can('maintenance.manage') && actionable;
  const [dialog, setDialog] = useState<'report' | 'plan' | null>(null);
  const target = unitBody(unit);

  const history = useQuery({
    queryKey: queryKeys.maintenance.history(target),
    queryFn: ({ signal }) => api.maintenance.history(target, { signal }),
    enabled: canRead,
  });
  if (!canRead) return null;

  const data = history.data;
  const orders = data?.workOrders ?? [];

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start gap-3 space-y-0">
        <CardIconTile icon={Wrench} />
        <div className="flex min-w-48 flex-1 flex-col gap-0.5">
          <CardTitle className="text-base leading-tight">Maintenance</CardTitle>
          <CardDescription>
            {data
              ? `${formatMoney(data.totalCost, data.currency)} spent in all · out of service for ${formatDowntime(data.totalDowntimeMinutes)} in all`
              : 'Repairs, servicing, and cleaning of this unit.'}
          </CardDescription>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setDialog('report')}>
              Report a problem
            </Button>
            <Button variant="outline" size="sm" onClick={() => setDialog('plan')}>
              Plan work
            </Button>
          </div>
        )}
      </CardHeader>

      {history.isPending ? (
        <RowsSkeleton label="Loading the maintenance history" rows={3} />
      ) : history.isError && !data ? (
        <ErrorState
          subject="the maintenance history"
          error={history.error}
          onRetry={() => void history.refetch()}
          retrying={history.isFetching}
        />
      ) : orders.length === 0 ? (
        <EmptyState
          icon={<Wrench />}
          title="No maintenance yet"
          description="Work orders for this unit appear here."
          className="py-6"
        />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Work order</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Planned</TableHead>
                <TableHead className="text-right">Cost</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.slice(0, RECENT).map((order) => (
                <TableRow key={order.id}>
                  <TableCell className="max-w-xs">
                    <span className="flex flex-col gap-0.5">
                      <TextLink href={`/app/maintenance/work-orders/${order.id}`}>
                        {order.number}
                      </TextLink>
                      <span className="break-words">{order.title}</span>
                    </span>
                  </TableCell>
                  <TableCell>{WORK_ORDER_TYPE_LABELS[order.type]}</TableCell>
                  <TableCell>
                    <span className="flex flex-col items-start gap-1">
                      <WorkOrderStatusBadge status={order.status} />
                      {order.notReserved && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-warning">
                          <TriangleAlert aria-hidden="true" className="size-3.5" />
                          Time not kept free
                        </span>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="text-sm">
                    {formatWindow(order.plannedStart, order.plannedEnd, order.timezone)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">
                    {formatMoney(order.totalCost, order.currency)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {orders.length > RECENT && (
            <CardContent>
              <p className="text-xs text-muted-foreground">
                The {RECENT} most recent of {orders.length.toLocaleString()} work orders. The totals
                above count all of them.
              </p>
            </CardContent>
          )}
        </>
      )}

      <ReportProblemDialog open={dialog === 'report'} unit={unit} onClose={() => setDialog(null)} />
      <PlanWorkDialog
        open={dialog === 'plan'}
        unit={unit}
        onClose={() => setDialog(null)}
        onSaved={(saved) => router.push(`/app/maintenance/work-orders/${saved.id}`)}
      />
    </Card>
  );
}
