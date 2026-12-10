import { Controller, Get, Query, Res } from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type {
  AnalyticsReport,
  BookingsReport,
  CustomersReport,
  DashboardMetrics,
  DashboardStats,
  FinancialReport,
  InventoryReport,
  MaintenanceReport,
  RentalsReport,
} from '@rentflow/types';
import {
  apiErrorBodySchema,
  dashboardStatsQuerySchema,
  dashboardStatsSchema,
  reportExportQuerySchema,
  reportQuerySchema,
  type DashboardStatsQuery,
  type ReportExportQuery,
  type ReportQuery,
} from '@rentflow/validation';
import type { Response } from 'express';
import { envelopeOf, zodToOpenApi } from '../../../common/http/openapi.js';
import type { Principal } from '../../../common/http/request-context.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  RateLimit,
  RequireFeature,
  RequirePermissions,
} from '../../../common/security/decorators.js';
import { DashboardStatsService } from '../application/dashboard-stats.service.js';
import { ReportExportService } from '../application/report-export.service.js';
import { ReportsService } from '../application/reports.service.js';

const DATE = { type: String, example: '2026-12-01' } as const;
const filters = () => new ZodValidationPipe(reportQuerySchema);

/**
 * Reports. The business always comes from the session. Each report needs
 * `reports.read` and the permission for the records it is counted from, so a
 * report never shows more than the screens it summarises.
 */
@ApiTags('Reports')
@Controller('reports')
export class ReportsController {
  constructor(
    private readonly dashboardStats: DashboardStatsService,
    private readonly reports: ReportsService,
    private readonly exports: ReportExportService,
  ) {}

  /*
   * No @RequirePermissions: the caller needs at least one of the permissions
   * below, not all of them, and sees only the sections those permissions cover.
   * The service enforces that, and refuses a caller who can read none.
   */
  @Get('dashboard')
  @ApiOperation({
    summary: 'Every figure on the business dashboard, in one answer.',
    description: [
      'Booking counts by status for the period and the previous period, pending bookings,',
      'open customer requests, active and overdue rentals, assets by status, the maintenance',
      'overview, and the finance summary for both periods.',
      '',
      'Each section needs the permission its own page needs: `bookings.read` (bookings and',
      'customer requests), `rentals.read`, `inventory.read`, `maintenance.read`,',
      '`finance.read`. Sections the caller cannot read are left out. A caller who can read',
      'none of them is refused. Branch-restricted members see only their branches.',
    ].join('\n'),
  })
  @ApiQuery({ name: 'from', ...DATE, description: 'First day of the period.' })
  @ApiQuery({ name: 'to', ...DATE, example: '2026-12-10', description: 'Last day, included.' })
  @ApiQuery({
    name: 'prevFrom',
    ...DATE,
    example: '2026-11-01',
    required: false,
    description: 'First day of the period to compare with. Give with `prevTo`, or leave both out.',
  })
  @ApiQuery({
    name: 'prevTo',
    ...DATE,
    example: '2026-11-10',
    required: false,
    description:
      'Last day of the period to compare with. Left out, the comparison is the same number of days just before `from`.',
  })
  @ApiOkResponse({ schema: envelopeOf(dashboardStatsSchema) })
  @ApiForbiddenResponse({
    description: 'No business is selected, or the caller can read none of the sections.',
    schema: zodToOpenApi(apiErrorBodySchema),
  })
  stats(
    @CurrentPrincipal() principal: Principal,
    @Query(new ZodValidationPipe(dashboardStatsQuerySchema)) query: DashboardStatsQuery,
  ): Promise<DashboardStats> {
    return this.dashboardStats.stats(principal, query);
  }

  @Get('dashboard/metrics')
  @RequirePermissions('tenant.read')
  @ApiOperation({
    summary: 'Today at a glance. Each block is null without access to its records.',
  })
  dashboard(@CurrentPrincipal() principal: Principal): Promise<DashboardMetrics> {
    return this.reports.dashboard(principal);
  }

  @Get('bookings')
  @RequirePermissions('reports.read', 'bookings.read')
  @ApiOperation({ summary: 'Bookings created in a period: status, channel, value, cancellations.' })
  bookings(
    @CurrentPrincipal() principal: Principal,
    @Query(filters()) query: ReportQuery,
  ): Promise<BookingsReport> {
    return this.reports.bookings(principal, query);
  }

  @Get('rentals')
  @RequirePermissions('reports.read', 'rentals.read')
  @ApiOperation({ summary: 'Hand-overs, returns, late returns and what is overdue now.' })
  rentals(
    @CurrentPrincipal() principal: Principal,
    @Query(filters()) query: ReportQuery,
  ): Promise<RentalsReport> {
    return this.reports.rentals(principal, query);
  }

  @Get('inventory')
  @RequirePermissions('reports.read', 'inventory.read')
  @ApiOperation({ summary: 'Units by status and how much each product was used.' })
  inventory(
    @CurrentPrincipal() principal: Principal,
    @Query(filters()) query: ReportQuery,
  ): Promise<InventoryReport> {
    return this.reports.inventory(principal, query);
  }

  @Get('maintenance')
  @RequirePermissions('reports.read', 'maintenance.read')
  @ApiOperation({ summary: 'Maintenance work, cost and downtime.' })
  maintenance(
    @CurrentPrincipal() principal: Principal,
    @Query(filters()) query: ReportQuery,
  ): Promise<MaintenanceReport> {
    return this.reports.maintenance(principal, query);
  }

  @Get('customers')
  @RequirePermissions('reports.read', 'customers.read', 'bookings.read')
  @ApiOperation({ summary: 'New, active and returning customers, and who booked most.' })
  customers(
    @CurrentPrincipal() principal: Principal,
    @Query(filters()) query: ReportQuery,
  ): Promise<CustomersReport> {
    return this.reports.customers(principal, query);
  }

  @Get('financial')
  @RequirePermissions('reports.read', 'finance.read')
  @ApiOperation({
    summary: 'Collections, income, tax, deposits, refunds, discounts and penalties, by branch.',
  })
  financial(
    @CurrentPrincipal() principal: Principal,
    @Query(filters()) query: ReportQuery,
  ): Promise<FinancialReport> {
    return this.reports.financial(principal, query);
  }

  @Get('analytics')
  @RequireFeature('advanced_reports')
  @RequirePermissions('reports.read', 'bookings.read', 'inventory.read')
  @ApiOperation({
    summary:
      'Best and least used products, peak times, demand, retention. Needs a plan with advanced reports.',
  })
  analytics(
    @CurrentPrincipal() principal: Principal,
    @Query(filters()) query: ReportQuery,
  ): Promise<AnalyticsReport> {
    return this.reports.analytics(principal, query);
  }

  @Get('export')
  @RequirePermissions('reports.read')
  @RateLimit({ name: 'report-export', by: 'user', limit: 30, windowSeconds: 600 })
  @ApiProduces('text/csv')
  @ApiOperation({ summary: 'One report table as a CSV file. Each download is recorded.' })
  async export(
    @CurrentPrincipal() principal: Principal,
    @Query(new ZodValidationPipe(reportExportQuerySchema)) query: ReportExportQuery,
    @Res() response: Response,
  ): Promise<void> {
    const file = await this.exports.export(principal, query);
    response
      .status(200)
      .setHeader('Content-Type', 'text/csv; charset=utf-8')
      .setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`)
      .setHeader('Cache-Control', 'no-store')
      .send(file.content);
  }
}
