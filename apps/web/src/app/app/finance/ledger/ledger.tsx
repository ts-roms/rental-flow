'use client';

import {
  LEDGER_ACCOUNTS,
  type LedgerAccountType,
  type LedgerEntryInfo,
  type LedgerSourceType,
  type TrialBalance,
} from '@rentflow/types';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  type BadgeProps,
} from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookText,
  CircleAlert,
  CircleCheck,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { FilterForm, FilterSelect } from '@/components/list/filter-form';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { FilterDate, orderedDays, parseDay } from '@/components/payments/filter-date';
import { isZeroMoney } from '@/components/rentals/money';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth, useTimezone } from '@/lib/auth';
import { formatCalendarDate, formatDateTime, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parsePage } from '@/lib/url-state';

const PAGE_SIZE = 20;
const PARENTS = [{ href: '/app/finance', label: 'Finance' }];

const ACCOUNTS = Object.values(LEDGER_ACCOUNTS);
const ACCOUNT_CODES = ACCOUNTS.map((account) => account.code);

const ACCOUNT_TYPE_LABELS: Record<LedgerAccountType, string> = {
  ASSET: 'Asset',
  LIABILITY: 'Liability',
  REVENUE: 'Income',
  EXPENSE: 'Expense',
};

const SOURCE_LABELS: Record<LedgerSourceType, string> = {
  PAYMENT: 'Payment',
  REFUND: 'Refund',
  DEPOSIT_DEDUCTION: 'Deposit used',
};

const SOURCE_ICONS: Record<LedgerSourceType, { icon: LucideIcon; tone: string }> = {
  PAYMENT: { icon: ArrowDownLeft, tone: 'bg-success/15 text-success' },
  REFUND: { icon: ArrowUpRight, tone: 'bg-destructive/10 text-destructive' },
  DEPOSIT_DEDUCTION: { icon: ShieldCheck, tone: 'bg-warning/15 text-warning' },
};

const ACCOUNT_TYPE_VARIANTS: Record<LedgerAccountType, NonNullable<BadgeProps['variant']>> = {
  ASSET: 'info',
  LIABILITY: 'warning',
  REVENUE: 'success',
  EXPENSE: 'danger',
};

function AccountCode({ code }: { code: string }) {
  return (
    <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs tabular-nums text-muted-foreground">
      {code}
    </span>
  );
}

/** A debit or credit column: empty when there is nothing on that side. */
function side(amount: string, currency: string): string {
  return isZeroMoney(amount) ? '' : formatMoney(amount, currency);
}

function periodText(from: string | undefined, to: string | undefined): string {
  if (from && to) return `From ${formatCalendarDate(from)} to ${formatCalendarDate(to)}.`;
  if (from) return `From ${formatCalendarDate(from)} onwards.`;
  if (to) return `Everything up to ${formatCalendarDate(to)}.`;
  return 'Everything posted so far.';
}

