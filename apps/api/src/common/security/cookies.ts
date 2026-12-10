import type { CookieOptions, Request, Response } from 'express';
import type { ApiEnv } from '../config/config.module.js';

export const ACCESS_COOKIE = 'rf_access';
export const REFRESH_COOKIE = 'rf_refresh';

/** The refresh token is sent only to the auth endpoints, nowhere else. */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

/** Reads one cookie from the request header. Returns undefined when absent or malformed. */
export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function baseOptions(env: ApiEnv): CookieOptions {
  return {
    httpOnly: true,
    // Secure whenever the site itself is served over HTTPS.
    secure: env.APP_URL.startsWith('https://'),
    sameSite: 'lax',
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };
}

export function setAccessCookie(res: Response, env: ApiEnv, accessToken: string): void {
  res.cookie(ACCESS_COOKIE, accessToken, {
    ...baseOptions(env),
    path: '/',
    maxAge: env.ACCESS_TOKEN_TTL_SECONDS * 1000,
  });
}

export function setAuthCookies(
  res: Response,
  env: ApiEnv,
  tokens: { accessToken: string; refreshToken: string },
): void {
  setAccessCookie(res, env, tokens.accessToken);
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
    ...baseOptions(env),
    path: REFRESH_COOKIE_PATH,
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(res: Response, env: ApiEnv): void {
  res.clearCookie(ACCESS_COOKIE, { ...baseOptions(env), path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...baseOptions(env), path: REFRESH_COOKIE_PATH });
}
