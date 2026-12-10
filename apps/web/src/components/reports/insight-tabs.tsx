'use client';

import { PAYMENT_METHOD_LABELS, type AnalyticsReport, type FinancialReport } from '@rentflow/types';
import {
  CardContent,
  StatCard,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import type { ReportQuery } from '@rentflow/validation';
import {
  Banknote,
  CalendarCheck,
  Coins,
  HandCoins,
  Percent,
  TrendingUp,
  Undo2,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { changeOf } from '@/components/dashboard/period';
import { Detail, DetailList } from '@/components/detail-list';
import { centsOf } from '@/components/payments/money';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { formatCalendarDate, formatMoney, formatPercent } from '@/lib/format';
import {
  BarList,
  ColumnChart,
  count,
  moneySize,
  Nothing,
  Panel,
  plural,
  ReportView,
} from './parts';
import { UtilizationTable } from './utilization-table';

const TILES = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-4';
const HALVES = 'grid items-start gap-6 lg:grid-cols-2';

function MoneyFigures({ report }: { report: FinancialReport }) {
  const { summary, discounts, penalties } = report;
  const { currency } = report.scope;
  const money = (amount: string) => formatMoney(amount, currency);
  const figure = (amount: string) => <span className="tabular-nums">{money(amount)}</span>;
  const { collections, revenue, deposits, refunds, outstanding } = summary;
  const days = collections.byDay.filter((day) => centsOf(day.amount) > 0);

  return (
    <>
      <div className={TILES}>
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
          detail={plural(refunds.count, 'refund', 'refunds')}
        />
        <StatCard
          label="Owed to you now"
          icon={<HandCoins />}
          tone="warning"
          value={money(outstanding.total)}
          detail={`On ${plural(outstanding.bookings, 'booking', 'bookings')}, whatever the period`}
        />
      </div>

      <div className={HALVES}>
        <Panel
          title="Income"
          description="What was earned in the period, after refunds. Tax and deposits are not income."
        >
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
        </Panel>
        <Panel
          title="Deposits"
          description="A deposit is money owed back to the customer, not income, until it pays for something they owe."
        >
          <DetailList>
            <Detail label="Collected in the period">{figure(deposits.collected)}</Detail>
            <Detail label="Used for charges in the period">{figure(deposits.deducted)}</Detail>
            <Detail label="Refunded in the period">{figure(deposits.refunded)}</Detail>
            <Detail label="Held now, owed back to customers">
              <span className="text-base font-semibold tabular-nums">
                {money(deposits.heldNow)}
              </span>
            </Detail>
          </DetailList>
        </Panel>
      </div>

      <div className={HALVES}>
        <Panel
          title="Collections by method"
          description="Money that came in during the period."
          padded={false}
        >
          {collections.byMethod.length === 0 ? (
            <CardContent>
              <Nothing>No money came in during this period.</Nothing>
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
                    <TableCell className="text-right tabular-nums">{count(row.count)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(row.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>
        <Panel title="Collections by day" description="Days without a payment are left out.">
          <BarList
            scroll
            empty="No money came in during this period."
            bars={days.map((day) => ({
              key: day.date,
              label: formatCalendarDate(day.date),
              size: moneySize(day.amount),
              value: money(day.amount),
            }))}
          />
        </Panel>
      </div>

      <div className={HALVES}>
        <Panel title="Discounts and penalties">
          <DetailList>
            <Detail label="Discounts given on bookings created in the period">
              {figure(discounts.value)}
              <span className="block text-xs font-normal text-muted-foreground">
                On {plural(discounts.count, 'booking', 'bookings')}
              </span>
            </Detail>
            <Detail label="Late fees counted as income">{figure(penalties.lateFees)}</Detail>
            <Detail label="Damage and loss recovered">{figure(penalties.damages)}</Detail>
            <Detail label="Total penalties">
              <span className="text-base font-semibold tabular-nums">{money(penalties.total)}</span>
            </Detail>
          </DetailList>
        </Panel>
        <Panel
          title="By branch"
          description="Income and money collected in the period."
          padded={false}
        >
          {report.byBranch.length === 0 ? (
            <CardContent>
              <Nothing>No branch had income or payments in this period.</Nothing>
            </CardContent>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Branch</TableHead>
                  <TableHead className="text-right">Income</TableHead>
                  <TableHead className="text-right">Collected</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.byBranch.map((branch) => (
                  <TableRow key={branch.id}>
                    <TableCell>{branch.name}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {money(branch.revenue)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {money(branch.collections)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>
      </div>

      <p className="text-sm text-muted-foreground">
        For what each booking still owes and the full ledger, open{' '}
        <TextLink href="/app/finance">Finance</TextLink>.
      </p>
    </>
  );
}

export function MoneyTab({ query }: { query: ReportQuery }) {
  return (
    <ReportView
      name="financial"
      subject="the money report"
      query={query}
      load={api.reports.financial}
      exportKey="collections"
    >
      {(report) => <MoneyFigures report={report} />}
    </ReportView>
  );
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** "14:00", on the business's own clock. */
function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

/** How a figure moved against the period before, in words. */
function movement(current: number, previous: number): string {
  const change = changeOf(current, previous);
  if (change.direction === 'flat') return 'The same as';
  if (change.percent === null) return change.direction === 'up' ? 'Up from none in' : 'Down from';
  return `${change.direction === 'up' ? 'Up' : 'Down'} ${Math.abs(change.percent).toLocaleString()}% from`;
}

function AnalyticsFigures({ report }: { report: AnalyticsReport }) {
  const { currency } = report.scope;
  const { previous } = report;
  const money = (amount: string) => formatMoney(amount, currency);
  const before = `${formatCalendarDate(previous.from)} to ${formatCalendarDate(previous.to)}`;
  const byWeekday = new Map(report.peakWeekdays.map((row) => [row.weekday, row.bookings]));
  const byHour = new Map(report.peakHours.map((row) => [row.hour, row.bookings]));
  const starts = report.peakWeekdays.reduce((sum, row) => sum + row.bookings, 0);

  return (
    <>
      <div className={TILES}>
        <StatCard
          label="Bookings"
          icon={<CalendarCheck />}
          value={count(report.bookings)}
          detail={`${movement(report.bookings, previous.bookings)} ${count(previous.bookings)}`}
        />
        <StatCard
          label="Booked value"
          icon={<Wallet />}
          tone="success"
          value={money(report.bookedValue)}
          detail={`${movement(centsOf(report.bookedValue), centsOf(previous.bookedValue))} ${money(previous.bookedValue)}`}
        />
        <StatCard
          label="Average booking"
          icon={<Coins />}
          tone="accent"
          value={money(report.averageBookingValue)}
          detail="Booked value for each booking that went ahead"
        />
        <StatCard
          label="Confirmed"
          icon={<Percent />}
          tone="neutral"
          value={formatPercent(report.conversionPercent)}
          detail="Of the bookings created"
        />
        <StatCard
          label="Customers who came back"
          icon={<UserCheck />}
          tone="neutral"
          value={formatPercent(report.retentionPercent)}
          detail="Of those who booked, the share who had booked before"
        />
      </div>
      <p className="text-sm text-muted-foreground">
        Bookings and booked value are compared with the period of the same length just before:{' '}
        {before}.
      </p>

      <div className={HALVES}>
        <Panel
          title="Busiest days of the week"
          description="Bookings by the day their rental starts."
        >
          {starts === 0 ? (
            <Nothing>No rentals start in this period.</Nothing>
          ) : (
            <ColumnChart
              label="Bookings by the weekday the rental starts"
              columns={WEEKDAYS.map((name, weekday) => ({
                key: name,
                label: name.slice(0, 3),
                longLabel: name,
                value: byWeekday.get(weekday) ?? 0,
              }))}
            />
          )}
        </Panel>
        <Panel
          title="Busiest hours"
          description={`Bookings by the hour their rental starts, in ${report.scope.timezone} time.`}
        >
          {starts === 0 ? (
            <Nothing>No rentals start in this period.</Nothing>
          ) : (
            <ColumnChart
              label="Bookings by the hour the rental starts"
              columns={Array.from({ length: 24 }, (_, hour) => ({
                key: String(hour),
                label: String(hour),
                longLabel: hourLabel(hour),
                value: byHour.get(hour) ?? 0,
              }))}
            />
          )}
        </Panel>
      </div>

      <Panel
        title="Demand by week"
        description="Bookings by the week their rental starts in, with their booked value."
      >
        <BarList
          scroll
          empty="No rentals start in this period."
          bars={report.demandByWeek.map((week) => ({
            key: week.weekStart,
            label: `Week of ${formatCalendarDate(week.weekStart)}`,
            size: week.count,
            value: `${count(week.count)} · ${money(week.value)}`,
          }))}
        />
      </Panel>

      <Panel
        title="Best-earning products"
        description="By booked value, highest first."
        padded={false}
      >
        <UtilizationTable
          rows={report.bestProducts}
          currency={currency}
          empty="No product was booked in this period."
        />
      </Panel>
      <Panel title="Most rented products" description="By number of bookings." padded={false}>
        <UtilizationTable
          rows={report.mostRented}
          currency={currency}
          empty="No product was booked in this period."
        />
      </Panel>
      <Panel
        title="Least used products"
        description="Products with units to rent that were booked for the smallest share of their time."
        padded={false}
      >
        <UtilizationTable
          rows={report.underutilized}
          currency={currency}
          empty="No products with units to rent match these filters."
        />
      </Panel>
    </>
  );
}

export function AnalyticsTab({ query }: { query: ReportQuery }) {
  return (
    <ReportView name="analytics" subject="the analytics" query={query} load={api.reports.analytics}>
      {(report) => <AnalyticsFigures report={report} />}
    </ReportView>
  );
}
