'use client';

import type { FinanceSummary } from '@rentflow/types';
import {
  Button,
  cn,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { ChartLine, Table2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ErrorState } from '@/components/data-state';
import { centsOf, fromCents } from '@/components/payments/money';
import { formatMoney } from '@/lib/format';
import { DashboardCard } from './dashboard-card';
import { changeOf, datesOf, type DateRange, type Period } from './period';
import { useDashboardSection } from './queries';

interface Bucket {
  key: string;
  /** Short, for the axis: "Dec 4". */
  label: string;
  /** Full, for the tooltip and the table: "Dec 4 – Dec 10, 2026". */
  longLabel: string;
  cents: number;
}

const HEIGHT = 240;
const MARGIN = { top: 16, right: 16, bottom: 28, left: 56 };

function formatKey(dateKey: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-PH', { ...options, timeZone: 'UTC' }).format(
    new Date(`${dateKey}T00:00:00Z`),
  );
}

const day = (key: string) => formatKey(key, { month: 'short', day: 'numeric' });
const fullDay = (key: string) => formatKey(key, { dateStyle: 'medium' });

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
      label: day(key),
      longLabel: fullDay(key),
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
        label: day(first),
        longLabel: `${day(first)} – ${fullDay(last)}`,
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
    label: formatKey(`${month}-01`, { month: 'short' }),
    longLabel: formatKey(`${month}-01`, { month: 'long', year: 'numeric' }),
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
  const shown = active === null ? null : buckets[active];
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
      aria-label="Money collected over the period. Use the left and right arrow keys to read each point."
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
          {shown && active !== null && (
            <>
              <line
                x1={x(active)}
                x2={x(active)}
                y1={MARGIN.top}
                y2={baseline}
                stroke="var(--muted-foreground)"
                strokeOpacity={0.4}
                strokeWidth={1}
                shapeRendering="crispEdges"
              />
              <circle
                cx={x(active)}
                cy={y(shown.cents)}
                r={5}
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
      {shown && active !== null && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-raised"
          style={{
            left: Math.min(Math.max(x(active), 80), Math.max(width - 80, 80)),
            top: Math.max(y(shown.cents) - 12, 48),
          }}
        >
          <p className="text-muted-foreground">{shown.longLabel}</p>
          <p className="text-sm font-semibold tabular-nums">{money(shown.cents)}</p>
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

/** Money received over the period, deposits included, with the change against the period before. */
export function CollectionsCard({ period, className }: { period: Period; className?: string }) {
  const current = useDashboardSection(period, 'finance');
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const summary = current.data?.current;
  const previous = current.data?.previous;
  const buckets = summary ? bucketsOf(summary, period) : [];
  const change = changeOf(
    centsOf(summary?.collections.total ?? '0'),
    centsOf(previous?.collections.total ?? '0'),
  );
  const empty = buckets.every((bucket) => bucket.cents === 0);

  return (
    <DashboardCard
      className={className}
      title="Money collected"
      icon={<ChartLine />}
      description={`Payments received, deposits included · ${period.label}`}
      busy={current.isFetching}
      action={
        summary && (
          <div
            className="flex rounded-lg border border-border p-0.5"
            role="group"
            aria-label="Show as"
          >
            {(['chart', 'table'] as const).map((option) => (
              <Button
                key={option}
                variant="ghost"
                size="sm"
                aria-pressed={view === option}
                onClick={() => setView(option)}
                className={cn('h-7 gap-1.5 px-2.5', view === option && 'bg-muted text-foreground')}
              >
                {option === 'chart' ? (
                  <ChartLine aria-hidden="true" />
                ) : (
                  <Table2 aria-hidden="true" />
                )}
                {option === 'chart' ? 'Chart' : 'Table'}
              </Button>
            ))}
          </div>
        )
      }
    >
      <div className="flex flex-col gap-4 px-5 pb-5">
        {current.isError && !summary ? (
          <ErrorState
            subject="the money collected"
            error={current.error}
            onRetry={() => void current.refetch()}
            retrying={current.isFetching}
          />
        ) : !summary ? (
          <div
            role="status"
            aria-label="Loading the money collected"
            className="flex flex-col gap-3"
          >
            <Skeleton className="h-10 w-48" />
            <Skeleton className="h-56 w-full" />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <p className="text-3xl font-bold tracking-tight sm:text-4xl">
                {formatMoney(summary.collections.total, summary.currency)}
              </p>
              {previous && (
                <p className="text-sm text-muted-foreground">
                  {change.direction === 'flat' ? (
                    <>Same as {period.previousLabel}</>
                  ) : (
                    <>
                      <span
                        className={cn(
                          'font-semibold',
                          change.direction === 'up' ? 'text-success' : 'text-destructive',
                        )}
                      >
                        {change.percent === null
                          ? change.direction === 'up'
                            ? 'Up from none'
                            : 'Down'
                          : `${change.direction === 'up' ? '+' : '−'}${Math.abs(change.percent)}%`}
                      </span>{' '}
                      vs {period.previousLabel}
                    </>
                  )}
                </p>
              )}
            </div>
            <div className={cn('relative', current.isPlaceholderData && 'opacity-60')}>
              {view === 'chart' ? (
                <>
                  <AreaChart buckets={buckets} currency={summary.currency} />
                  {empty && (
                    <p className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-sm text-muted-foreground">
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
