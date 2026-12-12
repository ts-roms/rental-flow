'use client';

import type { InventoryDashboard as Dashboard, MovementInfo } from '@rentflow/types';
import { Button, Card, cn, RadioGroup, Skeleton } from '@rentflow/ui';
import { INVENTORY_DASHBOARD_MONTHS } from '@rentflow/validation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  Building2,
  ChartLine,
  CircleDollarSign,
  CirclePause,
  CircleSlash,
  Layers,
  PackageMinus,
  PackagePlus,
  PieChart,
  Plus,
  RefreshCw,
  Table2,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { MOVEMENT_LABELS } from '@/components/catalog/labels';
import { AssistantCard } from '@/components/dashboard/assistant-card';
import { CardLink, DashboardCard, Legend } from '@/components/dashboard/dashboard-card';
import { Donut } from '@/components/dashboard/donut';
import { Sparkline } from '@/components/dashboard/sparkline';
import { ErrorState } from '@/components/data-state';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { MovementChart, MovementTable, SERIES, signed } from './movement-chart';

type Months = (typeof INVENTORY_DASHBOARD_MONTHS)[number];

/** Where the stock list and movement history sit on the page, below the dashboard. */
export const STOCK_ANCHOR = 'stock-and-movements';

const percent = (part: number, whole: number) =>
  whole === 0 ? 0 : Math.round((part / whole) * 100);
/** A share for display; a dash when there is nothing to take a share of. */
const share = (part: number, whole: number) => (whole === 0 ? '—' : `${percent(part, whole)}%`);

function useInventoryDashboard(months: Months) {
  return useQuery({
    queryKey: queryKeys.catalog.inventoryDashboard(months),
    queryFn: ({ signal }) => api.inventory.dashboard({ months }, { signal }),
    placeholderData: keepPreviousData,
  });
}

