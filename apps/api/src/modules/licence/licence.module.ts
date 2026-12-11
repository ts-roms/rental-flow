import { Global, Module } from '@nestjs/common';
import { LicenceService } from './application/licence.service.js';
import { DeploymentController } from './http/deployment.controller.js';
import { LicenceController } from './http/licence.controller.js';

/** Global: the session resolver reports the licence state to every signed-in person. */
@Global()
@Module({
  controllers: [LicenceController, DeploymentController],
  providers: [LicenceService],
  exports: [LicenceService],
})
export class LicenceModule {}
