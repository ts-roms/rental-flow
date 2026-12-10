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
    <Card aria-busy={busy} className={cn('flex min-w-0 flex-col', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pb-3 pt-5">
        <div className="flex min-w-0 items-start gap-2.5">
          <span aria-hidden="true" className="mt-0.5 text-primary [&_svg]:size-4.5">
            {icon}
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="text-base font-semibold leading-tight tracking-tight">{title}</h2>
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
