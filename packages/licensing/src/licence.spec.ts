import { createPrivateKey, sign as cryptoSign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { DEV_PRIVATE_KEY } from './dev-key.js';
import { LICENCE_PREFIX, LICENCE_VERSION, type LicencePayload } from './format.js';
import { DEV_KEY_ID, DEV_PUBLIC_KEY, PRODUCTION_PUBLIC_KEYS, trustedKeys } from './keys.js';
import { generateSigningKeyPair, publicKeyOf, signLicence } from './sign.js';
import { evaluateLicence } from './state.js';
import { verifyLicence } from './verify.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2027-03-01T00:00:00Z');
const devKeys = { [DEV_KEY_ID]: DEV_PUBLIC_KEY };

function payload(overrides: Partial<LicencePayload> = {}): LicencePayload {
  return {
    v: LICENCE_VERSION,
    id: 'b4f6e7c2-0000-4000-8000-000000000001',
    kid: DEV_KEY_ID,
    customer: { name: 'Acme Rentals', reference: 'C-1001' },
    edition: 'Professional',
    issuedAt: '2027-01-01T00:00:00.000Z',
    expiresAt: '2028-01-01T00:00:00.000Z',
    graceDays: 14,
    features: ['custom_roles', 'maintenance'],
    limits: {
      maxUsers: 10,
      maxBranches: 2,
      maxStorageMb: null,
      maxBookingsPerMonth: 500,
      maxBusinessTypes: 3,
    },
    ...overrides,
  };
}

const sign = (overrides: Partial<LicencePayload> = {}) =>
  signLicence(payload(overrides), DEV_PRIVATE_KEY);

/** Re-encodes the payload of a signed licence without re-signing it. */
function tamper(token: string, change: (body: Record<string, unknown>) => void): string {
  const [prefix, body, signature] = token.split('.') as [string, string, string];
  const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Record<
    string,
    unknown
  >;
  change(parsed);
  return `${prefix}.${Buffer.from(JSON.stringify(parsed)).toString('base64url')}.${signature}`;
}

