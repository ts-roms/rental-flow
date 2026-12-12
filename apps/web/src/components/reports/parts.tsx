'use client';

import type { CountAndValue, ReportExportKey, ReportScope } from '@rentflow/types';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import type { ReportQuery } from '@rentflow/validation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarDays, Download } from 'lucide-react';
import type { ReactNode } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { centsOf } from '@/components/payments/money';
import { api } from '@/lib/api';
import { formatCalendarDate, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

/** A whole number for display. */
export function count(value: number): string {
  return value.toLocaleString();
}

/** A decimal string such as "12.5" for display. It is only formatted, never added up. */
export function decimal(value: string): string {
  const parsed = Number(value);
  return Number.isNaN(parsed)
    ? value
    : parsed.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

/** "3 bookings", "1 booking". */
export function plural(value: number, one: string, many: string): string {
  return `${count(value)} ${value === 1 ? one : many}`;
}

/** A link the browser follows to save one of the report's tables as a CSV file. */
export function DownloadCsv({ report, query }: { report: ReportExportKey; query: ReportQuery }) {
  return (
    <Button asChild variant="outline">
      <a href={api.reports.exportUrl({ ...query, report })} download>
        <Download aria-hidden="true" />
        Download CSV
      </a>
    </Button>
  );
}

/**
 * One report: asks for it, and shows it loading, failed, or ready. Above the
 * figures it says which period they cover and offers the download, if any.
 */
export function ReportView<T extends { scope: ReportScope }>({
  name,
  subject,
  query,
  load,
  exportKey,
  children,
}: {
  /** Names the report in the cache: "bookings". */
  name: string;
  /** Completes "We could not load …". */
  subject: string;
  query: ReportQuery;
  load: (query: ReportQuery, init: { signal: AbortSignal }) => Promise<T>;
  /** The table this report offers as a file, when the person may download it. */
  exportKey?: ReportExportKey | false;
  children: (report: T) => ReactNode;
}) {
  const report = useQuery({
    queryKey: queryKeys.reports.of(name, query),
    queryFn: ({ signal }) => load(query, { signal }),
    placeholderData: keepPreviousData,
  });

  if (!report.data) {
    return (
      <Card>
        {report.isPending ? (
          <RowsSkeleton label={`Loading ${subject}`} rows={6} />
        ) : (
          <ErrorState
            subject={subject}
            error={report.error}
            onRetry={() => void report.refetch()}
            retrying={report.isFetching}
          />
        )}
      </Card>
    );
  }

  const { scope } = report.data;
  const stale = report.isPlaceholderData;
  return (
    <div aria-busy={stale} className={`flex flex-col gap-6 ${stale ? 'opacity-60' : ''}`}>
      {report.isError && (
        // A newer period failed to load; the figures below are still the earlier ones.
        <Card>
          <ErrorState
            subject={subject}
            error={report.error}
            onRetry={() => void report.refetch()}
            retrying={report.isFetching}
          />
        </Card>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 font-medium text-foreground">
            <CalendarDays aria-hidden="true" className="size-4 text-muted-foreground" />
            {formatCalendarDate(scope.from)} to {formatCalendarDate(scope.to)}
          </span>
          <span>Both days included. Days are counted in {scope.timezone} time.</span>
        </p>
        {exportKey && <DownloadCsv report={exportKey} query={query} />}
      </div>
      {children(report.data)}
    </div>
  );
}

/** A titled card holding one breakdown. */
export function Panel({
  title,
  description,
  padded = true,
  children,
}: {
  title: string;
  description?: ReactNode;
  /** Off for tables, which run to the card's edges. */
  padded?: boolean;
  children: ReactNode;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader className="border-b border-border">
        <CardTitle className="text-base">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      {padded ? <CardContent className="pt-5">{children}</CardContent> : children}
    </Card>
  );
}

export function Nothing({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

export interface Bar {
  key: string;
  label: ReactNode;
  /** Sets the bar's length against the longest one. Whole numbers: counts, or centavos. */
  size: number;
  /** The figure written beside the bar. */
  value: ReactNode;
}

/**
 * Rows of label, bar, and figure. Each bar only repeats the figure beside it,
 * so it is hidden from screen readers and nothing depends on its colour.
 */
export function BarList({
  bars,
  empty,
  scroll = false,
}: {
  bars: readonly Bar[];
  empty: string;
  /** Caps the height for long lists such as one row per day. */
  scroll?: boolean;
}) {
  if (bars.length === 0) return <Nothing>{empty}</Nothing>;
  const longest = Math.max(1, ...bars.map((bar) => bar.size));
  return (
    <ol className={`flex flex-col gap-2 ${scroll ? 'max-h-80 overflow-y-auto pr-1' : ''}`}>
      {bars.map((bar) => (
        <li
          key={bar.key}
          className="group grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-1 py-0.5 text-sm hover:bg-muted/50"
        >
          <span className="truncate text-muted-foreground group-hover:text-foreground">
            {bar.label}
          </span>
          <span aria-hidden="true" className="h-2.5 overflow-hidden rounded-full bg-muted">
            {bar.size > 0 && (
              <span
                className="block h-full rounded-full bg-chart-primary"
                style={{ width: `${Math.max(1, (bar.size / longest) * 100)}%` }}
              />
            )}
          </span>
          <span className="whitespace-nowrap text-right font-medium tabular-nums">{bar.value}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Upright bars for a fixed run of slots, such as the days of the week. Every
 * slot shows its own count above the bar and its name below.
 */
export function ColumnChart({
  label,
  columns,
}: {
  /** Names the chart for assistive technology. */
  label: string;
  columns: readonly { key: string; label: string; longLabel: string; value: number }[];
}) {
  const tallest = Math.max(1, ...columns.map((column) => column.value));
  return (
    <div className="overflow-x-auto">
      <ol
        aria-label={label}
        className="grid h-48 items-stretch gap-1"
        style={{
          gridTemplateColumns: `repeat(${columns.length}, minmax(1.5rem, 1fr))`,
          minWidth: `${columns.length * 1.75}rem`,
        }}
      >
        {columns.map((column) => (
          <li key={column.key} className="group flex min-w-0 flex-col items-center gap-1">
            <span className="sr-only">{column.longLabel}: </span>
            <span className="text-[11px] font-medium tabular-nums">{count(column.value)}</span>
            <span aria-hidden="true" className="flex w-full flex-1 items-end justify-center">
              <span
                className="w-full max-w-8 rounded-t-[4px] bg-chart-primary/85 transition-colors group-hover:bg-chart-primary"
                style={{
                  height:
                    column.value === 0 ? '0%' : `${Math.max(2, (column.value / tallest) * 100)}%`,
                }}
              />
            </span>
            <span aria-hidden="true" className="text-[11px] text-muted-foreground">
              {column.label}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** A breakdown with a count and an amount on every row. */
export function CountValueTable<T extends CountAndValue>({
  rows,
  heading,
  countHeading,
  valueHeading,
  currency,
  rowKey,
  rowLabel,
  empty,
}: {
  rows: readonly T[];
  /** The first column's heading: "Status". */
  heading: string;
  countHeading: string;
  valueHeading: string;
  currency: string;
  rowKey: (row: T) => string;
  rowLabel: (row: T) => ReactNode;
  empty: string;
}) {
  if (rows.length === 0) {
    return (
      <CardContent>
        <Nothing>{empty}</Nothing>
      </CardContent>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <TableHead>{heading}</TableHead>
          <TableHead className="text-right">{countHeading}</TableHead>
          <TableHead className="text-right">{valueHeading}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={rowKey(row)}>
            <TableCell>{rowLabel(row)}</TableCell>
            <TableCell className="text-right tabular-nums">{count(row.count)}</TableCell>
            <TableCell className="text-right font-medium tabular-nums">
              {formatMoney(row.value, currency)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** A bar length for an amount: whole centavos, so no fractions are compared. */
export function moneySize(amount: string): number {
  return centsOf(amount);
}
