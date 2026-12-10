'use client';

import type { BookingStatus } from '@rentflow/types';
import { ChartPie } from 'lucide-react';
import { ErrorState } from '@/components/data-state';
import { DashboardCard, Legend } from './dashboard-card';
import { Donut } from './donut';
import { periodPhrase, type Period } from './period';
import { useBookingsReport } from './queries';
import { RingSkeleton } from './status-cards';

/** Categories named on their own; the rest are folded into one closing part. */
const NAMED = 5;
const COLOURS = [
  'var(--chart-cat-1)',
  'var(--chart-cat-2)',
  'var(--chart-cat-3)',
  'var(--chart-cat-4)',
  'var(--chart-cat-5)',
];
/** The statuses the report counts by category: bookings that went ahead. */
const KEPT: readonly BookingStatus[] = ['CONFIRMED', 'CHECKED_OUT', 'COMPLETED'];

/**
 * The bookings made in the period that went ahead, split by the category of
 * what was booked. A category keeps its colour by its place in the list.
 */
export function CategoryCard({ period, className }: { period: Period; className?: string }) {
  const report = useBookingsReport(period);
  const data = report.data;
  const ranked = [...(data?.byCategory ?? [])].sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  );
  const rows = ranked.slice(0, NAMED).map((category, index) => ({
    key: category.id,
    label: category.name,
    value: category.count,
    colour: COLOURS[index] ?? 'var(--chart-neutral)',
  }));
  const rest = ranked.slice(NAMED).reduce((sum, category) => sum + category.count, 0);
  if (rest > 0) {
    rows.push({ key: 'other', label: 'Other', value: rest, colour: 'var(--chart-neutral)' });
  }
  const kept = (data?.byStatus ?? [])
    .filter((entry) => KEPT.includes(entry.status))
    .reduce((sum, entry) => sum + entry.count, 0);
  const counted = rows.reduce((sum, row) => sum + row.value, 0);

  return (
    <DashboardCard
      className={className}
      title="Bookings by Category"
      icon={<ChartPie />}
      busy={report.isFetching}
    >
      <div className="flex flex-1 flex-col gap-3 px-5 pb-5">
        {report.isError && !data ? (
          <ErrorState
            subject="the bookings by category"
            error={report.error}
            onRetry={() => void report.refetch()}
            retrying={report.isFetching}
          />
        ) : !data ? (
          <RingSkeleton label="Loading the bookings by category" />
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No confirmed bookings were made {periodPhrase(period)}.
          </p>
        ) : (
          <>
            <div className="flex flex-1 flex-wrap items-center justify-center gap-x-5 gap-y-3">
              <Donut parts={rows} label="Confirmed bookings by category" className="w-36">
                <span className="text-[1.75rem] font-bold leading-8 tracking-tight">
                  {kept.toLocaleString()}
                </span>
                <span className="text-sm font-semibold">Total</span>
              </Donut>
              <div className="min-w-36 flex-1">
                <Legend rows={rows} showShare />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Confirmed bookings made {periodPhrase(period)}.
              {counted > kept &&
                ' A booking with items from several categories is counted in each.'}
            </p>
          </>
        )}
      </div>
    </DashboardCard>
  );
}
