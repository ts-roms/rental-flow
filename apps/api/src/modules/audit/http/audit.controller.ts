import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { auditQuerySchema, type AuditQuery } from '@rentflow/validation';
import { withMeta } from '../../../common/http/response-envelope.interceptor.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import { RequireFeature, RequirePermissions } from '../../../common/security/decorators.js';
import { AuditService } from '../application/audit.service.js';

@ApiTags('Audit')
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('audit.read')
  @RequireFeature('audit_log')
  @ApiOperation({ summary: 'Audit log of the current business, newest first.' })
  async list(@Query(new ZodValidationPipe(auditQuerySchema)) query: AuditQuery) {
    const { items, pagination } = await this.audit.list(query);
    return withMeta(items, { pagination });
  }
}
