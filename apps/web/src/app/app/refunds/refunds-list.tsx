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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Undo2 } from 'lucide-react';
import { useBranchFilterOptions } from '@/components/inventory/use-active-branches';
import { FilterForm, FilterSelect } from '@/components/list/filter-form';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { personName, RefundStatusBadge, targetLabel } from '@/components/payments/labels';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth, useTimezone } from '@/lib/auth';
import { formatDateTime, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parseId, parsePage } from '@/lib/url-state';

const PAGE_SIZE = 20;
const STATUSES: readonly RefundStatus[] = ['PENDING', 'SUCCEEDED', 'FAILED'];

function RefundsTable({ refunds, stale }: { refunds: RefundInfo[]; stale: boolean }) {
  const { can } = useAuth();
  const timezone = useTimezone();
  const linkBookings = can('bookings.read');
  return (
    <Table aria-busy={stale}>
      <TableHeader>
        <TableRow>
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
        {refunds.map((refund) => (
          <TableRow key={refund.id}>
            <TableCell className="whitespace-nowrap">
              {formatDateTime(refund.processedAt ?? refund.createdAt, timezone)}
            </TableCell>
            <TableCell className="whitespace-nowrap">
              {linkBookings ? (
                <TextLink href={`/app/bookings/${refund.booking.id}`}>
                  {refund.booking.reference}
                </TextLink>
              ) : (
                <span className="font-medium">{refund.booking.reference}</span>
              )}
            </TableCell>
            <TableCell className="max-w-xs break-words">
              {targetLabel(refund.targetType, refund.charge)}
            </TableCell>
            <TableCell>
              <span className="whitespace-nowrap">{PAYMENT_METHOD_LABELS[refund.method]}</span>
              {refund.reference && (
                <span className="block break-all text-xs text-muted-foreground">
                  Ref. {refund.reference}
                </span>
              )}
            </TableCell>
            <TableCell>
              <RefundStatusBadge status={refund.status} />
              {refund.failureReason && (
                <span className="mt-1 block max-w-xs break-words text-xs text-muted-foreground">
                  {refund.failureReason}
                </span>
              )}
            </TableCell>
            <TableCell className="whitespace-nowrap text-right tabular-nums">
              {formatMoney(refund.amount, refund.currency)}
            </TableCell>
            <TableCell className="max-w-xs break-words">{refund.reason || '—'}</TableCell>
            <TableCell className="whitespace-nowrap">{personName(refund.createdBy)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function RefundsView() {
  const { params, show } = useUrlView();
  const branchOptions = useBranchFilterOptions();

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

  return (
    <Card>
      <FilterForm
        resetKey={`${view.status ?? ''}|${view.branch ?? ''}`}
        filtered={filtered}
        searchable={false}
        onClear={() => show({})}
        onApply={(read) =>
          show({
            page: 1,
            status: parseChoice(read('status'), STATUSES),
            branch: parseId(read('branch')),
          })
        }
      >
        <FilterSelect
          name="status"
          label="Status"
          allLabel="All statuses"
          defaultValue={view.status}
          options={STATUSES.map((status) => ({
            value: status,
            label: REFUND_STATUS_LABELS[status],
          }))}
        />
        {branchOptions.length > 0 && (
          <FilterSelect
            name="branch"
            label="Branch"
            allLabel="All branches"
            defaultValue={view.branch}
            options={branchOptions}
          />
        )}
      </FilterForm>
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
        {(items, stale) => <RefundsTable refunds={items} stale={stale} />}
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
