'use client';

import {
  BOOKING_CHANNEL_LABELS,
  INVENTORY_MODEL_LABELS,
  type BookingsReport,
  type CustomersReport,
  type InventoryReport,
  type MaintenanceReport,
  type RentalsReport,
} from '@rentflow/types';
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
  CalendarCheck,
  CalendarPlus,
  ClipboardList,
  Clock,
  Coins,
  LogIn,
  LogOut,
  Percent,
  Repeat,
  Timer,
  TriangleAlert,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import { BookingStatusBadge } from '@/components/bookings/labels';
import { ASSET_STATUS, RESOURCE_STATUS } from '@/components/catalog/labels';
import { Detail, DetailList } from '@/components/detail-list';
import { formatDowntime, unitHref, WORK_ORDER_TYPE_LABELS } from '@/components/maintenance/labels';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth, useTimezone } from '@/lib/auth';
import { formatCalendarDate, formatDateTime, formatMoney, formatPercent } from '@/lib/format';
import {
  BarList,
  count,
  CountValueTable,
  decimal,
  Nothing,
  Panel,
  plural,
  ReportView,
} from './parts';
import { UtilizationTable } from './utilization-table';

const TILES = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-4';
const HALVES = 'grid items-start gap-6 lg:grid-cols-2';

/** The label a code is shown under, or the code itself when it is one this screen does not know. */
function labelOf(labels: Readonly<Record<string, string>>, code: string): string {
  return labels[code] ?? code;
}

function BookingsFigures({ report }: { report: BookingsReport }) {
  const { currency } = report.scope;
  const money = (amount: string) => formatMoney(amount, currency);
  return (
    <>
      <div className={TILES}>
        <StatCard
          label="Bookings created"
          icon={<CalendarPlus />}
          value={count(report.created)}
          detail="Made during the period, whenever the rental takes place"
        />
        <StatCard
          label="Confirmed"
          icon={<CalendarCheck />}
          tone="success"
          value={count(report.confirmed)}
          detail={`${formatPercent(report.conversionPercent)} of the bookings created`}
        />
        <StatCard
          label="Booked value"
          icon={<Wallet />}
          tone="accent"
          value={money(report.bookedValue)}
          detail="Rental charges of bookings that went ahead, without deposits"
        />
        <StatCard
          label="Average booking"
          icon={<Coins />}
          tone="neutral"
          value={money(report.averageValue)}
          detail="Booked value for each confirmed booking"
        />
      </div>

      <div className={HALVES}>
        <Panel
          title="By status"
          description="Where the period's bookings stand now."
          padded={false}
        >
          <CountValueTable
            rows={report.byStatus}
            heading="Status"
            countHeading="Bookings"
            valueHeading="Rental charges"
            currency={currency}
            rowKey={(row) => row.status}
            rowLabel={(row) => <BookingStatusBadge status={row.status} />}
            empty="No bookings were created in this period."
          />
        </Panel>
        <Panel title="By channel" description="How the bookings came in." padded={false}>
          <CountValueTable
            rows={report.byChannel}
            heading="Channel"
            countHeading="Bookings"
            valueHeading="Rental charges"
            currency={currency}
            rowKey={(row) => row.channel}
            rowLabel={(row) => BOOKING_CHANNEL_LABELS[row.channel]}
            empty="No bookings were created in this period."
          />
        </Panel>
      </div>

      <div className={HALVES}>
        <Panel title="Bookings created each day" description="Days without a booking are left out.">
          <BarList
            scroll
            empty="No bookings were created in this period."
            bars={report.byDay
              .filter((day) => day.count > 0)
              .map((day) => ({
                key: day.date,
                label: formatCalendarDate(day.date),
                size: day.count,
                value: `${count(day.count)} · ${money(day.value)}`,
              }))}
          />
        </Panel>
        <Panel
          title="Cancellations"
          description="Bookings created in the period that were later cancelled."
        >
          <div className="flex flex-col gap-4">
            <p className="flex items-baseline gap-2">
              <span className="text-3xl font-bold tracking-tight">
                {count(report.cancellations.count)}
              </span>
              <span className="text-sm text-muted-foreground">
                {report.cancellations.count === 1 ? 'cancellation' : 'cancellations'}
              </span>
            </p>
            <BarList
              empty="No reasons were written down."
              bars={report.cancellations.reasons.map((row) => ({
                key: row.reason,
                label: row.reason,
                size: row.count,
                value: count(row.count),
              }))}
            />
          </div>
        </Panel>
      </div>

      <div className={HALVES}>
        <Panel title="By category" padded={false}>
          <CountValueTable
            rows={report.byCategory}
            heading="Category"
            countHeading="Bookings"
            valueHeading="Rental charges"
            currency={currency}
            rowKey={(row) => row.id}
            rowLabel={(row) => row.name}
            empty="No bookings were created in this period."
          />
        </Panel>
        <Panel title="By rental type" padded={false}>
          <CountValueTable
            rows={report.byRentalType}
            heading="Rental type"
            countHeading="Bookings"
            valueHeading="Rental charges"
            currency={currency}
            rowKey={(row) => row.inventoryModel}
            rowLabel={(row) => INVENTORY_MODEL_LABELS[row.inventoryModel]}
            empty="No bookings were created in this period."
          />
        </Panel>
      </div>
    </>
  );
}