/** "3 min ago", kept current while the page stays open. */
function useAgo(iso: string | undefined): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  if (!iso) return '';
  const minutes = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} hour${hours === 1 ? '' : 's'} ago`;
}

// --- Top row ------------------------------------------------------------------------

function Hero({
  data,
  refreshing,
  onRefresh,
  onReceive,
}: {
  data: Dashboard | undefined;
  refreshing: boolean;
  onRefresh: () => void;
  onReceive: () => void;
}) {
  const { can } = useAuth();
  const ago = useAgo(data?.generatedAt);
  const totals = data?.totals;
  const stats = [
    { label: 'Branches', icon: <Building2 />, value: totals?.branches.toLocaleString() },
    { label: 'Products', icon: <Layers />, value: totals?.products.toLocaleString() },
    {
      label: 'Free now',
      icon: <Boxes />,
      value: totals ? share(totals.available, totals.units) : undefined,
    },
  ];
  return (
    <Card className="relative flex flex-col justify-between gap-8 overflow-hidden rounded-2xl border-primary/15 bg-gradient-to-br from-primary/12 via-chart-violet/8 to-card p-6 sm:p-7">
      <div className="flex flex-col items-start gap-4">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-card px-3 py-1 text-xs font-medium text-primary">
          <Boxes aria-hidden="true" className="size-3.5" />
          Inventory at a glance
        </span>
        <div className="flex max-w-md flex-col gap-2">
          <p className="text-2xl font-bold leading-tight tracking-tight sm:text-[1.75rem]">
            Know what you have, where it is, and what is free to rent.
          </p>
          <p className="text-sm text-muted-foreground">
            Every figure is counted from your stock, assets and bookings at this moment.
          </p>
        </div>
        {can('inventory.manage') && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={onReceive} className="rounded-full">
              <PackagePlus aria-hidden="true" />
              Receive stock
            </Button>
            <Button asChild variant="outline" className="rounded-full bg-card">
              <Link href="/app/assets/new">
                <Plus aria-hidden="true" />
                Register an asset
              </Link>
            </Button>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <dl className="grid w-full grid-cols-3 gap-2.5 sm:flex sm:w-auto sm:flex-wrap">
          {stats.map((stat) => (
            <div
              key={stat.label}
              className="flex min-w-0 flex-col gap-1 rounded-xl sm:min-w-24 border border-border bg-card/80 px-3.5 py-2.5 shadow-xs"
            >
              <dt className="flex items-center gap-1.5 text-xs text-muted-foreground [&_svg]:size-3.5">
                <span aria-hidden="true">{stat.icon}</span>
                {stat.label}
              </dt>
              <dd className="text-lg font-bold tabular-nums">
                {stat.value ?? <Skeleton className="h-6 w-10" />}
              </dd>
            </div>
          ))}
        </dl>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium shadow-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70"
        >
          <span
            aria-hidden="true"
            className={cn('size-2 rounded-full bg-chart-good', refreshing && 'animate-pulse')}
          />
          {refreshing ? 'Refreshing…' : ago ? `Counted ${ago}` : 'Counting…'}
          <RefreshCw aria-hidden="true" className={cn('size-3.5', refreshing && 'animate-spin')} />
          <span className="sr-only">. Refresh the figures</span>
        </button>
      </div>
    </Card>
  );
}

type Tone = 'violet' | 'orange' | 'critical' | 'blue';

const TONES: Record<Tone, { tile: string; edge: string; line: string }> = {
  violet: {
    tile: 'bg-chart-primary',
    edge: 'border-t-chart-primary',
    line: 'var(--chart-primary)',
  },
  orange: { tile: 'bg-chart-orange', edge: 'border-t-chart-orange', line: 'var(--chart-orange)' },
  critical: {
    tile: 'bg-chart-critical',
    edge: 'border-t-chart-critical',
    line: 'var(--chart-critical)',
  },
  blue: { tile: 'bg-chart-blue', edge: 'border-t-chart-blue', line: 'var(--chart-blue)' },
};

function Kpi({
  label,
  icon,
  tone,
  href,
  value,
  footer,
  trend,
}: {
  label: string;
  icon: ReactNode;
  tone: Tone;
  href: string;
  value: string | undefined;
  footer: string | undefined;
  trend?: { values: number[]; label: string };
}) {
  return (
    <Card
      className={cn(
        'group relative flex min-h-40 flex-col gap-3 rounded-2xl border-t-[3px] p-5 transition-shadow hover:shadow-raised',
        TONES[tone].edge,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'flex size-11 items-center justify-center rounded-xl text-white shadow-sm [&_svg]:size-5',
          TONES[tone].tile,
        )}
      >
        {icon}
      </span>
      <div className="flex flex-col gap-0.5">
        <h2 className="text-sm text-muted-foreground">
          {/* The whole tile opens the list behind the figure. */}
          <Link
            href={href}
            className="rounded after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            {label}
          </Link>
        </h2>
        {value === undefined ? (
          <Skeleton className="h-8 w-24" />
        ) : (
          <p className="truncate text-[1.75rem] font-bold leading-9 tracking-tight tabular-nums">
            {value}
          </p>
        )}
      </div>
      <div className="mt-auto flex items-end justify-between gap-2">
        <p className="text-xs text-muted-foreground">{footer}</p>
        {trend && (
          <Sparkline
            values={trend.values}
            colour={TONES[tone].line}
            label={trend.label}
            className="h-9 w-20 shrink-0"
          />
        )}
      </div>
    </Card>
  );
}

function Kpis({ data }: { data: Dashboard | undefined }) {
  const totals = data?.totals;
  const low = data?.lowAvailability.total;
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Kpi
        label="Total units"
        icon={<Boxes />}
        tone="violet"
        href={`/app/inventory#${STOCK_ANCHOR}`}
        value={totals?.units.toLocaleString()}
        footer={totals && `${totals.products.toLocaleString()} products`}
        trend={
          data && {
            values: data.movement.map((month) => month.added),
            label: `Units added each month, over the last ${data.movement.length} months`,
          }
        }
      />
      <Kpi
        label="Replacement value"
        icon={<CircleDollarSign />}
        tone="orange"
        href="/app/assets"
        value={totals && data && formatMoney(totals.value, data.currency)}
        footer={
          totals &&
          (totals.unvalued === 0
            ? 'Every unit has a value'
            : `${totals.unvalued.toLocaleString()} unit${totals.unvalued === 1 ? '' : 's'} without a value`)
        }
      />
      <Kpi
        label="Short of units"
        icon={<AlertTriangle />}
        tone="critical"
        href="#low-availability"
        value={low?.toLocaleString()}
        footer={low === undefined ? undefined : 'Products with a third or less free'}
      />
      <Kpi
        label="Out of service"
        icon={<Wrench />}
        tone="blue"
        href="#out-of-service"
        value={totals?.outOfService.toLocaleString()}
        footer={
          totals &&
          (totals.units === 0
            ? 'No units yet'
            : `${share(totals.outOfService, totals.units)} of all units`)
        }
      />
    </div>
  );
}

