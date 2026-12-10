'use client';

import {
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  type PaymentMethod,
  type PaymentStatus,
} from '@rentflow/types';
import { Button, Card, EmptyState } from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Banknote } from 'lucide-react';
import { useBranchFilterOptions } from '@/components/inventory/use-active-branches';
import {
  FilterForm,
  FilterSelect,
  SEARCH_MAX_LENGTH,
  SearchInput,
} from '@/components/list/filter-form';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { FilterDate, orderedDays, parseDay } from '@/components/payments/filter-date';
import { PaymentsTable } from '@/components/payments/payments-table';
import { RequirePermission } from '@/components/require-permission';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parseId, parsePage } from '@/lib/url-state';

const PAGE_SIZE = 20;

const STATUSES: readonly PaymentStatus[] = ['PENDING', 'SUCCEEDED', 'FAILED'];
const METHODS: readonly PaymentMethod[] = [
  'CASH',
  'BANK_TRANSFER',
  'E_WALLET',
  'CARD_TERMINAL',
  'ONLINE',
];

function PaymentsView() {
  const { params, show } = useUrlView();
  const branchOptions = useBranchFilterOptions();

  const view = {
    page: parsePage(params.get('page')),
    q: (params.get('q') ?? '').trim().slice(0, SEARCH_MAX_LENGTH),
    status: parseChoice(params.get('status'), STATUSES),
    method: parseChoice(params.get('method'), METHODS),
    branch: parseId(params.get('branch')),
    ...orderedDays(parseDay(params.get('from')), parseDay(params.get('to'))),
  };
  const query = {
    page: view.page,
    pageSize: PAGE_SIZE,
    q: view.q || undefined,
    status: view.status,
    method: view.method,
    branchId: view.branch,
    from: view.from,
    to: view.to,
  };
  const filtered = Boolean(
    view.q || view.status || view.method || view.branch || view.from || view.to,
  );

  const payments = useQuery({
    queryKey: queryKeys.payments.list(query),
    queryFn: ({ signal }) => api.payments.list(query, { signal }),
    placeholderData: keepPreviousData,
  });

  return (
    <Card>
      <FilterForm
        resetKey={[view.q, view.status, view.method, view.branch, view.from, view.to].join('|')}
        filtered={filtered}
        onClear={() => show({})}
        onApply={(read) =>
          show({
            page: 1,
            q: read('q'),
            status: parseChoice(read('status'), STATUSES),
            method: parseChoice(read('method'), METHODS),
            branch: parseId(read('branch')),
            ...orderedDays(parseDay(read('from')), parseDay(read('to'))),
          })
        }
      >
        <SearchInput defaultValue={view.q} placeholder="Reference, booking, or customer" />
        <FilterSelect
          name="status"
          label="Status"
          allLabel="All statuses"
          defaultValue={view.status}
          options={STATUSES.map((status) => ({
            value: status,
            label: PAYMENT_STATUS_LABELS[status],
          }))}
        />
        <FilterSelect
          name="method"
          label="Method"
          allLabel="All methods"
          defaultValue={view.method}
          options={METHODS.map((method) => ({
            value: method,
            label: PAYMENT_METHOD_LABELS[method],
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
        <FilterDate name="from" label="From" defaultValue={view.from} />
        <FilterDate name="to" label="To" defaultValue={view.to} />
      </FilterForm>
      <PagedList
        query={payments}
        subject="the payments"
        onPageChange={(page) => show({ ...view, page })}
        empty={
          <EmptyState
            icon={<Banknote />}
            title={filtered ? 'No payments match these filters' : 'No payments yet'}
            description={
              filtered
                ? 'Try different words, another status or method, or other dates, or clear the filters.'
                : 'Payments are recorded on a booking. Open the booking and choose Take payment.'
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
            <PaymentsTable payments={items} stale={stale} showBooking />
            <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
              Times are shown in the time of each payment&rsquo;s own branch, and the dates above
              filter on that time. Refunds are recorded from the booking a payment belongs to.
            </p>
          </>
        )}
      </PagedList>
    </Card>
  );
}

export function Payments() {
  return (
    <>
      <PageHeader
        title="Payments"
        description="Money received for bookings, and transfers still waiting to be checked."
      />
      <RequirePermission permission="payments.read">
        <PaymentsView />
      </RequirePermission>
    </>
  );
}
