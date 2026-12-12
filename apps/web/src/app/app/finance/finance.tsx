'use client';

import { PAYMENT_METHOD_LABELS, type FinanceSummary, type OutstandingRow } from '@rentflow/types';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Field,
  Input,
  Select,
  StatCard,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
} from '@rentflow/ui';
import { financeSummaryQuerySchema } from '@rentflow/validation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  CalendarRange,
  CircleCheck,
  HandCoins,
  PiggyBank,
  TrendingUp,
  Undo2,
} from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent, type ReactNode } from 'react';
import { initialsOf } from '@/components/avatar';
import { BookingStatusBadge } from '@/components/bookings/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { useBranchFilterOptions } from '@/components/inventory/use-active-branches';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { parseDay } from '@/components/payments/filter-date';
import { MethodTile } from '@/components/payments/method-icon';
import { centsOf } from '@/components/payments/money';
import { issueErrors, type FieldErrors } from '@/components/pricing/form-issues';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth, useTimezone } from '@/lib/auth';
import { formatCalendarDate, formatDateTime, formatMoney, toLocalInputValue } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { parseId, parsePage } from '@/lib/url-state';

const PAGE_SIZE = 10;

interface Period {
  from: string;
  to: string;
  branch: string | undefined;
}

/** This month up to today, by the calendar of the person looking. */
function defaultPeriod(): { from: string; to: string } {
  const today = toLocalInputValue(new Date()).slice(0, 10);
  return { from: `${today.slice(0, 8)}01`, to: today };
}

/** The periods offered with one click, by the calendar of the person looking. */
function presetPeriods(): { label: string; from: string; to: string }[] {
  const day = (date: Date) => toLocalInputValue(date).slice(0, 10);
  const now = new Date();
  const today = day(now);
  const weekAgo = new Date(now);
  weekAgo.setDate(now.getDate() - 6);
  const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0);
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return [
    { label: 'Today', from: today, to: today },
    { label: 'Last 7 days', from: day(weekAgo), to: today },
    { label: 'This month', from: `${today.slice(0, 8)}01`, to: today },
    { label: 'Last month', from: day(lastMonthStart), to: day(lastMonthEnd) },
    { label: 'This year', from: `${today.slice(0, 5)}01-01`, to: today },
  ];
}

/** What is wrong with a period, by field. Empty when it can be reported on. */
function periodErrors(from: string, to: string): FieldErrors {
  const parsed = financeSummaryQuerySchema.safeParse({ from, to });
  return parsed.success ? {} : issueErrors(parsed.error.issues);
}

