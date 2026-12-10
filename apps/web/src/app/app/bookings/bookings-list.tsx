'use client';

import {
  BOOKING_CHANNEL_LABELS,
  BOOKING_STATUSES,
  BOOKING_STATUS_LABELS,
  type BookingSummary,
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
  tabClasses,
  tabCountClasses,
  tabListClasses,
} from '@rentflow/ui';
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { BookOpenCheck, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { BookingStatusBadge, formatPeriod } from '@/components/bookings/labels';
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
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, formatMoney } from '@/lib/format';
import { useCustomer } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parseId, parsePage } from '@/lib/url-state';

const PAGE_SIZE = 20;

/** The statuses offered as quick filters above the list. The status list below offers every one. */
const QUICK_STATUSES = [
  undefined,
  'PENDING',
  'CONFIRMED',
  'CHECKED_OUT',
  'COMPLETED',
  'CANCELLED',
] as const;

function BookingsTable({ bookings, stale }: { bookings: BookingSummary[]; stale: boolean }) {
  return (
    <Table aria-busy={stale}>
      <TableHeader>
        <TableRow>
          <TableHead>Reference</TableHead>
          <TableHead>Customer</TableHead>
          <TableHead>Items</TableHead>
          <TableHead>Branch</TableHead>
          <TableHead>Period</TableHead>
          <TableHead className="text-right">Total</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Channel</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className={stale ? 'opacity-60' : undefined}>
        {bookings.map((booking) => (
          <TableRow key={booking.id}>
            <TableCell className="whitespace-nowrap font-medium">
              <TextLink href={`/app/bookings/${booking.id}`}>{booking.reference}</TextLink>
              {booking.recurrenceId && (
                <span className="block text-xs font-normal text-muted-foreground">
                  Part of a series
                </span>
              )}
            </TableCell>
            <TableCell>{booking.customer.displayName}</TableCell>
            <TableCell className="max-w-xs">{booking.itemSummary || '—'}</TableCell>
            <TableCell>{booking.branch.name}</TableCell>
            <TableCell className="whitespace-nowrap">
              {formatPeriod(booking.startsAt, booking.endsAt, booking.timezone)}
            </TableCell>
            <TableCell className="whitespace-nowrap text-right tabular-nums">
              {formatMoney(booking.totalAmount, booking.currency)}
            </TableCell>
            <TableCell>
              <BookingStatusBadge status={booking.status} />
              {booking.status === 'PENDING' && booking.holdExpiresAt && (
                <span className="mt-1 block whitespace-nowrap text-xs text-muted-foreground">
                  Held until {formatDateTime(booking.holdExpiresAt, booking.timezone)}
                </span>
              )}
            </TableCell>
            <TableCell className="whitespace-nowrap">
              {BOOKING_CHANNEL_LABELS[booking.channel]}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function BookingsView({ canCreate }: { canCreate: boolean }) {
  const { can } = useAuth();
  const { params, show } = useUrlView();
  const branchOptions = useBranchFilterOptions();

  const view = {
    page: parsePage(params.get('page')),
    q: (params.get('q') ?? '').trim().slice(0, SEARCH_MAX_LENGTH),
    status: parseChoice(params.get('status'), BOOKING_STATUSES),
    branch: parseId(params.get('branch')),
    customerId: parseId(params.get('customerId')),
  };
  const query = {
    page: view.page,
    pageSize: PAGE_SIZE,
    q: view.q || undefined,
    status: view.status,
    branchId: view.branch,
    customerId: view.customerId,
  };
  const filtered = Boolean(view.q || view.status || view.branch || view.customerId);

  const bookings = useQuery({
    queryKey: queryKeys.bookings.list(query),
    queryFn: ({ signal }) => api.bookings.list(query, { signal }),
    placeholderData: keepPreviousData,
  });
  const customer = useCustomer(view.customerId, { enabled: can('customers.read') });
  // Each quick filter's count under the same search, branch, and customer.
  const counts = useQueries({
    queries: QUICK_STATUSES.map((status) => {
      const countQuery = { ...query, page: 1, pageSize: 1, status };
      return {
        queryKey: queryKeys.bookings.list(countQuery),
        queryFn: ({ signal }: { signal: AbortSignal }) => api.bookings.list(countQuery, { signal }),
        placeholderData: keepPreviousData,
      };
    }),
  });

  return (
    <Card>
      <div
        role="group"
        aria-label="Show bookings by status"
        className={`${tabListClasses} px-4 pt-2`}
      >
        {QUICK_STATUSES.map((status, index) => {
          const selected = view.status === status;
          const total = counts[index]?.data?.pagination.total;
          return (
            <button
              key={status ?? 'all'}
              type="button"
              aria-pressed={selected}
              onClick={() => show({ ...view, page: 1, status })}
              className={tabClasses(selected)}
            >
              {status ? BOOKING_STATUS_LABELS[status] : 'All'}
              {total !== undefined && (
                <span className={tabCountClasses(selected)}>{total.toLocaleString()}</span>
              )}
            </button>
          );
        })}
      </div>
      <FilterForm
        resetKey={[view.q, view.status, view.branch, view.customerId].join('|')}
        filtered={filtered}
        onClear={() => show({})}
        onApply={(read) =>
          show({
            page: 1,
            q: read('q'),
            status: parseChoice(read('status'), BOOKING_STATUSES),
            branch: parseId(read('branch')),
            customerId: view.customerId,
          })
        }
      >
        <SearchInput defaultValue={view.q} placeholder="Reference or customer" />
        <FilterSelect
          name="status"
          label="Status"
          allLabel="All statuses"
          defaultValue={view.status}
          options={BOOKING_STATUSES.map((status) => ({
            value: status,
            label: BOOKING_STATUS_LABELS[status],
          }))}
        />
        <FilterSelect
          name="branch"
          label="Branch"
          allLabel="All branches"
          defaultValue={view.branch}
          options={branchOptions}
        />
      </FilterForm>

      {view.customerId && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3 text-sm">
          <span className="text-muted-foreground">Showing bookings of</span>
          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted py-0.5 pl-3 pr-1 font-medium">
            {customer.data?.displayName ?? 'one customer'}
            <button
              type="button"
              aria-label="Remove the customer filter"
              onClick={() => show({ ...view, page: 1, customerId: undefined })}
              className="rounded-full p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </span>
        </div>
      )}

      <PagedList
        query={bookings}
        subject="the bookings"
        onPageChange={(page) => show({ ...view, page })}
        empty={
          <EmptyState
            icon={<BookOpenCheck />}
            title={filtered ? 'No bookings match these filters' : 'No bookings yet'}
            description={
              filtered
                ? 'Try different words or filters, or clear them.'
                : 'Bookings made by your team or by customers are listed here.'
            }
            action={
              view.page > 1 ? (
                <Button variant="outline" onClick={() => show({ ...view, page: 1 })}>
                  Back to the first page
                </Button>
              ) : (
                canCreate && (
                  <Button asChild>
                    <Link
                      href={
                        view.customerId
                          ? `/app/bookings/new?customerId=${view.customerId}`
                          : '/app/bookings/new'
                      }
                    >
                      <Plus aria-hidden="true" />
                      New booking
                    </Link>
                  </Button>
                )
              )
            }
          />
        }
      >
        {(items, stale) => (
          <>
            <BookingsTable bookings={items} stale={stale} />
            <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
              Each period is shown in the time of the booking&rsquo;s own branch.
            </p>
          </>
        )}
      </PagedList>
    </Card>
  );
}

export function Bookings() {
  const { can } = useAuth();
  const canCreate = can('bookings.create');

  return (
    <>
      <PageHeader
        title="Bookings"
        description="Every reservation, from the first hold to the return."
        actions={
          canCreate && (
            <Button asChild>
              <Link href="/app/bookings/new">
                <Plus aria-hidden="true" />
                New booking
              </Link>
            </Button>
          )
        }
      />
      <RequirePermission permission="bookings.read">
        <BookingsView canCreate={canCreate} />
      </RequirePermission>
    </>
  );
}
