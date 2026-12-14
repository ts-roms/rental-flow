import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { BranchInfo, BusinessProfile, HolidayInfo, SignInRules } from '@rentflow/types';
import {
  branchSchema,
  createHolidaySchema,
  idParamSchema,
  updateBranchStatusSchema,
  updateBusinessProfileSchema,
  type BranchInput,
  type CreateHolidayInput,
  type UpdateBranchStatusInput,
  type UpdateBusinessProfileInput,
  signInRulesSchema,
  type SignInRulesInput,
} from '@rentflow/validation';
import type { Principal } from '../../../common/http/request-context.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import { CurrentPrincipal, RequirePermissions } from '../../../common/security/decorators.js';
import { BranchesService } from '../application/branches.service.js';
import { BusinessService } from '../application/business.service.js';

const id = () => new ZodValidationPipe(idParamSchema);

@ApiTags('Business settings')
@Controller('business')
export class BusinessController {
  constructor(private readonly business: BusinessService) {}

  @Get()
  @RequirePermissions('settings.read')
  @ApiOperation({ summary: 'Profile, regional and tax settings, hours, and policies.' })
  get(): Promise<BusinessProfile> {
    return this.business.get();
  }

  @Put()
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Replace the business profile and settings.' })
  update(
    @Body(new ZodValidationPipe(updateBusinessProfileSchema)) body: UpdateBusinessProfileInput,
  ): Promise<BusinessProfile> {
    return this.business.update(body);
  }

  @Get('sign-in-rules')
  @RequirePermissions('settings.read')
  @ApiOperation({ summary: 'How staff stay signed in: one session each, and the idle time-out.' })
  signInRules(): Promise<SignInRules> {
    return this.business.signInRules();
  }

  @Put('sign-in-rules')
  @RequirePermissions('settings.manage')
  @ApiOperation({
    summary:
      'Change how staff stay signed in. Customers on the public site are not affected. Open sessions are not ended.',
  })
  updateSignInRules(
    @Body(new ZodValidationPipe(signInRulesSchema)) body: SignInRulesInput,
  ): Promise<SignInRules> {
    return this.business.updateSignInRules(body);
  }

  @Get('holidays')
  @RequirePermissions('settings.read')
  @ApiOperation({ summary: 'Days the business is closed.' })
  holidays(): Promise<HolidayInfo[]> {
    return this.business.listHolidays();
  }

  @Post('holidays')
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Add a holiday for every branch or for one.' })
  createHoliday(
    @Body(new ZodValidationPipe(createHolidaySchema)) body: CreateHolidayInput,
  ): Promise<HolidayInfo> {
    return this.business.createHoliday(body);
  }

  @Delete('holidays/:id')
  @HttpCode(204)
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Remove a holiday.' })
  removeHoliday(@Param('id', id()) holidayId: string): Promise<void> {
    return this.business.removeHoliday(holidayId);
  }
}

@ApiTags('Branches')
@Controller('branches')
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @Get()
  @RequirePermissions('branches.read')
  @ApiOperation({ summary: 'Branches the caller can see.' })
  list(@CurrentPrincipal() principal: Principal): Promise<BranchInfo[]> {
    return this.branches.list(principal);
  }

  @Post()
  @RequirePermissions('branches.manage')
  @ApiOperation({ summary: 'Create a branch, if the plan allows another.' })
  create(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(branchSchema)) body: BranchInput,
  ): Promise<BranchInfo> {
    return this.branches.create(principal, body);
  }

  @Put(':id')
  @RequirePermissions('branches.manage')
  @ApiOperation({ summary: 'Change a branch.' })
  update(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) branchId: string,
    @Body(new ZodValidationPipe(branchSchema)) body: BranchInput,
  ): Promise<BranchInfo> {
    return this.branches.update(principal, branchId, body);
  }

  @Patch(':id/status')
  @RequirePermissions('branches.manage')
  @ApiOperation({ summary: 'Activate or deactivate a branch.' })
  updateStatus(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) branchId: string,
    @Body(new ZodValidationPipe(updateBranchStatusSchema)) body: UpdateBranchStatusInput,
  ): Promise<BranchInfo> {
    return this.branches.updateStatus(principal, branchId, body);
  }

  @Post(':id/default')
  @HttpCode(200)
  @RequirePermissions('branches.manage')
  @ApiOperation({ summary: 'Make this the default branch.' })
  makeDefault(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) branchId: string,
  ): Promise<BranchInfo> {
    return this.branches.makeDefault(principal, branchId);
  }
}
