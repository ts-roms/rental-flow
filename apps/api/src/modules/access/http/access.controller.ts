import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { InvitationInfo, MemberInfo, PermissionInfo, RoleInfo } from '@rentflow/types';
import {
  createInvitationSchema,
  createRoleSchema,
  idParamSchema,
  updateMemberBranchesSchema,
  updateMemberRolesSchema,
  updateMemberStatusSchema,
  updateRolePermissionsSchema,
  updateRoleSchema,
  type CreateInvitationInput,
  type CreateRoleInput,
  type UpdateMemberBranchesInput,
  type UpdateMemberRolesInput,
  type UpdateMemberStatusInput,
  type UpdateRoleInput,
  type UpdateRolePermissionsInput,
} from '@rentflow/validation';
import type { Principal } from '../../../common/http/request-context.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  RequireFeature,
  RequirePermissions,
} from '../../../common/security/decorators.js';
import { InvitationsService } from '../application/invitations.service.js';
import { MembersService } from '../application/members.service.js';
import { RolesService } from '../application/roles.service.js';

const id = () => new ZodValidationPipe(idParamSchema);

@ApiTags('Members')
@Controller('members')
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Get()
  @RequirePermissions('members.read')
  @ApiOperation({ summary: 'People who belong to the current business.' })
  list(@CurrentPrincipal() principal: Principal): Promise<MemberInfo[]> {
    return this.members.list(principal);
  }

  @Put(':id/roles')
  @RequirePermissions('members.update')
  @ApiOperation({ summary: "Replace a member's roles." })
  updateRoles(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) memberId: string,
    @Body(new ZodValidationPipe(updateMemberRolesSchema)) body: UpdateMemberRolesInput,
  ): Promise<MemberInfo> {
    return this.members.updateRoles(principal, memberId, body);
  }

  @Put(':id/branches')
  @RequirePermissions('members.update')
  @ApiOperation({ summary: 'Restrict a member to branches. An empty list means every branch.' })
  updateBranches(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) memberId: string,
    @Body(new ZodValidationPipe(updateMemberBranchesSchema)) body: UpdateMemberBranchesInput,
  ): Promise<MemberInfo> {
    return this.members.updateBranches(principal, memberId, body);
  }

  @Patch(':id/status')
  @RequirePermissions('members.update')
  @ApiOperation({ summary: 'Suspend or reactivate a member.' })
  updateStatus(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) memberId: string,
    @Body(new ZodValidationPipe(updateMemberStatusSchema)) body: UpdateMemberStatusInput,
  ): Promise<MemberInfo> {
    return this.members.updateStatus(principal, memberId, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('members.remove')
  @ApiOperation({ summary: 'Remove a member from the business.' })
  remove(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) memberId: string,
  ): Promise<void> {
    return this.members.remove(principal, memberId);
  }
}

@ApiTags('Members')
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Get()
  @RequirePermissions('members.read')
  @ApiOperation({ summary: 'Invitations sent by the current business.' })
  list(): Promise<InvitationInfo[]> {
    return this.invitations.list();
  }

  @Post()
  @RequirePermissions('members.invite')
  @ApiOperation({ summary: 'Invite a person by email to join with a role.' })
  create(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(createInvitationSchema)) body: CreateInvitationInput,
  ): Promise<InvitationInfo> {
    return this.invitations.create(principal, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('members.invite')
  @ApiOperation({ summary: 'Revoke a pending invitation.' })
  revoke(@Param('id', id()) invitationId: string): Promise<void> {
    return this.invitations.revoke(invitationId);
  }
}

@ApiTags('Roles')
@Controller()
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get('permissions')
  @RequirePermissions('roles.read')
  @ApiOperation({ summary: 'Every permission that a role can contain.' })
  permissions(): PermissionInfo[] {
    return this.roles.permissions();
  }

  @Get('roles')
  @RequirePermissions('roles.read')
  @ApiOperation({ summary: 'Roles of the current business.' })
  list(): Promise<RoleInfo[]> {
    return this.roles.list();
  }

  @Post('roles')
  @RequirePermissions('roles.manage')
  @RequireFeature('custom_roles')
  @ApiOperation({ summary: 'Create a custom role.' })
  create(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(createRoleSchema)) body: CreateRoleInput,
  ): Promise<RoleInfo> {
    return this.roles.create(principal, body);
  }

  @Put('roles/:id')
  @RequirePermissions('roles.manage')
  @RequireFeature('custom_roles')
  @ApiOperation({ summary: 'Change a custom role.' })
  update(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) roleId: string,
    @Body(new ZodValidationPipe(updateRoleSchema)) body: UpdateRoleInput,
  ): Promise<RoleInfo> {
    return this.roles.update(principal, roleId, body);
  }

  @Put('roles/:id/permissions')
  @RequirePermissions('roles.manage')
  @ApiOperation({ summary: 'Change what a built-in role may do.' })
  updatePermissions(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) roleId: string,
    @Body(new ZodValidationPipe(updateRolePermissionsSchema)) body: UpdateRolePermissionsInput,
  ): Promise<RoleInfo> {
    return this.roles.updatePermissions(principal, roleId, body);
  }

  @Post('roles/:id/reset')
  @HttpCode(200)
  @RequirePermissions('roles.manage')
  @ApiOperation({ summary: 'Put a built-in role back to its default permissions.' })
  resetPermissions(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) roleId: string,
  ): Promise<RoleInfo> {
    return this.roles.resetPermissions(principal, roleId);
  }

  @Delete('roles/:id')
  @HttpCode(204)
  @RequirePermissions('roles.manage')
  @ApiOperation({ summary: 'Delete a custom role that is not in use.' })
  remove(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) roleId: string,
  ): Promise<void> {
    return this.roles.remove(principal, roleId);
  }
}
