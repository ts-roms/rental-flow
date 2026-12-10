'use client';

import type { InvoiceStatus } from '@rentflow/types';
import { Button, Card, Checkbox, EmptyState, Label, Pagination, Select } from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Receipt } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useId } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parsePage, withQuery } from '@/lib/url-state';
import { AdminInvoiceTable } from '../admin-invoice-table';

const PAGE_SIZE = 20;
const STATUSES: readonly InvoiceStatus[] = ['OPEN', 'PAID', 'VOID'];
const STATUS_LABELS: Record<InvoiceStatus, string> = { OPEN: 'Open', PAID: 'Paid', VOID: 'Void' };

interface View {
  page: number;
  status: InvoiceStatus | undefined;
  overdue: boolean;
}

export function Invoices() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const baseId = useId();

  const view: View = {
    page: parsePage(searchParams.get('page')),
    status: parseChoice(searchParams.get('status'), STATUSES),
    overdue: searchParams.get('overdue') === 'true',
  };
  const query = {
    page: view.page,
    pageSize: PAGE_SIZE,
    status: view.status,
    overdue: view.overdue ? ('true' as const) : undefined,
  };
  const filtered = Boolean(view.status || view.overdue);

  const invoices = useQuery({
    queryKey: queryKeys.platform.invoices(query),
    queryFn: ({ signal }) => api.platform.invoices.list(query, { signal }),
    placeholderData: keepPreviousData,
  });

  /** The URL is the single source of truth, so the view can be bookmarked and shared. */
  function show(next: View) {
    router.push(
      withQuery(pathname, {
        status: next.status,
        overdue: next.overdue ? 'true' : undefined,
        page: next.page,
      }),
    );
  }

  return (
    <Card>
      <div className="flex flex-wrap items-end gap-x-5 gap-y-3 border-b border-border p-5">
        <div className="flex w-44 flex-col gap-1.5">
          <Label htmlFor={`${baseId}-status`}>Status</Label>
          <Select
            id={`${baseId}-status`}
            value={view.status ?? ''}
            onChange={(event) =>
              show({ ...view, page: 1, status: parseChoice(event.target.value, STATUSES) })
            }
          >
            <option value="">All statuses</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex h-9 items-center gap-2">
          <Checkbox
            id={`${baseId}-overdue`}
            checked={view.overdue}
            onChange={(event) => show({ ...view, page: 1, overdue: event.target.checked })}
          />
          <Label htmlFor={`${baseId}-overdue`}>Overdue only</Label>
        </div>
        {filtered && (
          <Button
            variant="ghost"
            onClick={() => show({ page: 1, status: undefined, overdue: false })}
          >
            Clear
          </Button>
        )}
      </div>

      {invoices.isPending ? (
        <RowsSkeleton label="Loading invoices" rows={8} />
      ) : invoices.isError ? (
        <ErrorState
          subject="the invoices"
          error={invoices.error}
          onRetry={() => void invoices.refetch()}
          retrying={invoices.isFetching}
        />
      ) : invoices.data.items.length === 0 ? (
        <EmptyState
          icon={<Receipt />}
          title={filtered ? 'No invoices match these filters' : 'No invoices yet'}
          description={
            filtered
              ? 'Try another status, or clear the filters.'
              : 'Invoices appear here when subscriptions are billed.'
          }
          action={
            view.page > 1 && (
              <Button variant="outline" onClick={() => show({ ...view, page: 1 })}>
                Back to the first page
              </Button>
            )
          }
        />
      ) : (
        <>
          <AdminInvoiceTable
            invoices={invoices.data.items}
            showTenant
            stale={invoices.isPlaceholderData}
          />
          <Pagination
            className="border-t border-border p-4"
            page={invoices.data.pagination.page}
            totalPages={invoices.data.pagination.totalPages}
            total={invoices.data.pagination.total}
            disabled={invoices.isPlaceholderData}
            onPageChange={(page) => show({ ...view, page })}
          />
        </>
      )}
    </Card>
  );
}
