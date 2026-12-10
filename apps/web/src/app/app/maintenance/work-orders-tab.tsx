'use client';

import type { WorkOrderSummary } from '@rentflow/types';
import {
  Button,
  Card,
  Checkbox,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, TriangleAlert, Wrench } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  FilterForm,
  FilterSelect,
  SEARCH_MAX_LENGTH,
  SearchInput,
} from '@/components/list/filter-form';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import {
  formatWindow,
  PRIORITY_LABELS,
  WORK_ORDER_STATUS_LABELS,
  WORK_ORDER_STATUSES,
  WORK_ORDER_TYPE_LABELS,
  WorkOrderStatusBadge,
} from '@/components/maintenance/labels';
import { PlanWorkDialog } from '@/components/maintenance/work-order-form';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parsePage } from '@/lib/url-state';

const PAGE_SIZE = 20;
const TAB = undefined; // Work orders are the default tab, so the address names none.

/** The list opens on work that is not finished. "all" lifts that; a status narrows it. */
const SHOWS = ['all', ...WORK_ORDER_STATUSES] as const;
type Show = (typeof SHOWS)[number] | 'open';

function WorkOrdersTable({ orders, stale }: { orders: WorkOrderSummary[]; stale: boolean }) {
  return (
    <Table className={stale ? 'opacity-60' : undefined}>
      <TableHeader>
        <TableRow>
          <TableHead>Work order</TableHead>
          <TableHead>Unit</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Planned</TableHead>
          <TableHead>Assigned to</TableHead>
          <TableHead className="text-right">Cost</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {orders.map((order) => (
          <TableRow key={order.id}>
            <TableCell className="max-w-xs">
              <span className="flex flex-col gap-0.5">
                <TextLink href={`/app/maintenance/work-orders/${order.id}`}>
                  {order.number}
                </TextLink>
                <span className="break-words">{order.title}</span>
              </span>
            </TableCell>
            <TableCell>
              <span className="flex flex-col">
                <span className="font-medium">{order.unit.label}</span>
                <span className="text-xs text-muted-foreground">{order.unit.productName}</span>
              </span>
            </TableCell>
            <TableCell>
              <span className="flex flex-col">
                <span>{WORK_ORDER_TYPE_LABELS[order.type]}</span>
                <span
                  className={`text-xs ${
                    order.priority === 'URGENT'
                      ? 'font-medium text-destructive'
                      : order.priority === 'HIGH'
                        ? 'font-medium text-warning'
                        : 'text-muted-foreground'
                  }`}
                >
                  {PRIORITY_LABELS[order.priority]} priority
                </span>
              </span>
            </TableCell>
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
              <span className="block text-xs text-muted-foreground">{order.branch.name}</span>
            </TableCell>
            <TableCell>
              {order.assignedTo?.name ?? <span className="text-muted-foreground">Nobody yet</span>}
            </TableCell>
            <TableCell className="whitespace-nowrap text-right tabular-nums">
              {formatMoney(order.totalCost, order.currency)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function WorkOrdersTab({ canManage }: { canManage: boolean }) {
  const router = useRouter();
  const { params, show } = useUrlView();
  const [planning, setPlanning] = useState(false);

  const view = {
    page: parsePage(params.get('page')),
    q: params.get('q')?.trim().slice(0, SEARCH_MAX_LENGTH) || undefined,
    show: (parseChoice(params.get('show'), SHOWS) ?? 'open') as Show,
    mine: params.get('mine') === '1',
  };
  const go = (next: Partial<typeof view>) => {
    const merged = { ...view, ...next };
    show({
      tab: TAB,
      page: merged.page,
      q: merged.q,
      show: merged.show === 'open' ? undefined : merged.show,
      mine: merged.mine ? '1' : undefined,
    });
  };
  const filtered = view.show !== 'open' || view.mine || Boolean(view.q);

  const query = {
    page: view.page,
    pageSize: PAGE_SIZE,
    q: view.q,
    ...(view.show === 'open' ? { open: true } : view.show === 'all' ? {} : { status: view.show }),
    ...(view.mine ? { mine: true } : {}),
  };
  const orders = useQuery({
    queryKey: queryKeys.maintenance.workOrders(query),
    queryFn: ({ signal }) => api.maintenance.workOrders.list(query, { signal }),
    placeholderData: keepPreviousData,
  });

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
        <h2 className="text-sm font-semibold">Work orders</h2>
        {canManage && (
          <Button size="sm" onClick={() => setPlanning(true)}>
            <Plus aria-hidden="true" />
            Plan work
          </Button>
        )}
      </div>
      <FilterForm
        resetKey={[view.q, view.show, view.mine].join('|')}
        filtered={filtered}
        onClear={() => show({ tab: TAB })}
        onApply={(read) =>
          go({
            page: 1,
            q: read('q') || undefined,
            show: (parseChoice(read('show'), SHOWS) ?? 'open') as Show,
            mine: read('mine') === 'on',
          })
        }
      >
        <SearchInput defaultValue={view.q ?? ''} placeholder="Number or title" />
        <FilterSelect
          name="show"
          label="Show"
          allLabel="Open work"
          defaultValue={view.show === 'open' ? undefined : view.show}
          options={[
            { value: 'all', label: 'All work orders' },
            ...WORK_ORDER_STATUSES.map((status) => ({
              value: status,
              label: WORK_ORDER_STATUS_LABELS[status],
            })),
          ]}
        />
        <label className="flex h-9 items-center gap-2 text-sm">
          <Checkbox
            name="mine"
            defaultChecked={view.mine}
            onChange={(event) => event.currentTarget.form?.requestSubmit()}
          />
          Assigned to me
        </label>
      </FilterForm>
      <PagedList
        query={orders}
        subject="the work orders"
        onPageChange={(page) => go({ page })}
        empty={
          <EmptyState
            icon={<Wrench />}
            title={
              view.page > 1
                ? 'Nothing on this page'
                : filtered
                  ? 'No work orders match these filters'
                  : 'No open work'
            }
            description={
              filtered
                ? 'Try another search or filter, or clear them.'
                : 'Work planned for a unit appears here until it is completed or cancelled.'
            }
            action={
              view.page > 1 ? (
                <Button variant="outline" onClick={() => go({ page: 1 })}>
                  Back to the first page
                </Button>
              ) : filtered ? (
                <Button variant="outline" onClick={() => show({ tab: TAB })}>
                  Clear the filters
                </Button>
              ) : (
                canManage && (
                  <Button variant="outline" onClick={() => setPlanning(true)}>
                    Plan work
                  </Button>
                )
              )
            }
          />
        }
      >
        {(items, stale) => (
          <>
            <WorkOrdersTable orders={items} stale={stale} />
            <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
              Times are shown in the time of each unit&rsquo;s own branch. “Time not kept free”
              means the unit is booked during the planned work: open the work order to move it.
            </p>
          </>
        )}
      </PagedList>

      <PlanWorkDialog
        open={planning}
        onClose={() => setPlanning(false)}
        onSaved={(saved) => router.push(`/app/maintenance/work-orders/${saved.id}`)}
      />
    </Card>
  );
}
