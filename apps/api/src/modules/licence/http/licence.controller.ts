import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { LicenceStatus } from '@rentflow/types';
import { installLicenceSchema, type InstallLicenceInput } from '@rentflow/validation';
import type { Principal } from '../../../common/http/request-context.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  OnPremisesOnly,
  PlatformAdminOnly,
  RateLimit,
} from '../../../common/security/decorators.js';
import { LicenceService } from '../application/licence.service.js';

const INSTALLS = { name: 'licence-install', by: 'user', limit: 20, windowSeconds: 3600 } as const;

/** The installation's licence. Exists only on a customer's own server. */
@ApiTags('Platform administration')
@PlatformAdminOnly()
@OnPremisesOnly()
@Controller('platform/licence')
export class LicenceController {
  constructor(private readonly licence: LicenceService) {}

  @Get()
  @ApiOperation({ summary: 'The installed licence, its state, and usage against its limits.' })
  status(): Promise<LicenceStatus> {
    return this.licence.status();
  }

  @Post()
  @HttpCode(200)
  @RateLimit(INSTALLS)
  @ApiOperation({ summary: 'Install a licence file. It replaces the current one.' })
  install(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(installLicenceSchema)) body: InstallLicenceInput,
  ): Promise<LicenceStatus> {
    return this.licence.install(body.licence, { userId: principal.userId, label: principal.email });
  }
}
