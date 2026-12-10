import { Injectable } from '@nestjs/common';
import { AuthErrorCodes, ErrorCodes, type AuthContext } from '@rentflow/types';
import {
  PASSWORD_CONTAINS_EMAIL_MESSAGE,
  passwordContainsEmailName,
  type ChangePasswordInput,
  type ResetPasswordInput,
  type UpdateProfileInput,
} from '@rentflow/validation';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AppLogger } from '../../../common/logging/app-logger.js';
import { PasswordService } from '../../../common/security/password.service.js';
import { TokenService } from '../../../common/security/token.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { MailService } from '../../mail/mail.service.js';
import {
  passwordChangedEmail,
  passwordResetEmail,
  verificationEmail,
} from '../../mail/mail.templates.js';
import { IdentityRepository } from '../infrastructure/identity.repository.js';
import { SessionService } from './session.service.js';

const HOUR_MS = 60 * 60 * 1000;
export const EMAIL_VERIFICATION_TTL_MS = 24 * HOUR_MS;
export const PASSWORD_RESET_TTL_MS = HOUR_MS;

const tokenInvalid = () =>
  new AppException(
    400,
    AuthErrorCodes.TOKEN_INVALID,
    'This link is invalid or has expired. Request a new one.',
  );

/** The part of the password policy that needs to know whose password it is. */
export function assertPasswordAllowedFor(email: string, password: string, path: string): void {
  if (passwordContainsEmailName(password, email)) {
    throw new AppException(422, ErrorCodes.VALIDATION_FAILED, 'The request is invalid.', [
      { path, message: PASSWORD_CONTAINS_EMAIL_MESSAGE },
    ]);
  }
}

/** Email verification, password management, and the name on an existing account. */
@Injectable()
export class AccountService {
  constructor(
    private readonly identity: IdentityRepository,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly sessions: SessionService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly logger: AppLogger,
  ) {}

  /**
   * `next` is a path in the web application to return to once the address is
   * confirmed. Callers build it themselves; it is never taken from a request.
   */
  async sendVerificationEmail(
    user: { id: string; email: string; firstName: string },
    next?: string,
  ): Promise<void> {
    const token = this.tokens.generateOpaqueToken();
    await this.identity.issueVerificationToken(
      user.id,
      'EMAIL_VERIFICATION',
      this.tokens.hashOpaqueToken(token),
      new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS),
    );
    await this.mail.send({
      to: user.email,
      ...verificationEmail({
        firstName: user.firstName,
        url:
          this.mail.link('/verify-email', token) +
          (next ? `&next=${encodeURIComponent(next)}` : ''),
      }),
    });
  }

  async resendVerification(principal: Principal, next?: string): Promise<void> {
    const user = await this.identity.findUserById(principal.userId);
    if (!user || user.emailVerifiedAt) return;
    await this.sendVerificationEmail(user, next);
  }

  async verifyEmail(token: string): Promise<void> {
    const userId = await this.identity.consumeVerificationToken(
      this.tokens.hashOpaqueToken(token),
      'EMAIL_VERIFICATION',
    );
    if (!userId) throw tokenInvalid();
    await this.identity.markEmailVerified(userId);
  }

  /**
   * Starts a password reset. Returns immediately and identically whether or not
   * the account exists; the lookup and the email happen after the response.
   */
  requestPasswordReset(email: string): void {
    void this.sendPasswordReset(email).catch((error: unknown) => {
      this.logger.error(
        `Password reset request failed: ${error instanceof Error ? error.message : String(error)}`,
        AccountService.name,
      );
    });
  }

  private async sendPasswordReset(email: string): Promise<void> {
    const user = await this.identity.findUserByEmail(email);
    if (!user || user.status !== 'ACTIVE') return;
    const token = this.tokens.generateOpaqueToken();
    await this.identity.issueVerificationToken(
      user.id,
      'PASSWORD_RESET',
      this.tokens.hashOpaqueToken(token),
      new Date(Date.now() + PASSWORD_RESET_TTL_MS),
    );
    await this.mail.send({
      to: user.email,
      ...passwordResetEmail({
        firstName: user.firstName,
        url: this.mail.link('/reset-password', token),
      }),
    });
  }

  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const userId = await this.identity.consumeVerificationToken(
      this.tokens.hashOpaqueToken(input.token),
      'PASSWORD_RESET',
    );
    if (!userId) throw tokenInvalid();
    const account = await this.identity.findUserById(userId);
    if (!account) throw tokenInvalid();
    assertPasswordAllowedFor(account.email, input.password, 'password');

    await this.identity.setPassword(userId, await this.passwords.hash(input.password));
    // Receiving the reset link proves control of the mailbox.
    await this.identity.markEmailVerified(userId);
    const ended = await this.sessions.endAllForUser(userId, 'password_reset');
    await this.audit.securityEvent({
      type: 'PASSWORD_RESET',
      userId,
      metadata: { sessionsEnded: ended },
    });
    await this.notifyPasswordChanged(userId);
  }

  async changePassword(principal: Principal, input: ChangePasswordInput): Promise<void> {
    const user = await this.identity.findUserById(principal.userId);
    if (!user || !(await this.passwords.verify(input.currentPassword, user.passwordHash))) {
      // 400, not 401: the session itself is fine, and 401 would make clients try to refresh it.
      throw new AppException(
        400,
        AuthErrorCodes.INVALID_CREDENTIALS,
        'The current password is incorrect.',
        [{ path: 'currentPassword', message: 'The current password is incorrect' }],
      );
    }
    assertPasswordAllowedFor(user.email, input.newPassword, 'newPassword');

    await this.identity.setPassword(user.id, await this.passwords.hash(input.newPassword));
    const ended = await this.sessions.endAllForUser(
      user.id,
      'password_changed',
      principal.sessionId,
    );
    await this.audit.securityEvent({
      type: 'PASSWORD_CHANGED',
      userId: user.id,
      metadata: { sessionsEnded: ended },
    });
    await this.notifyPasswordChanged(user.id);
  }

  /**
   * Changes the name on the signed-in person's own account and returns their
   * session as it now reads. The email address is not changed here: it is how
   * the person signs in, so changing it needs its own confirmation.
   */
  async updateProfile(principal: Principal, input: UpdateProfileInput): Promise<AuthContext> {
    const user = await this.identity.findUserById(principal.userId);
    if (user) {
      const changed = (['firstName', 'lastName'] as const).filter(
        (field) => user[field] !== input[field],
      );
      if (changed.length > 0) {
        await this.identity.setName(user.id, {
          firstName: input.firstName,
          lastName: input.lastName,
        });
        // Which fields changed, never the names themselves.
        await this.audit.securityEvent({
          type: 'PROFILE_UPDATED',
          userId: user.id,
          metadata: { changed: [...changed] },
        });
      }
    }
    return this.sessions.context(principal.sessionId);
  }

  private async notifyPasswordChanged(userId: string): Promise<void> {
    const user = await this.identity.findUserById(userId);
    if (!user) return;
    await this.mail.send({
      to: user.email,
      ...passwordChangedEmail({ firstName: user.firstName }),
    });
  }
}
