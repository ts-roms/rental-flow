'use client';

import { Card, cn, Skeleton } from '@rentflow/ui';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CalendarDays,
  CircleDollarSign,
  Clock,
  KeyRound,
} from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { centsOf } from '@/components/payments/money';
import { useAuth } from '@/lib/auth';
import { formatMoney } from '@/lib/format';
import { changeOf, datesOf, periodPhrase, type Change, type Period } from './period';
import { useBookingsReport, useDashboardSection } from './queries';
import { Sparkline } from './sparkline';

type Tone = 'blue' | 'green' | 'violet' | 'orange';

/** The icon tile and the line's colour. The orange is a chart mark, so the tile's icon is white on it. */
const TONES: Record<Tone, { tile: string; line: string }> = {
  blue: {
    tile: 'bg-chart-blue/12 text-chart-blue dark:bg-chart-blue/20',
    line: 'var(--chart-blue)',
  },
  green: {
    tile: 'bg-chart-good/12 text-chart-good dark:bg-chart-good/25 dark:text-success',
    line: 'var(--chart-good)',
  },
  violet: {
    tile: 'bg-chart-violet/12 text-chart-violet dark:bg-chart-violet/20',
    line: 'var(--chart-violet)',
  },
  orange: {
    tile: 'bg-chart-orange/15 text-chart-orange dark:bg-chart-orange/20',
    line: 'var(--chart-orange)',
  },
};

/** How the figure moved against the period before. The comparison is named for those who ask. */
function Delta({ change, previousLabel }: { change: Change; previousLabel: string }) {
  if (change.direction === 'flat') {
    return (
      <p className="flex items-center gap-1 text-sm text-muted-foreground">
        <ArrowRight aria-hidden="true" className="size-3.5" />
        No change
        <span className="sr-only"> from {previousLabel}</span>
      </p>
    );
  }
  const up = change.direction === 'up';
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <p
      title={`Compared with ${previousLabel}`}
      className={cn(
        'flex items-center gap-0.5 text-sm font-semibold',
        up ? 'text-success' : 'text-destructive',
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {change.percent === null
        ? up
          ? 'Up from none'
          : 'Down'
        : `${up ? '+' : '−'}${Math.abs(change.percent).toLocaleString()}%`}
      <span className="sr-only"> vs {previousLabel}</span>
    </p>
  );
}

interface Trend {
  values: readonly number[];
  /** What the line shows, in a couple of words under it: "Made per day". */
  caption: string;
  /** The same in full, for assistive technology. */
  label: string;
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
  trend,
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
  /** A real day-by-day series for the period, where there is one. */
  trend?: Trend;
}) {
  return (
    <Card
      aria-busy={loading}
      className={cn(
        'group @container relative flex items-start gap-4 rounded-2xl p-5 transition-shadow hover:shadow-raised',
        alert && 'border-chart-orange/30 bg-chart-orange/[0.06]',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'flex size-14 shrink-0 items-center justify-center rounded-2xl [&_svg]:size-7',
          TONES[tone].tile,
        )}
      >
        {icon}
      </span>
      <div className="relative z-10 flex min-w-0 flex-col gap-0.5">
        <h2 className="text-[0.9375rem] font-medium text-foreground/80">
          {/* The whole card opens the page behind the figure. */}
          <Link
            href={href}
            className="rounded after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            {label}
          </Link>
        </h2>
        {loading ? (
          <>
            <Skeleton className="h-8 w-24" />
            <Skeleton className="mt-1 h-4 w-20" />
          </>
        ) : (
          <>
            <p className="truncate text-[1.75rem] font-bold leading-9 tracking-tight">{value}</p>
            {footer}
          </>
        )}
      </div>
      {trend && !loading && (
        <div className="pointer-events-none absolute bottom-3 right-4 hidden flex-col items-end @[16rem]:flex">
          <Sparkline
            values={trend.values}
            colour={TONES[tone].line}
            label={trend.label}
            className="h-9 w-[4.5rem]"
          />
          <p aria-hidden="true" className="text-[0.625rem] leading-3 text-muted-foreground">
            {trend.caption}
          </p>
        </div>
      )}
    </Card>
  );
}

function BookingsKpi({ period }: { period: Period }) {
  const bookings = useDashboardSection(period, 'bookings').data;
  // Bookings are counted here by when they take place; the only day-by-day series is of
  // when they were made, so the line says so.
  const report = useBookingsReport(period).data;
  const made = new Map(report?.byDay.map((entry) => [entry.date, entry.count]));
  return (
    <Kpi
      label="Total Bookings"
      icon={<CalendarDays />}
      tone="blue"
      href="/app/bookings"
      loading={!bookings}
      value={(bookings?.current.total ?? 0).toLocaleString()}
      footer={
        <Delta
          change={changeOf(bookings?.current.total ?? 0, bookings?.previous.total ?? 0)}
          previousLabel={period.previousLabel}
        />
      }
      trend={
        report && {
          values: datesOf(period).map((date) => made.get(date) ?? 0),
          caption: 'Made per day',
          label: `Bookings made on each day, ${periodPhrase(period)}`,
        }
      }
    />
  );
}

function RevenueKpi({ period }: { period: Period }) {
  const finance = useDashboardSection(period, 'finance').data;
  const now = finance?.current;
  // Income is recognised as a total; what exists day by day is the money that came in.
  const collected = new Map(now?.collections.byDay.map((entry) => [entry.date, entry.amount]));
  return (
    <Kpi
      label="Total Revenue"
      icon={<CircleDollarSign />}
      tone="green"
      href="/app/finance"
      loading={!finance}
      value={now ? formatMoney(now.revenue.total, now.currency) : ''}
      footer={
        <Delta
          change={changeOf(
            centsOf(now?.revenue.total ?? '0'),
            centsOf(finance?.previous.revenue.total ?? '0'),
          )}
          previousLabel={period.previousLabel}
        />
      }
      trend={
        now && {
          values: datesOf(period).map((date) => centsOf(collected.get(date) ?? '0')),
          caption: 'Collected per day',
          label: `Money collected on each day, deposits included, ${periodPhrase(period)}`,
        }
      }
    />
  );
}

function ActiveRentalsKpi({ period }: { period: Period }) {
  const rentals = useDashboardSection(period, 'rentals').data;
  return (
    <Kpi
      label="Active Rentals"
      icon={<KeyRound />}
      tone="violet"
      href="/app/rentals"
      loading={!rentals}
      value={(rentals?.active ?? 0).toLocaleString()}
      footer={<p className="text-sm text-muted-foreground">Out with customers right now</p>}
    />
  );
}

function OverdueKpi({ period }: { period: Period }) {
  const rentals = useDashboardSection(period, 'rentals').data;
  const count = rentals?.overdue ?? 0;
  return (
    <Kpi
      label="Overdue Returns"
      icon={<Clock />}
      tone="orange"
      href="/app/rentals?tab=overdue"
      loading={!rentals}
      alert={count > 0}
      value={count.toLocaleString()}
      footer={
        <p
          className={cn(
            'text-sm',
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
    can('rentals.read') && <ActiveRentalsKpi key="active" period={period} />,
    can('rentals.read') && <OverdueKpi key="overdue" period={period} />,
  ].filter(Boolean);
  if (cards.length === 0) return null;
  return <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">{cards}</div>;
}
