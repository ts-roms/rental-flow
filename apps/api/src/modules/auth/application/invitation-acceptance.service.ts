import { Injectable } from '@nestjs/common';
import { AuthErrorCodes, ErrorCodes, type InvitationPreview } from '@rentflow/types';
import { passwordSchema, type AcceptInvitationInput } from '@rentflow/validation';
import { zodIssuesToDetails } from '../../../common/http/all-exceptions.filter.js';
import { AppException } from '../../../common/http/app.exception.js';
import { currentRequestContext } from '../../../common/http/request-context.js';
import { PasswordService } from '../../../common/security/password.service.js';
import { TokenService } from '../../../common/security/token.service.js';
import { IdentityRepository } from '../infrastructure/identity.repository.js';
import { assertPasswordAllowedFor } from './account.service.js';
import { invalidCredentials } from './auth.service.js';
import { SessionService, type IssuedSession } from './session.service.js';

const invitationInvalid = () =>
  new AppException(
    400,
    AuthErrorCodes.TOKEN_INVALID,
    'This invitation is invalid, has expired, or was already used.',
  );

/** The invited person's side of an invitation: looking at it and accepting it. */
@Injectable()
export class InvitationAcceptanceService {
  constructor(
    private readonly identity: IdentityRepository,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly sessions: SessionService,
  ) {}

  private async usable(token: string) {
    const invitation = await this.identity.findInvitationByTokenHash(
      this.tokens.hashOpaqueToken(token),
    );
    if (
      !invitation ||
      invitation.acceptedAt ||
      invitation.revokedAt ||
      invitation.expiresAt <= new Date() ||
      invitation.tenant.status !== 'ACTIVE'
    ) {
      throw invitationInvalid();
    }
    return invitation;
  }

  async preview(token: string): Promise<InvitationPreview> {
    const invitation = await this.usable(token);
    const existing = await this.identity.findUserByEmail(invitation.email);
    return {
      tenantName: invitation.tenant.name,
      email: invitation.email,
      roleName: invitation.role.name,
      userExists: existing !== null,
    };
  }

  async accept(input: AcceptInvitationInput): Promise<IssuedSession> {
    const invitation = await this.usable(input.token);
    const request = currentRequestContext();
    const stamp = { ip: request?.ip, requestId: request?.requestId };
    const existing = await this.identity.findUserByEmail(invitation.email);

    let accepted: { userId: string } | undefined;
    if (existing) {
      // Holding the link is not enough to act as an existing account.
      const locked = existing.lockedUntil !== null && existing.lockedUntil > new Date();
      if (locked || existing.status !== 'ACTIVE') {
        await this.passwords.verifyDecoy(input.password);
        throw invalidCredentials();
      }
      if (!(await this.passwords.verify(input.password, existing.passwordHash))) {
        await this.identity.recordFailedLogin(existing.id);
        throw invalidCredentials();
      }
      accepted = await this.identity.acceptInvitation(
        invitation,
        { existingUserId: existing.id },
        stamp,
      );
    } else {
      const details = [
        ...(input.firstName ? [] : [{ path: 'firstName', message: 'Enter your first name' }]),
        ...(input.lastName ? [] : [{ path: 'lastName', message: 'Enter your last name' }]),
      ];
      const password = passwordSchema.safeParse(input.password);
      if (!password.success) {
        details.push(
          ...zodIssuesToDetails(password.error).map((detail) => ({
            path: 'password',
            message: detail.message,
          })),
        );
      }
      if (details.length > 0 || !input.firstName || !input.lastName) {
        throw new AppException(
          422,
          ErrorCodes.VALIDATION_FAILED,
          'The request is invalid.',
          details,
        );
      }
      assertPasswordAllowedFor(invitation.email, input.password, 'password');

      accepted = await this.identity.acceptInvitation(
        invitation,
        {
          firstName: input.firstName,
          lastName: input.lastName,
          passwordHash: await this.passwords.hash(input.password),
        },
        stamp,
      );
    }

    if (!accepted) throw invitationInvalid();
    return this.sessions.start(accepted.userId, invitation.tenantId);
  }
}
