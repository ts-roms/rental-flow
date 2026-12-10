'use client';

import type { BookingStatus } from '@rentflow/types';
import { Skeleton } from '@rentflow/ui';
import { ChartPie, PackageCheck } from 'lucide-react';
import { ErrorState } from '@/components/data-state';
import { CardLink, DashboardCard, Legend, SegmentBreakdown, type Segment } from './dashboard-card';
import { Donut } from './donut';
import type { Period } from './period';
import { useDashboardSection } from './queries';

/** Statuses counted on their own; everything else is folded into one closing row. */
const TRACKED: { status: BookingStatus; label: string; colour: string }[] = [
  { status: 'PENDING', label: 'Pending', colour: 'bg-chart-warning' },
  { status: 'CONFIRMED', label: 'Confirmed', colour: 'bg-chart-good' },
  { status: 'CHECKED_OUT', label: 'Checked out', colour: 'bg-chart-primary' },
  { status: 'COMPLETED', label: 'Completed', colour: 'bg-chart-neutral' },
];

function LoadingRows({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-3">
      <Skeleton className="h-8 w-24" />
      <Skeleton className="h-2.5 w-full" />
      {Array.from({ length: 4 }, (_, index) => (
        <Skeleton key={index} className="h-5 w-full" />
      ))}
    </div>
  );
}

/** Stands in for a ring and its legend while they load. */
export function RingSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="flex items-center gap-5">
      <Skeleton className="size-32 shrink-0 rounded-full" />
      <div className="flex flex-1 flex-col gap-3">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-4 w-full" />
        ))}
      </div>
    </div>
  );
}

/** How the period's bookings split by where they stand. */
export function BookingsByStatusCard({
  period,
  className,
}: {
  period: Period;
  className?: string;
}) {
  const current = useDashboardSection(period, 'bookings').data?.current;
  const loading = !current;
  const total = current?.total ?? 0;
  const segments: Segment[] = TRACKED.map((entry) => ({
    key: entry.status,
    label: entry.label,
    value: current?.byStatus[entry.status] ?? 0,
    colour: entry.colour,
  }));
  const tracked = segments.reduce((sum, segment) => sum + segment.value, 0);
  segments.push({
    key: 'closed',
    label: 'Cancelled, rejected & other',
    value: Math.max(total - tracked, 0),
    colour: 'bg-chart-critical',
  });

  return (
    <DashboardCard
      className={className}
      title="Bookings by status"
      icon={<ChartPie />}
      description={`Bookings taking place · ${period.label}`}
      busy={loading}
      action={<CardLink href="/app/bookings">View all</CardLink>}
    >
      <div className="flex flex-col gap-4 px-5 pb-5">
        {loading ? (
          <LoadingRows label="Loading bookings by status" />
        ) : (
          <>
            <p className="flex items-baseline gap-2">
              <span className="text-3xl font-bold tracking-tight">{total.toLocaleString()}</span>
              <span className="text-sm text-muted-foreground">
                {total === 1 ? 'booking' : 'bookings'}
              </span>
            </p>
            {total === 0 ? (
              <p className="text-sm text-muted-foreground">
                No bookings take place in this period.
              </p>
            ) : (
              <SegmentBreakdown label="Bookings by status" segments={segments} unit="bookings" />
            )}
          </>
        )}
      </div>
    </DashboardCard>
  );
}

const ASSET_STATUSES = [
  { key: 'AVAILABLE', label: 'Available', colour: 'var(--chart-good)' },
  { key: 'MAINTENANCE', label: 'In maintenance', colour: 'var(--chart-warning)' },
  { key: 'DAMAGED', label: 'Damaged', colour: 'var(--chart-critical)' },
  { key: 'LOST', label: 'Lost', colour: 'var(--chart-neutral)' },
] as const;

/**
 * Individually tracked units by the condition they are recorded in, right now.
 * Retired ones are left out. Whether a unit is reserved or out on rent is a
 * matter of bookings, not of its status, so it is not counted here.
 */
export function InventoryStatusCard({ period, className }: { period: Period; className?: string }) {
  const section = useDashboardSection(period, 'assets');
  const counts = section.data?.byStatus;
  const rows = ASSET_STATUSES.map((status) => ({
    ...status,
    value: counts?.[status.key] ?? 0,
    href: `/app/assets?status=${status.key}`,
  }));
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const available = total === 0 ? 0 : Math.round(((counts?.AVAILABLE ?? 0) / total) * 100);

  return (
    <DashboardCard
      className={className}
      title="Inventory Status"
      icon={<PackageCheck />}
      busy={section.isFetching}
      action={<CardLink href="/app/assets">View Details</CardLink>}
    >
      <div className="flex flex-1 flex-col gap-3 px-5 pb-5">
        {section.isError && !counts ? (
          <ErrorState
            subject="the inventory status"
            error={section.error}
            onRetry={() => void section.refetch()}
            retrying={section.isFetching}
          />
        ) : !counts ? (
          <RingSkeleton label="Loading the inventory status" />
        ) : total === 0 ? (
          <p className="text-sm text-muted-foreground">
            No tracked units yet. Units registered one by one, such as cars or cameras, are counted
            here.
          </p>
        ) : (
          <>
            <div className="flex flex-1 flex-wrap items-center justify-center gap-x-5 gap-y-3">
              <Donut parts={rows} label="Tracked units by status" thickness={11} className="w-32">
                <span className="text-2xl font-bold leading-7 tracking-tight">{available}%</span>
                <span className="text-xs font-medium text-success">Available</span>
              </Donut>
              <div className="min-w-36 flex-1">
                <Legend rows={rows} />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {total.toLocaleString()} tracked {total === 1 ? 'unit' : 'units'}, by recorded
              condition, right now
            </p>
          </>
        )}
      </div>
    </DashboardCard>
  );
}
