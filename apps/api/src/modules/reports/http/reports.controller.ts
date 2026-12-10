import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { DashboardStats } from '@rentflow/types';
import {
  apiErrorBodySchema,
  dashboardStatsQuerySchema,
  dashboardStatsSchema,
  type DashboardStatsQuery,
} from '@rentflow/validation';
import { envelopeOf, zodToOpenApi } from '../../../common/http/openapi.js';
import type { Principal } from '../../../common/http/request-context.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import { CurrentPrincipal } from '../../../common/security/decorators.js';
import { DashboardStatsService } from '../application/dashboard-stats.service.js';

const DATE = { type: String, example: '2026-12-01' } as const;

@ApiTags('Reports')
@Controller('reports')
export class ReportsController {
  constructor(private readonly dashboard: DashboardStatsService) {}

  /*
   * No @RequirePermissions: the caller needs at least one of the permissions
   * below, not all of them, and sees only the sections those permissions cover.
   * The service enforces that, and refuses a caller who can read none.
   */
  @Get('dashboard')
  @ApiOperation({
    summary: 'Every figure on the business dashboard, in one answer.',
    description: [
      'Booking counts by status for the period and the previous period, pending bookings,',
      'open customer requests, active and overdue rentals, assets by status, the maintenance',
      'overview, and the finance summary for both periods.',
      '',
      'Each section needs the permission its own page needs: `bookings.read` (bookings and',
      'customer requests), `rentals.read`, `inventory.read`, `maintenance.read`,',
      '`finance.read`. Sections the caller cannot read are left out. A caller who can read',
      'none of them is refused. Branch-restricted members see only their branches.',
    ].join('\n'),
  })
  @ApiQuery({ name: 'from', ...DATE, description: 'First day of the period.' })
  @ApiQuery({ name: 'to', ...DATE, example: '2026-12-10', description: 'Last day, included.' })
  @ApiQuery({
    name: 'prevFrom',
    ...DATE,
    example: '2026-11-01',
    required: false,
    description: 'First day of the period to compare with. Give with `prevTo`, or leave both out.',
  })
  @ApiQuery({
    name: 'prevTo',
    ...DATE,
    example: '2026-11-10',
    required: false,
    description:
      'Last day of the period to compare with. Left out, the comparison is the same number of days just before `from`.',
  })
  @ApiOkResponse({ schema: envelopeOf(dashboardStatsSchema) })
  @ApiForbiddenResponse({
    description: 'No business is selected, or the caller can read none of the sections.',
    schema: zodToOpenApi(apiErrorBodySchema),
  })
  stats(
    @CurrentPrincipal() principal: Principal,
    @Query(new ZodValidationPipe(dashboardStatsQuerySchema)) query: DashboardStatsQuery,
  ): Promise<DashboardStats> {
    return this.dashboard.stats(principal, query);
  }
}
