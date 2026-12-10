'use client';

import { cn, Skeleton } from '@rentflow/ui';
import {
  BellRing,
  ChevronRight,
  Clock,
  Hourglass,
  Inbox,
  PiggyBank,
  ReceiptText,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { isPositive } from '@/components/payments/money';
import { useAuth } from '@/lib/auth';
import { formatMoney } from '@/lib/format';
import { DashboardCard } from './dashboard-card';
import type { Period } from './period';
import { useDashboardSection } from './queries';

type Tone = 'warning' | 'danger' | 'primary' | 'success' | 'neutral';

const TILE: Record<Tone, string> = {
  warning: 'bg-warning/15 text-warning',
  danger: 'bg-destructive/10 text-destructive',
  primary: 'bg-primary/10 text-primary',
  success: 'bg-success/10 text-success',
  neutral: 'bg-muted text-muted-foreground',
};

function Row({
  href,
  icon: Icon,
  label,
  detail,
  value,
  tone,
  loading,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  detail: ReactNode;
  value: ReactNode;
  tone: Tone;
  loading: boolean;
}) {
  return (
    <li>
      <Link
        href={href}
        className="group flex items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          aria-hidden="true"
          className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', TILE[tone])}
        >
          <Icon className="size-4.5" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{label}</span>
          <span className="truncate text-xs text-muted-foreground">{detail}</span>
        </span>
        {loading ? (
          <Skeleton className="h-5 w-10" />
        ) : (
          <span className="text-sm font-semibold tabular-nums">{value}</span>
        )}
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
        />
      </Link>
    </li>
  );
}

function PendingRow({ period }: { period: Period }) {
  const bookings = useDashboardSection(period, 'bookings').data;
  const count = bookings?.pending ?? 0;
  return (
    <Row
      href="/app/bookings?status=PENDING"
      icon={Hourglass}
      label="Bookings to confirm"
      detail={count > 0 ? 'Waiting for your answer' : 'Nothing waiting'}
      value={count.toLocaleString()}
      tone={count > 0 ? 'warning' : 'neutral'}
      loading={!bookings}
    />
  );
}

function OverdueRow({ period }: { period: Period }) {
  const rentals = useDashboardSection(period, 'rentals').data;
  const count = rentals?.overdue ?? 0;
  return (
    <Row
      href="/app/rentals?tab=overdue"
      icon={Clock}
      label="Overdue returns"
      detail={count > 0 ? 'Follow up with the customer' : 'Everything is back on time'}
      value={count.toLocaleString()}
      tone={count > 0 ? 'danger' : 'neutral'}
      loading={!rentals}
    />
  );
}

function RequestsRow({ period }: { period: Period }) {
  const requests = useDashboardSection(period, 'customerRequests').data;
  const count = requests?.open ?? 0;
  return (
    <Row
      href="/app/requests"
      icon={Inbox}
      label="Customer requests"
      detail={count > 0 ? 'Changes and questions to answer' : 'No requests waiting'}
      value={count.toLocaleString()}
      tone={count > 0 ? 'primary' : 'neutral'}
      loading={!requests}
    />
  );
}

function MoneyRows({ period }: { period: Period }) {
  const data = useDashboardSection(period, 'finance').data?.current;
  const owed = data?.outstanding;
  return (
    <>
      <Row
        href="/app/finance"
        icon={ReceiptText}
        label="Owed to you"
        detail={
          owed
            ? `On ${owed.bookings.toLocaleString()} ${owed.bookings === 1 ? 'booking' : 'bookings'}`
            : 'Unpaid balances'
        }
        value={data && owed ? formatMoney(owed.total, data.currency) : ''}
        tone={owed && isPositive(owed.total) ? 'warning' : 'neutral'}
        loading={!data}
      />
      <Row
        href="/app/finance"
        icon={PiggyBank}
        label="Deposits held"
        detail="Refundable, not income"
        value={data ? formatMoney(data.deposits.heldNow, data.currency) : ''}
        tone="success"
        loading={!data}
      />
    </>
  );
}

function MaintenanceRow({ period }: { period: Period }) {
  const data = useDashboardSection(period, 'maintenance').data;
  const overdue = data?.overdue ?? 0;
  return (
    <Row
      href="/app/maintenance"
      icon={Wrench}
      label="Maintenance"
      detail={
        data
          ? `${data.openRequests.toLocaleString()} open ${data.openRequests === 1 ? 'request' : 'requests'} · ${data.unitsOutOfService.toLocaleString()} out of service`
          : 'Requests and work orders'
      }
      value={overdue > 0 ? `${overdue.toLocaleString()} overdue` : 'On track'}
      tone={overdue > 0 ? 'danger' : 'neutral'}
      loading={!data}
    />
  );
}

/** What needs someone today, each row leading to the page where it is dealt with. */
export function AttentionCard({ period, className }: { period: Period; className?: string }) {
  const { can } = useAuth();
  const rows = [
    can('bookings.read') && <PendingRow key="pending" period={period} />,
    can('rentals.read') && <OverdueRow key="overdue" period={period} />,
    can('bookings.read') && <RequestsRow key="requests" period={period} />,
    can('finance.read') && <MoneyRows key="money" period={period} />,
    can('maintenance.read') && <MaintenanceRow key="maintenance" period={period} />,
  ].filter(Boolean);
  if (rows.length === 0) return null;

  return (
    <DashboardCard
      className={className}
      title="Needs attention"
      icon={<BellRing />}
      description="Right now, across the business"
    >
      <ul className="flex flex-col gap-0.5 px-2 pb-3">{rows}</ul>
    </DashboardCard>
  );
}
