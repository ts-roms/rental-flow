'use client';

import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@rentflow/ui';
import { CalendarRange, Plus } from 'lucide-react';
import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import { dateKeyOf } from '@/components/bookings/time';
import { AttentionCard } from '@/components/dashboard/attention-card';
import { CalendarCard } from '@/components/dashboard/calendar-card';
import { CollectionsCard } from '@/components/dashboard/collections-chart';
import { KpiCards } from '@/components/dashboard/kpi-cards';
import { BranchesCard, InventoryUseCard } from '@/components/dashboard/metrics-cards';
import { PERIOD_LABELS, PERIODS, periodOf, type PeriodKey } from '@/components/dashboard/period';
import { useDashboardMetrics } from '@/components/dashboard/queries';
import { RecentBookingsCard } from '@/components/dashboard/recent-bookings-card';
import { AssetStatusCard, BookingsByStatusCard } from '@/components/dashboard/status-cards';
import { Detail, DetailList } from '@/components/detail-list';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { useAuth, useSession } from '@/lib/auth';
import { parseChoice } from '@/lib/url-state';
import { VerifyEmailBanner } from './verify-email-banner';

const DEFAULT_PERIOD: PeriodKey = 'month';

/** Two cards side by side on wide screens; one alone takes the whole row. */
function Pair({ wide, narrow }: { wide: ReactNode; narrow: ReactNode }) {
  if (!wide && !narrow) return null;
  if (!wide || !narrow) return <div className="grid">{wide || narrow}</div>;
  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="grid min-w-0 lg:col-span-7 xl:col-span-8">{wide}</div>
      <div className="grid min-w-0 lg:col-span-5 xl:col-span-4">{narrow}</div>
    </div>
  );
}

function PeriodPicker({
  value,
  onChange,
}: {
  value: PeriodKey;
  onChange: (next: PeriodKey) => void;
}) {
  const id = useId();
  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        Period
      </label>
      <CalendarRange
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value as PeriodKey)}
        className="h-10 cursor-pointer rounded-lg border border-border bg-card pl-9 pr-8 text-sm font-medium shadow-xs hover:bg-muted/60 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
      >
        {PERIODS.map((key) => (
          <option key={key} value={key}>
            {PERIOD_LABELS[key]}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Shown to people whose roles reach none of the dashboard's figures. */
function AccessSummary() {
  const { tenant, roles, permissions } = useSession();
  return (
    <div className="grid gap-6 md:grid-cols-2">
      {tenant && (
        <Card>
          <CardHeader>
            <CardTitle>Business</CardTitle>
            <CardDescription>The business this session is working in.</CardDescription>
          </CardHeader>
          <CardContent>
            <DetailList>
              <Detail label="Name">{tenant.name}</Detail>
              <Detail label="Public address">/{tenant.slug}</Detail>
              <Detail label="Currency">{tenant.currency}</Detail>
              <Detail label="Time zone">{tenant.timezone}</Detail>
            </DetailList>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Your access</CardTitle>
          <CardDescription>What your roles let you do in this business.</CardDescription>
        </CardHeader>
        <CardContent>
          <DetailList>
            <Detail label="Roles">
              {roles.length > 0 ? (
                <span className="flex flex-wrap justify-end gap-1.5">
                  {roles.map((role) => (
                    <Badge key={role.id} variant="info">
                      {role.name}
                    </Badge>
                  ))}
                </span>
              ) : (
                'None'
              )}
            </Detail>
            <Detail label="Permissions">
              {permissions.length} {permissions.length === 1 ? 'permission' : 'permissions'}
            </Detail>
          </DetailList>
        </CardContent>
      </Card>
    </div>
  );
}

export function Overview() {
  const { user, tenant } = useSession();
  const { can } = useAuth();
  const { params, show } = useUrlView();
  const key = parseChoice(params.get('period'), PERIODS) ?? DEFAULT_PERIOD;
  const period = periodOf(key, dateKeyOf(new Date(), tenant?.timezone));

  const sees = {
    bookings: can('bookings.read'),
    finance: can('finance.read'),
    rentals: can('rentals.read'),
    inventory: can('inventory.read'),
    maintenance: can('maintenance.read'),
  };
  const seesAnything = Object.values(sees).some(Boolean);
  const seesAttention = sees.bookings || sees.rentals || sees.finance || sees.maintenance;
  const metrics = useDashboardMetrics();
  // A business with one branch already sees that branch in every other card.
  const branches =
    metrics.data?.branches && metrics.data.branches.length > 1 ? metrics.data.branches : null;

  return (
    <>
      <PageHeader
        breadcrumb={false}
        title="Dashboard"
        description={`Welcome back, ${user.firstName}! Here's an overview of ${tenant?.name ?? 'your rental business'}.`}
        actions={
          seesAnything && (
            <>
              {(sees.bookings || sees.finance) && (
                <PeriodPicker
                  value={key}
                  onChange={(next) => show({ period: next === DEFAULT_PERIOD ? undefined : next })}
                />
              )}
              {can('bookings.create') && (
                <Button asChild size="lg" className="h-10 px-5">
                  <Link href="/app/bookings/new">
                    <Plus aria-hidden="true" />
                    New booking
                  </Link>
                </Button>
              )}
            </>
          )
        }
      />

      {!user.emailVerified && <VerifyEmailBanner email={user.email} />}

      {seesAnything ? (
        <div className="flex flex-col gap-6">
          <KpiCards period={period} />
          <Pair
            wide={sees.finance && <CollectionsCard period={period} />}
            narrow={sees.bookings && <BookingsByStatusCard period={period} />}
          />
          <Pair
            wide={sees.bookings && <RecentBookingsCard />}
            narrow={seesAttention && <AttentionCard period={period} />}
          />
          <Pair
            wide={sees.bookings && <CalendarCard />}
            narrow={sees.inventory && <AssetStatusCard period={period} />}
          />
          <Pair
            wide={
              branches &&
              metrics.data && <BranchesCard branches={branches} currency={metrics.data.currency} />
            }
            narrow={sees.inventory && can('tenant.read') && <InventoryUseCard />}
          />
        </div>
      ) : (
        <AccessSummary />
      )}
    </>
  );
}
