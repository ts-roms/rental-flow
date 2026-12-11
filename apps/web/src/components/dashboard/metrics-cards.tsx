'use client';

import type { DashboardMetrics } from '@rentflow/types';
import {
  Progress,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { Building2, Gauge } from 'lucide-react';
import { ErrorState } from '@/components/data-state';
import { useAuth } from '@/lib/auth';
import { formatMoney, formatPercent } from '@/lib/format';
import { CardLink, DashboardCard } from './dashboard-card';
import { useDashboardMetrics } from './queries';

type Branches = NonNullable<DashboardMetrics['branches']>;

/** How each branch is doing this month. Only worth showing when there is more than one. */
export function BranchesCard({
  branches,
  currency,
  className,
}: {
  branches: Branches;
  currency: string;
  className?: string;
}) {
  const { can } = useAuth();
  const showRevenue = branches.some((branch) => branch.revenueThisMonth !== null);
  return (
    <DashboardCard
      className={className}
      title="Branches"
      icon={<Building2 />}
      description="This calendar month, and rentals out right now"
      action={can('branches.manage') && <CardLink href="/app/branches">View branches</CardLink>}
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Branch</TableHead>
            <TableHead className="text-right">Bookings this month</TableHead>
            <TableHead className="text-right">Active rentals</TableHead>
            {showRevenue && <TableHead className="text-right">Revenue this month</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {branches.map((branch) => (
            <TableRow key={branch.id}>
              <TableCell className="font-medium">{branch.name}</TableCell>
              <TableCell className="text-right tabular-nums">
                {branch.bookingsThisMonth.toLocaleString()}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {branch.activeRentals.toLocaleString()}
              </TableCell>
              {showRevenue && (
                <TableCell className="text-right tabular-nums">
                  {branch.revenueThisMonth === null
                    ? '—'
                    : formatMoney(branch.revenueThisMonth, currency)}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </DashboardCard>
  );
}

/** The share of everything rentable that is out or in use right now. */
export function InventoryUseCard({ className }: { className?: string }) {
  const metrics = useDashboardMetrics();
  const inventory = metrics.data?.inventory;
  return (
    <DashboardCard
      className={className}
      title="Inventory in use"
      icon={<Gauge />}
      description="Tracked items and bookable resources, right now"
      busy={metrics.isPending}
    >
      <div className="flex flex-col gap-4 px-5 pb-5">
        {metrics.isError && !metrics.data ? (
          <ErrorState
            subject="the inventory in use"
            error={metrics.error}
            onRetry={() => void metrics.refetch()}
            retrying={metrics.isFetching}
          />
        ) : !metrics.data ? (
          <div
            role="status"
            aria-label="Loading the inventory in use"
            className="flex flex-col gap-3"
          >
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-2 w-full" />
            <Skeleton className="h-5 w-40" />
          </div>
        ) : !inventory || inventory.units === 0 ? (
          <p className="text-sm text-muted-foreground">
            No tracked items or bookable resources yet. They are counted here once they are
            registered.
          </p>
        ) : (
          <>
            <p className="flex items-baseline gap-2">
              <span className="text-3xl font-bold tracking-tight">
                {formatPercent(inventory.utilizationPercent)}
              </span>
              <span className="text-sm text-muted-foreground">
                {inventory.inUse.toLocaleString()} of {inventory.units.toLocaleString()}{' '}
                {inventory.units === 1 ? 'unit' : 'units'} in use
              </span>
            </p>
            <Progress label="Inventory in use" value={inventory.inUse} max={inventory.units} />
            <p className="text-sm text-muted-foreground">
              {inventory.outOfService.toLocaleString()} out of service
            </p>
          </>
        )}
      </div>
    </DashboardCard>
  );
}
