import { Card, cn } from '@rentflow/ui';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

/** A dashboard panel: an icon, a title, an optional control or link, and its content. */
export function DashboardCard({
  title,
  icon,
  description,
  action,
  children,
  className,
  busy,
}: {
  title: string;
  icon: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  busy?: boolean;
}) {
  return (
    <Card aria-busy={busy} className={cn('flex min-w-0 flex-col rounded-2xl', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 pb-3 pt-5">
        <div className="flex min-w-0 items-start gap-2.5">
          <span aria-hidden="true" className="mt-px text-primary [&_svg]:size-5">
            {icon}
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="text-[1.0625rem] font-bold leading-tight tracking-tight">{title}</h2>
            {description && <p className="text-xs text-muted-foreground">{description}</p>}
          </div>
        </div>
        {action}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </Card>
  );
}

/** "View all →" in a card's header. */
export function CardLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1 rounded text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
      <ArrowRight aria-hidden="true" className="size-3.5" />
    </Link>
  );
}

export interface Segment {
  key: string;
  label: string;
  value: number;
  /** A background class for the swatch and the bar part. */
  colour: string;
  /** Where the row leads, such as the list filtered to this status. */
  href?: string;
}

/**
 * One whole split into named parts: a thin bar with a 2px gap between parts,
 * then a legend that names every part with its count and share, so colour is
 * never the only way to tell them apart.
 */
export function SegmentBreakdown({
  label,
  segments,
  unit,
}: {
  /** Names the whole, for assistive technology: "Bookings by status". */
  label: string;
  segments: readonly Segment[];
  /** Completes "3 …": "bookings". */
  unit: string;
}) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  const share = (value: number) => (total === 0 ? 0 : Math.round((value / total) * 100));
  const shown = segments.filter((segment) => segment.value > 0);

  return (
    <div className="flex flex-col gap-4">
      <div
        role="img"
        aria-label={`${label}: ${segments
          .map((segment) => `${segment.label} ${segment.value.toLocaleString()}`)
          .join(', ')}`}
        className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted"
      >
        {shown.map((segment) => (
          <span
            key={segment.key}
            title={`${segment.label}: ${segment.value.toLocaleString()} ${unit} (${share(segment.value)}%)`}
            className={cn('h-full first:rounded-l-full last:rounded-r-full', segment.colour)}
            style={{ width: `${(segment.value / total) * 100}%` }}
          />
        ))}
      </div>
      <ul className="flex flex-col">
        {segments.map((segment) => {
          const row = (
            <>
              <span
                aria-hidden="true"
                className={cn('size-2.5 shrink-0 rounded-full', segment.colour)}
              />
              <span className="min-w-0 flex-1 truncate">{segment.label}</span>
              <span className="font-semibold tabular-nums">{segment.value.toLocaleString()}</span>
              <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">
                {share(segment.value)}%
              </span>
            </>
          );
          return (
            <li key={segment.key}>
              {segment.href ? (
                <Link
                  href={segment.href}
                  className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {row}
                </Link>
              ) : (
                <div className="flex items-center gap-3 py-1.5 text-sm">{row}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export interface LegendRow {
  key: string;
  label: string;
  value: number;
  /** A CSS colour for the swatch, the same as the part of the chart it names. */
  colour: string;
  href?: string;
}

/** Names the parts of a ring beside it: a swatch, the name, the count, and optionally the share. */
export function Legend({
  rows,
  showShare = false,
}: {
  rows: readonly LegendRow[];
  showShare?: boolean;
}) {
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  return (
    <ul className="flex min-w-0 flex-col">
      {rows.map((row) => {
        const content = (
          <>
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: row.colour }}
            />
            <span className="min-w-0 flex-1 truncate" title={row.label}>
              {row.label}
            </span>
            <span className="font-semibold tabular-nums">{row.value.toLocaleString()}</span>
            {showShare && (
              <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">
                {total === 0 ? 0 : Math.round((row.value / total) * 100)}%
              </span>
            )}
          </>
        );
        return (
          <li key={row.key}>
            {row.href ? (
              <Link
                href={row.href}
                className="-mx-2 flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {content}
              </Link>
            ) : (
              <div className="flex items-center gap-2.5 py-1.5 text-sm">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
