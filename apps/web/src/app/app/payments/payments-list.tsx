'use client';

import {
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  type PaymentMethod,
  type PaymentStatus,
} from '@rentflow/types';
import { Button, Card, EmptyState, cn } from '@rentflow/ui';
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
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

/** The status tabs, from what needs someone to what is settled. */
const STATUS_TABS: readonly { value: PaymentStatus | undefined; label: string }[] = [
  { value: undefined, label: 'All' },
  { value: 'PENDING', label: PAYMENT_STATUS_LABELS.PENDING },
  { value: 'SUCCEEDED', label: PAYMENT_STATUS_LABELS.SUCCEEDED },
  { value: 'FAILED', label: PAYMENT_STATUS_LABELS.FAILED },
];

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
  // Each tab's count under the same search, method, branch, and dates.
  const counts = useQueries({
    queries: STATUS_TABS.map((tab) => {
      const countQuery = { ...query, page: 1, pageSize: 1, status: tab.value };
      return {
        queryKey: queryKeys.payments.list(countQuery),
        queryFn: ({ signal }: { signal: AbortSignal }) => api.payments.list(countQuery, { signal }),
        placeholderData: keepPreviousData,
      };
    }),
  });

  return (
    <Card>
      <div className="px-5 pt-5">
        <div
          role="group"
          aria-label="Show payments by status"
          className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-muted p-1"
        >
          {STATUS_TABS.map((tab, index) => {
            const selected = view.status === tab.value;
            const total = counts[index]?.data?.pagination.total;
            const waiting = tab.value === 'PENDING' && total !== undefined && total > 0;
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
      </div>
      <FilterForm
        resetKey={[view.q, view.status, view.method, view.branch, view.from, view.to].join('|')}
        filtered={filtered}
        onClear={() => show({})}
        onApply={(read) =>
          show({
            page: 1,
            q: read('q'),
            status: view.status,
            method: parseChoice(read('method'), METHODS),
            branch: parseId(read('branch')),
            ...orderedDays(parseDay(read('from')), parseDay(read('to'))),
          })
        }
      >
        <SearchInput defaultValue={view.q} placeholder="Reference, booking, or customer" />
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
