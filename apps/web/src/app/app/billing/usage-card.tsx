import type { BillingOverview } from '@rentflow/types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@rentflow/ui';
import { CalendarCheck, FolderTree, Gauge, HardDrive, Store, Users } from 'lucide-react';
import { UsageMeter } from '@/components/billing/usage-meter';

export function UsageCard({
  overview,
  allowance = 'the plan',
}: {
  overview: BillingOverview;
  /** What sets the limits: the plan, or the licence on a self-hosted installation. */
  allowance?: string;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start gap-3 space-y-0">
        <span
          aria-hidden="true"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-chart-blue/15 text-chart-blue"
        >
          <Gauge className="size-5" />
        </span>
        <div className="flex flex-col gap-0.5">
          <CardTitle>Usage</CardTitle>
          <CardDescription>
            What your business uses of what {allowance} allows. Pending invitations count as users.
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <UsageMeter
          icon={<Users />}
          label="Users"
          used={overview.usage.users}
          limit={overview.limits.maxUsers}
        />
        <UsageMeter
          icon={<Store />}
          label="Branches"
          used={overview.usage.branches}
          limit={overview.limits.maxBranches}
        />
        <UsageMeter
          icon={<CalendarCheck />}
          label="Bookings this month"
          used={overview.usage.bookingsThisMonth}
          limit={overview.limits.maxBookingsPerMonth}
        />
        <UsageMeter
          icon={<HardDrive />}
          label="File storage (MB)"
          used={Math.ceil(overview.usage.storageBytes / (1024 * 1024))}
          limit={overview.limits.maxStorageMb}
        />
        <UsageMeter
          icon={<FolderTree />}
          label="Main categories"
          used={overview.usage.businessTypes}
          limit={overview.limits.maxBusinessTypes}
        />
      </CardContent>
    </Card>
  );
}
