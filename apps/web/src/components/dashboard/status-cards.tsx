'use client';

import type { BookingStatus } from '@rentflow/types';
import { Skeleton } from '@rentflow/ui';
import { ChartPie, PackageCheck } from 'lucide-react';
import { CardLink, DashboardCard, SegmentBreakdown, type Segment } from './dashboard-card';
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

/** Serialised assets by whether they can be rented. Retired ones are left out. */
export function AssetStatusCard({ period, className }: { period: Period; className?: string }) {
  const counts = useDashboardSection(period, 'assets').data?.byStatus;
  const loading = !counts;
  const segments: Segment[] = [
    {
      key: 'AVAILABLE',
      label: 'Available',
      value: counts?.AVAILABLE ?? 0,
      colour: 'bg-chart-good',
    },
    {
      key: 'MAINTENANCE',
      label: 'In maintenance',
      value: counts?.MAINTENANCE ?? 0,
      colour: 'bg-chart-warning',
    },
    { key: 'DAMAGED', label: 'Damaged', value: counts?.DAMAGED ?? 0, colour: 'bg-chart-critical' },
    { key: 'LOST', label: 'Lost', value: counts?.LOST ?? 0, colour: 'bg-chart-neutral' },
  ].map((segment) => ({ ...segment, href: `/app/assets?status=${segment.key}` }));
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  const inService = total === 0 ? 0 : Math.round(((counts?.AVAILABLE ?? 0) / total) * 100);

  return (
    <DashboardCard
      className={className}
      title="Asset status"
      icon={<PackageCheck />}
      description="Tracked units, right now"
      busy={loading}
      action={<CardLink href="/app/assets">View assets</CardLink>}
    >
      <div className="flex flex-col gap-4 px-5 pb-5">
        {loading ? (
          <LoadingRows label="Loading asset status" />
        ) : total === 0 ? (
          <p className="text-sm text-muted-foreground">
            No tracked units yet. Units registered one by one, such as cars or cameras, are counted
            here.
          </p>
        ) : (
          <>
            <p className="flex items-baseline gap-2">
              <span className="text-3xl font-bold tracking-tight">{inService}%</span>
              <span className="text-sm text-muted-foreground">
                of {total.toLocaleString()} {total === 1 ? 'unit' : 'units'} in service
              </span>
            </p>
            <SegmentBreakdown label="Assets by status" segments={segments} unit="units" />
          </>
        )}
      </div>
    </DashboardCard>
  );
}
