import { Module } from '@nestjs/common';
import { PlatformAuditService } from './application/platform-audit.service.js';
import { PlatformBillingService } from './application/platform-billing.service.js';
import { PlatformTenantsService } from './application/platform-tenants.service.js';
import { PlatformController } from './http/platform.controller.js';

@Module({
  controllers: [PlatformController],
  providers: [PlatformTenantsService, PlatformBillingService, PlatformAuditService],
})
export class PlatformModule {}
