import { Controller, Get, VERSION_NEUTRAL } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { LivenessReport, ReadinessReport } from '@rentflow/types';
import {
  apiErrorBodySchema,
  livenessReportSchema,
  readinessReportSchema,
} from '@rentflow/validation';
import { envelopeOf, zodToOpenApi } from '../../../common/http/openapi.js';
import { Public } from '../../../common/security/decorators.js';
import { HealthService } from '../application/health.service.js';

@ApiTags('Health')
@Public()
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get('live')
  @ApiOperation({ summary: 'Liveness probe: the process is running.' })
  @ApiOkResponse({ schema: envelopeOf(livenessReportSchema) })
  live(): LivenessReport {
    return this.health.liveness();
  }

  @Get('ready')
  @ApiOperation({ summary: 'Readiness probe: the database and Redis are reachable.' })
  @ApiOkResponse({ schema: envelopeOf(readinessReportSchema) })
  @ApiServiceUnavailableResponse({ schema: zodToOpenApi(apiErrorBodySchema) })
  ready(): Promise<ReadinessReport> {
    return this.health.readiness();
  }
}