function PeriodForm({
  period,
  branchOptions,
  onApply,
}: {
  period: Period;
  branchOptions: readonly { value: string; label: string }[];
  onApply: (period: Period) => void;
}) {
  const [from, setFrom] = useState(period.from);
  const [to, setTo] = useState(period.to);
  const [branch, setBranch] = useState(period.branch ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = periodErrors(from, to);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    onApply({ from, to, branch: parseId(branch) });
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-wrap items-start gap-3">
      <Field label="From" error={errors.from} className="basis-full sm:w-44 sm:basis-auto">
        {(props) => (
          <Input
            type="date"
            max={to || undefined}
            {...props}
            value={from}
            onChange={(event) => setFrom(event.target.value)}
          />
        )}
      </Field>
      <Field label="To" error={errors.to} className="basis-full sm:w-44 sm:basis-auto">
        {(props) => (
          <Input
            type="date"
            min={from || undefined}
            {...props}
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
        )}
      </Field>
      {branchOptions.length > 0 && (
        <Field label="Branch" className="basis-full sm:w-48 sm:basis-auto">
          {(props) => (
            <Select {...props} value={branch} onChange={(event) => setBranch(event.target.value)}>
              <option value="">All branches</option>
              {branchOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      {/* Lines the button up with the inputs, under a label's height of space. */}
      <div className="flex basis-full flex-col gap-1.5 sm:basis-auto">
        <span aria-hidden="true" className="hidden h-5 sm:block" />
        <Button type="submit" variant="outline">
          Show period
        </Button>
      </div>
    </form>
  );
}

/** The days of a period, "YYYY-MM-DD", first to last. */
function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  const cursor = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (cursor <= end && days.length < 400) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

const MONTH_LABEL = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/**
 * Money in for each day of the period, or each month of a long one, as columns. The columns
 * only repeat the list read out to screen readers, which carries every figure.
 */
function CollectionsChart({ summary }: { summary: FinanceSummary }) {
  const byDay = new Map(summary.collections.byDay.map((day) => [day.date, centsOf(day.amount)]));
  const days = daysBetween(summary.from, summary.to);
  const monthly = days.length > 62;
  const buckets: { key: string; label: string; cents: number }[] = [];
  for (const date of days) {
    const key = monthly ? date.slice(0, 7) : date;
    const last = buckets.at(-1);
    const cents = byDay.get(date) ?? 0;
    if (last && last.key === key) last.cents += cents;
    else
      buckets.push({
        key,
        label: monthly
          ? MONTH_LABEL.format(new Date(`${key}-01T00:00:00Z`))
          : formatCalendarDate(date),
        cents,
      });
  }
  const most = Math.max(0, ...buckets.map((bucket) => bucket.cents));
  const money = (cents: number) => formatMoney((cents / 100).toFixed(2), summary.currency);
  if (most === 0) {
    return <p className="text-sm text-muted-foreground">No money came in during this period.</p>;
  }

  return (
    <div className="flex flex-col gap-2">
      <div aria-hidden="true" className="flex h-44 items-end gap-[2px] border-b border-border">
        {buckets.map((bucket) => (
          <div
            key={bucket.key}
            className="group relative flex h-full min-w-0 flex-1 items-end justify-center"
          >
            <div
              className={cn(
                'w-full max-w-8 rounded-t-[4px] transition-colors',
                bucket.cents > 0 ? 'bg-primary/80 group-hover:bg-primary' : 'bg-muted',
              )}
              style={{
                height: bucket.cents > 0 ? `${Math.max(3, (bucket.cents / most) * 100)}%` : '2px',
              }}
            />
            <div className="pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-md border border-border bg-card px-2 py-1 text-xs shadow-md group-hover:block">
              <span className="text-muted-foreground">{bucket.label}</span>{' '}
              <span className="font-semibold tabular-nums">{money(bucket.cents)}</span>
            </div>
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="flex justify-between text-xs text-muted-foreground">
        <span>{buckets[0]?.label}</span>
        <span>Highest {money(most)}</span>
        <span>{buckets.at(-1)?.label}</span>
      </div>
      <ol className="sr-only">
        {buckets
          .filter((bucket) => bucket.cents > 0)
          .map((bucket) => (
            <li key={bucket.key}>
              {bucket.label}: {money(bucket.cents)}
            </li>
          ))}
      </ol>
    </div>
  );
}

/** A label and its figure on one line; the figure follows the label in the text. */
function Line({
  label,
  children,
  strong = false,
  swatch,
}: {
  label: string;
  children: ReactNode;
  strong?: boolean;
  swatch?: string;
}) {
  return (
    <div
      className={cn(
        'flex items-baseline justify-between gap-4 py-1.5 text-sm',
        strong && 'mt-1 border-t border-border pt-3',
      )}
    >
      <dt
        className={cn(
          'flex items-center gap-2',
          strong ? 'font-semibold' : 'text-muted-foreground',
        )}
      >
        {swatch && <span aria-hidden="true" className={cn('size-2.5 rounded-sm', swatch)} />}
        {label}
      </dt>
      <dd className={cn('tabular-nums', strong ? 'text-base font-semibold' : 'font-medium')}>
        {children}
      </dd>
    </div>
  );
}

const INCOME_PARTS = [
  { key: 'rental', label: 'Rentals', swatch: 'bg-primary' },
  { key: 'lateFees', label: 'Late fees', swatch: 'bg-warning' },
  { key: 'damages', label: 'Damage and loss', swatch: 'bg-destructive' },
  { key: 'services', label: 'Services', swatch: 'bg-accent' },
] as const;

function SummaryView({ summary, stale }: { summary: FinanceSummary; stale: boolean }) {
  const { can } = useAuth();
  const money = (amount: string) => formatMoney(amount, summary.currency);
  const { collections, revenue, deposits, refunds, outstanding } = summary;
  const collected = centsOf(collections.total);
  const incomeCents = INCOME_PARTS.map((part) => Math.max(0, centsOf(revenue[part.key])));
  const incomeSum = incomeCents.reduce((sum, cents) => sum + cents, 0);

  return (
    <div aria-busy={stale} className={`flex flex-col gap-6 ${stale ? 'opacity-60' : ''}`}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Collected"
          icon={<Banknote />}
          tone="success"
          value={money(collections.total)}
          detail="Every confirmed payment, deposits included"
        />
        <StatCard
          label="Income"
          icon={<TrendingUp />}
          value={money(revenue.total)}
          detail="After refunds, without tax or deposits"
        />
        <StatCard
          label="Refunded"
          icon={<Undo2 />}
          tone="neutral"
          value={money(refunds.total)}
          detail={`${refunds.count.toLocaleString()} ${refunds.count === 1 ? 'refund' : 'refunds'}`}
        />
        <StatCard
          label="Owed to you now"
          icon={<HandCoins />}
          tone="warning"
          value={money(outstanding.total)}
          detail={`On ${outstanding.bookings.toLocaleString()} ${outstanding.bookings === 1 ? 'booking' : 'bookings'}, whatever the period`}
        />
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Collections by day</CardTitle>
            <CardDescription>
              Money that came in, counted in {summary.timezone} time. Point at a column for its
              figure.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CollectionsChart summary={summary} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Collections by method</CardTitle>
            <CardDescription>How the money came in during the period.</CardDescription>
          </CardHeader>
          <CardContent>
            {collections.byMethod.length === 0 ? (
              <p className="text-sm text-muted-foreground">No money came in during this period.</p>
            ) : (
              <ul className="flex flex-col gap-4">
                {collections.byMethod.map((row) => {
                  const share = collected > 0 ? centsOf(row.amount) / collected : 0;
                  return (
                    <li key={row.method} className="flex items-center gap-3">
                      <MethodTile method={row.method} status="SUCCEEDED" />
                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="font-medium">
                            {PAYMENT_METHOD_LABELS[row.method]}
                            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                              {row.count.toLocaleString()}{' '}
                              {row.count === 1 ? 'payment' : 'payments'}
                            </span>
                          </span>
                          <span className="font-semibold tabular-nums">{money(row.amount)}</span>
                        </div>
                        <span
                          aria-hidden="true"
                          className="h-1.5 overflow-hidden rounded-full bg-muted"
                        >
                          <span
                            className="block h-full rounded-full bg-success"
                            style={{ width: `${Math.max(2, share * 100)}%` }}
                          />
                        </span>
                      </div>
                      <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">
                        {Math.round(share * 100)}%
                      </span>
                    </li>
                  );
                })}
                <li className="flex items-baseline justify-between border-t border-border pt-3 text-sm">
                  <span className="font-semibold">Total</span>
                  <span className="font-semibold tabular-nums">{money(collections.total)}</span>
                </li>
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-start gap-3 space-y-0">
            <span
              aria-hidden="true"
              className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
            >
              <TrendingUp className="size-5" />
            </span>
            <div className="flex flex-col gap-0.5">
              <CardTitle>Income</CardTitle>
              <CardDescription>
                What was earned in the period, after refunds. Tax and deposits are not income.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {incomeSum > 0 && (
              <div aria-hidden="true" className="flex h-3 gap-[2px] overflow-hidden rounded-full">
                {INCOME_PARTS.map((part, index) =>
                  (incomeCents[index] ?? 0) > 0 ? (
                    <span
                      key={part.key}
                      className={part.swatch}
                      style={{ width: `${((incomeCents[index] ?? 0) / incomeSum) * 100}%` }}
                    />
                  ) : null,
                )}
              </div>
            )}
            <dl>
              {INCOME_PARTS.map((part) => (
                <Line key={part.key} label={part.label} swatch={part.swatch}>
                  {money(revenue[part.key])}
                </Line>
              ))}
              <Line label="Total income" strong>
                {money(revenue.total)}
              </Line>
              <Line label="Tax collected, kept apart from income">
                {money(summary.taxCollected)}
              </Line>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-start gap-3 space-y-0">
            <span
              aria-hidden="true"
              className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-success/15 text-success"
            >
              <PiggyBank className="size-5" />
            </span>
            <div className="flex flex-col gap-0.5">
              <CardTitle>Deposits and refunds</CardTitle>
              <CardDescription>
                A deposit is money owed back to the customer, not income, until it is used to pay
                something they owe.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-4 rounded-xl bg-success/10 px-4 py-3">
              <span className="text-sm font-medium">Held now, owed back to customers</span>
              <span className="text-xl font-bold tabular-nums">{money(deposits.heldNow)}</span>
            </div>
            <dl>
              <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <ArrowDownLeft aria-hidden="true" className="size-4 text-success" />
                  Deposits collected in the period
                </dt>
                <dd className="font-medium tabular-nums">{money(deposits.collected)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <ArrowUpRight aria-hidden="true" className="size-4 text-warning" />
                  Deposits used for charges in the period
                </dt>
                <dd className="font-medium tabular-nums">{money(deposits.deducted)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <ArrowUpRight aria-hidden="true" className="size-4 text-destructive" />
                  Deposits refunded in the period
                </dt>
                <dd className="font-medium tabular-nums">{money(deposits.refunded)}</dd>
              </div>
              <Line label="All refunds in the period" strong>
                {money(refunds.total)}
              </Line>
            </dl>
            {can('payments.read') && (
              <TextLink href="/app/refunds" className="text-sm">
                See the refunds
              </TextLink>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function OutstandingTable({ rows, stale }: { rows: OutstandingRow[]; stale: boolean }) {
  const { can } = useAuth();
  const timezone = useTimezone();
  const linkBookings = can('bookings.read');
  return (
    <Table aria-busy={stale}>
      <TableHeader>
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <TableHead>Booking</TableHead>
          <TableHead>Customer</TableHead>
          <TableHead>Branch</TableHead>
          <TableHead>Ends</TableHead>
          <TableHead className="text-right">Rental charges</TableHead>
          <TableHead className="text-right">Deposit</TableHead>
          <TableHead className="text-right">Extra charges</TableHead>
          <TableHead className="text-right">Total owed</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className={stale ? 'opacity-60' : undefined}>
        {rows.map((row) => {
          const money = (amount: string) => formatMoney(amount, row.currency);
          return (
            <TableRow key={row.booking.id}>
              <TableCell className="whitespace-nowrap">
                <span className="flex flex-wrap items-center gap-2">
                  {linkBookings ? (
                    <TextLink
                      href={`/app/bookings/${row.booking.id}`}
                      className="font-mono font-semibold"
                    >
                      {row.booking.reference}
                    </TextLink>
                  ) : (
                    <span className="font-mono font-semibold">{row.booking.reference}</span>
                  )}
                  <BookingStatusBadge status={row.booking.status} />
                </span>
              </TableCell>
              <TableCell>
                <span className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                  >
                    {initialsOf(row.customer.displayName)}
                  </span>
                  <span className="whitespace-nowrap font-medium">{row.customer.displayName}</span>
                </span>
              </TableCell>
              <TableCell>{row.branch.name}</TableCell>
              <TableCell className="whitespace-nowrap">
                {formatDateTime(row.endsAt, timezone)}
              </TableCell>
              <TableCell className="text-right tabular-nums">{money(row.charges)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(row.deposit)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(row.extraCharges)}</TableCell>
              <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums text-warning">
                {money(row.total)}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function FinanceView() {
  const { params, show } = useUrlView();
  const branchOptions = useBranchFilterOptions();
  // Worked out once, so the period does not move if the page stays open past midnight.
  const [fallback] = useState(defaultPeriod);
  const [presets] = useState(presetPeriods);

  const view = {
    from: parseDay(params.get('from')) ?? fallback.from,
    to: parseDay(params.get('to')) ?? fallback.to,
    branch: parseId(params.get('branch')),
    page: parsePage(params.get('page')),
  };
  const invalid = Object.values(periodErrors(view.from, view.to))[0];

  const summaryQuery = { from: view.from, to: view.to, branchId: view.branch };
  const summary = useQuery({
    queryKey: queryKeys.finance.summary(summaryQuery),
    queryFn: ({ signal }) => api.finance.summary(summaryQuery, { signal }),
    placeholderData: keepPreviousData,
    enabled: !invalid,
  });

  const outstandingQuery = { page: view.page, pageSize: PAGE_SIZE, branchId: view.branch };
  const outstanding = useQuery({
    queryKey: queryKeys.finance.outstanding(outstandingQuery),
    queryFn: ({ signal }) => api.finance.outstanding(outstandingQuery, { signal }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-2 text-sm font-medium">
            <CalendarRange aria-hidden="true" className="size-4 text-muted-foreground" />
            Period
          </span>
          <div
            role="group"
            aria-label="Quick periods"
            className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-muted p-1"
          >
            {presets.map((preset) => {
              const selected = preset.from === view.from && preset.to === view.to;
              return (
                <button
                  key={preset.label}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => show({ ...view, from: preset.from, to: preset.to, page: 1 })}
                  className={cn(
                    'whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    selected
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
        <PeriodForm
          key={`${view.from}|${view.to}|${view.branch ?? ''}`}
          period={view}
          branchOptions={branchOptions}
          onApply={(period) => show({ ...period, page: 1 })}
        />
      </Card>

      {invalid ? (
        <Alert variant="danger" title="This period cannot be reported on">
          {invalid}. Choose a start that is not after the end, and at most a year between them.
        </Alert>
      ) : summary.data ? (
        <SummaryView summary={summary.data} stale={summary.isPlaceholderData} />
      ) : (
        <Card>
          {summary.isPending ? (
            <RowsSkeleton label="Loading the figures" rows={6} />
          ) : (
            <ErrorState
              subject="the figures"
              error={summary.error}
              onRetry={() => void summary.refetch()}
              retrying={summary.isFetching}
            />
          )}
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Bookings that still owe money</CardTitle>
          <CardDescription>
            Owed right now on bookings that are confirmed, out, or completed, whatever the period
            above. Bookings that end soonest come first.
          </CardDescription>
        </CardHeader>
        <PagedList
          query={outstanding}
          subject="what is owed"
          onPageChange={(page) => show({ ...view, page })}
          empty={
            <EmptyState
              icon={<CircleCheck />}
              title={view.page > 1 ? 'Nothing on this page' : 'Nothing is owed'}
              description={
                view.page > 1
                  ? 'The list has become shorter since you opened it.'
                  : 'Every confirmed, out, or completed booking is paid in full.'
              }
              action={
                view.page > 1 && (
                  <Button variant="outline" onClick={() => show({ ...view, page: 1 })}>
                    Back to the first page
                  </Button>
                )
              }
            />
          }
        >
          {(items, stale) => <OutstandingTable rows={items} stale={stale} />}
        </PagedList>
      </Card>
    </>
  );
}

export function Finance() {
  const { can } = useAuth();
  return (
    <>
      <PageHeader
        title="Finance"
        description="What came in, what was earned, what is held for customers, and what is still owed."
        actions={
          can('finance.read') && (
            <Button asChild variant="outline">
              <Link href="/app/finance/ledger">Open the ledger</Link>
            </Button>
          )
        }
      />
      <RequirePermission permission="finance.read">
        <FinanceView />
      </RequirePermission>
    </>
  );
}
