'use client';

import { Card, cn, Skeleton } from '@rentflow/ui';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarCheck,
  Car,
  Clock,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { centsOf } from '@/components/payments/money';
import { useAuth } from '@/lib/auth';
import { formatMoney } from '@/lib/format';
import { changeOf, type Change, type Period } from './period';
import { useBookingCount, useFinanceSummary, useRentalCount } from './queries';

type Tone = 'primary' | 'success' | 'accent' | 'danger';

const TILE: Record<Tone, string> = {
  primary: 'bg-primary/10 text-primary',
  success: 'bg-success/10 text-success',
  accent: 'bg-accent/10 text-accent',
  danger: 'bg-destructive/10 text-destructive',
};

function Delta({ change, previousLabel }: { change: Change; previousLabel: string }) {
  if (change.direction === 'flat') {
    return (
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        <ArrowRight aria-hidden="true" className="size-3.5" />
        Same as {previousLabel}
      </p>
    );
  }
  const up = change.direction === 'up';
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <p className="flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
      <span
        className={cn(
          'inline-flex items-center gap-0.5 font-semibold',
          up ? 'text-success' : 'text-destructive',
        )}
      >
        <Icon aria-hidden="true" className="size-3.5" />
        {change.percent === null
          ? up
            ? 'Up from none'
            : 'Down'
          : `${up ? '+' : '−'}${Math.abs(change.percent).toLocaleString()}%`}
      </span>
      vs {previousLabel}
    </p>
  );
}

function Kpi({
  label,
  icon,
  tone,
  href,
  value,
  footer,
  loading,
  alert,
}: {
  label: string;
  icon: ReactNode;
  tone: Tone;
  href: string;
  value: ReactNode;
  footer: ReactNode;
  loading: boolean;
  /** Draws the card in a warm tint when the figure needs someone's attention. */
  alert?: boolean;
}) {
  return (
    <Card
      aria-busy={loading}
      className={cn(
        'group relative flex items-start gap-4 p-5 transition-shadow hover:shadow-raised',
        alert && 'border-destructive/25 bg-destructive/[0.04]',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'flex size-12 shrink-0 items-center justify-center rounded-xl [&_svg]:size-6',
          TILE[tone],
        )}
      >
        {icon}
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="text-sm font-medium text-muted-foreground">
          {/* The whole card opens the page behind the figure. */}
          <Link
            href={href}
            className="rounded after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            {label}
          </Link>
        </h2>
        {loading ? (
          <>
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-4 w-32" />
          </>
        ) : (
          <>
            <p className="truncate text-[1.75rem] font-bold leading-8 tracking-tight">{value}</p>
            {footer}
          </>
        )}
      </div>
    </Card>
  );
}

function BookingsKpi({ period }: { period: Period }) {
  const current = useBookingCount(period);
  const previous = useBookingCount(period.previous);
  return (
    <Kpi
      label="Bookings"
      icon={<CalendarCheck />}
      tone="primary"
      href="/app/bookings"
      loading={current.data === undefined || previous.data === undefined}
      value={(current.data ?? 0).toLocaleString()}
      footer={
        <Delta
          change={changeOf(current.data ?? 0, previous.data ?? 0)}
          previousLabel={period.previousLabel}
        />
      }
    />
  );
}

function RevenueKpi({ period }: { period: Period }) {
  const current = useFinanceSummary(period);
  const previous = useFinanceSummary(period.previous);
  const now = current.data;
  return (
    <Kpi
      label="Revenue"
      icon={<Wallet />}
      tone="success"
      href="/app/finance"
      loading={!now || !previous.data}
      value={now ? formatMoney(now.revenue.total, now.currency) : ''}
      footer={
        <Delta
          change={changeOf(
            centsOf(now?.revenue.total ?? '0'),
            centsOf(previous.data?.revenue.total ?? '0'),
          )}
          previousLabel={period.previousLabel}
        />
      }
    />
  );
}

function ActiveRentalsKpi() {
  const active = useRentalCount({ status: 'ACTIVE' });
  return (
    <Kpi
      label="Active rentals"
      icon={<Car />}
      tone="accent"
      href="/app/rentals"
      loading={active.data === undefined}
      value={(active.data ?? 0).toLocaleString()}
      footer={<p className="text-xs text-muted-foreground">Out with customers right now</p>}
    />
  );
}

function OverdueKpi() {
  const overdue = useRentalCount({ overdue: true });
  const count = overdue.data ?? 0;
  return (
    <Kpi
      label="Overdue returns"
      icon={<Clock />}
      tone="danger"
      href="/app/rentals?tab=overdue"
      loading={overdue.data === undefined}
      alert={count > 0}
      value={count.toLocaleString()}
      footer={
        <p
          className={cn(
            'text-xs',
            count > 0 ? 'font-medium text-destructive' : 'text-muted-foreground',
          )}
        >
          {count > 0 ? 'Past their return time' : 'Everything is back on time'}
        </p>
      }
    />
  );
}

/** The headline figures. Each appears only to people who may read what it counts. */
export function KpiCards({ period }: { period: Period }) {
  const { can } = useAuth();
  const cards = [
    can('bookings.read') && <BookingsKpi key="bookings" period={period} />,
    can('finance.read') && <RevenueKpi key="revenue" period={period} />,
    can('rentals.read') && <ActiveRentalsKpi key="active" />,
    can('rentals.read') && <OverdueKpi key="overdue" />,
  ].filter(Boolean);
  if (cards.length === 0) return null;
  return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{cards}</div>;
}
