import { Module } from '@nestjs/common';
import { MaintenancePhotosService } from './application/maintenance-photos.service.js';
import { MaintenanceSchedulesService } from './application/maintenance-schedules.service.js';
import { MaintenanceService } from './application/maintenance.service.js';
import { MaintenanceController } from './http/maintenance.controller.js';

/**
 * Maintenance requests, work orders, preventive schedules, costs and
 * photographs. Storage, audit, entitlements and notifications are global.
 */
@Module({
  controllers: [MaintenanceController],
  providers: [MaintenanceService, MaintenanceSchedulesService, MaintenancePhotosService],
  exports: [MaintenanceService],
})
export class MaintenanceModule {}
