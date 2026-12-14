import { Inject, Injectable } from '@nestjs/common';
import { AuthErrorCodes, ErrorCodes, type AuthContext, type SessionInfo } from '@rentflow/types';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import { AppException } from '../../../common/http/app.exception.js';
import { currentRequestContext } from '../../../common/http/request-context.js';
import {
  PrincipalService,
  SESSION_END_REASONS,
} from '../../../common/security/principal.service.js';
import { TokenService } from '../../../common/security/token.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { SessionRepository } from '../infrastructure/session.repository.js';

/**
 * A refresh token presented again this soon after it was used is treated as a
 * duplicate request (two tabs, a retry), not as theft.
 */
export const REFRESH_REUSE_GRACE_MS = 10_000;

export interface IssuedSession {
  context: AuthContext;
  accessToken: string;
  refreshToken: string;
}

const sessionExpired = () =>
  new AppException(401, AuthErrorCodes.SESSION_EXPIRED, 'Your session has ended. Sign in again.');

/** The error for a session that has ended, saying why when the person can do something about it. */
function sessionEnded(reason: string | null): AppException {
  if (reason === SESSION_END_REASONS.signedInElsewhere) {
    return new AppException(
      401,
      AuthErrorCodes.SIGNED_IN_ELSEWHERE,
      'You signed in on another device, so you were signed out here.',
    );
  }
  if (reason === SESSION_END_REASONS.idle) {
    return new AppException(
      401,
      AuthErrorCodes.IDLE_TIMEOUT,
      'You were signed out because the app was not used for a while.',
    );
  }
  return sessionExpired();
}

