import { Injectable } from '@nestjs/common';
import { REPORT_EXPORT_MAX_ROWS, type PermissionKey, type ReportExportKey } from '@rentflow/types';
import type { ReportExportQuery } from '@rentflow/validation';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { forbidden } from '../../bookings/application/bookings.support.js';
import { FinanceReportsService } from '../../payments/application/finance-reports.service.js';
import { toCsv, type CsvColumn } from './csv.js';
import { ReportsService } from './reports.service.js';

/** What each file needs on top of `reports.read`. */
const NEEDS: Record<ReportExportKey, PermissionKey[]> = {
  bookings: ['bookings.read', 'customers.read'],
  utilization: ['inventory.read'],
  customers: ['customers.read', 'bookings.read'],
  maintenance: ['maintenance.read'],
  collections: ['finance.read'],
  overdue: ['rentals.read'],
};

const text = <Row>(header: string, value: (row: Row) => string): CsvColumn<Row> => ({
  header,
  kind: 'text',
  value,
});
const number = <Row>(header: string, value: (row: Row) => string | number): CsvColumn<Row> => ({
  header,
  kind: 'number',
  value,
});

export interface ReportFile {
  fileName: string;
  content: string;
  rows: number;
}

/** Report tables as CSV files. Each is the same query the screen shows, in full. */
@Injectable()
export class ReportExportService {
  constructor(
    private readonly reports: ReportsService,
    private readonly finance: FinanceReportsService,
    private readonly audit: AuditService,
  ) {}

  async export(
    principal: Principal,
    query: ReportExportQuery,
    now = new Date(),
  ): Promise<ReportFile> {
    const missing = NEEDS[query.report].filter((key) => !principal.permissions.has(key));
    if (missing.length > 0) {
      throw forbidden('You do not have access to the records this file is made from.');
    }
    const { report, ...filters } = query;
    const built = await this.build(principal, report, filters, now);
    await this.reports.scoped(principal, filters, (tx) =>
      this.audit.record(tx, {
        action: 'report.exported',
        entityType: 'report',
        metadata: { report, from: query.from, to: query.to, rows: built.rows },
      }),
    );
    return { ...built, fileName: `${report}-${query.from}-to-${query.to}.csv` };
  }

  private async build(
    principal: Principal,
    report: ReportExportKey,
    query: Omit<ReportExportQuery, 'report'>,
    now: Date,
  ): Promise<{ content: string; rows: number }> {
    const file = <Row>(columns: CsvColumn<Row>[], rows: Row[]) => ({
      content: toCsv(columns, rows),
      rows: rows.length,
    });
    switch (report) {
      case 'bookings':
        return this.reports.scoped(principal, query, async (tx, c) => {
          const rows = await this.reports.bookingRows(tx, c, REPORT_EXPORT_MAX_ROWS);
          type Row = (typeof rows)[number];
          return file<Row>(
            [
              text('Reference', (row) => row.reference),
              text('Created (UTC)', (row) => row.created_at.toISOString()),
              text('Customer', (row) => row.customer),
              text('Branch', (row) => row.branch),
              text('Channel', (row) => row.channel),
              text('Status', (row) => row.status),
              text('Starts (UTC)', (row) => row.starts_at.toISOString()),
              text('Ends (UTC)', (row) => row.ends_at.toISOString()),
              number(`Rental charges (${c.currency})`, (row) => row.value.toFixed(2)),
            ],
            rows,
          );
        });
      case 'utilization':
        return this.reports.scoped(principal, query, async (tx, c) => {
          const rows = await this.reports.utilizationRows(tx, c);
          type Row = (typeof rows)[number];
          return file<Row>(
            [
              text('Product', (row) => row.productName),
              text('Category', (row) => row.categoryName),
              text('Rental type', (row) => row.inventoryModel),
              number('Units', (row) => row.units),
              number('Bookings', (row) => row.bookings),
              number('Hours booked', (row) => row.bookedHours),
              number('Hours available', (row) => row.availableHours),
              number('Utilization %', (row) => row.utilizationPercent),
              number(`Booked value (${c.currency})`, (row) => row.bookedValue),
            ],
            rows,
          );
        });
      case 'customers':
        return this.reports.scoped(principal, query, async (tx, c) => {
          const rows = await this.reports.topCustomers(tx, c, REPORT_EXPORT_MAX_ROWS);
          type Row = (typeof rows)[number];
          return file<Row>(
            [
              text('Customer', (row) => row.name),
              number('Bookings', (row) => Number(row.count)),
              number(`Booked value (${c.currency})`, (row) => row.value?.toFixed(2) ?? '0.00'),
            ],
            rows,
          );
        });
      case 'maintenance':
        return this.reports.scoped(principal, query, async (tx, c) => {
          const rows = await this.reports.maintenanceUnits(tx, c, REPORT_EXPORT_MAX_ROWS);
          type Row = (typeof rows)[number];
          return file<Row>(
            [
              text('Unit', (row) => row.label),
              text('Product', (row) => row.product),
              text('Kind', (row) => row.kind),
              number('Work orders', (row) => Number(row.orders)),
              number(`Cost (${c.currency})`, (row) => row.cost?.toFixed(2) ?? '0.00'),
              number('Hours out of service', (row) => row.hours?.toFixed(1) ?? '0.0'),
            ],
            rows,
          );
        });
      case 'collections': {
        const summary = await this.finance.summary(principal, {
          from: query.from,
          to: query.to,
          ...(query.branchId ? { branchId: query.branchId } : {}),
        });
        type Row = (typeof summary.collections.byDay)[number];
        return file<Row>(
          [
            text('Date', (row) => row.date),
            number(`Collected (${summary.currency})`, (row) => row.amount),
          ],
          summary.collections.byDay,
        );
      }
      case 'overdue':
        return this.reports.scoped(principal, query, async (tx, c) => {
          const rows = await this.reports.overdueNow(tx, c, now, REPORT_EXPORT_MAX_ROWS);
          type Row = (typeof rows)[number];
          return file<Row>(
            [
              text('Booking', (row) => row.reference),
              text('Customer', (row) => row.customerName),
              text('Branch', (row) => row.branchName),
              text('Due (UTC)', (row) => row.dueAt),
              number('Hours late', (row) => row.hoursLate),
            ],
            rows,
          );
        });
    }
  }
}