// --- Charts -------------------------------------------------------------------------

const MONTH_OPTIONS = INVENTORY_DASHBOARD_MONTHS.map((value) => ({
  value: String(value),
  label: `${value}M`,
}));

function OverviewCard({
  data,
  months,
  onMonths,
  busy,
}: {
  data: Dashboard | undefined;
  months: Months;
  onMonths: (months: Months) => void;
  busy: boolean;
}) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const series = data?.movement ?? [];
  const added = series.reduce((sum, month) => sum + month.added, 0);
  const removed = series.reduce((sum, month) => sum + month.removed, 0);
  const chips = [
    {
      label: 'Added',
      value: added.toLocaleString(),
      swatch: SERIES[0].colour,
      tint: 'bg-chart-primary/8',
    },
    {
      label: 'Removed',
      value: removed.toLocaleString(),
      swatch: SERIES[1].colour,
      tint: 'bg-chart-orange/8',
    },
    { label: 'Net change', value: signed(added - removed), swatch: null, tint: 'bg-chart-good/8' },
  ];
  return (
    <DashboardCard
      title="Inventory overview"
      icon={<ChartLine />}
      description={`Units that joined and left, over the last ${months} months`}
      busy={busy}
      action={
        <div className="flex items-center gap-2">
          <RadioGroup
            legend="Months shown"
            layout="pills"
            options={MONTH_OPTIONS}
            value={String(months)}
            onChange={(value) => onMonths(Number(value) as Months)}
          />
          <Button
            variant="ghost"
            size="icon"
            className={cn('size-7', view === 'table' && 'bg-muted text-foreground')}
            aria-pressed={view === 'table'}
            aria-label="Show as a table"
            title="Show as a table"
            onClick={() => setView(view === 'table' ? 'chart' : 'table')}
          >
            <Table2 aria-hidden="true" />
          </Button>
        </div>
      }
    >
      <div className="flex flex-1 flex-col gap-4 px-5 pb-5">
        <dl className="grid grid-cols-3 gap-2.5">
          {chips.map((chip) => (
            <div
              key={chip.label}
              className={cn('flex flex-col gap-1 rounded-xl px-3.5 py-2.5', chip.tint)}
            >
              <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                {chip.swatch ? (
                  <span
                    aria-hidden="true"
                    className="size-2 rounded-full"
                    style={{ backgroundColor: chip.swatch }}
                  />
                ) : (
                  <TrendingUp aria-hidden="true" className="size-3.5" />
                )}
                {chip.label}
              </dt>
              <dd className="text-lg font-bold tabular-nums">
                {data ? chip.value : <Skeleton className="h-6 w-12" />}
              </dd>
            </div>
          ))}
        </dl>
        {!data ? (
          <Skeleton className="h-60 w-full" />
        ) : view === 'table' ? (
          <MovementTable months={series} />
        ) : (
          <MovementChart months={series} />
        )}
        <p className="text-xs text-muted-foreground">
          Moves between branches are not counted. Bookable spaces are not counted either, because
          adding one is not a stock movement.
        </p>
      </div>
    </DashboardCard>
  );
}

const STATUS_PARTS = [
  { key: 'available', label: 'Free now', colour: 'var(--chart-primary)' },
  { key: 'inUse', label: 'Booked or rented', colour: 'var(--chart-orange)' },
  { key: 'outOfService', label: 'Out of service', colour: 'var(--chart-neutral)' },
] as const;