describe('verifyLicence', () => {
  it('reads a licence issued before business types were limited as unlimited', () => {
    const limits = { maxUsers: 10, maxBranches: 2, maxStorageMb: null, maxBookingsPerMonth: 500 };
    const result = verifyLicence(sign({ limits: limits as LicencePayload['limits'] }), devKeys);
    expect(result.ok && result.licence.limits.maxBusinessTypes).toBe(null);
  });

  it('accepts a licence signed with a trusted key and reads it', () => {
    const result = verifyLicence(sign(), devKeys);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.licence).toMatchObject({
      id: 'b4f6e7c2-0000-4000-8000-000000000001',
      keyId: DEV_KEY_ID,
      customer: { name: 'Acme Rentals', reference: 'C-1001' },
      edition: 'Professional',
      graceDays: 14,
      features: ['custom_roles', 'maintenance'],
      limits: { maxUsers: 10, maxBranches: 2, maxStorageMb: null, maxBookingsPerMonth: 500 },
    });
    expect(result.licence.expiresAt.toISOString()).toBe('2028-01-01T00:00:00.000Z');
    // notBefore defaults to the issue date.
    expect(result.licence.notBefore.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('accepts a licence that email or an editor has wrapped over several lines', () => {
    const token = sign();
    const wrapped = `  ${token.replace(/(.{40})/g, '$1\r\n')}\n`;
    expect(verifyLicence(wrapped, devKeys).ok).toBe(true);
  });

  it.each([
    [
      'a later expiry',
      (body: Record<string, unknown>) => (body.expiresAt = '2099-01-01T00:00:00.000Z'),
    ],
    [
      'a higher user limit',
      (body: Record<string, unknown>) => ((body.limits as { maxUsers: number }).maxUsers = 9999),
    ],
    [
      'an extra feature',
      (body: Record<string, unknown>) => (body.features as string[]).push('public_site'),
    ],
    [
      'another customer',
      (body: Record<string, unknown>) => (body.customer = { name: 'Someone Else' }),
    ],
  ])('rejects a licence altered to carry %s', (_label, change) => {
    const result = verifyLicence(tamper(sign(), change), devKeys);
    expect(result).toMatchObject({ ok: false, reason: 'BAD_SIGNATURE' });
  });

  it('rejects a licence whose signature has been altered or cut short', () => {
    const token = sign();
    const flipped = token.slice(0, -2) + (token.endsWith('AA') ? 'BB' : 'AA');
    expect(verifyLicence(flipped, devKeys)).toMatchObject({ ok: false, reason: 'BAD_SIGNATURE' });
    expect(verifyLicence(token.slice(0, -10), devKeys)).toMatchObject({
      ok: false,
      reason: 'BAD_SIGNATURE',
    });
  });

  it('rejects a licence signed by a key that is not trusted', () => {
    const stranger = generateSigningKeyPair();
    // Signed by someone else but claiming the trusted key id.
    const forged = signLicence(payload(), stranger.privateKeyPem);
    expect(verifyLicence(forged, devKeys)).toMatchObject({ ok: false, reason: 'BAD_SIGNATURE' });
    // Signed by someone else under their own key id.
    const own = signLicence(payload({ kid: 'stranger' }), stranger.privateKeyPem);
    expect(verifyLicence(own, devKeys)).toMatchObject({ ok: false, reason: 'UNKNOWN_KEY' });
    // And accepted once that key is trusted, which shows the test is not vacuous.
    expect(verifyLicence(own, { stranger: stranger.publicKey }).ok).toBe(true);
  });

  it('does not look keys up on the prototype', () => {
    const token = tamper(sign(), (body) => (body.kid = 'constructor'));
    expect(verifyLicence(token, devKeys)).toMatchObject({ ok: false, reason: 'UNKNOWN_KEY' });
  });

  it.each([
    ['nothing', ''],
    ['plain text', 'this is not a licence'],
    ['another prefix', sign().replace(LICENCE_PREFIX, 'RENTFLOW-LICENCE-9')],
    ['a missing part', sign().split('.').slice(0, 2).join('.')],
    ['a payload that is not JSON', `${LICENCE_PREFIX}.bm90IGpzb24.AAAA`],
    ['an oversized file', `${LICENCE_PREFIX}.${'A'.repeat(20_000)}.AAAA`],
  ])('rejects %s as malformed', (_label, input) => {
    expect(verifyLicence(input, devKeys)).toMatchObject({ ok: false, reason: 'MALFORMED' });
  });

  it('ignores feature keys this build does not know', () => {
    const result = verifyLicence(sign({ features: ['maintenance', 'teleportation'] }), devKeys);
    expect(result.ok && result.licence.features).toEqual(['maintenance']);
  });

  it('rejects a properly signed document that is not a usable licence', () => {
    // signLicence refuses to produce these, so sign by hand.
    const forge = (overrides: Record<string, unknown>) => {
      const good = sign();
      const [prefix, body] = good.split('.') as [string, string];
      const parsed = {
        ...JSON.parse(Buffer.from(body, 'base64url').toString('utf8')),
        ...overrides,
      };
      const encoded = Buffer.from(JSON.stringify(parsed)).toString('base64url');
      const signature = cryptoSign(
        null,
        Buffer.from(`${prefix}.${encoded}`, 'ascii'),
        createPrivateKey(DEV_PRIVATE_KEY),
      ).toString('base64url');
      return `${prefix}.${encoded}.${signature}`;
    };
    for (const bad of [
      { v: 2 },
      { expiresAt: 'soon' },
      { expiresAt: '2026-01-01T00:00:00.000Z' },
      { graceDays: 4000 },
      { limits: { maxUsers: -1, maxBranches: 1, maxStorageMb: 1, maxBookingsPerMonth: 1 } },
      { features: 'all' },
      { customer: {} },
    ]) {
      expect(verifyLicence(forge(bad), devKeys)).toMatchObject({
        ok: false,
        reason: 'INVALID_PAYLOAD',
      });
    }
  });
});

describe('signLicence', () => {
  it('refuses to sign a malformed licence', () => {
    expect(() => sign({ graceDays: -1 })).toThrow(/grace period/);
    expect(() => sign({ expiresAt: '2026-06-01T00:00:00.000Z' })).toThrow(/ends before it starts/);
  });

  it('derives the public key that verifies its signatures', () => {
    expect(publicKeyOf(DEV_PRIVATE_KEY)).toBe(DEV_PUBLIC_KEY);
  });
});

describe('trustedKeys', () => {
  it('accepts the development key only in development and tests', () => {
    expect(trustedKeys('development')).toHaveProperty(DEV_KEY_ID);
    expect(trustedKeys('test')).toHaveProperty(DEV_KEY_ID);
  });

  it.each(['production', 'staging', undefined, 'prod', ''])(
    'leaves the development key out when NODE_ENV is %s',
    (nodeEnv) => {
      const keys = trustedKeys(nodeEnv);
      expect(keys).not.toHaveProperty(DEV_KEY_ID);
      expect(verifyLicence(sign(), keys)).toMatchObject({ ok: false, reason: 'UNKNOWN_KEY' });
    },
  );

  it('never lists the development key among the production keys', () => {
    expect(Object.keys(PRODUCTION_PUBLIC_KEYS)).not.toContain(DEV_KEY_ID);
    expect(Object.values(PRODUCTION_PUBLIC_KEYS)).not.toContain(DEV_PUBLIC_KEY);
  });
});

describe('evaluateLicence', () => {
  const licence = (expiresAt: Date, extra: Partial<LicencePayload> = {}) => {
    const result = verifyLicence(
      sign({ issuedAt: '2026-01-01T00:00:00.000Z', expiresAt: expiresAt.toISOString(), ...extra }),
      devKeys,
    );
    if (!result.ok) throw new Error(result.message);
    return result.licence;
  };
  const inDays = (days: number) => new Date(NOW.getTime() + days * DAY);

  it('is valid while expiry is more than 30 days away', () => {
    expect(evaluateLicence(licence(inDays(31)), NOW)).toMatchObject({
      state: 'VALID',
      usable: true,
      daysRemaining: 31,
    });
  });

  it('warns from 30 days before expiry', () => {
    expect(evaluateLicence(licence(inDays(30)), NOW)).toMatchObject({
      state: 'EXPIRING',
      usable: true,
      daysRemaining: 30,
    });
    expect(evaluateLicence(licence(new Date(NOW.getTime() + 1000)), NOW)).toMatchObject({
      state: 'EXPIRING',
      usable: true,
      daysRemaining: 1,
    });
  });

  it('keeps working through the grace period, then becomes read-only', () => {
    const expired = licence(inDays(-3));
    expect(evaluateLicence(expired, NOW)).toMatchObject({
      state: 'GRACE',
      usable: true,
      daysRemaining: -3,
      graceDaysRemaining: 11,
    });
    expect(evaluateLicence(expired, NOW).graceEndsAt).toEqual(inDays(11));
    // The last moment of grace, and the first moment after it.
    expect(evaluateLicence(expired, new Date(inDays(11).getTime() - 1))).toMatchObject({
      state: 'GRACE',
      usable: true,
    });
    expect(evaluateLicence(expired, inDays(11))).toMatchObject({
      state: 'EXPIRED',
      usable: false,
      graceDaysRemaining: 0,
    });
  });

  it('is read-only at the moment of expiry when there is no grace period', () => {
    const noGrace = licence(inDays(-1), { graceDays: 0 });
    expect(evaluateLicence(noGrace, NOW)).toMatchObject({ state: 'EXPIRED', usable: false });
    expect(evaluateLicence(licence(NOW, { graceDays: 0 }), NOW)).toMatchObject({
      state: 'EXPIRED',
      usable: false,
    });
  });

  it('is read-only before the licence starts', () => {
    const future = licence(inDays(400), { notBefore: inDays(10).toISOString() });
    expect(evaluateLicence(future, NOW)).toMatchObject({ state: 'NOT_YET_VALID', usable: false });
    expect(evaluateLicence(future, inDays(10))).toMatchObject({ state: 'VALID', usable: true });
  });
});
