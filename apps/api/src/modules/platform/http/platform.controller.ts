import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  BillingCycleResult,
  InvoiceInfo,
  PlanInfo,
  PlatformDashboard,
  PlatformSettings,
  PlatformTenantDetail,
} from '@rentflow/types';
import {
  adminSubscriptionSchema,
  idParamSchema,
  planSchema,
  platformAuditQuerySchema,
  platformInvoiceQuerySchema,
  platformSettingsSchema,
  platformTenantQuerySchema,
  recordPaymentSchema,
  suspendTenantSchema,
  voidInvoiceSchema,
  type AdminSubscriptionInput,
  type PlanInput,
  type PlatformAuditQuery,
  type PlatformInvoiceQuery,
  type PlatformSettingsInput,
  type PlatformTenantQuery,
  type RecordPaymentInput,
  type SuspendTenantInput,
  type VoidInvoiceInput,
} from '@rentflow/validation';
import type { ZodType } from 'zod';
import type { Principal } from '../../../common/http/request-context.js';
import { withMeta } from '../../../common/http/response-envelope.interceptor.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import {
  CloudOnly,
  CurrentPrincipal,
  PlatformAdminOnly,
} from '../../../common/security/decorators.js';
import { PlatformAuditService } from '../application/platform-audit.service.js';
import { PlatformBillingService } from '../application/platform-billing.service.js';
import { PlatformTenantsService } from '../application/platform-tenants.service.js';

const id = () => new ZodValidationPipe(idParamSchema);
const body = <S extends ZodType>(schema: S) => new ZodValidationPipe(schema);

/**
 * Platform administration. The class-level guard means a route added here is
 * closed to everyone but platform administrators unless someone removes it.
 */
@ApiTags('Platform administration')
@PlatformAdminOnly()
@Controller('platform')
export class PlatformController {
  constructor(
    private readonly tenants: PlatformTenantsService,
    private readonly billing: PlatformBillingService,
    private readonly audit: PlatformAuditService,
  ) {}

  @Get('dashboard')
  @ApiOperation({ summary: 'Counts and totals across the platform.' })
  dashboard(): Promise<PlatformDashboard> {
    return this.billing.dashboard();
  }

  // --- Tenants ---------------------------------------------------------------

  @Get('tenants')
  @ApiOperation({ summary: 'Businesses, newest first.' })
  async listTenants(
    @Query(new ZodValidationPipe(platformTenantQuerySchema)) query: PlatformTenantQuery,
  ) {
    const { items, pagination } = await this.tenants.list(query);
    return withMeta(items, { pagination });
  }

  @Get('tenants/:id')
  @ApiOperation({ summary: 'One business with its subscription, usage, and recent invoices.' })
  tenant(@Param('id', id()) tenantId: string): Promise<PlatformTenantDetail> {
    return this.tenants.get(tenantId);
  }

  @Post('tenants/:id/approve')
  @CloudOnly()
  @HttpCode(200)
  @ApiOperation({ summary: 'Approve a business that is waiting.' })
  approve(@Param('id', id()) tenantId: string): Promise<PlatformTenantDetail> {
    return this.tenants.approve(tenantId);
  }

  @Post('tenants/:id/suspend')
  @HttpCode(200)
  @ApiOperation({ summary: 'Suspend an active business. Its members lose access at once.' })
  suspend(
    @Param('id', id()) tenantId: string,
    @Body(body(suspendTenantSchema)) input: SuspendTenantInput,
  ): Promise<PlatformTenantDetail> {
    return this.tenants.suspend(tenantId, input.reason);
  }

  @Post('tenants/:id/reactivate')
  @HttpCode(200)
  @ApiOperation({ summary: 'Restore a suspended business.' })
  reactivate(@Param('id', id()) tenantId: string): Promise<PlatformTenantDetail> {
    return this.tenants.reactivate(tenantId);
  }

  @Post('tenants/:id/archive')
  @HttpCode(200)
  @ApiOperation({ summary: 'Archive a business: locked out until restored, data kept.' })
  archive(@Param('id', id()) tenantId: string): Promise<PlatformTenantDetail> {
    return this.tenants.archive(tenantId);
  }