function StatusCard({ data }: { data: Dashboard | undefined }) {
  const totals = data?.totals;
  const parts = STATUS_PARTS.map((part) => ({ ...part, value: totals?.[part.key] ?? 0 }));
  return (
    <DashboardCard title="Stock status" icon={<PieChart />} description="Every unit, right now">
      <div className="flex flex-1 flex-col gap-5 px-5 pb-5">
        {!totals ? (
          <Skeleton className="mx-auto size-40 rounded-full" />
        ) : (
          <Donut parts={parts} label="Units by status" thickness={14} className="mx-auto w-40">
            <span className="text-3xl font-bold tabular-nums">
              {share(totals.available, totals.units)}
            </span>
            <span className="text-xs text-muted-foreground">free now</span>
          </Donut>
        )}
        <Legend rows={parts} showShare />
        <dl className="mt-auto grid grid-cols-2 gap-3 border-t border-border pt-4">
          <div>
            <dt className="text-xs text-muted-foreground">Total units</dt>
            <dd className="text-lg font-bold tabular-nums">
              {totals ? totals.units.toLocaleString() : <Skeleton className="h-6 w-12" />}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Short of units</dt>
            <dd className="text-lg font-bold tabular-nums">
              {data ? (
                <Link href="#low-availability" className="text-chart-orange hover:underline">
                  {data.lowAvailability.total.toLocaleString()} products
                </Link>
              ) : (
                <Skeleton className="h-6 w-12" />
              )}
            </dd>
          </div>
        </dl>
      </div>
    </DashboardCard>
  );
}

// --- Lists --------------------------------------------------------------------------

/** A thin bar of a share, with the rest of the track in the surface colour. */
function Meter({
  value,
  max,
  colour,
  label,
}: {
  value: number;
  max: number;
  colour: string;
  label: string;
}) {
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
    >
      <div
        className="h-full rounded-full"
        style={{
          width: `${max === 0 ? 0 : Math.max((value / max) * 100, value > 0 ? 2 : 0)}%`,
          backgroundColor: colour,
        }}
      />
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="px-5 pb-6 pt-2 text-sm text-muted-foreground">{children}</p>;
}

function ListSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-4 px-5 pb-5">
      {[0, 1, 2, 3].map((row) => (
        <Skeleton key={row} className="h-10 w-full" />
      ))}
    </div>
  );
}

const MOVEMENT_TONES: Record<string, { icon: ReactNode; tile: string }> = {
  in: { icon: <PackagePlus />, tile: 'bg-chart-good/12 text-chart-good' },
  out: { icon: <PackageMinus />, tile: 'bg-chart-critical/10 text-chart-critical' },
  move: { icon: <ArrowLeftRight />, tile: 'bg-chart-primary/10 text-chart-primary' },
  hold: { icon: <CirclePause />, tile: 'bg-chart-orange/12 text-chart-orange' },
};

function toneOf(movement: MovementInfo) {
  switch (movement.type) {
    case 'RECEIPT':
    case 'ASSET_REGISTERED':
      return MOVEMENT_TONES.in!;
    case 'WRITE_OFF':
    case 'ASSET_RETIRED':
      return MOVEMENT_TONES.out!;
    case 'TRANSFER_IN':
    case 'TRANSFER_OUT':
      return MOVEMENT_TONES.move!;
    case 'ADJUSTMENT':
      return movement.quantityDelta < 0 ? MOVEMENT_TONES.out! : MOVEMENT_TONES.in!;
    default:
      return MOVEMENT_TONES.hold!;
  }
}

