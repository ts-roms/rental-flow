import { Module } from '@nestjs/common';
import { InvitationsService } from './application/invitations.service.js';
import { MembersService } from './application/members.service.js';
import { RolesService } from './application/roles.service.js';
import {
  InvitationsController,
  MembersController,
  RolesController,
} from './http/access.controller.js';
import { AccessRepository } from './infrastructure/access.repository.js';

@Module({
  controllers: [MembersController, InvitationsController, RolesController],
  providers: [MembersService, InvitationsService, RolesService, AccessRepository],
})
export class AccessModule {}
