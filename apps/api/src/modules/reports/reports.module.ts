import { Module } from '@nestjs/common';
import { MaintenanceModule } from '../maintenance/maintenance.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { StorefrontModule } from '../storefront/storefront.module.js';
import { DashboardStatsService } from './application/dashboard-stats.service.js';
import { ReportExportService } from './application/report-export.service.js';
import { ReportsService } from './application/reports.service.js';
import { ReportsController } from './http/reports.controller.js';

/**
 * Read-only figures drawn from several domains at once: the dashboard,
 * operational, financial and analytics reports, and CSV files. It owns no
 * records: where another module already works a figure out, its service is used.
 */
@Module({
  imports: [PaymentsModule, MaintenanceModule, StorefrontModule],
  controllers: [ReportsController],
  providers: [DashboardStatsService, ReportsService, ReportExportService],
  exports: [ReportsService],
})
export class ReportsModule {}
