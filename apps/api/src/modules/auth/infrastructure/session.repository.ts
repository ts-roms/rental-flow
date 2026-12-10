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
        session: { select: { userId: true, tenantId: true, revokedAt: true, expiresAt: true } },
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

  listActive(userId: string) {
    return this.db.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
      select: { id: true, userAgent: true, ip: true, createdAt: true, lastUsedAt: true },
    });
  }
}
