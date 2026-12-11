import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  DownloadLink,
  MaintenanceOverview,
  MaintenancePhotoTicket,
  MaintenanceRequestInfo,
  MaintenanceScheduleInfo,
  UnitMaintenanceHistory,
  WorkOrderDetail,
} from '@rentflow/types';
import {
  idParamSchema,
  maintenanceCostSchema,
  maintenancePhotoSchema,
  maintenanceRequestCloseSchema,
  maintenanceRequestQuerySchema,
  maintenanceRequestSchema,
  maintenanceScheduleQuerySchema,
  maintenanceScheduleSchema,
  maintenanceScheduleUpdateSchema,
  unitHistoryQuerySchema,
  workOrderCancelSchema,
  workOrderCompleteSchema,
  workOrderQuerySchema,
  workOrderSchema,
  workOrderUpdateSchema,
  type MaintenanceCostInput,
  type MaintenancePhotoInput,
  type MaintenanceRequestCloseInput,
  type MaintenanceRequestInput,
  type MaintenanceRequestQuery,
  type MaintenanceScheduleInput,
  type MaintenanceScheduleQuery,
  type MaintenanceScheduleUpdateInput,
  type UnitHistoryQuery,
  type WorkOrderCancelInput,
  type WorkOrderCompleteInput,
  type WorkOrderInput,
  type WorkOrderQuery,
  type WorkOrderUpdateInput,
} from '@rentflow/validation';
import type { Principal } from '../../../common/http/request-context.js';
import { withMeta } from '../../../common/http/response-envelope.interceptor.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  RateLimit,
  RequireFeature,
  RequirePermissions,
} from '../../../common/security/decorators.js';
import { MaintenancePhotosService } from '../application/maintenance-photos.service.js';
import { MaintenanceSchedulesService } from '../application/maintenance-schedules.service.js';
import { MaintenanceService } from '../application/maintenance.service.js';

const id = () => new ZodValidationPipe(idParamSchema);
const HOUR = 60 * 60;

@ApiTags('Maintenance')
@Controller('maintenance')
@RequireFeature('maintenance')
export class MaintenanceController {
  constructor(
    private readonly maintenance: MaintenanceService,
    private readonly schedules: MaintenanceSchedulesService,
    private readonly photos: MaintenancePhotosService,
  ) {}

  @Get('overview')
  @RequirePermissions('maintenance.read')
  @ApiOperation({
    summary: 'Counts of open maintenance, units out of service, and this month’s cost.',
  })
  overview(@CurrentPrincipal() principal: Principal): Promise<MaintenanceOverview> {
    return this.maintenance.overview(principal);
  }

  @Get('history')
  @RequirePermissions('maintenance.read')
  @ApiOperation({ summary: 'Everything done to one asset or resource, with cost and downtime.' })
  history(
    @CurrentPrincipal() principal: Principal,
    @Query(new ZodValidationPipe(unitHistoryQuerySchema)) query: UnitHistoryQuery,
  ): Promise<UnitMaintenanceHistory> {
    return this.maintenance.history(principal, query);
  }

  // --- Requests --------------------------------------------------------------------

  @Get('requests')
  @RequirePermissions('maintenance.read')
  @ApiOperation({ summary: 'Maintenance requests, newest first.' })
  async listRequests(
    @CurrentPrincipal() principal: Principal,
    @Query(new ZodValidationPipe(maintenanceRequestQuerySchema)) query: MaintenanceRequestQuery,
  ) {
    const { items, pagination } = await this.maintenance.listRequests(principal, query);
    return withMeta(items, { pagination });
  }

