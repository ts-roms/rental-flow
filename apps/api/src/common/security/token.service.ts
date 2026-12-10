import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { SignJWT, jwtVerify } from 'jose';
import { ENV, type ApiEnv } from '../config/config.module.js';

const ISSUER = 'rentflow';
const AUDIENCE = 'rentflow-api';

export interface AccessTokenClaims {
  userId: string;
  sessionId: string;
}

@Injectable()
export class TokenService {
  private readonly accessKey: Uint8Array;
  private readonly csrfKey: Buffer;
  readonly accessTtlSeconds: number;

  constructor(@Inject(ENV) env: ApiEnv) {
    this.accessKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
    this.csrfKey = Buffer.from(env.CSRF_SECRET, 'utf8');
    this.accessTtlSeconds = env.ACCESS_TOKEN_TTL_SECONDS;
  }

  /**
   * Short-lived access token. It carries identifiers only; permissions and
   * tenant are read from the database on every request, so revoking a session
   * or changing a role takes effect immediately.
   */
  signAccessToken(claims: AccessTokenClaims): Promise<string> {
    return new SignJWT({ sid: claims.sessionId })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(claims.userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${this.accessTtlSeconds}s`)
      .sign(this.accessKey);
  }

  /** Returns the claims of a valid, unexpired token, or undefined. */
  async verifyAccessToken(token: string): Promise<AccessTokenClaims | undefined> {
    try {
      const { payload } = await jwtVerify(token, this.accessKey, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ['HS256'],
      });
      if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') return undefined;
      return { userId: payload.sub, sessionId: payload.sid };
    } catch {
      return undefined;
    }
  }

  /** 256 bits of randomness for refresh tokens and emailed links. */
  generateOpaqueToken(): string {
    return randomBytes(32).toString('base64url');
  }

  /** Opaque tokens are stored only as this hash; a database leak reveals no usable token. */
  hashOpaqueToken(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
  }

  /**
   * CSRF token bound to one session. The browser cannot read the session
   * cookie, and another site cannot read this value, so only our own pages
   * can send a matching header.
   */
  csrfTokenFor(sessionId: string): string {
    return createHmac('sha256', this.csrfKey).update(sessionId, 'utf8').digest('base64url');
  }

  isValidCsrfToken(sessionId: string, presented: string | undefined): boolean {
    if (!presented) return false;
    const expected = Buffer.from(this.csrfTokenFor(sessionId), 'utf8');
    const actual = Buffer.from(presented, 'utf8');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }
}