export function BookingsTab({ query }: { query: ReportQuery }) {
  const { can } = useAuth();
  return (
    <ReportView
      name="bookings"
      subject="the bookings report"
      query={query}
      load={api.reports.bookings}
      exportKey={can('customers.read') && 'bookings'}
    >
      {(report) => <BookingsFigures report={report} />}
    </ReportView>
  );
}

function RentalsFigures({ report }: { report: RentalsReport }) {
  const timezone = useTimezone();
  const { currency } = report.scope;
  return (
    <>
      <div className={TILES}>
        <StatCard
          label="Handed over"
          icon={<LogOut />}
          value={count(report.handedOver)}
          detail="Rentals that went out in the period"
        />
        <StatCard
          label="Returned"
          icon={<LogIn />}
          tone="success"
          value={count(report.returned)}
          detail={`${count(report.returnedLate)} of them came back late`}
        />
        <StatCard
          label="Average time out"
          icon={<Timer />}
          tone="neutral"
          value={`${decimal(report.averageHours)} h`}
          detail="Hours out, for rentals returned in the period"
        />
        <StatCard
          label="Overdue now"
          icon={<Clock />}
          tone="danger"
          value={count(report.overdueNow.length)}
          detail="Out and past due right now, whatever the period"
        />
        <StatCard
          label="Extensions"
          icon={<Repeat />}
          tone="accent"
          value={count(report.extensions)}
          detail="Rentals made longer in the period"
        />
        <StatCard
          label="Damage reports"
          icon={<TriangleAlert />}
          tone="warning"
          value={count(report.damageReports)}
          detail="Written up in the period"
        />
        <StatCard
          label="Late fees charged"
          icon={<Coins />}
          tone="warning"
          value={formatMoney(report.lateFees.value, currency)}
          detail={`${plural(report.lateFees.count, 'fee', 'fees')}, waived ones left out`}
        />
      </div>

      <Panel
        title="Overdue right now"
        description="Rentals that are out and past their return time as of now, whatever the period above. The longest overdue come first."
        padded={false}
      >
        {report.overdueNow.length === 0 ? (
          <CardContent>
            <Nothing>Nothing is overdue. Every rental out is still within its time.</Nothing>
          </CardContent>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Booking</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Was due</TableHead>
                <TableHead className="text-right">Late by</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.overdueNow.map((row) => (
                <TableRow key={row.rentalId}>
                  <TableCell className="whitespace-nowrap">
                    <TextLink href={`/app/rentals/${row.rentalId}`}>{row.reference}</TextLink>
                  </TableCell>
                  <TableCell>{row.customerName}</TableCell>
                  <TableCell>{row.branchName}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDateTime(row.dueAt, timezone)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-semibold">
                    {formatDowntime(row.hoursLate * 60)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
    </>
  );
}

export function RentalsTab({ query }: { query: ReportQuery }) {
  return (
    <ReportView
      name="rentals"
      subject="the rentals report"
      query={query}
      load={api.reports.rentals}
      exportKey="overdue"
    >
      {(report) => <RentalsFigures report={report} />}
    </ReportView>
  );
}

function StatusCounts({
  rows,
  labels,
  empty,
}: {
  rows: readonly { status: string; count: number }[];
  labels: Readonly<Record<string, string>>;
  empty: string;
}) {
  return (
    <BarList
      empty={empty}
      bars={rows.map((row) => ({
        key: row.status,
        label: labelOf(labels, row.status),
        size: row.count,
        value: count(row.count),
      }))}
    />
  );
}

const ASSET_LABELS = Object.fromEntries(
  Object.entries(ASSET_STATUS).map(([status, entry]) => [status, entry.label]),
);
const RESOURCE_LABELS = Object.fromEntries(
  Object.entries(RESOURCE_STATUS).map(([status, entry]) => [status, entry.label]),
);

function InventoryFigures({ report }: { report: InventoryReport }) {
  const { stock } = report;
  return (
    <>
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <Panel title="Tracked items" description="Items registered one by one, by status now.">
          <StatusCounts
            rows={report.assets}
            labels={ASSET_LABELS}
            empty="No individually tracked items."
          />
        </Panel>
        <Panel title="Bookable resources" description="Courts, rooms and the like, by status now.">
          <StatusCounts
            rows={report.resources}
            labels={RESOURCE_LABELS}
            empty="No bookable resources."
          />
        </Panel>
        <Panel title="Counted stock" description="Units held by count, right now.">
          <DetailList>
            <Detail label="Units held">
              <span className="tabular-nums">{count(stock.total)}</span>
            </Detail>
            <Detail label="Held back from renting">
              <span className="tabular-nums">{count(stock.unavailable)}</span>
            </Detail>
          </DetailList>
        </Panel>
      </div>

      <Panel
        title="Use by product"
        description="In use is the hours booked as a share of the hours available: units multiplied by the hours in the period. Booked value is rental charges without deposits."
        padded={false}
      >
        <UtilizationTable
          rows={report.utilization}
          currency={report.scope.currency}
          empty="No products match these filters."
        />
      </Panel>
    </>
  );
}

export function InventoryTab({ query }: { query: ReportQuery }) {
  return (
    <ReportView
      name="inventory"
      subject="the stock and usage report"
      query={query}
      load={api.reports.inventory}
      exportKey="utilization"
    >
      {(report) => <InventoryFigures report={report} />}
    </ReportView>
  );
}

function MaintenanceFigures({ report }: { report: MaintenanceReport }) {
  const { can } = useAuth();
  const linkUnits = can('inventory.read');
  const { currency } = report.scope;
  const { requests, workOrders } = report;
  return (
    <>
      <div className={TILES}>
        <StatCard
          label="Work orders completed"
          icon={<Wrench />}
          tone="success"
          value={count(workOrders.completed)}
          detail={`${count(workOrders.created)} created, ${count(workOrders.cancelled)} cancelled in the period`}
        />
        <StatCard
          label="Open now"
          icon={<ClipboardList />}
          tone={workOrders.overdue > 0 ? 'danger' : 'neutral'}
          value={count(workOrders.open)}
          detail={`${count(workOrders.overdue)} past the planned end, whatever the period`}
        />
        <StatCard
          label="Maintenance cost"
          icon={<Coins />}
          tone="warning"
          value={formatMoney(report.cost, currency)}
          detail="Costs recorded in the period"
        />
        <StatCard
          label="Time out of service"
          icon={<Timer />}
          tone="accent"
          value={`${decimal(report.downtimeHours)} h`}
          detail="For work completed in the period"
        />
      </div>

      <div className={HALVES}>
        <Panel title="Problems reported" description="Maintenance requests in the period.">
          <DetailList>
            <Detail label="Opened">
              <span className="tabular-nums">{count(requests.opened)}</span>
            </Detail>
            <Detail label="Resolved">
              <span className="tabular-nums">{count(requests.resolved)}</span>
            </Detail>
          </DetailList>
        </Panel>
        <Panel title="Work orders by type" description="Work orders created in the period.">
          <BarList
            empty="No work orders were created in this period."
            bars={report.byType.map((row) => ({
              key: row.type,
              label: labelOf(WORK_ORDER_TYPE_LABELS, row.type),
              size: row.count,
              value: count(row.count),
            }))}
          />
        </Panel>
      </div>

      <Panel
        title="Units needing the most work"
        description="Items and resources with maintenance in the period."
        padded={false}
      >
        {report.topUnits.length === 0 ? (
          <CardContent>
            <Nothing>No unit had maintenance in this period.</Nothing>
          </CardContent>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Unit</TableHead>
                <TableHead>Product</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead className="text-right">Work orders</TableHead>
                <TableHead className="text-right">Cost</TableHead>
                <TableHead className="text-right">Hours out of service</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.topUnits.map((unit) => (
                <TableRow key={`${unit.kind}:${unit.id}`}>
                  <TableCell>
                    {linkUnits ? (
                      <TextLink href={unitHref(unit)}>{unit.label}</TextLink>
                    ) : (
                      <span className="font-medium">{unit.label}</span>
                    )}
                  </TableCell>
                  <TableCell>{unit.productName}</TableCell>
                  <TableCell>{unit.kind === 'ASSET' ? 'Tracked item' : 'Resource'}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {count(unit.workOrders)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(unit.cost, currency)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {decimal(unit.downtimeHours)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
    </>
  );
}

export function MaintenanceTab({ query }: { query: ReportQuery }) {
  return (
    <ReportView
      name="maintenance"
      subject="the maintenance report"
      query={query}
      load={api.reports.maintenance}
      exportKey="maintenance"
    >
      {(report) => <MaintenanceFigures report={report} />}
    </ReportView>
  );
}

function CustomersFigures({ report }: { report: CustomersReport }) {
  const { currency } = report.scope;
  return (
    <>
      <div className={TILES}>
        <StatCard
          label="Customers"
          icon={<Users />}
          value={count(report.total)}
          detail="Every customer on record"
        />
        <StatCard
          label="New customers"
          icon={<UserPlus />}
          tone="success"
          value={count(report.newCustomers)}
          detail="Records created in the period"
        />
        <StatCard
          label="Customers who booked"
          icon={<UserCheck />}
          tone="accent"
          value={count(report.active)}
          detail="With a booking created in the period"
        />
        <StatCard
          label="Came back"
          icon={<Percent />}
          tone="neutral"
          value={formatPercent(report.retentionPercent)}
          detail={`${count(report.returning)} of those who booked had booked before`}
        />
      </div>

      <Panel
        title="Top customers"
        description="By the bookings they made in the period."
        padded={false}
      >
        <CountValueTable
          rows={report.top}
          heading="Customer"
          countHeading="Bookings"
          valueHeading="Booked value"
          currency={currency}
          rowKey={(row) => row.id}
          rowLabel={(row) => <TextLink href={`/app/customers/${row.id}`}>{row.name}</TextLink>}
          empty="No customer booked in this period."
        />
      </Panel>
    </>
  );
}

export function CustomersTab({ query }: { query: ReportQuery }) {
  return (
    <ReportView
      name="customers"
      subject="the customers report"
      query={query}
      load={api.reports.customers}
      exportKey="customers"
    >
      {(report) => <CustomersFigures report={report} />}
    </ReportView>
  );
}
