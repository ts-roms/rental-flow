import { Injectable } from '@nestjs/common';
import { PlatformPrismaService } from '../../../common/database/platform-prisma.service.js';

export interface NewSession {
  userId: string;
  tenantId: string | null;
  ip?: string;
  userAgent?: string;
  expiresAt: Date;
  refreshTokenHash: string;
}

/** Sessions and refresh tokens. Identity scope: platform connection only. */
@Injectable()
export class SessionRepository {
  constructor(private readonly platform: PlatformPrismaService) {}

  private get db() {
    return this.platform.client;
  }

  async create(input: NewSession): Promise<string> {
    const session = await this.db.session.create({
      data: {
        userId: input.userId,
        tenantId: input.tenantId,
        ip: input.ip ?? null,
        userAgent: input.userAgent ?? null,
        expiresAt: input.expiresAt,
        refreshTokens: {
          create: { tokenHash: input.refreshTokenHash, expiresAt: input.expiresAt },
        },
      },
      select: { id: true },
    });
    return session.id;
  }

  findRefreshToken(tokenHash: string) {
    return this.db.refreshToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        sessionId: true,
        usedAt: true,
        expiresAt: true,
        session: {
          select: {
            userId: true,
            tenantId: true,
            revokedAt: true,
            revokedReason: true,
            expiresAt: true,
          },
        },
      },
    });
  }

  /**
   * Marks a refresh token as used. Returns false when it had already been used:
   * the UPDATE is atomic, so of two simultaneous attempts exactly one wins.
   */
  async consumeRefreshToken(id: string): Promise<boolean> {
    const result = await this.db.refreshToken.updateMany({
      where: { id, usedAt: null },
      data: { usedAt: new Date() },
    });
    return result.count === 1;
  }

  async addRefreshToken(sessionId: string, tokenHash: string, expiresAt: Date): Promise<void> {
    await this.db.$transaction([
      this.db.refreshToken.create({ data: { sessionId, tokenHash, expiresAt } }),
      this.db.session.update({ where: { id: sessionId }, data: { lastUsedAt: new Date() } }),
    ]);
  }

  async setTenant(sessionId: string, tenantId: string): Promise<void> {
    await this.db.session.update({ where: { id: sessionId }, data: { tenantId } });
  }

  /** Revokes one session, optionally only if it belongs to `userId`. Returns whether it was live. */
  async revoke(sessionId: string, reason: string, userId?: string): Promise<boolean> {
    const result = await this.db.session.updateMany({
      where: { id: sessionId, revokedAt: null, ...(userId ? { userId } : {}) },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return result.count === 1;
  }

  async revokeAllForUser(
    userId: string,
    reason: string,
    exceptSessionId?: string,
  ): Promise<number> {
    const result = await this.db.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return result.count;
  }

  /**
   * Ends every other session in which the user works in a business. Sessions
   * acting in no business (a customer on a public site, a platform
   * administrator) are left alone.
   */
  async revokeOtherStaffSessions(
    userId: string,
    keepSessionId: string,
    reason: string,
  ): Promise<number> {
    const result = await this.db.session.updateMany({
      where: { userId, revokedAt: null, tenantId: { not: null }, id: { not: keepSessionId } },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return result.count;
  }

  /** Why a session ended, or null when it has not (or does not exist). */
  async endReason(sessionId: string): Promise<string | null> {
    const row = await this.db.session.findUnique({
      where: { id: sessionId },
      select: { revokedReason: true },
    });
    return row?.revokedReason ?? null;
  }

  /**
   * Records that the person is using the app. Writes at most every few seconds
   * however often it is told, and never revives an ended session.
   */
  async markActive(sessionId: string): Promise<void> {
    const now = Date.now();
    await this.db.session.updateMany({
      where: { id: sessionId, revokedAt: null, lastActiveAt: { lt: new Date(now - 2000) } },
      data: { lastActiveAt: new Date(now) },
    });
  }

  /** Whether a business keeps its staff to one session each. True when it has not said. */
  async singleSessionFor(tenantId: string): Promise<boolean> {
    const row = await this.db.businessSettings.findUnique({
      where: { tenantId },
      select: { singleSession: true },
    });
    return row?.singleSession ?? true;
  }

  listActive(userId: string) {
    return this.db.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
      select: { id: true, userAgent: true, ip: true, createdAt: true, lastUsedAt: true },
    });
  }
}
