import { Injectable } from '@nestjs/common';
import { ErrorCodes, type InvitationInfo, type InvitationStatus } from '@rentflow/types';
import type { CreateInvitationInput } from '@rentflow/validation';
import { TenantDb } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { TokenService } from '../../../common/security/token.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { EntitlementsService } from '../../entitlements/entitlements.service.js';
import { MailService } from '../../mail/mail.service.js';
import { invitationEmail } from '../../mail/mail.templates.js';
import { AccessRepository } from '../infrastructure/access.repository.js';
import { assertCovers, conflict, notFound } from './access-rules.js';

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface InvitationRow {
  id: string;
  email: string;
  createdAt: Date;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  role: { id: string; key: string; name: string };
}

function statusOf(row: InvitationRow): InvitationStatus {
  if (row.acceptedAt) return 'ACCEPTED';
  if (row.revokedAt) return 'REVOKED';
  return row.expiresAt <= new Date() ? 'EXPIRED' : 'PENDING';
}

const toInfo = (row: InvitationRow): InvitationInfo => ({
  id: row.id,
  email: row.email,
  role: row.role,
  status: statusOf(row),
  createdAt: row.createdAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
});

/** The business's side of invitations: sending, listing, and revoking them. */
@Injectable()
export class InvitationsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessRepository,
    private readonly tokens: TokenService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
  ) {}

  list(): Promise<InvitationInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) =>
      (await this.access.listInvitations(tx, tenantId)).map(toInfo),
    );
  }

  async create(principal: Principal, input: CreateInvitationInput): Promise<InvitationInfo> {
    // The token exists in plain form only here and in the email.
    const token = this.tokens.generateOpaqueToken();

    const { invitation, tenantName, inviterName } = await this.tenantDb.run(
      async (tx, tenantId) => {
        const role = await this.access.findRole(tx, tenantId, input.roleId);
        if (!role) {
          throw new AppException(422, ErrorCodes.VALIDATION_FAILED, 'The request is invalid.', [
            { path: 'roleId', message: 'That role does not exist' },
          ]);
        }
        assertCovers(
          principal.permissions,
          role.permissions,
          'You can only invite people to roles whose permissions you hold yourself.',
        );
        if (await this.access.isMemberEmail(tx, tenantId, input.email)) {
          throw conflict('This person is already a member of the business.');
        }
        if (await this.access.hasPendingInvitation(tx, tenantId, input.email)) {
          throw conflict(
            'This person already has a pending invitation. Revoke it to send a new one.',
          );
        }

        // Last, so the seat lock is held for as short a time as possible.
        await this.entitlements.assertCanAddUser(tx, tenantId);

        const created = await this.access.createInvitation(tx, tenantId, {
          email: input.email,
          roleId: role.id,
          tokenHash: this.tokens.hashOpaqueToken(token),
          invitedById: principal.userId,
          expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
        });
        await this.audit.record(tx, {
          action: 'invitation.created',
          entityType: 'invitation',
          entityId: created.id,
          metadata: { email: input.email, role: role.key },
        });
        return {
          invitation: created,
          tenantName: await this.access.tenantName(tx, tenantId),
          inviterName: await this.access.userName(tx, principal.userId),
        };
      },
    );

    // After commit: an email must never point at an invitation that was rolled back.
    await this.mail.send({
      to: invitation.email,
      ...invitationEmail({
        tenantName,
        roleName: invitation.role.name,
        inviterName: inviterName || 'A team member',
        url: this.mail.link('/accept-invite', token),
      }),
    });
    return toInfo(invitation);
  }

  revoke(id: string): Promise<void> {
    return this.tenantDb.run(async (tx, tenantId) => {
      if (!(await this.access.revokeInvitation(tx, tenantId, id))) {
        throw notFound('That pending invitation');
      }
      await this.audit.record(tx, {
        action: 'invitation.revoked',
        entityType: 'invitation',
        entityId: id,
      });
    });
  }
}
