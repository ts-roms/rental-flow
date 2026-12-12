'use client';

import type { RentalSummary } from '@rentflow/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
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
import { ArrowLeftRight, MapPin, Package, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useState, type MouseEvent } from 'react';
import { initialsOf } from '@/components/avatar';
import { useBranchFilterOptions } from '@/components/inventory/use-active-branches';
import { SEARCH_MAX_LENGTH } from '@/components/list/filter-form';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { RentalStatusBadge } from '@/components/rentals/labels';
import { isZeroMoney } from '@/components/rentals/money';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { formatDateTime, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parseId, parsePage } from '@/lib/url-state';
import { useDebounced } from '@/lib/use-debounced';

const PAGE_SIZE = 20;

const TABS = ['out', 'overdue', 'returned', 'all'] as const;
type Tab = (typeof TABS)[number];

const TAB_LABELS: Record<Tab, string> = {
  out: 'Out',
  overdue: 'Overdue',
  returned: 'Returned',
  all: 'All',
};

const TAB_FILTERS: Record<Tab, { status?: 'ACTIVE' | 'RETURNED'; overdue?: boolean }> = {
  out: { status: 'ACTIVE' },
  overdue: { overdue: true },
  returned: { status: 'RETURNED' },
  all: {},
};

const EMPTY_TITLES: Record<Tab, string> = {
  out: 'Nothing is out',
  overdue: 'Nothing is overdue',
  returned: 'Nothing has been returned yet',
  all: 'No rentals yet',
};

