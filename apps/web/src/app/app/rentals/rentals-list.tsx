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
  tabClasses,
  tabListClasses,
  tabCountClasses,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { ArrowLeftRight } from 'lucide-react';
import { useId, useState } from 'react';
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

function RentalsTable({ rentals, stale }: { rentals: RentalSummary[]; stale: boolean }) {
  return (
    <Table aria-busy={stale}>
      <TableHeader>
        <TableRow>
          <TableHead>Booking</TableHead>
          <TableHead>Customer</TableHead>
          <TableHead>Items</TableHead>
          <TableHead>Handed over</TableHead>
          <TableHead>Due</TableHead>
          <TableHead className="text-right">Charges owed</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className={stale ? 'opacity-60' : undefined}>
        {rentals.map((rental) => (
          <TableRow key={rental.id}>
            <TableCell className="whitespace-nowrap font-medium">
              <TextLink href={`/app/rentals/${rental.id}`}>{rental.booking.reference}</TextLink>
              <span className="block text-xs font-normal text-muted-foreground">
                {rental.branch.name}
              </span>
            </TableCell>
            <TableCell>{rental.customer.displayName}</TableCell>
            <TableCell className="max-w-xs">{rental.itemSummary || '—'}</TableCell>
            <TableCell className="whitespace-nowrap">
              {formatDateTime(rental.checkedOutAt, rental.timezone)}
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <span className="flex flex-wrap items-center gap-2">
                {formatDateTime(rental.dueAt, rental.timezone)}
                {rental.overdue && <Badge variant="danger">Overdue</Badge>}
              </span>
              {rental.returnedAt && (
                <span className="block text-xs text-muted-foreground">
                  Returned {formatDateTime(rental.returnedAt, rental.timezone)}
                </span>
              )}
            </TableCell>
            <TableCell className="whitespace-nowrap text-right tabular-nums">
              {isZeroMoney(rental.chargesOutstanding)
                ? '—'
                : formatMoney(rental.chargesOutstanding, rental.currency)}
            </TableCell>
            <TableCell>
              <RentalStatusBadge status={rental.status} overdue={false} />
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
      <div role="tablist" aria-label="Rentals by state" className={`${tabListClasses} px-4 pt-3`}>
        {TABS.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={view.tab === value}
            onClick={() => go({ tab: value, page: 1, branch: view.branch })}
            className={tabClasses(view.tab === value)}
          >
            {TAB_LABELS[value]}
            {counts[TABS.indexOf(value)]?.data && (
              <span className={tabCountClasses(view.tab === value)}>
                {counts[TABS.indexOf(value)]?.data?.pagination.total.toLocaleString()}
              </span>
            )}
          </button>
        ))}
      </div>

      <div role="tabpanel" aria-label={TAB_LABELS[view.tab]}>
        <div role="search" className="flex flex-wrap items-end gap-3 border-b border-border p-5">
          <div className="flex basis-full flex-col gap-1.5 sm:max-w-xs sm:flex-1 sm:basis-48">
            <Label htmlFor={searchId}>Search</Label>
            <Input
              id={searchId}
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