function MovementsCard({ data }: { data: Dashboard | undefined }) {
  const timezone = data?.timezone;
  return (
    <DashboardCard
      title="Recent movements"
      icon={<ArrowLeftRight />}
      action={<CardLink href={`/app/inventory?tab=movements#${STOCK_ANCHOR}`}>View all</CardLink>}
    >
      {!data ? (
        <ListSkeleton />
      ) : data.recentMovements.length === 0 ? (
        <Empty>No stock has been received or assets registered yet.</Empty>
      ) : (
        <ul className="flex flex-col divide-y divide-border px-5 pb-3">
          {data.recentMovements.map((movement) => {
            const tone = toneOf(movement);
            const change =
              movement.quantityDelta !== 0
                ? `${signed(movement.quantityDelta)} unit${Math.abs(movement.quantityDelta) === 1 ? '' : 's'}`
                : movement.unavailableDelta !== 0
                  ? `${Math.abs(movement.unavailableDelta).toLocaleString()} ${movement.unavailableDelta > 0 ? 'held' : 'freed'}`
                  : '';
            return (
              <li key={movement.id} className="flex items-center gap-3 py-3">
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex size-9 shrink-0 items-center justify-center rounded-full [&_svg]:size-4',
                    tone.tile,
                  )}
                >
                  {tone.icon}
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <p className="truncate text-sm font-medium">
                    {MOVEMENT_LABELS[movement.type]}
                    {' · '}
                    <Link
                      href={
                        movement.asset
                          ? `/app/assets/${movement.asset.id}`
                          : `/app/products/${movement.product.id}`
                      }
                      className="hover:underline"
                    >
                      {movement.asset?.assetTag ?? movement.product.name}
                    </Link>
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {movement.branch.name} · {formatDateTime(movement.createdAt, timezone)}
                  </p>
                </div>
                {change && (
                  <span
                    className={cn(
                      'shrink-0 text-sm font-semibold tabular-nums',
                      movement.quantityDelta > 0 && 'text-success',
                      movement.quantityDelta < 0 && 'text-destructive',
                    )}
                  >
                    {change}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </DashboardCard>
  );
}

function TopProductsCard({ data }: { data: Dashboard | undefined }) {
  const top = data?.topProducts;
  if (data && top === null) return null;
  const most = Math.max(1, ...(top ?? []).map((product) => product.booked));
  return (
    <DashboardCard
      title="Most booked"
      icon={<TrendingUp />}
      description={data && `Units booked in the last ${data.topProductDays} days`}
      action={<CardLink href="/app/reports">Reports</CardLink>}
    >
      {!top ? (
        <ListSkeleton />
      ) : top.length === 0 ? (
        <Empty>Nothing has been booked in the last {data?.topProductDays} days.</Empty>
      ) : (
        <ol className="flex flex-col gap-4 px-5 pb-5">
          {top.map((product, index) => (
            <li key={product.id} className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-xs font-bold tabular-nums text-muted-foreground"
              >
                {index + 1}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <Link
                    href={`/app/products/${product.id}`}
                    className="truncate text-sm font-medium hover:underline"
                  >
                    {product.name}
                  </Link>
                  <span className="shrink-0 text-sm font-semibold tabular-nums">
                    {product.booked.toLocaleString()}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">booked</span>
                  </span>
                </div>
                <Meter
                  value={product.booked}
                  max={most}
                  colour="var(--chart-primary)"
                  label={`${product.name}: ${product.booked} booked`}
                />
              </div>
            </li>
          ))}
        </ol>
      )}
    </DashboardCard>
  );
}

function BranchesCard({ data }: { data: Dashboard | undefined }) {
  const branches = data?.byBranch;
  const totals = data?.totals;
  return (
    <DashboardCard
      title="Branch overview"
      icon={<Building2 />}
      description="Share of each branch's units booked or rented now"
      action={<CardLink href="/app/branches">Branches</CardLink>}
    >
      {!branches || !totals ? (
        <ListSkeleton />
      ) : (
        <div className="flex flex-col gap-5 px-5 pb-5">
          <dl className="grid grid-cols-3 gap-2.5">
            {[
              { label: 'Branches', value: totals.branches.toLocaleString() },
              { label: 'Free now', value: totals.available.toLocaleString() },
              { label: 'In use', value: share(totals.inUse, totals.units) },
            ].map((stat) => (
              <div
                key={stat.label}
                className="flex flex-col items-center gap-0.5 rounded-xl bg-muted/60 px-2 py-3"
              >
                <dd className="text-lg font-bold tabular-nums">{stat.value}</dd>
                <dt className="order-last text-xs text-muted-foreground">{stat.label}</dt>
              </div>
            ))}
          </dl>
          {branches.length === 0 ? (
            <Empty>No active branches.</Empty>
          ) : (
            <ul className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              {branches.map((branch) => {
                return (
                  <li key={branch.id} className="flex flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                      <span className="truncate font-medium">{branch.name}</span>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {share(branch.inUse, branch.units)}
                      </span>
                    </div>
                    <Meter
                      value={branch.inUse}
                      max={branch.units}
                      colour="var(--chart-primary)"
                      label={`${branch.name}: ${branch.inUse} of ${branch.units} units in use`}
                    />
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {branch.inUse.toLocaleString()} of {branch.units.toLocaleString()} units
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </DashboardCard>
  );
}

function LowAvailabilityCard({ data }: { data: Dashboard | undefined }) {
  const low = data?.lowAvailability;
  return (
    <div id="low-availability" className="scroll-mt-20">
      <DashboardCard
        className="h-full"
        title="Short of units"
        icon={<AlertTriangle />}
        description={
          low && low.total > low.items.length
            ? `${low.items.length} of ${low.total} products`
            : 'A third or less of their units free'
        }
        action={<CardLink href={`/app/inventory#${STOCK_ANCHOR}`}>Stock</CardLink>}
      >
        {!low ? (
          <ListSkeleton />
        ) : low.items.length === 0 ? (
          <Empty>Every product has more than a third of its units free.</Empty>
        ) : (
          <ul className="flex flex-col divide-y divide-border px-5 pb-3">
            {low.items.map((product) => {
              const none = product.available === 0;
              return (
                <li key={product.id} className="flex items-center gap-3 py-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'flex size-9 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4',
                      none
                        ? 'bg-chart-critical/10 text-chart-critical'
                        : 'bg-chart-warning/15 text-chart-warning',
                    )}
                  >
                    {none ? <CircleSlash /> : <AlertTriangle />}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <Link
                        href={`/app/products/${product.id}`}
                        className="truncate text-sm font-medium hover:underline"
                      >
                        {product.name}
                      </Link>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        <span
                          className={cn(
                            'font-semibold',
                            none ? 'text-destructive' : 'text-foreground',
                          )}
                        >
                          {product.available.toLocaleString()}
                        </span>{' '}
                        / {product.units.toLocaleString()} free
                      </span>
                    </div>
                    <Meter
                      value={product.available}
                      max={product.units}
                      colour={none ? 'var(--chart-critical)' : 'var(--chart-warning)'}
                      label={`${product.name}: ${product.available} of ${product.units} units free`}
                    />
                    <p className="text-xs text-muted-foreground">
                      {none ? 'None free' : 'Running low'}
                      {product.sku && ` · SKU ${product.sku}`}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </DashboardCard>
    </div>
  );
}

/** Up to five categories by name; the rest share one grey "Other" bar. */
const CATEGORY_SLOTS = 5;

function CategoriesCard({ data }: { data: Dashboard | undefined }) {
  const categories = data?.byCategory;
  const total = categories?.reduce((sum, category) => sum + category.units, 0) ?? 0;
  const named = categories?.slice(0, CATEGORY_SLOTS) ?? [];
  const rest =
    categories?.slice(CATEGORY_SLOTS).reduce((sum, category) => sum + category.units, 0) ?? 0;
  const rows = [
    ...named.map((category, index) => ({
      key: category.id,
      label: category.name,
      units: category.units,
      href: `/app/categories/${category.id}`,
      colour: `var(--chart-cat-${index + 1})`,
    })),
    ...(rest > 0
      ? [
          {
            key: 'other',
            label: 'Other',
            units: rest,
            href: '/app/categories',
            colour: 'var(--chart-neutral)',
          },
        ]
      : []),
  ];
  return (
    <DashboardCard
      title="Stock by category"
      icon={<Layers />}
      description="Share of all units"
      action={<CardLink href="/app/categories">Categories</CardLink>}
    >
      {!categories ? (
        <ListSkeleton />
      ) : rows.length === 0 ? (
        <Empty>No units yet.</Empty>
      ) : (
        <ul className="flex flex-col gap-4 px-5 pb-5">
          {rows.map((row) => (
            <li key={row.key} className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <Link href={row.href} className="flex min-w-0 items-center gap-2 hover:underline">
                  <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: row.colour }}
                  />
                  <span className="truncate">{row.label}</span>
                </Link>
                <span className="shrink-0 tabular-nums">
                  <span className="font-semibold">{percent(row.units, total)}%</span>
                  <span className="text-muted-foreground"> · {row.units.toLocaleString()}</span>
                </span>
              </div>
              <Meter
                value={row.units}
                max={total}
                colour={row.colour}
                label={`${row.label}: ${row.units} units`}
              />
            </li>
          ))}
        </ul>
      )}
    </DashboardCard>
  );
}

const OUT_LABELS = { MAINTENANCE: 'In maintenance', DAMAGED: 'Damaged', LOST: 'Lost' } as const;
const OUT_TONES = {
  MAINTENANCE: 'bg-chart-blue/12 text-chart-blue',
  DAMAGED: 'bg-chart-warning/15 text-chart-warning',
  LOST: 'bg-chart-critical/10 text-chart-critical',
} as const;

function OutOfServiceCard({ data }: { data: Dashboard | undefined }) {
  const { can } = useAuth();
  const units = data?.outOfService;
  return (
    <div id="out-of-service" className="scroll-mt-20">
      <DashboardCard
        className="h-full"
        title="Out of service"
        icon={<Wrench />}
        description="Units most recently taken out of renting"
        action={can('maintenance.read') && <CardLink href="/app/maintenance">Maintenance</CardLink>}
      >
        {!units ? (
          <ListSkeleton />
        ) : units.length === 0 ? (
          <Empty>Every unit is in service.</Empty>
        ) : (
          <ul className="flex flex-col divide-y divide-border px-5 pb-3">
            {units.map((unit) => (
              <li key={unit.id} className="flex items-center gap-3 py-3">
                <span
                  aria-hidden="true"
                  className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground [&_svg]:size-4"
                >
                  <Wrench />
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <Link
                    href={
                      unit.kind === 'ASSET' ? `/app/assets/${unit.id}` : `/app/resources/${unit.id}`
                    }
                    className="truncate text-sm font-medium hover:underline"
                  >
                    {unit.label}
                  </Link>
                  <p className="truncate text-xs text-muted-foreground">
                    {unit.productName} · {unit.branchName}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-xs font-medium',
                      OUT_TONES[unit.status],
                    )}
                  >
                    {OUT_LABELS[unit.status]}
                  </span>
                  <span className="text-[0.6875rem] text-muted-foreground">
                    since {formatDateTime(unit.since, data?.timezone)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </DashboardCard>
    </div>
  );
}

// --- Page ---------------------------------------------------------------------------

/** The inventory dashboard: the state of every unit, how stock has moved, and what needs attention. */
export function InventoryDashboard({ onReceive }: { onReceive: () => void }) {
  const [months, setMonths] = useState<Months>(12);
  const query = useInventoryDashboard(months);
  const data = query.data;

  if (query.isError && !data) {
    return (
      <Card className="rounded-2xl">
        <ErrorState
          subject="the inventory figures"
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </Card>
    );
  }

  return (
    <section aria-label="Inventory dashboard" className="flex flex-col gap-5">
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <Hero
          data={data}
          refreshing={query.isFetching}
          onRefresh={() => void query.refetch()}
          onReceive={onReceive}
        />
        <Kpis data={data} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.1fr)]">
        <OverviewCard data={data} months={months} onMonths={setMonths} busy={query.isFetching} />
        <StatusCard data={data} />
        <div className="flex min-w-0 flex-col lg:col-span-2 xl:col-span-1 [&>*]:flex-1">
          <AssistantCard />
        </div>
      </div>
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <MovementsCard data={data} />
        <TopProductsCard data={data} />
        <BranchesCard data={data} />
        <LowAvailabilityCard data={data} />
        <CategoriesCard data={data} />
        <OutOfServiceCard data={data} />
      </div>
    </section>
  );
}
