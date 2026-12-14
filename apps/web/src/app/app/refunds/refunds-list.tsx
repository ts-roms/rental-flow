'use client';

import {
  PAYMENT_METHOD_LABELS,
  REFUND_STATUS_LABELS,
  type RefundInfo,
  type RefundStatus,
} from '@rentflow/types';
import {
  Button,
  Card,
  EmptyState,
  Label,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
} from '@rentflow/ui';
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import {
  CircleCheck,
  CircleX,
  Clock,
  ListChecks,
  Receipt,
  ShieldCheck,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { useId } from 'react';
import { initialsOf } from '@/components/avatar';
import { useBranchFilterOptions } from '@/components/inventory/use-active-branches';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { personName, RefundStatusBadge, targetLabel } from '@/components/payments/labels';
import { MethodTile } from '@/components/payments/method-icon';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth, useTimezone } from '@/lib/auth';
import { formatTime } from '@/components/bookings/time';
import { formatDate, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parseId, parsePage } from '@/lib/url-state';

const PAGE_SIZE = 20;
const STATUSES: readonly RefundStatus[] = ['PENDING', 'SUCCEEDED', 'FAILED'];

const STATUS_ICONS: Record<RefundStatus, LucideIcon> = {
  PENDING: Clock,
  SUCCEEDED: CircleCheck,
  FAILED: CircleX,
};

const STATUS_TABS: readonly {
  value: RefundStatus | undefined;
  label: string;
  icon: LucideIcon;
}[] = [
  { value: undefined, label: 'All', icon: ListChecks },
  ...STATUSES.map((status) => ({
    value: status,
    label: REFUND_STATUS_LABELS[status],
    icon: STATUS_ICONS[status],
  })),
];

