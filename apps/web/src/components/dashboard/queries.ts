'use client';

import type { AssetOperationalStatus, BookingStatus } from '@rentflow/types';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import { instantsOf, type DateRange } from './period';

/*
 * The dashboard's figures, each read from the same list and report endpoints
 * the rest of the app uses. A count asks for one row and reads the total, so
 * every figure is the database's own number and refreshes with its list.
 */

/** Bookings whose period overlaps the range, optionally in one status. */
export function useBookingCount(range: DateRange | null, status?: BookingStatus) {
  const { can, session } = useAuth();
  const span = range ? instantsOf(range, session?.tenant?.timezone) : null;
  const query = { ...span, status, page: 1, pageSize: 1 };
  return useQuery({
    queryKey: queryKeys.bookings.list(query),
    queryFn: ({ signal }) => api.bookings.list(query, { signal }),
    select: (result) => result.pagination.total,
    enabled: can('bookings.read'),
    placeholderData: keepPreviousData,
  });
}

export function useFinanceSummary(range: DateRange) {
  const { can } = useAuth();
  const query = { from: range.from, to: range.to };
  return useQuery({
    queryKey: queryKeys.finance.summary(query),
    queryFn: ({ signal }) => api.finance.summary(query, { signal }),
    enabled: can('finance.read'),
    placeholderData: keepPreviousData,
  });
}

/** Rentals out now, or only the ones past their return time. */
export function useRentalCount(filter: { status: 'ACTIVE' } | { overdue: true }) {
  const { can } = useAuth();
  const query = { ...filter, page: 1, pageSize: 1 };
  return useQuery({
    queryKey: queryKeys.rentals.list(query),
    queryFn: ({ signal }) => api.rentals.list(query, { signal }),
    select: (result) => result.pagination.total,
    enabled: can('rentals.read'),
  });
}

export function useAssetCount(status: Exclude<AssetOperationalStatus, 'RETIRED'>) {
  const { can } = useAuth();
  const query = { status, page: 1, pageSize: 1 };
  return useQuery({
    queryKey: queryKeys.catalog.assets(query),
    queryFn: ({ signal }) => api.assets.list(query, { signal }),
    select: (result) => result.pagination.total,
    enabled: can('inventory.read'),
  });
}
