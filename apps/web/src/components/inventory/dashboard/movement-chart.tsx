'use client';

import type { InventoryDashboard } from '@rentflow/types';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@rentflow/ui';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

type Month = InventoryDashboard['movement'][number];

/** The two lines, each with its own colour, always named beside it. */
export const SERIES = [
  { key: 'added', label: 'Added', colour: 'var(--chart-primary)' },
  { key: 'removed', label: 'Removed', colour: 'var(--chart-orange)' },
] as const;

const HEIGHT = 240;
const MARGIN = { top: 36, right: 16, bottom: 28, left: 40 };

const monthDate = (month: string) => new Date(`${month}-01T00:00:00Z`);
export const shortMonth = (month: string) =>
  monthDate(month).toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' });
export const longMonth = (month: string) =>
  monthDate(month).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** A round step that puts four gridlines above zero. Counts are whole, so never below 1. */
function niceStep(max: number): number {
  if (max <= 4) return 1;
  const raw = max / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((factor) => factor * power >= raw) ?? 10;
  return Math.max(1, Math.ceil(step * power));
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

/**
 * Units added to and removed from the inventory, month by month: two lines on
 * one scale, a crosshair and tooltip on hover, and arrow keys to read each month.
 */
export function MovementChart({ months }: { months: Month[] }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const [announce, setAnnounce] = useState('');
  const gradientId = useId();
  const plotWidth = Math.max(width - MARGIN.left - MARGIN.right, 1);
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const max = Math.max(0, ...months.flatMap((month) => [month.added, month.removed]));
  const step = niceStep(max);
  const top = step * 4;
  const ticks = [0, 1, 2, 3, 4].map((index) => index * step);
  const x = (index: number) =>
    MARGIN.left + (months.length === 1 ? plotWidth / 2 : (index / (months.length - 1)) * plotWidth);
  const y = (value: number) => MARGIN.top + plotHeight - (value / top) * plotHeight;
  const baseline = MARGIN.top + plotHeight;
  const labelEvery = Math.max(
    1,
    Math.ceil(months.length / Math.max(2, Math.floor(plotWidth / 44))),
  );
  const at = active === null ? null : Math.min(active, months.length - 1);
  const shown = at === null ? undefined : months[at];

  const pathOf = (key: 'added' | 'removed') =>
    months
      .map((month, index) => `${index === 0 ? 'M' : 'L'}${x(index)},${y(month[key])}`)
      .join(' ');
  const describe = (month: Month) =>
    `${longMonth(month.month)}: ${month.added.toLocaleString()} added, ${month.removed.toLocaleString()} removed`;

  function pick(clientX: number, element: Element) {
    const left = clientX - element.getBoundingClientRect().left - MARGIN.left;
    const index = months.length === 1 ? 0 : Math.round((left / plotWidth) * (months.length - 1));
    setActive(Math.min(Math.max(index, 0), months.length - 1));
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const last = months.length - 1;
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
    const month = months[next];
    if (month) setAnnounce(describe(month));
  }

  return (
    <div
      ref={box}
      tabIndex={0}
      role="group"
      aria-label="Units added to and removed from the inventory, by month. Use the left and right arrow keys to read each month."
      onKeyDown={onKeyDown}
      onFocus={() => setActive((current) => current ?? months.length - 1)}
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
              <stop offset="0%" stopColor="var(--chart-primary)" stopOpacity="0.16" />
              <stop offset="100%" stopColor="var(--chart-primary)" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={MARGIN.left}
                x2={MARGIN.left + plotWidth}
                y1={y(tick)}
                y2={y(tick)}
                stroke="var(--border)"
                strokeWidth={1}
                shapeRendering="crispEdges"
              />
              <text
                x={MARGIN.left - 8}
                y={y(tick)}
                dy="0.32em"
                textAnchor="end"
                className="fill-muted-foreground text-[11px] tabular-nums"
              >
                {tick.toLocaleString(undefined, { notation: 'compact' })}
              </text>
            </g>
          ))}
          {months.map((month, index) =>
            index % labelEvery === 0 || index === months.length - 1 ? (
              <text
                key={month.month}
                x={x(index)}
                y={HEIGHT - 8}
                textAnchor="middle"
                className="fill-muted-foreground text-[11px]"
              >
                {shortMonth(month.month)}
              </text>
            ) : null,
          )}
          {months.length > 0 && (
            <path
              d={`${pathOf('added')} L${x(months.length - 1)},${baseline} L${x(0)},${baseline} Z`}
              fill={`url(#${gradientId})`}
            />
          )}
          {SERIES.map((series) => (
            <g key={series.key}>
              <path
                d={pathOf(series.key)}
                fill="none"
                stroke={series.colour}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {months.map((month, index) => (
                <circle
                  key={month.month}
                  cx={x(index)}
                  cy={y(month[series.key])}
                  r={at === index ? 5.5 : 4}
                  fill="var(--card)"
                  stroke={series.colour}
                  strokeWidth={2}
                />
              ))}
            </g>
          ))}
          {at !== null && (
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
          {/* The hit area covers the whole plot, so a reader need not land on a line. */}
          <rect
            x={MARGIN.left}
            y={0}
            width={plotWidth}
            height={baseline}
            fill="transparent"
            onPointerMove={(event) =>
              pick(event.clientX, event.currentTarget.ownerSVGElement ?? event.currentTarget)
            }
            onPointerLeave={() => setActive(null)}
          />
        </svg>
      )}
      {shown && at !== null && width > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg border border-border bg-popover px-3 py-2 text-popover-foreground shadow-raised"
          style={{ left: Math.min(Math.max(x(at), 80), Math.max(width - 80, 80)) }}
        >
          <p className="text-xs font-semibold">{longMonth(shown.month)}</p>
          {SERIES.map((series) => (
            <p key={series.key} className="flex items-center gap-2 text-xs">
              <span className="size-2 rounded-full" style={{ backgroundColor: series.colour }} />
              <span className="text-muted-foreground">{series.label}</span>
              <span className="ml-auto font-semibold tabular-nums">
                {shown[series.key].toLocaleString()}
              </span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

/** The same figures as a table, for those who would rather read them. */
export function MovementTable({ months }: { months: Month[] }) {
  return (
    <div className="max-h-60 overflow-y-auto rounded-lg border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Month</TableHead>
            <TableHead className="text-right">Added</TableHead>
            <TableHead className="text-right">Removed</TableHead>
            <TableHead className="text-right">Net change</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {months.map((month) => (
            <TableRow key={month.month}>
              <TableCell className="py-2">{longMonth(month.month)}</TableCell>
              <TableCell className="py-2 text-right tabular-nums">
                {month.added.toLocaleString()}
              </TableCell>
              <TableCell className="py-2 text-right tabular-nums">
                {month.removed.toLocaleString()}
              </TableCell>
              <TableCell className="py-2 text-right tabular-nums">
                {signed(month.added - month.removed)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export const signed = (value: number) =>
  value > 0
    ? `+${value.toLocaleString()}`
    : value < 0
      ? `−${Math.abs(value).toLocaleString()}`
      : '0';
