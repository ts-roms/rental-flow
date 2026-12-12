import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { BillingOverview, InvoiceInfo, PlanInfo, PricingNotice } from '@rentflow/types';
import {
  changePlanSchema,
  extraCategoriesSchema,
  type ChangePlanInput,
  type ExtraCategoriesInput,
} from '@rentflow/validation';
import type { Principal } from '../../../common/http/request-context.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import {
  AllowInactiveSubscription,
  CloudOnly,
  CurrentPrincipal,
  Public,
  RateLimit,
  RequirePermissions,
} from '../../../common/security/decorators.js';
import { BillingService } from '../application/billing.service.js';

const CHANGES = { name: 'billing-change', by: 'user', limit: 20, windowSeconds: 3600 } as const;

const PRICING = { name: 'public-plans', by: 'ip', limit: 120, windowSeconds: 60 } as const;

@ApiTags('Public site')
@CloudOnly()
@Controller('public/plans')
export class PublicPlansController {
  constructor(private readonly billing: BillingService) {}

  @Get()
  @Public()
  @RateLimit(PRICING)
  @ApiOperation({ summary: 'The plans offered to new businesses, for the pricing page.' })
  list(): Promise<PlanInfo[]> {
    return this.billing.publicPlans();
  }

  @Get('notice')
  @Public()
  @RateLimit(PRICING)
  @ApiOperation({ summary: 'Whether the plan prices shown are demo prices.' })
  notice(): Promise<PricingNotice> {
    return this.billing.pricingNotice();
  }
}

@ApiTags('Billing')
@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get()
  @RequirePermissions('billing.read')
  @ApiOperation({ summary: 'Subscription, limits, usage, and outstanding balance.' })
  overview(): Promise<BillingOverview> {
    return this.billing.overview();
  }

  @Get('plans')
  @CloudOnly()
  @RequirePermissions('billing.read')
  @ApiOperation({ summary: 'Plans the business can choose.' })
  plans(): Promise<PlanInfo[]> {
    return this.billing.plans();
  }

  @Get('invoices')
  @CloudOnly()
  @RequirePermissions('billing.read')
  @ApiOperation({ summary: 'Subscription invoices of the business, newest first.' })
  invoices(): Promise<InvoiceInfo[]> {
    return this.billing.invoices();
  }

  @Post('change-plan')
  @CloudOnly()
  @HttpCode(200)
  @RequirePermissions('billing.manage')
  @AllowInactiveSubscription()
  @RateLimit(CHANGES)
  @ApiOperation({
    summary:
      'Change plan. An upgrade applies now and issues an invoice; a downgrade waits for the period end.',
  })
  changePlan(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(changePlanSchema)) body: ChangePlanInput,
  ): Promise<BillingOverview> {
    return this.billing.changePlan(principal, body);
  }

  @Post('extra-categories')
  @CloudOnly()
  @HttpCode(200)
  @RequirePermissions('billing.manage')
  @RateLimit(CHANGES)
  @ApiOperation({
    summary:
      'Set how many extra main categories are paid for. Adding applies now and, on a paid subscription, issues an invoice for the rest of the period.',
  })
  setExtraCategories(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(extraCategoriesSchema)) body: ExtraCategoriesInput,
  ): Promise<BillingOverview> {
    return this.billing.setExtraCategories(principal, body);
  }

  @Post('cancel-pending-change')
  @CloudOnly()
  @HttpCode(200)
  @RequirePermissions('billing.manage')
  @ApiOperation({ summary: 'Drop a downgrade that has not taken effect yet.' })
  cancelPendingChange(@CurrentPrincipal() principal: Principal): Promise<BillingOverview> {
    return this.billing.cancelPendingChange(principal);
  }

  @Post('cancel')
  @CloudOnly()
  @HttpCode(200)
  @RequirePermissions('billing.manage')
  @RateLimit(CHANGES)
  @ApiOperation({ summary: 'Stop renewal at the end of the current period.' })
  cancel(@CurrentPrincipal() principal: Principal): Promise<BillingOverview> {
    return this.billing.setCancel(principal, true);
  }

  @Post('resume')
  @CloudOnly()
  @HttpCode(200)
  @RequirePermissions('billing.manage')
  @ApiOperation({ summary: 'Undo a cancellation that has not taken effect yet.' })
  resume(@CurrentPrincipal() principal: Principal): Promise<BillingOverview> {
    return this.billing.setCancel(principal, false);
  }
}
