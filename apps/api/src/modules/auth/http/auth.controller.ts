import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthContext, InvitationPreview, SessionInfo } from '@rentflow/types';
import {
  acceptInvitationSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  idParamSchema,
  loginSchema,
  opaqueTokenSchema,
  registerSchema,
  resetPasswordSchema,
  switchTenantSchema,
  updateProfileSchema,
  verifyEmailSchema,
  type AcceptInvitationInput,
  type ChangePasswordInput,
  type ForgotPasswordInput,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
  type SwitchTenantInput,
  type UpdateProfileInput,
  type VerifyEmailInput,
} from '@rentflow/validation';
import type { Request, Response } from 'express';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import type { Principal } from '../../../common/http/request-context.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  clearAuthCookies,
  readCookie,
  setAccessCookie,
  setAuthCookies,
} from '../../../common/security/cookies.js';
import {
  CloudOnly,
  CurrentPrincipal,
  Public,
  RateLimit,
} from '../../../common/security/decorators.js';
import { TokenService } from '../../../common/security/token.service.js';
import { AccountService } from '../application/account.service.js';
import { AuthService } from '../application/auth.service.js';
import { InvitationAcceptanceService } from '../application/invitation-acceptance.service.js';
import { SessionService, type IssuedSession } from '../application/session.service.js';

