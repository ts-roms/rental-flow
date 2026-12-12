'use client';

import type { MaintenanceRequestInfo } from '@rentflow/types';
import {
  Button,
  Card,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { CircleAlert, ClipboardList, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { initialsOf } from '@/components/avatar';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import {
  PriorityBadge,
  PRIORITY_TILE_TONES,
  REQUEST_STATUS_LABELS,
  REQUEST_STATUSES,
  RequestStatusBadge,
  SOURCE_LABELS,
  WORK_ORDER_STATUS_LABELS,
} from '@/components/maintenance/labels';
import { CloseRequestDialog, ReportProblemDialog } from '@/components/maintenance/request-forms';
import { StatusTabs } from '@/components/list/status-tabs';
import { useBranchTimezone } from '@/components/maintenance/use-maintenance';
import { PlanWorkDialog } from '@/components/maintenance/work-order-form';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parsePage } from '@/lib/url-state';

const PAGE_SIZE = 20;
const TAB = 'requests';

type StatusChoice = (typeof REQUEST_STATUSES)[number] | 'all';
const STATUS_TABS: readonly { value: StatusChoice; label: string }[] = [
  ...REQUEST_STATUSES.map((status) => ({ value: status, label: REQUEST_STATUS_LABELS[status] })),
  { value: 'all', label: 'All' },
];

function isOpen(request: MaintenanceRequestInfo): boolean {
  return request.status === 'OPEN' || request.status === 'IN_PROGRESS';
}

function RequestsTable({
  requests,
  stale,
  canManage,
  onPlan,
  onClose,
}: {
  requests: MaintenanceRequestInfo[];
  stale: boolean;
  canManage: boolean;
  onPlan: (request: MaintenanceRequestInfo) => void;
  onClose: (request: MaintenanceRequestInfo) => void;
}) {
  const branchTimezone = useBranchTimezone();
  return (
    <Table className={stale ? 'opacity-60' : undefined}>
      <TableHeader>
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <TableHead>Request</TableHead>
          <TableHead>Unit</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Reported</TableHead>
          <TableHead>Work orders</TableHead>
          {canManage && <TableHead className="text-right">Actions</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {requests.map((request) => (
          <TableRow key={request.id}>
            <TableCell className="max-w-sm">
              <span className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className={`inline-flex size-9 shrink-0 items-center justify-center rounded-lg ${PRIORITY_TILE_TONES[request.priority]}`}
                >
                  <CircleAlert className="size-4" />
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-mono text-xs font-semibold text-muted-foreground">
                    {request.number}
                  </span>
                  <span className="break-words font-medium">{request.title}</span>
                  {request.description && (
                    <span className="line-clamp-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                      {request.description}
                    </span>
                  )}
                  {request.resolution && (
                    <span className="break-words text-xs text-muted-foreground">
                      Decided: {request.resolution}
                    </span>
                  )}
                </span>
              </span>
            </TableCell>
            <TableCell>
              <span className="flex flex-col">
                <span className="font-medium">{request.unit.label}</span>
                <span className="text-xs text-muted-foreground">
                  {request.unit.productName} · {request.branch.name}
                </span>
              </span>
            </TableCell>
            <TableCell>
              <span className="flex flex-col items-start gap-1">
                <RequestStatusBadge status={request.status} />
                <PriorityBadge priority={request.priority} />
              </span>
            </TableCell>
            <TableCell className="text-sm">
              <span className="whitespace-nowrap">
                {formatDateTime(request.createdAt, branchTimezone(request.branch.id))}
              </span>
              <span className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                {request.reportedBy && (
                  <span
                    aria-hidden="true"
                    className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary"
                  >
                    {initialsOf(request.reportedBy.name)}
                  </span>
                )}
                <span>
                  {request.reportedBy?.name ?? 'Someone no longer on the team'} ·{' '}
                  {SOURCE_LABELS[request.source]}
                </span>
              </span>
            </TableCell>
            <TableCell>
              {request.workOrders.length === 0 ? (
                <span className="text-muted-foreground">None yet</span>
              ) : (
                <ul className="flex flex-col gap-0.5 text-sm">
                  {request.workOrders.map((order) => (
                    <li key={order.id}>
                      <TextLink
                        href={`/app/maintenance/work-orders/${order.id}`}
                        className="font-mono font-semibold"
                      >
                        {order.number}
                      </TextLink>{' '}
                      <span className="text-xs text-muted-foreground">
                        {WORK_ORDER_STATUS_LABELS[order.status]}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </TableCell>
            {canManage && (
              <TableCell className="text-right">
                {isOpen(request) && (
                  <span className="flex flex-wrap justify-end gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Plan work for ${request.number}: ${request.title}`}
                      onClick={() => onPlan(request)}
                    >
                      Plan work
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Close ${request.number}: ${request.title}`}
                      onClick={() => onClose(request)}
                    >
                      Close
                    </Button>
                  </span>
                )}
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function RequestsTab({ canManage }: { canManage: boolean }) {
  const router = useRouter();
  const { params, show } = useUrlView();
  const [reporting, setReporting] = useState(false);
  const [planning, setPlanning] = useState<MaintenanceRequestInfo | null>(null);
  const [closing, setClosing] = useState<MaintenanceRequestInfo | null>(null);

  const view = {
    page: parsePage(params.get('page')),
    status: parseChoice(params.get('status'), REQUEST_STATUSES),
  };
  const go = (next: Partial<typeof view>) => {
    const merged = { ...view, ...next };
    show({ tab: TAB, page: merged.page, status: merged.status });
  };
  const filtered = Boolean(view.status);

  const query = { page: view.page, pageSize: PAGE_SIZE, status: view.status };
  const counts = useQueries({
    queries: STATUS_TABS.map((tab) => {
      const countQuery = {
        page: 1,
        pageSize: 1,
        status: tab.value === 'all' ? undefined : tab.value,
      };
      return {
        queryKey: queryKeys.maintenance.requests(countQuery),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          api.maintenance.requests.list(countQuery, { signal }),
        placeholderData: keepPreviousData,
      };
    }),
  });
  const requests = useQuery({
    queryKey: queryKeys.maintenance.requests(query),
    queryFn: ({ signal }) => api.maintenance.requests.list(query, { signal }),
    placeholderData: keepPreviousData,
  });

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
        <h2 className="text-sm font-semibold">Maintenance requests</h2>
        {canManage && (
          <Button size="sm" onClick={() => setReporting(true)}>
            <Plus aria-hidden="true" />
            Report a problem
          </Button>
        )}
      </div>
      <div className="border-b border-border px-5 py-4">
        <StatusTabs
          label="Show requests by status"
          tabs={STATUS_TABS}
          selected={view.status ?? 'all'}
          counts={counts.map((count) => count.data?.pagination.total)}
          urgent={['OPEN']}
          onSelect={(value) => go({ page: 1, status: value === 'all' ? undefined : value })}
        />
      </div>
      <PagedList
        query={requests}
        subject="the maintenance requests"
        onPageChange={(page) => go({ page })}
        empty={
          <EmptyState
            icon={<ClipboardList />}
            title={
              view.page > 1
                ? 'Nothing on this page'
                : filtered
                  ? 'No requests have this status'
                  : 'No maintenance requests yet'
            }
            description={
              filtered
                ? 'Try another status, or clear the filter.'
                : 'Problems staff report with a unit, and damage found at a return that needs repair, appear here.'
            }
            action={
              view.page > 1 ? (
                <Button variant="outline" onClick={() => go({ page: 1 })}>
                  Back to the first page
                </Button>
              ) : filtered ? (
                <Button variant="outline" onClick={() => show({ tab: TAB })}>
                  Clear the filter
                </Button>
              ) : (
                canManage && (
                  <Button variant="outline" onClick={() => setReporting(true)}>
                    Report a problem
                  </Button>
                )
              )
            }
          />
        }
      >
        {(items, stale) => (
          <RequestsTable
            requests={items}
            stale={stale}
            canManage={canManage}
            onPlan={setPlanning}
            onClose={setClosing}
          />
        )}
      </PagedList>

      <ReportProblemDialog open={reporting} onClose={() => setReporting(false)} />
      <PlanWorkDialog
        open={planning !== null}
        request={planning}
        onClose={() => setPlanning(null)}
        onSaved={(saved) => router.push(`/app/maintenance/work-orders/${saved.id}`)}
      />
      <CloseRequestDialog request={closing} onClose={() => setClosing(null)} />
    </Card>
  );
}