function TrialBalanceTable({ balance }: { balance: TrialBalance }) {
  const money = (amount: string) => formatMoney(amount, balance.currency);
  if (balance.accounts.length === 0) {
    return (
      <p className="px-5 pb-5 text-sm text-muted-foreground">Nothing was posted in this period.</p>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <TableHead>Account</TableHead>
          <TableHead>Kind</TableHead>
          <TableHead className="text-right">Debit</TableHead>
          <TableHead className="text-right">Credit</TableHead>
          <TableHead className="text-right">Balance</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {balance.accounts.map((account) => (
          <TableRow key={account.code}>
            <TableCell>
              <AccountCode code={account.code} />{' '}
              <span className="font-medium">{account.name}</span>
            </TableCell>
            <TableCell>
              <Badge variant={ACCOUNT_TYPE_VARIANTS[account.type]}>
                {ACCOUNT_TYPE_LABELS[account.type]}
              </Badge>
            </TableCell>
            <TableCell className="text-right tabular-nums text-muted-foreground">
              {money(account.debit)}
            </TableCell>
            <TableCell className="text-right tabular-nums text-muted-foreground">
              {money(account.credit)}
            </TableCell>
            <TableCell className="text-right font-semibold tabular-nums">
              {money(account.balance)}
            </TableCell>
          </TableRow>
        ))}
        <TableRow className="border-t-2 border-border bg-muted/30">
          <TableCell className="font-semibold">Total</TableCell>
          <TableCell />
          <TableCell className="text-right font-semibold tabular-nums">
            {money(balance.totalDebit)}
          </TableCell>
          <TableCell className="text-right font-semibold tabular-nums">
            {money(balance.totalCredit)}
          </TableCell>
          <TableCell />
        </TableRow>
      </TableBody>
    </Table>
  );
}

function TrialBalanceCard({ from, to }: { from: string | undefined; to: string | undefined }) {
  const query = { from, to };
  const balance = useQuery({
    queryKey: queryKeys.finance.trialBalance(query),
    queryFn: ({ signal }) => api.finance.trialBalance(query, { signal }),
    placeholderData: keepPreviousData,
  });
  return (
    <Card>
      <CardHeader className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <CardTitle>Trial balance</CardTitle>
          <CardDescription>
            {periodText(from, to)} Asset and expense balances are debits less credits; the others
            are credits less debits.
          </CardDescription>
        </div>
        {balance.data && (
          <div
            className={cn(
              'flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl px-4 py-3',
              balance.data.balanced ? 'bg-success/10' : 'bg-destructive/10',
            )}
          >
            <span
              className={cn(
                'inline-flex items-center gap-2 text-sm font-semibold',
                balance.data.balanced ? 'text-success' : 'text-destructive',
              )}
            >
              {balance.data.balanced ? (
                <CircleCheck aria-hidden="true" className="size-5" />
              ) : (
                <CircleAlert aria-hidden="true" className="size-5" />
              )}
              {balance.data.balanced
                ? 'Balanced: debits equal credits'
                : 'Not balanced: debits and credits differ'}
            </span>
            <span className="text-sm text-muted-foreground">
              Debits{' '}
              <span className="font-semibold tabular-nums text-foreground">
                {formatMoney(balance.data.totalDebit, balance.data.currency)}
              </span>
            </span>
            <span className="text-sm text-muted-foreground">
              Credits{' '}
              <span className="font-semibold tabular-nums text-foreground">
                {formatMoney(balance.data.totalCredit, balance.data.currency)}
              </span>
            </span>
          </div>
        )}
      </CardHeader>
      {balance.data ? (
        <div
          aria-busy={balance.isPlaceholderData}
          className={balance.isPlaceholderData ? 'opacity-60' : undefined}
        >
          <TrialBalanceTable balance={balance.data} />
        </div>
      ) : balance.isPending ? (
        <RowsSkeleton label="Loading the trial balance" rows={5} />
      ) : (
        <ErrorState
          subject="the trial balance"
          error={balance.error}
          onRetry={() => void balance.refetch()}
          retrying={balance.isFetching}
        />
      )}
    </Card>
  );
}

function SourceTile({ source }: { source: LedgerSourceType }) {
  const { icon: Icon, tone } = SOURCE_ICONS[source];
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-lg', tone)}
    >
      <Icon className="size-4" />
    </span>
  );
}

