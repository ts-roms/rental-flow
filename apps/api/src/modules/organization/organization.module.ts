import { Module } from '@nestjs/common';
import { BranchesService } from './application/branches.service.js';
import { BusinessService } from './application/business.service.js';
import { BranchesController, BusinessController } from './http/organization.controller.js';

@Module({
  controllers: [BusinessController, BranchesController],
  providers: [BusinessService, BranchesService],
})
export class OrganizationModule {}
