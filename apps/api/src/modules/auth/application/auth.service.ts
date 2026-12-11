import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { AuthErrorCodes, ErrorCodes } from '@rentflow/types';
import {
  slugify,
  tenantSlugSchema,
  type LoginInput,
  type RegisterInput,
} from '@rentflow/validation';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import { AppException } from '../../../common/http/app.exception.js';
import { currentRequestContext, type Principal } from '../../../common/http/request-context.js';
import { PasswordService } from '../../../common/security/password.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { findCategoryTemplate } from '../../catalog/application/apply-category-template.js';
import type { CategoryTemplate } from '../../catalog/application/category-templates.js';
import { IdentityRepository, isUniqueViolation } from '../infrastructure/identity.repository.js';
import { AccountService } from './account.service.js';
import { SessionService, type IssuedSession } from './session.service.js';

const SLUG_ATTEMPTS = 5;

/** One message for every sign-in failure, so the response reveals nothing about the account. */
export const invalidCredentials = (status = 401) =>
  new AppException(
    status,
    AuthErrorCodes.INVALID_CREDENTIALS,
    'The email or password is incorrect, or the account is temporarily locked.',
  );

@Injectable()
export class AuthService {
  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly identity: IdentityRepository,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly account: AccountService,
    private readonly audit: AuditService,
  ) {}

  /** Creates a business and its owner, and signs the owner in. */
  async register(input: RegisterInput): Promise<IssuedSession> {
    if (await this.identity.findUserByEmail(input.email)) throw this.emailTaken();

    const categoryTemplates = this.chosenTemplates(input.businessTypes ?? []);
    const passwordHash = await this.passwords.hash(input.password);
    const request = currentRequestContext();
    const base = this.baseSlug(input.businessName);

    for (let attempt = 0; attempt < SLUG_ATTEMPTS; attempt += 1) {
      const slug = await this.availableSlug(base, attempt);
      try {
        const { tenantId, user } = await this.identity.registerTenantOwner(
          {
            businessName: input.businessName,
            slug,
            currency: this.env.DEFAULT_CURRENCY,
            timezone: this.env.DEFAULT_TIMEZONE,
            email: input.email,
            firstName: input.firstName,
            lastName: input.lastName,
            passwordHash,
            categoryTemplates,
          },
          { ip: request?.ip, requestId: request?.requestId },
        );
        await this.account.sendVerificationEmail(user);
        return await this.sessions.start(user.id, tenantId);
      } catch (error) {
        if (isUniqueViolation(error, 'email')) throw this.emailTaken();
        // Another registration took the slug between the check and the insert.
        if (isUniqueViolation(error, 'slug')) continue;
        throw error;
      }
    }
    throw new Error('Could not allocate a tenant slug');
  }

  async login(input: LoginInput): Promise<IssuedSession> {
    const request = currentRequestContext();
    const user = await this.identity.findUserByEmail(input.email);
    const attempt = { email: input.email, ip: request?.ip, userAgent: request?.userAgent };

    if (!user) {
      await this.passwords.verifyDecoy(input.password);
      await this.identity.recordLoginAttempt({
        ...attempt,
        userId: null,
        succeeded: false,
        reason: 'unknown_email',
      });
      throw invalidCredentials();
    }

    const fail = async (reason: string): Promise<never> => {
      await this.identity.recordLoginAttempt({
        ...attempt,
        userId: user.id,
        succeeded: false,
        reason,
      });
      throw invalidCredentials();
    };

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      // Still spend the time, but a correct password does not get in while locked.
      await this.passwords.verifyDecoy(input.password);
      return fail('locked');
    }

    if (!(await this.passwords.verify(input.password, user.passwordHash))) {
      const { locked } = await this.identity.recordFailedLogin(user.id);
      if (locked) await this.audit.securityEvent({ type: 'ACCOUNT_LOCKED', userId: user.id });
      return fail('wrong_password');
    }
    if (user.status !== 'ACTIVE') return fail('disabled');

    const tenantId = await this.identity.defaultTenantId(user.id);
    if (!tenantId && !user.isPlatformAdmin && (await this.identity.isShutOutEverywhere(user.id))) {
      await this.identity.recordLoginAttempt({
        ...attempt,
        userId: user.id,
        succeeded: false,
        reason: 'tenant_unavailable',
      });
      throw new AppException(
        403,
        AuthErrorCodes.TENANT_UNAVAILABLE,
        'Your access to this business is not active. Contact the business owner.',
      );
    }

    await this.identity.recordSuccessfulLogin(user.id);
    await this.identity.recordLoginAttempt({ ...attempt, userId: user.id, succeeded: true });
    return this.sessions.start(user.id, tenantId);
  }

  /** Points the current session at another business the user belongs to. */
  async switchTenant(principal: Principal, tenantId: string) {
    if (!(await this.identity.isActiveMember(principal.userId, tenantId))) {
      // Same answer whether the tenant does not exist or the user is not in it.
      throw new AppException(
        403,
        AuthErrorCodes.TENANT_UNAVAILABLE,
        'You do not have access to that business.',
      );
    }
    return this.sessions.switchTenant(principal.userId, principal.sessionId, tenantId);
  }

  /** The templates for the business types chosen at sign-up, each once, in the order given. */
  private chosenTemplates(keys: string[]): CategoryTemplate[] {
    return [...new Set(keys)].map((key) => {
      const template = findCategoryTemplate(key);
      if (!template) {
        throw new AppException(422, ErrorCodes.VALIDATION_FAILED, 'The request is invalid.', [
          { path: 'businessTypes', message: 'Choose from the business types offered' },
        ]);
      }
      return template;
    });
  }

  private emailTaken(): AppException {
    return new AppException(
      409,
      AuthErrorCodes.EMAIL_TAKEN,
      'An account with this email already exists. Sign in instead.',
      [{ path: 'email', message: 'An account with this email already exists' }],
    );
  }

  private baseSlug(businessName: string): string {
    const candidate = slugify(businessName).slice(0, 40).replace(/-+$/, '');
    return tenantSlugSchema.safeParse(candidate).success ? candidate : 'business';
  }

  private async availableSlug(base: string, attempt: number): Promise<string> {
    if (attempt === 0 && tenantSlugSchema.safeParse(base).success) {
      if (!(await this.identity.slugExists(base))) return base;
    }
    return `${base}-${randomBytes(3).toString('hex')}`;
  }
}