  @Post('requests')
  @RequirePermissions('maintenance.manage')
  @ApiOperation({
    summary: 'Report a problem with an asset or resource, or raise one from a damage report.',
  })
  createRequest(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(maintenanceRequestSchema)) input: MaintenanceRequestInput,
  ): Promise<MaintenanceRequestInfo> {
    return this.maintenance.createRequest(principal, input);
  }

  @Get('requests/:id')
  @RequirePermissions('maintenance.read')
  @ApiOperation({ summary: 'One maintenance request.' })
  getRequest(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) requestId: string,
  ): Promise<MaintenanceRequestInfo> {
    return this.maintenance.getRequest(principal, requestId);
  }

  @Post('requests/:id/close')
  @HttpCode(200)
  @RequirePermissions('maintenance.manage')
  @ApiOperation({ summary: 'Close a request as resolved or rejected.' })
  closeRequest(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) requestId: string,
    @Body(new ZodValidationPipe(maintenanceRequestCloseSchema)) input: MaintenanceRequestCloseInput,
  ): Promise<MaintenanceRequestInfo> {
    return this.maintenance.closeRequest(principal, requestId, input);
  }

  // --- Work orders -------------------------------------------------------------------

  @Get('work-orders')
  @RequirePermissions('maintenance.read')
  @ApiOperation({ summary: 'Work orders.' })
  async listWorkOrders(
    @CurrentPrincipal() principal: Principal,
    @Query(new ZodValidationPipe(workOrderQuerySchema)) query: WorkOrderQuery,
  ) {
    const { items, pagination } = await this.maintenance.listWorkOrders(principal, query);
    return withMeta(items, { pagination });
  }

  @Post('work-orders')
  @RequirePermissions('maintenance.manage')
  @ApiOperation({
    summary:
      'Plan work. Out-of-service work keeps its time out of booking, and is refused if the unit is booked then.',
  })
  createWorkOrder(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(workOrderSchema)) input: WorkOrderInput,
  ): Promise<WorkOrderDetail> {
    return this.maintenance.createWorkOrder(principal, input);
  }

  @Get('work-orders/:id')
  @RequirePermissions('maintenance.read')
  @ApiOperation({
    summary: 'One work order with costs, photographs, and upcoming bookings of the unit.',
  })
  getWorkOrder(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) orderId: string,
  ): Promise<WorkOrderDetail> {
    return this.maintenance.getWorkOrder(principal, orderId);
  }

  @Patch('work-orders/:id')
  @RequirePermissions('maintenance.manage')
  @ApiOperation({ summary: 'Change a work order that has not started.' })
  updateWorkOrder(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) orderId: string,
    @Body(new ZodValidationPipe(workOrderUpdateSchema)) input: WorkOrderUpdateInput,
  ): Promise<WorkOrderDetail> {
    return this.maintenance.updateWorkOrder(principal, orderId, input);
  }

  @Post('work-orders/:id/start')
  @HttpCode(200)
  @RequirePermissions('maintenance.manage')
  @ApiOperation({ summary: 'Start the work. A unit taken out of service is marked so.' })
  start(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) orderId: string,
  ): Promise<WorkOrderDetail> {
    return this.maintenance.startWorkOrder(principal, orderId);
  }

  @Post('work-orders/:id/complete')
  @HttpCode(200)
  @RequirePermissions('maintenance.manage')
  @ApiOperation({ summary: 'Finish the work and say what becomes of the unit.' })
  complete(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) orderId: string,
    @Body(new ZodValidationPipe(workOrderCompleteSchema)) input: WorkOrderCompleteInput,
  ): Promise<WorkOrderDetail> {
    return this.maintenance.completeWorkOrder(principal, orderId, input);
  }

  @Post('work-orders/:id/cancel')
  @HttpCode(200)
  @RequirePermissions('maintenance.manage')
  @ApiOperation({ summary: 'Cancel a work order that is not finished.' })
  cancel(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) orderId: string,
    @Body(new ZodValidationPipe(workOrderCancelSchema)) input: WorkOrderCancelInput,
  ): Promise<WorkOrderDetail> {
    return this.maintenance.cancelWorkOrder(principal, orderId, input);
  }

  @Post('work-orders/:id/costs')
  @RequirePermissions('maintenance.manage')
  @ApiOperation({ summary: 'Record an expense of the work.' })
  addCost(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) orderId: string,
    @Body(new ZodValidationPipe(maintenanceCostSchema)) input: MaintenanceCostInput,
  ): Promise<WorkOrderDetail> {
    return this.maintenance.addCost(principal, orderId, input);
  }

  @Delete('work-orders/:id/costs/:costId')
  @HttpCode(200)
  @RequirePermissions('maintenance.manage')
  @ApiOperation({ summary: 'Remove an expense entered by mistake.' })
  removeCost(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) orderId: string,
    @Param('costId', id()) costId: string,
  ): Promise<WorkOrderDetail> {
    return this.maintenance.removeCost(principal, orderId, costId);
  }

  // --- Photographs -------------------------------------------------------------------

  @Post('work-orders/:id/photos')
  @RequirePermissions('maintenance.manage')
  @RateLimit({ name: 'maintenance-photo', by: 'user', limit: 120, windowSeconds: HOUR })
  @ApiOperation({
    summary: 'Reserve a place for a before or after photograph; returns an upload link.',
  })
  requestPhoto(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) orderId: string,
    @Body(new ZodValidationPipe(maintenancePhotoSchema)) input: MaintenancePhotoInput,
  ): Promise<MaintenancePhotoTicket> {
    return this.photos.requestUpload(principal, orderId, input);
  }

  @Post('work-orders/:id/photos/:photoId/complete')
  @HttpCode(200)
  @RequirePermissions('maintenance.manage')
  @ApiOperation({ summary: 'Confirm that the photograph arrived.' })
  completePhoto(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) orderId: string,
    @Param('photoId', id()) photoId: string,
  ): Promise<WorkOrderDetail> {
    return this.photos.complete(principal, orderId, photoId);
  }

  @Post('work-orders/:id/photos/:photoId/view')
  @HttpCode(200)
  @RequirePermissions('maintenance.read')
  @ApiOperation({ summary: 'A short-lived link that shows the photograph.' })
  viewPhoto(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) orderId: string,
    @Param('photoId', id()) photoId: string,
  ): Promise<DownloadLink> {
    return this.photos.view(principal, orderId, photoId);
  }

  @Delete('work-orders/:id/photos/:photoId')
  @HttpCode(200)
  @RequirePermissions('maintenance.manage')
  @ApiOperation({ summary: 'Remove a photograph.' })
  removePhoto(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) orderId: string,
    @Param('photoId', id()) photoId: string,
  ): Promise<WorkOrderDetail> {
    return this.photos.remove(principal, orderId, photoId);
  }

  // --- Preventive schedules ----------------------------------------------------------

  @Get('schedules')
  @RequirePermissions('maintenance.read')
  @ApiOperation({ summary: 'Preventive maintenance schedules.' })
  listSchedules(
    @CurrentPrincipal() principal: Principal,
    @Query(new ZodValidationPipe(maintenanceScheduleQuerySchema)) query: MaintenanceScheduleQuery,
  ): Promise<MaintenanceScheduleInfo[]> {
    return this.schedules.list(principal, query);
  }

  @Post('schedules')
  @RequirePermissions('maintenance.manage')
  @ApiOperation({ summary: 'Set up maintenance that comes round every so many days.' })
  createSchedule(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(maintenanceScheduleSchema)) input: MaintenanceScheduleInput,
  ): Promise<MaintenanceScheduleInfo> {
    return this.schedules.create(principal, input);
  }

  @Patch('schedules/:id')
  @RequirePermissions('maintenance.manage')
  @ApiOperation({ summary: 'Change a schedule, or switch it off.' })
  updateSchedule(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) scheduleId: string,
    @Body(new ZodValidationPipe(maintenanceScheduleUpdateSchema))
    input: MaintenanceScheduleUpdateInput,
  ): Promise<MaintenanceScheduleInfo> {
    return this.schedules.update(principal, scheduleId, input);
  }

  @Delete('schedules/:id')
  @HttpCode(204)
  @RequirePermissions('maintenance.manage')
  @ApiOperation({ summary: 'Remove a schedule. Work orders it raised are kept.' })
  removeSchedule(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) scheduleId: string,
  ): Promise<void> {
    return this.schedules.remove(principal, scheduleId);
  }

  @Post('schedules/:id/raise')
  @RequirePermissions('maintenance.manage')
  @ApiOperation({ summary: 'Raise the schedule’s next work order now.' })
  raise(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) scheduleId: string,
  ): Promise<WorkOrderDetail> {
    return this.schedules.raise(principal, scheduleId);
  }
}