  @Post('tenants/:id/restore')
  @HttpCode(200)
  @ApiOperation({ summary: 'Bring an archived business back.' })
  restore(@Param('id', id()) tenantId: string): Promise<PlatformTenantDetail> {
    return this.tenants.restore(tenantId);
  }

  @Put('tenants/:id/subscription')
  @CloudOnly()
  @ApiOperation({ summary: "Set a business's plan, interval, extras, and trial end directly." })
  setSubscription(
    @Param('id', id()) tenantId: string,
    @Body(body(adminSubscriptionSchema)) input: AdminSubscriptionInput,
  ): Promise<PlatformTenantDetail> {
    return this.tenants.setSubscription(tenantId, input);
  }

  // --- Plans -----------------------------------------------------------------

  @Get('plans')
  @CloudOnly()
  @ApiOperation({ summary: 'Every plan, including hidden and inactive ones.' })
  plans(): Promise<PlanInfo[]> {
    return this.billing.listPlans();
  }

  @Post('plans')
  @CloudOnly()
  @ApiOperation({ summary: 'Create a plan.' })
  createPlan(@Body(body(planSchema)) input: PlanInput): Promise<PlanInfo> {
    return this.billing.createPlan(input);
  }

  @Put('plans/:id')
  @CloudOnly()
  @ApiOperation({ summary: 'Change a plan. Its key cannot change.' })
  updatePlan(
    @Param('id', id()) planId: string,
    @Body(body(planSchema)) input: PlanInput,
  ): Promise<PlanInfo> {
    return this.billing.updatePlan(planId, input);
  }

  // --- Invoices ----------------------------------------------------------------

  @Get('invoices')
  @CloudOnly()
  @ApiOperation({ summary: 'Subscription invoices across businesses.' })
  async invoices(
    @Query(new ZodValidationPipe(platformInvoiceQuerySchema)) query: PlatformInvoiceQuery,
  ) {
    const { items, pagination } = await this.billing.listInvoices(query);
    return withMeta(items, { pagination });
  }

  @Post('invoices/:id/payments')
  @CloudOnly()
  @HttpCode(200)
  @ApiOperation({ summary: 'Record a payment received for an invoice. Idempotent by key.' })
  recordPayment(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) invoiceId: string,
    @Body(body(recordPaymentSchema)) input: RecordPaymentInput,
  ): Promise<InvoiceInfo> {
    return this.billing.recordPayment(principal, invoiceId, input);
  }

  @Post('invoices/:id/void')
  @CloudOnly()
  @HttpCode(200)
  @ApiOperation({ summary: 'Void an open invoice that has received no payment.' })
  voidInvoice(
    @Param('id', id()) invoiceId: string,
    @Body(body(voidInvoiceSchema)) input: VoidInvoiceInput,
  ): Promise<InvoiceInfo> {
    return this.billing.voidInvoice(invoiceId, input);
  }

  // --- Settings, audit, billing cycle --------------------------------------------

  @Get('settings')
  @ApiOperation({ summary: 'Platform-wide settings.' })
  settings(): Promise<PlatformSettings> {
    return this.billing.settings();
  }

  @Put('settings')
  @ApiOperation({ summary: 'Replace platform-wide settings.' })
  updateSettings(
    @Body(body(platformSettingsSchema)) input: PlatformSettingsInput,
  ): Promise<PlatformSettings> {
    return this.billing.updateSettings(input);
  }

  @Get('audit-logs')
  @ApiOperation({ summary: 'Audit log across every business and the platform.' })
  async auditLogs(
    @Query(new ZodValidationPipe(platformAuditQuerySchema)) query: PlatformAuditQuery,
  ) {
    const { items, pagination } = await this.audit.list(query);
    return withMeta(items, { pagination });
  }

  @Post('billing/run-cycle')
  @CloudOnly()
  @HttpCode(200)
  @ApiOperation({ summary: 'Run renewals, overdue marking, and expiry now.' })
  runCycle(): Promise<BillingCycleResult> {
    return this.billing.runCycle();
  }
}