/** A span of time, shortly: "45 min", "5 h", "2 d". */
function shortSpan(ms: number): string {
  const minutes = Math.round(Math.abs(ms) / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} d`;
}

/** When an active rental is due, against now: "due in 2 d" or "5 h late". */
function DueNote({ rental, now }: { rental: RentalSummary; now: number }) {
  if (rental.status !== 'ACTIVE') return null;
  const left = Date.parse(rental.dueAt) - now;
  return left < 0 ? (
    <span className="text-xs font-medium text-destructive">{shortSpan(left)} late</span>
  ) : (
    <span
      className={cn(
        'text-xs',
        left < 86_400_000 ? 'font-medium text-warning' : 'text-muted-foreground',
      )}
    >
      due in {shortSpan(left)}
    </span>
  );
}

/** How much of the rental period has gone, for a rental still out. */
function PeriodBar({ rental, now }: { rental: RentalSummary; now: number }) {
  if (rental.status !== 'ACTIVE') return null;
  const from = Date.parse(rental.checkedOutAt);
  const to = Date.parse(rental.dueAt);
  const share = to > from ? Math.min(1, Math.max(0, (now - from) / (to - from))) : 1;
  return (
    <span aria-hidden="true" className="block h-1 w-full overflow-hidden rounded-full bg-muted">
      <span
        className={cn(
          'block h-full rounded-full',
          rental.overdue ? 'bg-destructive' : share > 0.8 ? 'bg-warning' : 'bg-primary',
        )}
        style={{ width: `${Math.round(share * 100)}%` }}
      />
    </span>
  );
}

function RentalsTable({ rentals, stale }: { rentals: RentalSummary[]; stale: boolean }) {
  const router = useRouter();
  const [now] = useState(() => Date.now());

  // A click anywhere on a row opens the rental; links inside it keep their own.
  function openRow(event: MouseEvent<HTMLTableRowElement>, id: string) {
    if ((event.target as HTMLElement).closest('a, button')) return;
    if (window.getSelection()?.toString()) return;
    router.push(`/app/rentals/${id}`);
  }

  return (
    <Table aria-busy={stale}>
      <TableHeader>
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <TableHead>Booking</TableHead>
          <TableHead>Customer</TableHead>
          <TableHead>Items</TableHead>
          <TableHead>Period</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Charges owed</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className={stale ? 'opacity-60' : undefined}>
        {rentals.map((rental) => (
          <TableRow
            key={rental.id}
            onClick={(event) => openRow(event, rental.id)}
            className={cn('cursor-pointer', rental.overdue && 'bg-destructive/[0.03]')}
          >
            <TableCell className="whitespace-nowrap">
              <span className="flex flex-col gap-0.5">
                <TextLink href={`/app/rentals/${rental.id}`} className="font-mono font-semibold">
                  {rental.booking.reference}
                </TextLink>
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <MapPin aria-hidden="true" className="size-3" />
                  {rental.branch.name}
                </span>
              </span>
            </TableCell>
            <TableCell>
              <span className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                >
                  {initialsOf(rental.customer.displayName)}
                </span>
                <span className="whitespace-nowrap font-medium">{rental.customer.displayName}</span>
              </span>
            </TableCell>
            <TableCell className="max-w-xs">
              <span className="flex items-start gap-1.5">
                <Package
                  aria-hidden="true"
                  className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                />
                <span className="line-clamp-2">{rental.itemSummary || '—'}</span>
              </span>
            </TableCell>
            <TableCell className="min-w-56 whitespace-nowrap">
              <span className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">
                  Out {formatDateTime(rental.checkedOutAt, rental.timezone)}
                </span>
                <PeriodBar rental={rental} now={now} />
                <span className="flex flex-wrap items-center gap-x-2">
                  <span>
                    {rental.returnedAt
                      ? `Back ${formatDateTime(rental.returnedAt, rental.timezone)}`
                      : `Due ${formatDateTime(rental.dueAt, rental.timezone)}`}
                  </span>
                  <DueNote rental={rental} now={now} />
                </span>
              </span>
            </TableCell>
            <TableCell>
              <span className="flex flex-wrap items-center gap-1.5">
                <RentalStatusBadge status={rental.status} overdue={false} />
                {rental.overdue && <Badge variant="danger">Overdue</Badge>}
              </span>
            </TableCell>
            <TableCell
              className={cn(
                'whitespace-nowrap text-right tabular-nums',
                !isZeroMoney(rental.chargesOutstanding) && 'font-semibold text-destructive',
              )}
            >
              {isZeroMoney(rental.chargesOutstanding)
                ? '—'
                : formatMoney(rental.chargesOutstanding, rental.currency)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function RentalsView() {
  const { params, show } = useUrlView();
  const branchOptions = useBranchFilterOptions();
  const searchId = useId();
  const branchId = useId();
  const [text, setText] = useState('');
  const q = useDebounced(text.trim());

  const view = {
    tab: parseChoice(params.get('tab'), TABS) ?? 'out',
    page: parsePage(params.get('page')),
    branch: parseId(params.get('branch')),
  };
  /** The query string for a view; the first tab and page are left out. */
  const go = (next: { tab: Tab; page: number; branch: string | undefined }) =>
    show({ ...next, tab: next.tab === 'out' ? undefined : next.tab });

  const query = {
    page: view.page,
    pageSize: PAGE_SIZE,
    q: q || undefined,
    branchId: view.branch,
    ...TAB_FILTERS[view.tab],
  };
  const filtered = Boolean(q || view.branch);

  const rentals = useQuery({
    queryKey: queryKeys.rentals.list(query),
    queryFn: ({ signal }) => api.rentals.list(query, { signal }),
    placeholderData: keepPreviousData,
  });
  // How many each tab holds under the same search and branch, read from the list's own total.
  const counts = useQueries({
    queries: TABS.map((value) => {
      const countQuery = {
        page: 1,
        pageSize: 1,
        q: q || undefined,
        branchId: view.branch,
        ...TAB_FILTERS[value],
      };
      return {
        queryKey: queryKeys.rentals.list(countQuery),
        queryFn: ({ signal }: { signal: AbortSignal }) => api.rentals.list(countQuery, { signal }),
        placeholderData: keepPreviousData,
      };
    }),
  });

  function clear() {
    setText('');
    go({ tab: view.tab, page: 1, branch: undefined });
  }

  return (
    <Card>
      <div className="px-5 pt-5">
        <div
          role="tablist"
          aria-label="Rentals by state"
          className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-muted p-1"
        >
          {TABS.map((value) => {
            const selected = view.tab === value;
            const total = counts[TABS.indexOf(value)]?.data?.pagination.total;
            const alarming = value === 'overdue' && total !== undefined && total > 0;
            return (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => go({ tab: value, page: 1, branch: view.branch })}
                className={cn(
                  'inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  selected
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {TAB_LABELS[value]}
                {total !== undefined && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-px text-xs tabular-nums',
                      alarming
                        ? 'bg-destructive text-white'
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

      <div role="tabpanel" aria-label={TAB_LABELS[view.tab]}>
        <div role="search" className="flex flex-wrap items-end gap-3 border-b border-border p-5">
          <div className="flex basis-full flex-col gap-1.5 sm:max-w-xs sm:flex-1 sm:basis-48">
            <Label htmlFor={searchId}>Search</Label>
            <span className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id={searchId}
                className="pl-9"
                type="search"
                value={text}
                maxLength={SEARCH_MAX_LENGTH}
                placeholder="Reference or customer"
                autoComplete="off"
                onChange={(event) => {
                  setText(event.target.value);
                  // A new search starts from its first page.
                  if (view.page > 1) go({ ...view, page: 1 });
                }}
              />
            </span>
          </div>
          {branchOptions.length > 0 && (
            <div className="flex basis-full flex-col gap-1.5 sm:w-44 sm:basis-auto">
              <Label htmlFor={branchId}>Branch</Label>
              <Select
                id={branchId}
                value={view.branch ?? ''}
                onChange={(event) =>
                  go({ tab: view.tab, page: 1, branch: parseId(event.target.value) })
                }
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
          {(filtered || text !== '') && (
            <Button variant="ghost" onClick={clear}>
              Clear
            </Button>
          )}
        </div>

        <PagedList
          query={rentals}
          subject="the rentals"
          onPageChange={(page) => go({ ...view, page })}
          empty={
            <EmptyState
              icon={<ArrowLeftRight />}
              title={filtered ? 'No rentals match this search' : EMPTY_TITLES[view.tab]}
              description={
                filtered
                  ? 'Try different words or another branch, or clear the search.'
                  : 'A rental starts when a confirmed booking is handed over. Open the booking and choose Hand over.'
              }
              action={
                view.page > 1 ? (
                  <Button variant="outline" onClick={() => go({ ...view, page: 1 })}>
                    Back to the first page
                  </Button>
                ) : (
                  filtered && (
                    <Button variant="outline" onClick={clear}>
                      Clear the search
                    </Button>
                  )
                )
              }
            />
          }
        >
          {(items, stale) => (
            <>
              <RentalsTable rentals={items} stale={stale} />
              <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
                Times are shown in the time of each rental&rsquo;s own branch. Charges owed are
                those added during the rental, such as late fees and damage.
              </p>
            </>
          )}
        </PagedList>
      </div>
    </Card>
  );
}

export function Rentals() {
  return (
    <>
      <PageHeader
        title="Rentals"
        description="What is out with customers, what is overdue, and what has come back."
      />
      <RequirePermission permission="rentals.read">
        <RentalsView />
      </RequirePermission>
    </>
  );
}
