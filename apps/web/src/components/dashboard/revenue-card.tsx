'use client';

import type { FinanceSummary } from '@rentflow/types';
import {
  Button,
  cn,
  RadioGroup,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { ArrowDown, ArrowUp, ChartColumn, Table2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ErrorState } from '@/components/data-state';
import { centsOf, fromCents } from '@/components/payments/money';
import { formatMoney } from '@/lib/format';
import { DashboardCard } from './dashboard-card';
import {
  changeOf,
  datesOf,
  formatDay,
  formatFullDay,
  formatMonthOf,
  PERIOD_LABELS,
  periodOf,
  periodPhrase,
  RANGE_SHORT_LABELS,
  RANGES,
  type DateRange,
  type RangeKey,
} from './period';
import { useDashboardSection } from './queries';

interface Bucket {
  key: string;
  /** Short, for the axis: "Dec 4". */
  label: string;
  /** Full, for the tooltip and the table: "Dec 4 – Dec 10, 2026". */
  longLabel: string;
  cents: number;
}

const HEIGHT = 250;
const MARGIN = { top: 40, right: 20, bottom: 28, left: 56 };

/** Past this many points the dots on the line would run together. */
const MAX_DOTS = 31;

/** Days up to a month, weeks up to a quarter, months beyond: never more than ~31 points. */
function bucketsOf(summary: FinanceSummary, range: DateRange): Bucket[] {
  const amounts = new Map(
    summary.collections.byDay.map((entry) => [entry.date, centsOf(entry.amount)]),
  );
  const dates = datesOf(range);
  const sum = (keys: readonly string[]) =>
    keys.reduce((total, key) => total + (amounts.get(key) ?? 0), 0);

  if (dates.length <= 31) {
    return dates.map((key) => ({
      key,
      label: formatDay(key),
      longLabel: formatFullDay(key),
      cents: sum([key]),
    }));
  }
  if (dates.length <= 92) {
    const weeks: Bucket[] = [];
    for (let index = 0; index < dates.length; index += 7) {
      const keys = dates.slice(index, index + 7);
      const first = keys[0] ?? '';
      const last = keys[keys.length - 1] ?? first;
      weeks.push({
        key: first,
        label: formatDay(first),
        longLabel: `${formatDay(first)} – ${formatFullDay(last)}`,
        cents: sum(keys),
      });
    }
    return weeks;
  }
  const months = new Map<string, string[]>();
  for (const key of dates) {
    const month = key.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), key]);
  }
  return [...months.entries()].map(([month, keys]) => ({
    key: month,
    label: formatMonthOf(month, 'short'),
    longLabel: formatMonthOf(month, 'long'),
    cents: sum(keys),
  }));
}

/** A round step that splits the top value into four parts: 1, 2, 2.5 or 5 times a power of ten. */
function niceStep(max: number): number {
  if (max <= 0) return 1;
  const raw = max / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((factor) => factor * power >= raw) ?? 10;
  return step * power;
}

function compactMoney(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency,
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(value);
  } catch {
    return value.toLocaleString();
  }
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

