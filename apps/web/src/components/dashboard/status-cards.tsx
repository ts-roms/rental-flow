'use client';

import type { BookingStatus } from '@rentflow/types';
import { Skeleton } from '@rentflow/ui';
import { ChartPie, PackageCheck } from 'lucide-react';
import { CardLink, DashboardCard, SegmentBreakdown, type Segment } from './dashboard-card';
import type { Period } from './period';
import { useAssetCount, useBookingCount } from './queries';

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
  const total = useBookingCount(period);
  const pending = useBookingCount(period, 'PENDING');
  const confirmed = useBookingCount(period, 'CONFIRMED');
  const checkedOut = useBookingCount(period, 'CHECKED_OUT');
  const completed = useBookingCount(period, 'COMPLETED');
  const counts = [pending, confirmed, checkedOut, completed];
  const loading = total.data === undefined || counts.some((count) => count.data === undefined);
  const tracked = counts.reduce((sum, count) => sum + (count.data ?? 0), 0);

  const segments: Segment[] = TRACKED.map((entry, index) => ({
    key: entry.status,
    label: entry.label,
    value: counts[index]?.data ?? 0,
    colour: entry.colour,
  }));
  segments.push({
    key: 'closed',
    label: 'Cancelled, rejected & other',
    value: Math.max((total.data ?? 0) - tracked, 0),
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
              <span className="text-3xl font-bold tracking-tight">
                {(total.data ?? 0).toLocaleString()}
              </span>
              <span className="text-sm text-muted-foreground">
                {total.data === 1 ? 'booking' : 'bookings'}
              </span>
            </p>
            {total.data === 0 ? (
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
export function AssetStatusCard({ className }: { className?: string }) {
  const available = useAssetCount('AVAILABLE');
  const maintenance = useAssetCount('MAINTENANCE');
  const damaged = useAssetCount('DAMAGED');
  const lost = useAssetCount('LOST');
  const counts = [available, maintenance, damaged, lost];
  const loading = counts.some((count) => count.data === undefined);
  const total = counts.reduce((sum, count) => sum + (count.data ?? 0), 0);
  const inService = total === 0 ? 0 : Math.round(((available.data ?? 0) / total) * 100);

  const segments: Segment[] = [
    { key: 'AVAILABLE', label: 'Available', value: available.data ?? 0, colour: 'bg-chart-good' },
    {
      key: 'MAINTENANCE',
      label: 'In maintenance',
      value: maintenance.data ?? 0,
      colour: 'bg-chart-warning',
    },
    { key: 'DAMAGED', label: 'Damaged', value: damaged.data ?? 0, colour: 'bg-chart-critical' },
    { key: 'LOST', label: 'Lost', value: lost.data ?? 0, colour: 'bg-chart-neutral' },
  ].map((segment) => ({ ...segment, href: `/app/assets?status=${segment.key}` }));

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