function EntriesTable({ entries, stale }: { entries: LedgerEntryInfo[]; stale: boolean }) {
  const { can } = useAuth();
  const timezone = useTimezone();
  const linkBookings = can('bookings.read');
  return (
    <Table aria-busy={stale}>
      <TableHeader>
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <TableHead>Posted</TableHead>
          <TableHead>Entry</TableHead>
          <TableHead>Account</TableHead>
          <TableHead className="text-right">Debit</TableHead>
          <TableHead className="text-right">Credit</TableHead>
        </TableRow>
      </TableHeader>
      {/* One body per entry keeps its debit and credit lines together. */}
      {entries.map((entry) => (
        <TableBody
          key={entry.entryId}
          className={`divide-y-0 border-t border-border ${stale ? 'opacity-60' : ''}`}
        >
          {entry.lines.map((line, index) => (
            <TableRow key={`${line.account.code}-${index}`}>
              {index === 0 && (
                <>
                  <TableCell rowSpan={entry.lines.length} className="whitespace-nowrap align-top">
                    {formatDateTime(entry.postedAt, timezone)}
                  </TableCell>
                  <TableCell rowSpan={entry.lines.length} className="max-w-xs align-top">
                    <span className="flex items-start gap-2.5">
                      <SourceTile source={entry.sourceType} />
                      <span className="flex min-w-0 flex-col">
                        <span className="break-words font-medium">{entry.description}</span>
                        <span className="block text-xs text-muted-foreground">
                          {SOURCE_LABELS[entry.sourceType]}
                          {entry.booking && (
                            <>
                              {' · '}
                              {linkBookings ? (
                                <TextLink href={`/app/bookings/${entry.booking.id}`}>
                                  {entry.booking.reference}
                                </TextLink>
                              ) : (
                                entry.booking.reference
                              )}
                            </>
                          )}
                        </span>
                      </span>
                    </span>
                  </TableCell>
                </>
              )}
              <TableCell className={cn(isZeroMoney(line.debit) && 'pl-8')}>
                <AccountCode code={line.account.code} /> {line.account.name}
              </TableCell>
              <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                {side(line.debit, entry.currency)}
              </TableCell>
              <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                {side(line.credit, entry.currency)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      ))}
    </Table>
  );
}

function LedgerView() {
  const { params, show } = useUrlView();

  const view = {
    page: parsePage(params.get('page')),
    account: parseChoice(params.get('account'), ACCOUNT_CODES),
    ...orderedDays(parseDay(params.get('from')), parseDay(params.get('to'))),
  };
  const query = {
    page: view.page,
    pageSize: PAGE_SIZE,
    from: view.from,
    to: view.to,
    accountCode: view.account,
  };
  const filtered = Boolean(view.account || view.from || view.to);

  const entries = useQuery({
    queryKey: queryKeys.finance.ledger(query),
    queryFn: ({ signal }) => api.finance.ledger(query, { signal }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <Card>
        <FilterForm
          resetKey={[view.account, view.from, view.to].join('|')}
          filtered={filtered}
          onClear={() => show({})}
          onApply={(read) =>
            show({
              page: 1,
              account: parseChoice(read('account'), ACCOUNT_CODES),
              ...orderedDays(parseDay(read('from')), parseDay(read('to'))),
            })
          }
        >
          <FilterDate name="from" label="From" defaultValue={view.from} />
          <FilterDate name="to" label="To" defaultValue={view.to} />
          <FilterSelect
            name="account"
            label="Account"
            allLabel="All accounts"
            defaultValue={view.account}
            options={ACCOUNTS.map((account) => ({
              value: account.code,
              label: `${account.code} ${account.name}`,
            }))}
          />
        </FilterForm>
        <p className="px-5 py-3 text-xs text-muted-foreground">
          The dates apply to the trial balance and the entries. The account narrows the entries
          only.
        </p>
      </Card>

      <TrialBalanceCard from={view.from} to={view.to} />

      <Card>
        <CardHeader>
          <CardTitle>Entries</CardTitle>
          <CardDescription>
            Every payment, refund, and use of a deposit, newest first, with the accounts it moved
            money between. Entries are never changed or removed.
          </CardDescription>
        </CardHeader>
        <PagedList
          query={entries}
          subject="the ledger entries"
          onPageChange={(page) => show({ ...view, page })}
          empty={
            <EmptyState
              icon={<BookText />}
              title={filtered ? 'No entries match these filters' : 'No entries yet'}
              description={
                filtered
                  ? 'Try other dates or another account, or clear the filters.'
                  : 'The ledger fills itself as payments, refunds, and deposit changes are recorded.'
              }
              action={
                view.page > 1 ? (
                  <Button variant="outline" onClick={() => show({ ...view, page: 1 })}>
                    Back to the first page
                  </Button>
                ) : (
                  filtered && (
                    <Button variant="outline" onClick={() => show({})}>
                      Clear the filters
                    </Button>
                  )
                )
              }
            />
          }
        >
          {(items, stale) => <EntriesTable entries={items} stale={stale} />}
        </PagedList>
      </Card>
    </>
  );
}

export function Ledger() {
  return (
    <>
      <PageHeader
        parents={PARENTS}
        title="Ledger"
        description="The double-entry record behind the finance figures, and its trial balance."
      />
      <RequirePermission permission="finance.read">
        <LedgerView />
      </RequirePermission>
    </>
  );
}
