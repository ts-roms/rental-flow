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
  cn,
} from '@rentflow/ui';
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { BookOpenCheck, ChevronRight, MapPin, Package, Plus, Repeat, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { MouseEvent } from 'react';
import { initialsOf } from '@/components/avatar';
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
import { formatDate, formatDateTime, formatMoney } from '@/lib/format';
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

/** How long a booking runs, shortly: "3 h", "2 d 4 h", "45 min". */
function shortDuration(startsAt: string, endsAt: string): string {
  const minutes = Math.max(0, Math.round((Date.parse(endsAt) - Date.parse(startsAt)) / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  if (days > 0) return hours > 0 ? `${days} d ${hours} h` : `${days} d`;
  if (hours > 0) return rest > 0 ? `${hours} h ${rest} min` : `${hours} h`;
  return `${rest} min`;
}

function BookingsTable({ bookings, stale }: { bookings: BookingSummary[]; stale: boolean }) {
  const router = useRouter();

  // A click anywhere on a row opens the booking; links and buttons inside it keep their own.
  function openRow(event: MouseEvent<HTMLTableRowElement>, id: string) {
    if ((event.target as HTMLElement).closest('a, button')) return;
    if (window.getSelection()?.toString()) return;
    router.push(`/app/bookings/${id}`);
  }

  return (
    <Table aria-busy={stale}>
      <TableHeader>
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <TableHead>Booking</TableHead>
          <TableHead>Customer</TableHead>
          <TableHead>Items</TableHead>
          <TableHead>When</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Total</TableHead>
          {/* Relative, so the hidden label stays inside the table's own scroll box. */}
          <TableHead className="relative w-8">
            <span className="sr-only">Open</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className={stale ? 'opacity-60' : undefined}>
        {bookings.map((booking) => (
          <TableRow
            key={booking.id}
            onClick={(event) => openRow(event, booking.id)}
            className="group cursor-pointer"
          >
            <TableCell className="whitespace-nowrap">
              <span className="flex flex-col gap-0.5">
                <TextLink href={`/app/bookings/${booking.id}`} className="font-mono font-semibold">
                  {booking.reference}
                </TextLink>
                <span className="text-xs text-muted-foreground">
                  Made {formatDate(booking.createdAt, booking.timezone)}
                </span>
                {booking.recurrenceId && (
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <Repeat aria-hidden="true" className="size-3" />
                    Part of a series
                  </span>
                )}
              </span>
            </TableCell>
            <TableCell>
              <span className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                >
                  {initialsOf(booking.customer.displayName)}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="whitespace-nowrap font-medium">
                    {booking.customer.displayName}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {BOOKING_CHANNEL_LABELS[booking.channel]}
                  </span>
                </span>
              </span>
            </TableCell>
            <TableCell className="max-w-xs">
              <span className="flex items-start gap-1.5">
                <Package
                  aria-hidden="true"
                  className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                />
                <span className="line-clamp-2">{booking.itemSummary || '—'}</span>
              </span>
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <span className="flex flex-col gap-0.5">
                <span>{formatPeriod(booking.startsAt, booking.endsAt, booking.timezone)}</span>
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <MapPin aria-hidden="true" className="size-3" />
                  {booking.branch.name} · {shortDuration(booking.startsAt, booking.endsAt)}
                </span>
              </span>
            </TableCell>
            <TableCell>
              <BookingStatusBadge status={booking.status} />
              {booking.status === 'PENDING' && booking.holdExpiresAt && (
                <span className="mt-1 block whitespace-nowrap text-xs text-muted-foreground">
                  Held until {formatDateTime(booking.holdExpiresAt, booking.timezone)}
                </span>
              )}
            </TableCell>
            <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">
              {formatMoney(booking.totalAmount, booking.currency)}
            </TableCell>
            <TableCell className="w-8 pl-0">
              <ChevronRight
                aria-hidden="true"
                className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
              />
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
      <div className="px-5 pt-5">
        <div
          role="group"
          aria-label="Show bookings by status"
          className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-muted p-1"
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
                className={cn(
                  'inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  selected
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {status ? BOOKING_STATUS_LABELS[status] : 'All'}
                {total !== undefined && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-px text-xs tabular-nums',
                      selected ? 'bg-primary/10 text-primary' : 'bg-background/70',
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
