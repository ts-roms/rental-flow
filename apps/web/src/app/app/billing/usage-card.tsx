import type { BillingOverview } from '@rentflow/types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@rentflow/ui';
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
      <CardHeader>
        <CardTitle>Usage</CardTitle>
        <CardDescription>
          What your business uses of what {allowance} allows. Pending invitations count as users.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <UsageMeter label="Users" used={overview.usage.users} limit={overview.limits.maxUsers} />
        <UsageMeter
          label="Branches"
          used={overview.usage.branches}
          limit={overview.limits.maxBranches}
        />
        <UsageMeter
          label="Bookings this month"
          used={overview.usage.bookingsThisMonth}
          limit={overview.limits.maxBookingsPerMonth}
        />
        <UsageMeter
          label="File storage (MB)"
          used={Math.ceil(overview.usage.storageBytes / (1024 * 1024))}
          limit={overview.limits.maxStorageMb}
        />
        <UsageMeter
          label="Main categories"
          used={overview.usage.businessTypes}
          limit={overview.limits.maxBusinessTypes}
        />
      </CardContent>
    </Card>
  );
}
