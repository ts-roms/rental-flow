import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { DeploymentMode } from '@rentflow/types';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import { Public, RateLimit } from '../../../common/security/decorators.js';

const READS = { name: 'deployment', by: 'ip', limit: 120, windowSeconds: 60 } as const;

@ApiTags('System')
@Controller('deployment')
export class DeploymentController {
  constructor(@Inject(ENV) private readonly env: ApiEnv) {}

  @Get()
  @Public()
  @RateLimit(READS)
  @ApiOperation({
    summary:
      'Whether this is the hosted service or a self-hosted installation, so the sign-in page knows whether to offer sign-up.',
  })
  mode(): { mode: DeploymentMode } {
    // Nothing about the licence: this is readable without signing in.
    return { mode: this.env.DEPLOYMENT_MODE };
  }
}
