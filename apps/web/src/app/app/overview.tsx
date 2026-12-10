'use client';

import {
  Badge,
  Button,
  Card,
  cn,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@rentflow/ui';
import { CalendarRange, ChevronDown, Plus } from 'lucide-react';
import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import { dateKeyOf } from '@/components/bookings/time';
import { AssistantCard, useMayAskAssistant } from '@/components/dashboard/assistant-card';
import { AttentionCard } from '@/components/dashboard/attention-card';
import { CalendarCard } from '@/components/dashboard/calendar-card';
import { CategoryCard } from '@/components/dashboard/category-card';
import { KpiCards } from '@/components/dashboard/kpi-cards';
import { BranchesCard, InventoryUseCard } from '@/components/dashboard/metrics-cards';
import {
  formatRange,
  PERIOD_LABELS,
  PERIODS,
  periodOf,
  type Period,
} from '@/components/dashboard/period';
import { useDashboardMetrics, useSeesBookingsReport } from '@/components/dashboard/queries';
import { RecentBookingsCard } from '@/components/dashboard/recent-bookings-card';
import { RevenueCard } from '@/components/dashboard/revenue-card';
import { BookingsByStatusCard, InventoryStatusCard } from '@/components/dashboard/status-cards';
import { Detail, DetailList } from '@/components/detail-list';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { useAuth, useSession } from '@/lib/auth';
import { parseChoice } from '@/lib/url-state';
import { VerifyEmailBanner } from './verify-email-banner';

const DEFAULT_PERIOD: Period['key'] = 'month';

/**
 * The dates the dashboard covers, written out. A plain select sits over them,
 * so choosing a period works as it does everywhere: by mouse, keyboard or touch.
 */
function PeriodPicker({
  period,
  onChange,
}: {
  period: Period;
  onChange: (next: Period['key']) => void;
}) {
  const id = useId();
  return (
    <div className="relative flex h-11 items-center gap-2.5 rounded-xl border border-border bg-card pl-3.5 pr-3 text-sm font-semibold shadow-xs has-[:focus-visible]:border-ring has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/25 hover:bg-muted/60">
      <CalendarRange aria-hidden="true" className="size-4.5 text-muted-foreground" />
      <span aria-hidden="true" className="whitespace-nowrap">
        {formatRange(period)}
      </span>
      <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" />
      <label htmlFor={id} className="sr-only">
        Period
      </label>
      <select
        id={id}
        value={period.key}
        onChange={(event) => onChange(event.target.value as Period['key'])}
        className="absolute inset-0 size-full cursor-pointer appearance-none rounded-xl opacity-0"
      >
        {PERIODS.map((key) => (
          <option key={key} value={key}>
            {PERIOD_LABELS[key]} ({formatRange(periodOf(key, period.to))})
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

/** One card's place in the main grid: a share of twelve columns, or a fixed cell when every place is filled. */
function Slot({
  span,
  place,
  complete,
  children,
}: {
  span: string;
  place: string;
  complete: boolean;
  children: ReactNode;
}) {
  return <div className={cn('grid min-w-0', span, complete && place)}>{children}</div>;
}

export function Overview() {
  const { user, tenant } = useSession();
  const { can } = useAuth();
  const { params, show } = useUrlView();
  const key = parseChoice(params.get('period'), PERIODS) ?? DEFAULT_PERIOD;
  const today = dateKeyOf(new Date(), tenant?.timezone);
  const period = periodOf(key, today);

  const sees = {
    bookings: can('bookings.read'),
    finance: can('finance.read'),
    rentals: can('rentals.read'),
    inventory: can('inventory.read'),
    maintenance: can('maintenance.read'),
  };
  const seesAnything = Object.values(sees).some(Boolean);
  const seesAttention = sees.bookings || sees.rentals || sees.finance || sees.maintenance;
  const seesCategories = useSeesBookingsReport();
  const seesAssistant = useMayAskAssistant();
  const metrics = useDashboardMetrics();
  // A business with one branch already sees that branch in every other card.
  const branches =
    metrics.data?.branches && metrics.data.branches.length > 1 ? metrics.data.branches : null;
  // The three-column arrangement needs a card for every place in it; anyone who
  // sees less gets the same cards in a simpler grid with no holes.
  const complete = sees.finance && sees.bookings && seesCategories && sees.inventory;
  const lower = [
    seesAttention && <AttentionCard key="attention" period={period} />,
    sees.bookings && <BookingsByStatusCard key="status" period={period} />,
    sees.inventory && can('tenant.read') && <InventoryUseCard key="use" />,
  ].filter(Boolean);

  return (
    <>
      <PageHeader
        breadcrumb={false}
        size="hero"
        title="Dashboard"
        description={`Welcome back, ${user.firstName}! Here's an overview of ${tenant?.name ?? 'your rental business'}.`}
        actions={
          seesAnything && (
            <>
              {(sees.bookings || sees.finance) && (
                <PeriodPicker
                  period={period}
                  onChange={(next) => show({ period: next === DEFAULT_PERIOD ? undefined : next })}
                />
              )}
              {can('bookings.create') && (
                <Button asChild size="lg" className="h-11 rounded-xl px-5 text-[0.9375rem]">
                  <Link href="/app/bookings/new">
                    <Plus aria-hidden="true" />
                    New Booking
                  </Link>
                </Button>
              )}
            </>
          )
        }
      />

      {!user.emailVerified && <VerifyEmailBanner email={user.email} />}

      {seesAnything ? (
        <div className="flex flex-col gap-5">
          <KpiCards period={period} />

          <div
            className={cn(
              'grid gap-5 lg:grid-cols-12',
              complete && '3xl:grid-cols-[minmax(0,2.15fr)_minmax(0,1fr)_minmax(0,1.85fr)]',
            )}
          >
            {sees.finance && (
              <Slot span="lg:col-span-7" complete={complete} place="3xl:col-[1] 3xl:row-start-1">
                <RevenueCard today={today} />
              </Slot>
            )}
            {seesCategories && (
              <Slot span="lg:col-span-5" complete={complete} place="3xl:col-[2] 3xl:row-start-1">
                <CategoryCard period={period} />
              </Slot>
            )}
            {sees.bookings && (
              <Slot span="lg:col-span-12" complete={complete} place="3xl:col-[1] 3xl:row-start-2">
                <RecentBookingsCard />
              </Slot>
            )}
            {sees.inventory && (
              <Slot span="lg:col-span-5" complete={complete} place="3xl:col-[2] 3xl:row-start-2">
                <InventoryStatusCard period={period} />
              </Slot>
            )}
            {/* On the widest screens the calendar and the assistant share the third column. */}
            {(sees.bookings || seesAssistant) && (
              <div
                className={cn(
                  'contents',
                  complete &&
                    '3xl:col-[3] 3xl:row-[1/span_2] 3xl:flex 3xl:min-w-0 3xl:flex-col 3xl:gap-5',
                )}
              >
                {sees.bookings && (
                  <Slot span="lg:col-span-7" complete={complete} place="3xl:flex-1">
                    <CalendarCard />
                  </Slot>
                )}
                {seesAssistant && (
                  <Slot span="lg:col-span-12" complete={complete} place="">
                    <AssistantCard />
                  </Slot>
                )}
              </div>
            )}
          </div>

          {lower.length > 0 && (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3 [&>*:only-child]:col-span-full">
              {lower}
            </div>
          )}
          {branches && metrics.data && (
            <BranchesCard branches={branches} currency={metrics.data.currency} />
          )}
        </div>
      ) : (
        <AccessSummary />
      )}
    </>
  );
}
