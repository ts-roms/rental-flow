'use client';

import type { DashboardStats } from '@rentflow/types';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import type { DateRange, Period } from './period';

/*
 * The dashboard's figures come from one request. The API counts each with the
 * same rules as the page behind it and leaves out what this person may not
 * read, so a card asks only for its own section of the shared answer.
 */

type Section = Exclude<keyof DashboardStats, 'period' | 'previousPeriod' | 'timezone'>;

/** One section of the dashboard figures for a period. Every card shares the same request. */
export function useDashboardSection<S extends Section>(period: Period, section: S) {
  const { can } = useAuth();
  const query = {
    from: period.from,
    to: period.to,
    prevFrom: period.previous.from,
    prevTo: period.previous.to,
  };
  return useQuery({
    queryKey: queryKeys.dashboard.stats(query),
    queryFn: ({ signal }) => api.reports.dashboard(query, { signal }),
    select: (stats: DashboardStats) => stats[section],
    enabled:
      can('bookings.read') ||
      can('rentals.read') ||
      can('inventory.read') ||
      can('maintenance.read') ||
      can('finance.read'),
    placeholderData: keepPreviousData,
  });
}

/** Today's figures in one request. Each block is null when this person may not see its records. */
export function useDashboardMetrics() {
  const { can } = useAuth();
  return useQuery({
    queryKey: queryKeys.reports.dashboard,
    queryFn: ({ signal }) => api.reports.metrics({ signal }),
    enabled: can('tenant.read'),
  });
}

/** Whether this person may read the bookings report the dashboard draws from. */
export function useSeesBookingsReport(): boolean {
  const { can } = useAuth();
  return can('reports.read') && can('bookings.read');
}

/**
 * The bookings report for a range of dates: bookings made on each day and the
 * ones that went ahead, by category. Shared by every card that reads it.
 */
export function useBookingsReport(range: DateRange) {
  const query = { from: range.from, to: range.to };
  return useQuery({
    queryKey: queryKeys.dashboard.bookingsReport(query),
    queryFn: ({ signal }) => api.reports.bookings(query, { signal }),
    enabled: useSeesBookingsReport(),
    placeholderData: keepPreviousData,
  });
}
