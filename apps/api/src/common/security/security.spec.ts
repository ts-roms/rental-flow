import type { Request, Response } from 'express';
import { SignJWT } from 'jose';
import { describe, expect, it, vi } from 'vitest';
import { stubEnv } from '../../../test/test-env.js';
import { readCookie, setAuthCookies } from './cookies.js';
import { originCheckMiddleware } from './origin.middleware.js';
import { PasswordService } from './password.service.js';
import { TokenService } from './token.service.js';

describe('PasswordService', () => {
  const passwords = new PasswordService();

  it('hashes to an Argon2id PHC string and verifies it', async () => {
    const hash = await passwords.hash('Correct-Horse-42');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);
    expect(await passwords.verify('Correct-Horse-42', hash)).toBe(true);
    expect(await passwords.verify('correct-horse-42', hash)).toBe(false);
  });

  it('salts: the same password hashes differently each time', async () => {
    expect(await passwords.hash('Same-Password-1')).not.toBe(
      await passwords.hash('Same-Password-1'),
    );
  });

  it.each([
    '',
    'plaintext',
    '$2b$10$abcdefghijklmnopqrstuv',
    '$argon2id$v=19$m=999999999,t=2,p=1$YQ$YQ',
  ])('rejects a malformed or oversized stored hash: %s', async (stored) => {
    expect(await passwords.verify('anything', stored)).toBe(false);
  });

  it('the decoy verification completes without an account', async () => {
    await expect(passwords.verifyDecoy('whatever')).resolves.toBeUndefined();
  });
});

describe('TokenService', () => {
  const tokens = new TokenService(stubEnv);
  const claims = { userId: 'user-1', sessionId: 'session-1' };

  it('signs and verifies an access token', async () => {
    const token = await tokens.signAccessToken(claims);
    expect(await tokens.verifyAccessToken(token)).toEqual(claims);
  });

  it('rejects a tampered token and a token signed with another key', async () => {
    const token = await tokens.signAccessToken(claims);
    expect(await tokens.verifyAccessToken(`${token.slice(0, -2)}xx`)).toBeUndefined();
    const other = new TokenService({ ...stubEnv, JWT_ACCESS_SECRET: 'z'.repeat(40) });
    expect(await other.verifyAccessToken(token)).toBeUndefined();
  });

  it('rejects an expired token, an unsigned token, and one for another audience', async () => {
    const key = new TextEncoder().encode(stubEnv.JWT_ACCESS_SECRET);
    const base = () =>
      new SignJWT({ sid: 'session-1' }).setProtectedHeader({ alg: 'HS256' }).setSubject('user-1');
    const expired = await base()
      .setIssuer('rentflow')
      .setAudience('rentflow-api')
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(key);
    const wrongAudience = await base()
      .setIssuer('rentflow')
      .setAudience('someone-else')
      .setExpirationTime('5m')
      .sign(key);
    const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(
      '{"sub":"user-1","sid":"session-1"}',
    ).toString('base64url')}.`;
    expect(await tokens.verifyAccessToken(expired)).toBeUndefined();
    expect(await tokens.verifyAccessToken(wrongAudience)).toBeUndefined();
    expect(await tokens.verifyAccessToken(unsigned)).toBeUndefined();
  });

  it('generates unpredictable opaque tokens and stores only their hash', () => {
    const first = tokens.generateOpaqueToken();
    const second = tokens.generateOpaqueToken();
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first).not.toBe(second);
    expect(tokens.hashOpaqueToken(first)).toMatch(/^[0-9a-f]{64}$/);
    expect(tokens.hashOpaqueToken(first)).toBe(tokens.hashOpaqueToken(first));
  });

  it('binds the CSRF token to one session', () => {
    const token = tokens.csrfTokenFor('session-1');
    expect(tokens.isValidCsrfToken('session-1', token)).toBe(true);
    expect(tokens.isValidCsrfToken('session-2', token)).toBe(false);
    expect(tokens.isValidCsrfToken('session-1', undefined)).toBe(false);
    expect(tokens.isValidCsrfToken('session-1', '')).toBe(false);
    expect(tokens.isValidCsrfToken('session-1', `${token}x`)).toBe(false);
  });
});

describe('cookies', () => {
  const req = (cookie?: string) => ({ headers: { cookie } }) as Request;

  it('reads one cookie among several', () => {
    expect(readCookie(req('a=1; rf_access=abc.def; b=2'), 'rf_access')).toBe('abc.def');
    expect(readCookie(req('a=1'), 'rf_access')).toBeUndefined();
    expect(readCookie(req(undefined), 'rf_access')).toBeUndefined();
    expect(readCookie(req('rf_access=%E0%A4%A'), 'rf_access')).toBeUndefined();
  });

  it('marks cookies Secure when the site is served over HTTPS', () => {
    const cookie = vi.fn();
    setAuthCookies(
      { cookie } as unknown as Response,
      { ...stubEnv, APP_URL: 'https://app.example.com' },
      { accessToken: 'a', refreshToken: 'r' },
    );
    expect(cookie).toHaveBeenCalledWith(
      'rf_access',
      'a',
      expect.objectContaining({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' }),
    );
    expect(cookie).toHaveBeenCalledWith(
      'rf_refresh',
      'r',
      expect.objectContaining({ httpOnly: true, secure: true, path: '/api/v1/auth' }),
    );
  });
});

describe('originCheckMiddleware', () => {
  const run = (method: string, origin?: string) => {
    const next = vi.fn();
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    originCheckMiddleware(['http://localhost:3000/'])(
      { method, headers: { origin } } as Request,
      { status } as unknown as Response,
      next,
    );
    return { next, status, json };
  };

  it('lets through safe methods, allowed origins, and non-browser clients', () => {
    expect(run('GET', 'https://evil.example').next).toHaveBeenCalled();
    expect(run('POST', 'http://localhost:3000').next).toHaveBeenCalled();
    expect(run('POST', undefined).next).toHaveBeenCalled();
  });

  it.each(['https://evil.example', 'null', 'http://localhost:3000.evil.example'])(
    'refuses a state-changing request from %s',
    (origin) => {
      const { next, status, json } = run('DELETE', origin);
      expect(next).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledWith(403);
      expect(json.mock.calls[0]![0].error.code).toBe('ORIGIN_NOT_ALLOWED');
    },
  );
});