function RefundsTable({ refunds, stale }: { refunds: RefundInfo[]; stale: boolean }) {
  const { can } = useAuth();
  const timezone = useTimezone();
  const linkBookings = can('bookings.read');
  return (
    <Table aria-busy={stale}>
      <TableHeader>
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <TableHead>Date</TableHead>
          <TableHead>Booking</TableHead>
          <TableHead>What was paid back</TableHead>
          <TableHead>Method</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Amount</TableHead>
          <TableHead>Reason</TableHead>
          <TableHead>By</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className={stale ? 'opacity-60' : undefined}>
        {refunds.map((refund) => {
          const deposit = refund.targetType === 'DEPOSIT';
          const by = personName(refund.createdBy);
          const when = refund.processedAt ?? refund.createdAt;
          return (
            <TableRow key={refund.id}>
              <TableCell className="whitespace-nowrap">
                <span className="block font-medium">{formatDate(when, timezone)}</span>
                <span className="block text-xs text-muted-foreground">
                  {formatTime(when, timezone)}
                </span>
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {linkBookings ? (
                  <TextLink
                    href={`/app/bookings/${refund.booking.id}`}
                    className="font-mono font-semibold"
                  >
                    {refund.booking.reference}
                  </TextLink>
                ) : (
                  <span className="font-mono font-semibold">{refund.booking.reference}</span>
                )}
              </TableCell>
              <TableCell className="min-w-44 max-w-xs">
                <span
                  className={cn(
                    'inline-flex max-w-full items-start gap-1.5 rounded-md px-2 py-1 text-sm font-medium',
                    deposit ? 'bg-primary/10 text-primary' : 'bg-muted text-foreground',
                  )}
                >
                  {deposit ? (
                    <ShieldCheck aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                  ) : (
                    <Receipt aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                  )}
                  <span className="break-words">
                    {targetLabel(refund.targetType, refund.charge)}
                  </span>
                </span>
              </TableCell>
              <TableCell className="min-w-48">
                <span className="flex items-start gap-2.5">
                  <MethodTile method={refund.method} status={refund.status} />
                  <span className="flex min-w-0 flex-col">
                    <span className="whitespace-nowrap font-medium">
                      {PAYMENT_METHOD_LABELS[refund.method]}
                    </span>
                    {refund.reference && (
                      <span className="break-words text-xs text-muted-foreground">
                        Ref. <span className="whitespace-nowrap font-mono">{refund.reference}</span>
                      </span>
                    )}
                  </span>
                </span>
              </TableCell>
              <TableCell>
                <span className="whitespace-nowrap">
                  <RefundStatusBadge status={refund.status} />
                </span>
                {refund.failureReason && (
                  <span className="mt-1 block max-w-xs break-words text-xs text-muted-foreground">
                    {refund.failureReason}
                  </span>
                )}
              </TableCell>
              <TableCell
                className={cn(
                  'whitespace-nowrap text-right font-semibold tabular-nums',
                  refund.status === 'FAILED' && 'text-muted-foreground line-through',
                )}
              >
                {formatMoney(refund.amount, refund.currency)}
              </TableCell>
              <TableCell className="min-w-56 max-w-xs break-words text-sm">
                {refund.reason || <span className="text-muted-foreground">—</span>}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                <span className="flex items-center gap-2 text-sm">
                  <span
                    aria-hidden="true"
                    className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-[0.625rem] font-semibold"
                  >
                    {initialsOf(by)}
                  </span>
                  {by}
                </span>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function RefundsView() {
  const { params, show } = useUrlView();
  const branchOptions = useBranchFilterOptions();
  const branchId = useId();

  const view = {
    page: parsePage(params.get('page')),
    status: parseChoice(params.get('status'), STATUSES),
    branch: parseId(params.get('branch')),
  };
  const query = {
    page: view.page,
    pageSize: PAGE_SIZE,
    status: view.status,
    branchId: view.branch,
  };
  const filtered = Boolean(view.status || view.branch);

  const refunds = useQuery({
    queryKey: queryKeys.payments.refunds(query),
    queryFn: ({ signal }) => api.refunds.list(query, { signal }),
    placeholderData: keepPreviousData,
  });
  // Each tab's count under the same branch.
  const counts = useQueries({
    queries: STATUS_TABS.map((tab) => {
      const countQuery = { ...query, page: 1, pageSize: 1, status: tab.value };
      return {
        queryKey: queryKeys.payments.refunds(countQuery),
        queryFn: ({ signal }: { signal: AbortSignal }) => api.refunds.list(countQuery, { signal }),
        placeholderData: keepPreviousData,
      };
    }),
  });

  return (
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border p-5">
        <div
          role="group"
          aria-label="Show refunds by status"
          className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-muted p-1"
        >
          {STATUS_TABS.map((tab, index) => {
            const selected = view.status === tab.value;
            const total = counts[index]?.data?.pagination.total;
            const waiting = tab.value === 'PENDING' && total !== undefined && total > 0;
            const Icon = tab.icon;
            return (
              <button
                key={tab.value ?? 'all'}
                type="button"
                aria-pressed={selected}
                onClick={() => show({ ...view, page: 1, status: tab.value })}
                className={cn(
                  'inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  selected
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon aria-hidden="true" className="size-4" />
                {tab.label}
                {total !== undefined && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-px text-xs tabular-nums',
                      waiting
                        ? 'bg-warning text-white'
                        : selected
                          ? 'bg-primary/10 text-primary'
                          : 'bg-background/70',
                    )}
                  >
                    {total.toLocaleString()}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {branchOptions.length > 0 && (
          <div className="flex w-full flex-col gap-1.5 sm:w-48">
            <Label htmlFor={branchId}>Branch</Label>
            <Select
              id={branchId}
              value={view.branch ?? ''}
              onChange={(event) => show({ ...view, page: 1, branch: parseId(event.target.value) })}
            >
              <option value="">All branches</option>
              {branchOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>
      <PagedList
        query={refunds}
        subject="the refunds"
        onPageChange={(page) => show({ ...view, page })}
        empty={
          <EmptyState
            icon={<Undo2 />}
            title={filtered ? 'No refunds match these filters' : 'No refunds yet'}
            description={
              filtered
                ? 'Try another status or branch, or clear the filters.'
                : 'A refund is recorded on the booking whose payment or deposit is paid back.'
            }
            action={
              view.page > 1 ? (
                <Button variant="outline" onClick={() => show({ ...view, page: 1 })}>
                  Back to the first page
                </Button>
              ) : (
                filtered && (
                  <Button variant="outline" onClick={() => show({})}>
                    Clear the filters
                  </Button>
                )
              )
            }
          />
        }
      >
        {(items, stale) => (
          <>
            <RefundsTable refunds={items} stale={stale} />
            <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
              Times are shown in the business&rsquo;s time. A refund is recorded from the booking
              whose payment or deposit is paid back.
            </p>
          </>
        )}
      </PagedList>
    </Card>
  );
}

export function Refunds() {
  return (
    <>
      <PageHeader
        title="Refunds"
        description="Money paid back to customers: refunded payments and returned deposits."
      />
      <RequirePermission permission="payments.read">
        <RefundsView />
      </RequirePermission>
    </>
  );
}