@Injectable()
export class SessionService {
  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly sessions: SessionRepository,
    private readonly tokens: TokenService,
    private readonly principals: PrincipalService,
    private readonly audit: AuditService,
  ) {}

  private refreshExpiry(): Date {
    return new Date(Date.now() + this.env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  }

  /** Starts a new session for a user who has just proved who they are. */
  async start(userId: string, tenantId: string | null): Promise<IssuedSession> {
    const request = currentRequestContext();
    const refreshToken = this.tokens.generateOpaqueToken();
    const sessionId = await this.sessions.create({
      userId,
      tenantId,
      ip: request?.ip,
      userAgent: request?.userAgent,
      expiresAt: this.refreshExpiry(),
      refreshTokenHash: this.tokens.hashOpaqueToken(refreshToken),
    });
    if (tenantId) await this.keepToOneSession(userId, sessionId, tenantId);
    return this.issue(userId, sessionId, refreshToken);
  }

  /**
   * A business that keeps its staff to one session each: the session just
   * started (or just moved into the business) is the one kept, and the person's
   * other staff sessions end. Those devices are told why on their next request.
   */
  private async keepToOneSession(userId: string, sessionId: string, tenantId: string) {
    if (!(await this.sessions.singleSessionFor(tenantId))) return;
    const ended = await this.sessions.revokeOtherStaffSessions(
      userId,
      sessionId,
      SESSION_END_REASONS.signedInElsewhere,
    );
    if (ended > 0) {
      await this.audit.securityEvent({
        type: 'SESSIONS_REPLACED',
        userId,
        tenantId,
        metadata: { sessionId, ended },
      });
    }
  }

  /** The person did something in the app: their idle time-out starts again. */
  markActive(sessionId: string): Promise<void> {
    return this.sessions.markActive(sessionId);
  }

  /**
   * Exchanges a refresh token for a new one (rotation). Each token works once.
   * A token used a second time means it was copied, so the whole session ends.
   */
  async refresh(presented: string | undefined): Promise<IssuedSession> {
    if (!presented) throw sessionExpired();
    const record = await this.sessions.findRefreshToken(this.tokens.hashOpaqueToken(presented));
    if (!record) throw sessionExpired();

    const now = Date.now();
    const { session } = record;
    if (session.revokedAt) throw sessionEnded(session.revokedReason);
    if (session.expiresAt.getTime() <= now) throw sessionExpired();
    if (record.expiresAt.getTime() <= now) throw sessionExpired();

    const won = record.usedAt === null && (await this.sessions.consumeRefreshToken(record.id));
    if (!won) {
      const usedAt = record.usedAt?.getTime() ?? now;
      if (now - usedAt <= REFRESH_REUSE_GRACE_MS) {
        // The winning request has already set new cookies for this browser.
        throw new AppException(
          401,
          AuthErrorCodes.REFRESH_IN_PROGRESS,
          'The session is being refreshed. Try again.',
        );
      }
      await this.sessions.revoke(record.sessionId, 'refresh_token_reuse');
      await this.audit.securityEvent({
        type: 'REFRESH_TOKEN_REUSED',
        userId: session.userId,
        tenantId: session.tenantId,
        metadata: { sessionId: record.sessionId },
      });
      throw new AppException(
        401,
        AuthErrorCodes.REFRESH_TOKEN_REUSED,
        'Your session has ended. Sign in again.',
      );
    }

    const refreshToken = this.tokens.generateOpaqueToken();
    // The session keeps its original absolute expiry; rotation does not extend it.
    await this.sessions.addRefreshToken(
      record.sessionId,
      this.tokens.hashOpaqueToken(refreshToken),
      session.expiresAt,
    );
    return this.issue(session.userId, record.sessionId, refreshToken);
  }

  /** Re-issues the access token of the current session after its tenant changed. */
  async switchTenant(
    userId: string,
    sessionId: string,
    tenantId: string,
  ): Promise<{ context: AuthContext; accessToken: string }> {
    await this.sessions.setTenant(sessionId, tenantId);
    await this.keepToOneSession(userId, sessionId, tenantId);
    const resolved = await this.principals.resolve(sessionId);
    if (!resolved) throw sessionExpired();
    return {
      context: resolved.context,
      accessToken: await this.tokens.signAccessToken({ userId, sessionId }),
    };
  }

  async context(sessionId: string): Promise<AuthContext> {
    const resolved = await this.principals.resolve(sessionId);
    if (!resolved) throw sessionEnded(await this.sessions.endReason(sessionId));
    return resolved.context;
  }

  async end(sessionId: string, reason: string): Promise<void> {
    await this.sessions.revoke(sessionId, reason);
  }

  /** Ends the session behind a refresh token, for sign-out when the access token has expired. */
  async endByRefreshToken(presented: string | undefined): Promise<void> {
    if (!presented) return;
    const record = await this.sessions.findRefreshToken(this.tokens.hashOpaqueToken(presented));
    if (record) await this.sessions.revoke(record.sessionId, 'logout');
  }

  endAllForUser(userId: string, reason: string, exceptSessionId?: string): Promise<number> {
    return this.sessions.revokeAllForUser(userId, reason, exceptSessionId);
  }

  async list(userId: string, currentSessionId: string): Promise<SessionInfo[]> {
    const rows = await this.sessions.listActive(userId);
    return rows.map((row) => ({
      id: row.id,
      userAgent: row.userAgent,
      ip: row.ip,
      createdAt: row.createdAt.toISOString(),
      lastUsedAt: row.lastUsedAt.toISOString(),
      current: row.id === currentSessionId,
    }));
  }

  /** Ends another session of the same user. Their own current session is ended by signing out. */
  async revokeOwn(userId: string, sessionId: string): Promise<void> {
    const revoked = await this.sessions.revoke(sessionId, 'revoked_by_user', userId);
    if (!revoked) throw new AppException(404, ErrorCodes.NOT_FOUND, 'That session was not found.');
  }

  private async issue(
    userId: string,
    sessionId: string,
    refreshToken: string,
  ): Promise<IssuedSession> {
    const resolved = await this.principals.resolve(sessionId);
    if (!resolved) throw sessionEnded(await this.sessions.endReason(sessionId));
    return {
      context: resolved.context,
      accessToken: await this.tokens.signAccessToken({ userId, sessionId }),
      refreshToken,
    };
  }
}