function AreaChart({ buckets, currency }: { buckets: Bucket[]; currency: string }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const [announce, setAnnounce] = useState('');
  const gradientId = useId();
  const plotWidth = Math.max(width - MARGIN.left - MARGIN.right, 1);
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const maxValue = Math.max(0, ...buckets.map((bucket) => bucket.cents / 100));
  const step = niceStep(maxValue);
  const top = step * 4;
  const ticks = [0, 1, 2, 3, 4].map((index) => index * step);
  const x = (index: number) =>
    MARGIN.left +
    (buckets.length === 1 ? plotWidth / 2 : (index / (buckets.length - 1)) * plotWidth);
  const y = (cents: number) => MARGIN.top + plotHeight - (cents / 100 / top) * plotHeight;
  const points = buckets.map((bucket, index) => [x(index), y(bucket.cents)] as const);
  const line = points.map(([px, py], index) => `${index === 0 ? 'M' : 'L'}${px},${py}`).join(' ');
  const baseline = MARGIN.top + plotHeight;
  const area = points.length
    ? `${line} L${points[points.length - 1]?.[0]},${baseline} L${points[0]?.[0]},${baseline} Z`
    : '';
  // About six labels fit along the axis whatever the number of points.
  const labelEvery = Math.max(
    1,
    Math.ceil(buckets.length / Math.max(2, Math.floor(plotWidth / 90))),
  );
  // Until a point is picked, the newest one carries the label.
  const at = Math.min(active ?? buckets.length - 1, buckets.length - 1);
  const shown = buckets[at];
  const money = (cents: number) => formatMoney(fromCents(cents), currency);

  function pick(clientX: number, element: Element) {
    const left = clientX - element.getBoundingClientRect().left - MARGIN.left;
    const index = buckets.length === 1 ? 0 : Math.round((left / plotWidth) * (buckets.length - 1));
    setActive(Math.min(Math.max(index, 0), buckets.length - 1));
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const last = buckets.length - 1;
    const moves: Record<string, (current: number) => number> = {
      ArrowRight: (current) => Math.min(current + 1, last),
      ArrowLeft: (current) => Math.max(current - 1, 0),
      Home: () => 0,
      End: () => last,
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    const next = move(active ?? last);
    setActive(next);
    const bucket = buckets[next];
    if (bucket) setAnnounce(`${bucket.longLabel}: ${money(bucket.cents)}`);
  }

  return (
    <div
      ref={box}
      tabIndex={0}
      role="group"
      aria-label="Money collected over the period, deposits included. Use the left and right arrow keys to read each point."
      onKeyDown={onKeyDown}
      onFocus={() => setActive((current) => current ?? buckets.length - 1)}
      onBlur={() => setActive(null)}
      className="relative rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{ height: HEIGHT }}
    >
      <p role="status" className="sr-only">
        {announce}
      </p>
      {width > 0 && (
        <svg width={width} height={HEIGHT} aria-hidden="true" className="block overflow-visible">
          <defs>
            <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-primary)" stopOpacity="0.18" />
              <stop offset="100%" stopColor="var(--chart-primary)" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {ticks.map((tick) => {
            const ty = MARGIN.top + plotHeight - (tick / top) * plotHeight;
            return (
              <g key={tick}>
                <line
                  x1={MARGIN.left}
                  x2={MARGIN.left + plotWidth}
                  y1={ty}
                  y2={ty}
                  stroke="var(--border)"
                  strokeWidth={1}
                  shapeRendering="crispEdges"
                />
                <text
                  x={MARGIN.left - 10}
                  y={ty}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-muted-foreground text-[11px] tabular-nums"
                >
                  {compactMoney(tick, currency)}
                </text>
              </g>
            );
          })}
          {buckets.map((bucket, index) =>
            index % labelEvery === 0 || index === buckets.length - 1 ? (
              <text
                key={bucket.key}
                x={x(index)}
                y={HEIGHT - 8}
                textAnchor={index === 0 ? 'start' : index === buckets.length - 1 ? 'end' : 'middle'}
                className="fill-muted-foreground text-[11px]"
              >
                {bucket.label}
              </text>
            ) : null,
          )}
          <path d={area} fill={`url(#${gradientId})`} />
          <path
            d={line}
            fill="none"
            stroke="var(--chart-primary)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {buckets.length <= MAX_DOTS &&
            points.map(([px, py], index) => (
              <circle
                key={buckets[index]?.key}
                cx={px}
                cy={py}
                r={4}
                fill="var(--chart-primary)"
                stroke="var(--card)"
                strokeWidth={2}
              />
            ))}
          {shown && (
            <>
              {active !== null && (
                <line
                  x1={x(at)}
                  x2={x(at)}
                  y1={MARGIN.top}
                  y2={baseline}
                  stroke="var(--muted-foreground)"
                  strokeOpacity={0.4}
                  strokeWidth={1}
                  shapeRendering="crispEdges"
                />
              )}
              <circle
                cx={x(at)}
                cy={y(shown.cents)}
                r={5.5}
                fill="var(--chart-primary)"
                stroke="var(--card)"
                strokeWidth={2}
              />
            </>
          )}
          {/* The hit area covers the whole plot, so a reader need not land on the line. */}
          <rect
            x={MARGIN.left}
            y={MARGIN.top}
            width={plotWidth}
            height={plotHeight}
            fill="transparent"
            onPointerMove={(event) =>
              pick(event.clientX, event.currentTarget.ownerSVGElement ?? event.currentTarget)
            }
            onPointerLeave={() => setActive(null)}
          />
        </svg>
      )}
      {shown && width > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg bg-primary px-2.5 py-1 text-center text-primary-foreground shadow-raised"
          style={{
            left: Math.min(Math.max(x(at), 64), Math.max(width - 64, 64)),
            top: y(shown.cents) - 10,
          }}
        >
          <p className="text-sm font-semibold leading-5 tabular-nums">{money(shown.cents)}</p>
          {active !== null && <p className="text-[0.6875rem] leading-4">{shown.longLabel}</p>}
        </div>
      )}
    </div>
  );
}

