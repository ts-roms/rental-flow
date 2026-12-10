import { Global, Module } from '@nestjs/common';
import { AuditService } from './application/audit.service.js';
import { AuditController } from './http/audit.controller.js';

@Global()
@Module({
  controllers: [AuditController],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
