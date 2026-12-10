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
} from '@rentflow/ui';
import { financeSummaryQuerySchema } from '@rentflow/validation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Banknote, CircleCheck, HandCoins, TrendingUp, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { BookingStatusBadge } from '@/components/bookings/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { Detail, DetailList } from '@/components/detail-list';
import { useBranchFilterOptions } from '@/components/inventory/use-active-branches';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { parseDay } from '@/components/payments/filter-date';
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
    <form onSubmit={submit} noValidate className="flex flex-wrap items-start gap-3 p-5">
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

function ByDay({ summary }: { summary: FinanceSummary }) {
  const days = summary.collections.byDay.filter((day) => centsOf(day.amount) > 0);
  const most = Math.max(0, ...days.map((day) => centsOf(day.amount)));
  if (days.length === 0) {
    return <p className="text-sm text-muted-foreground">No money came in during this period.</p>;
  }
  return (
    <ol className="flex max-h-80 flex-col gap-2 overflow-y-auto pr-1">
      {days.map((day) => (
        <li
          key={day.date}
          className="grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-3 text-sm"
        >
          <span className="whitespace-nowrap text-muted-foreground">
            {formatCalendarDate(day.date)}
          </span>
          {/* The bar only repeats the figure beside it, so it is hidden from screen readers. */}
          <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-muted">
            <span
              className="block h-full rounded-full bg-primary"
              style={{ width: `${Math.max(1, (centsOf(day.amount) / most) * 100)}%` }}
            />
          </span>
          <span className="whitespace-nowrap text-right tabular-nums">
            {formatMoney(day.amount, summary.currency)}
          </span>
        </li>
      ))}
    </ol>
  );
}

function SummaryView({ summary, stale }: { summary: FinanceSummary; stale: boolean }) {
  const { can } = useAuth();
  const money = (amount: string) => formatMoney(amount, summary.currency);
  const figure = (amount: string) => <span className="tabular-nums">{money(amount)}</span>;
  const { collections, revenue, deposits, refunds, outstanding } = summary;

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

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Collections by method</CardTitle>
            <CardDescription>Money that came in during the period.</CardDescription>
          </CardHeader>
          {collections.byMethod.length === 0 ? (
            <CardContent>
              <p className="text-sm text-muted-foreground">No money came in during this period.</p>
            </CardContent>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Method</TableHead>
                  <TableHead className="text-right">Payments</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {collections.byMethod.map((row) => (
                  <TableRow key={row.method}>
                    <TableCell>{PAYMENT_METHOD_LABELS[row.method]}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {row.count.toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{money(row.amount)}</TableCell>
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell className="font-semibold">Total</TableCell>
                  <TableCell />
                  <TableCell className="text-right font-semibold tabular-nums">
                    {money(collections.total)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          )}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Collections by day</CardTitle>
            <CardDescription>Days are counted in {summary.timezone} time.</CardDescription>
          </CardHeader>
          <CardContent>
            <ByDay summary={summary} />
          </CardContent>
        </Card>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Income</CardTitle>
            <CardDescription>
              What was earned in the period, after refunds. Tax and deposits are not income.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DetailList>
              <Detail label="Rentals">{figure(revenue.rental)}</Detail>
              <Detail label="Late fees">{figure(revenue.lateFees)}</Detail>
              <Detail label="Damage and loss">{figure(revenue.damages)}</Detail>
              <Detail label="Services">{figure(revenue.services)}</Detail>
              <Detail label="Total income">
                <span className="text-base font-semibold tabular-nums">{money(revenue.total)}</span>
              </Detail>
              <Detail label="Tax collected, kept apart from income">
                {figure(summary.taxCollected)}
              </Detail>
            </DetailList>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Deposits and refunds</CardTitle>
            <CardDescription>
              A deposit is money owed back to the customer, not income, until it is used to pay
              something they owe.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DetailList>
              <Detail label="Deposits collected in the period">{figure(deposits.collected)}</Detail>
              <Detail label="Deposits used for charges in the period">
                {figure(deposits.deducted)}
              </Detail>
              <Detail label="Deposits refunded in the period">{figure(deposits.refunded)}</Detail>
              <Detail label="Held now, owed back to customers">
                <span className="text-base font-semibold tabular-nums">
                  {money(deposits.heldNow)}
                </span>
              </Detail>
              <Detail label="All refunds in the period">
                {figure(refunds.total)}
                {can('payments.read') && (
                  <TextLink href="/app/refunds" className="block text-xs font-normal">
                    See the refunds
                  </TextLink>
                )}
              </Detail>
            </DetailList>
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
        <TableRow>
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
                    <TextLink href={`/app/bookings/${row.booking.id}`}>
                      {row.booking.reference}
                    </TextLink>
                  ) : (
                    <span className="font-medium">{row.booking.reference}</span>
                  )}
                  <BookingStatusBadge status={row.booking.status} />
                </span>
              </TableCell>
              <TableCell>{row.customer.displayName}</TableCell>
              <TableCell>{row.branch.name}</TableCell>
              <TableCell className="whitespace-nowrap">
                {formatDateTime(row.endsAt, timezone)}
              </TableCell>
              <TableCell className="text-right tabular-nums">{money(row.charges)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(row.deposit)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(row.extraCharges)}</TableCell>
              <TableCell className="text-right font-semibold tabular-nums">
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
      <Card>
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