function BucketTable({ buckets, currency }: { buckets: Bucket[]; currency: string }) {
  return (
    <div className="max-h-60 overflow-y-auto rounded-lg border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Period</TableHead>
            <TableHead className="text-right">Collected</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {buckets.map((bucket) => (
            <TableRow key={bucket.key}>
              <TableCell className="py-2">{bucket.longLabel}</TableCell>
              <TableCell className="py-2 text-right tabular-nums">
                {formatMoney(fromCents(bucket.cents), currency)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

const RANGE_OPTIONS = RANGES.map((key) => ({
  value: key,
  label: (
    <>
      <span aria-hidden="true">{RANGE_SHORT_LABELS[key]}</span>
      <span className="sr-only">{PERIOD_LABELS[key]}</span>
    </>
  ),
}));

/**
 * Income for a stretch of days chosen on the card, against the stretch before,
 * above the money that came in day by day. Income is only known as a total, so
 * the chart is of collections and says so.
 */
export function RevenueCard({ today, className }: { today: string; className?: string }) {
  const [range, setRange] = useState<RangeKey>('7d');
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const period = periodOf(range, today);
  const current = useDashboardSection(period, 'finance');
  const summary = current.data?.current;
  const previous = current.data?.previous;
  const buckets = summary ? bucketsOf(summary, period) : [];
  const change = changeOf(
    centsOf(summary?.revenue.total ?? '0'),
    centsOf(previous?.revenue.total ?? '0'),
  );
  const empty = buckets.every((bucket) => bucket.cents === 0);
  const Arrow = change.direction === 'up' ? ArrowUp : ArrowDown;

  return (
    <DashboardCard
      className={className}
      title="Revenue Overview"
      icon={<ChartColumn />}
      busy={current.isFetching}
      action={
        <div className="flex items-center gap-2">
          <RadioGroup
            legend="Range"
            layout="pills"
            options={RANGE_OPTIONS}
            value={range}
            onChange={setRange}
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
      <div className="flex flex-1 flex-col gap-2 px-5 pb-5">
        {current.isError && !summary ? (
          <ErrorState
            subject="the revenue"
            error={current.error}
            onRetry={() => void current.refetch()}
            retrying={current.isFetching}
          />
        ) : !summary ? (
          <div role="status" aria-label="Loading the revenue" className="flex flex-col gap-3">
            <Skeleton className="h-10 w-48" />
            <Skeleton className="h-56 w-full" />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <p className="text-3xl font-bold tracking-tight sm:text-[2.125rem] sm:leading-10">
                {formatMoney(summary.revenue.total, summary.currency)}
              </p>
              {previous && (
                <p className="flex items-center gap-1 text-sm text-muted-foreground">
                  {change.direction === 'flat' ? (
                    <>Same as {period.previousLabel}</>
                  ) : (
                    <>
                      <span
                        className={cn(
                          'inline-flex items-center gap-0.5 font-semibold',
                          change.direction === 'up' ? 'text-success' : 'text-destructive',
                        )}
                      >
                        <Arrow aria-hidden="true" className="size-3.5" />
                        {change.percent === null
                          ? change.direction === 'up'
                            ? 'Up from none'
                            : 'Down'
                          : `${change.direction === 'up' ? '+' : '−'}${Math.abs(change.percent)}%`}
                      </span>
                      vs {period.previousLabel}
                    </>
                  )}
                </p>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Income recognised {periodPhrase(period)}. The chart shows money collected, deposits
              included:{' '}
              <span className="font-medium text-foreground tabular-nums">
                {formatMoney(summary.collections.total, summary.currency)}
              </span>
              .
            </p>
            <div className={cn('relative', current.isPlaceholderData && 'opacity-60')}>
              {view === 'chart' ? (
                <>
                  <AreaChart buckets={buckets} currency={summary.currency} />
                  {empty && (
                    <p className="pointer-events-none absolute inset-x-0 top-1/2 text-center text-sm text-muted-foreground">
                      No money came in during this period.
                    </p>
                  )}
                </>
              ) : (
                <BucketTable buckets={buckets} currency={summary.currency} />
              )}
            </div>
          </>
        )}
      </div>
    </DashboardCard>
  );
}