const MINUTE = 60;
const HOUR = 60 * MINUTE;

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly auth: AuthService,
    private readonly account: AccountService,
    private readonly sessions: SessionService,
    private readonly invitations: InvitationAcceptanceService,
    private readonly tokens: TokenService,
  ) {}

  private signIn(res: Response, issued: IssuedSession): AuthContext {
    setAuthCookies(res, this.env, issued);
    return issued.context;
  }

  @Post('register')
  @CloudOnly()
  @Public()
  @RateLimit({ name: 'register', by: 'ip', limit: 10, windowSeconds: HOUR })
  @ApiOperation({ summary: 'Create a business and its owner account, and sign in.' })
  async register(
    @Body(new ZodValidationPipe(registerSchema)) body: RegisterInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthContext> {
    return this.signIn(res, await this.auth.register(body));
  }

  @Post('login')
  @Public()
  @HttpCode(200)
  @RateLimit(
    { name: 'login-ip', by: 'ip', limit: 30, windowSeconds: 5 * MINUTE },
    { name: 'login-email', by: 'ip+email', limit: 10, windowSeconds: 15 * MINUTE },
  )
  @ApiOperation({ summary: 'Sign in with email and password.' })
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthContext> {
    return this.signIn(res, await this.auth.login(body));
  }

  @Post('refresh')
  @Public()
  @HttpCode(200)
  @RateLimit({ name: 'refresh', by: 'ip', limit: 120, windowSeconds: MINUTE })
  @ApiOperation({ summary: 'Exchange the refresh cookie for a new access token (rotation).' })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthContext> {
    try {
      return this.signIn(res, await this.sessions.refresh(readCookie(req, REFRESH_COOKIE)));
    } catch (error) {
      // Keep the cookies when a parallel request is rotating: it sets the new ones.
      const code = (error as { code?: string } | undefined)?.code;
      if (code !== 'REFRESH_IN_PROGRESS') clearAuthCookies(res, this.env);
      throw error;
    }
  }

  @Post('logout')
  @Public()
  @HttpCode(204)
  @ApiOperation({ summary: 'End the current session. Works even after the access token expired.' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const access = readCookie(req, ACCESS_COOKIE);
    const claims = access ? await this.tokens.verifyAccessToken(access) : undefined;
    if (claims) await this.sessions.end(claims.sessionId, 'logout');
    await this.sessions.endByRefreshToken(readCookie(req, REFRESH_COOKIE));
    clearAuthCookies(res, this.env);
  }

  @Get('me')
  @ApiOperation({ summary: 'The signed-in user, current business, roles, and permissions.' })
  me(@CurrentPrincipal() principal: Principal): Promise<AuthContext> {
    return this.sessions.context(principal.sessionId);
  }

  @Post('activity')
  @HttpCode(204)
  @RateLimit({ name: 'activity', by: 'user', limit: 60, windowSeconds: MINUTE })
  @ApiOperation({
    summary:
      'Report that the person is using the app, which restarts the business’s idle time-out. Background requests do not count as use.',
  })
  async activity(@CurrentPrincipal() principal: Principal): Promise<void> {
    await this.sessions.markActive(principal.sessionId);
  }

  @Patch('me')
  @RateLimit({ name: 'update-profile', by: 'user', limit: 20, windowSeconds: 15 * MINUTE })
  @ApiOperation({ summary: 'Change the name on your own account. Returns the updated session.' })
  updateProfile(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(updateProfileSchema)) body: UpdateProfileInput,
  ): Promise<AuthContext> {
    return this.account.updateProfile(principal, body);
  }

  @Post('switch-tenant')
  @HttpCode(200)
  @ApiOperation({ summary: 'Act in another business the user belongs to.' })
  async switchTenant(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(switchTenantSchema)) body: SwitchTenantInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthContext> {
    const { context, accessToken } = await this.auth.switchTenant(principal, body.tenantId);
    // Only the access cookie changes; the refresh token stays as it is.
    setAccessCookie(res, this.env, accessToken);
    return context;
  }

  // --- Email verification and passwords ---------------------------------------

  @Post('verify-email')
  @Public()
  @HttpCode(204)
  @RateLimit({ name: 'verify-email', by: 'ip', limit: 30, windowSeconds: 15 * MINUTE })
  @ApiOperation({ summary: 'Confirm an email address with the emailed token.' })
  async verifyEmail(
    @Body(new ZodValidationPipe(verifyEmailSchema)) body: VerifyEmailInput,
  ): Promise<void> {
    await this.account.verifyEmail(body.token);
  }

  @Post('resend-verification')
  @HttpCode(204)
  @RateLimit({ name: 'resend-verification', by: 'user', limit: 3, windowSeconds: 15 * MINUTE })
  @ApiOperation({ summary: 'Send the email-verification message again.' })
  async resendVerification(@CurrentPrincipal() principal: Principal): Promise<void> {
    await this.account.resendVerification(principal);
  }

  @Post('forgot-password')
  @Public()
  @HttpCode(204)
  @RateLimit(
    { name: 'forgot-ip', by: 'ip', limit: 10, windowSeconds: 15 * MINUTE },
    { name: 'forgot-email', by: 'ip+email', limit: 3, windowSeconds: HOUR },
  )
  @ApiOperation({ summary: 'Request a password-reset email. Always answers 204.' })
  forgotPassword(
    @Body(new ZodValidationPipe(forgotPasswordSchema)) body: ForgotPasswordInput,
  ): void {
    this.account.requestPasswordReset(body.email);
  }

  @Post('reset-password')
  @Public()
  @HttpCode(204)
  @RateLimit({ name: 'reset-password', by: 'ip', limit: 20, windowSeconds: 15 * MINUTE })
  @ApiOperation({ summary: 'Set a new password with the emailed token. Ends every session.' })
  async resetPassword(
    @Body(new ZodValidationPipe(resetPasswordSchema)) body: ResetPasswordInput,
  ): Promise<void> {
    await this.account.resetPassword(body);
  }

  @Post('change-password')
  @HttpCode(204)
  @RateLimit({ name: 'change-password', by: 'user', limit: 10, windowSeconds: 15 * MINUTE })
  @ApiOperation({ summary: 'Change the password. Ends every other session.' })
  async changePassword(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(changePasswordSchema)) body: ChangePasswordInput,
  ): Promise<void> {
    await this.account.changePassword(principal, body);
  }

  // --- Sessions -----------------------------------------------------------------

  @Get('sessions')
  @ApiOperation({ summary: 'Devices where the user is signed in.' })
  listSessions(@CurrentPrincipal() principal: Principal): Promise<SessionInfo[]> {
    return this.sessions.list(principal.userId, principal.sessionId);
  }

  @Delete('sessions')
  @ApiOperation({ summary: 'Sign out every other device.' })
  async revokeOtherSessions(
    @CurrentPrincipal() principal: Principal,
  ): Promise<{ revoked: number }> {
    const revoked = await this.sessions.endAllForUser(
      principal.userId,
      'revoked_by_user',
      principal.sessionId,
    );
    return { revoked };
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Sign out one device.' })
  async revokeSession(
    @CurrentPrincipal() principal: Principal,
    @Param('id', new ZodValidationPipe(idParamSchema)) id: string,
  ): Promise<void> {
    await this.sessions.revokeOwn(principal.userId, id);
  }

  // --- Invitations (the invited person's side) -----------------------------------

  @Get('invitations/:token')
  @Public()
  @RateLimit({ name: 'invitation-preview', by: 'ip', limit: 30, windowSeconds: 15 * MINUTE })
  @ApiOperation({ summary: 'What an invitation offers, before accepting it.' })
  invitationPreview(
    @Param('token', new ZodValidationPipe(opaqueTokenSchema)) token: string,
  ): Promise<InvitationPreview> {
    return this.invitations.preview(token);
  }

  @Post('invitations/accept')
  @Public()
  @HttpCode(200)
  @RateLimit({ name: 'invitation-accept', by: 'ip', limit: 20, windowSeconds: 15 * MINUTE })
  @ApiOperation({ summary: 'Accept an invitation and sign in.' })
  async acceptInvitation(
    @Body(new ZodValidationPipe(acceptInvitationSchema)) body: AcceptInvitationInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthContext> {
    return this.signIn(res, await this.invitations.accept(body));
  }
}
