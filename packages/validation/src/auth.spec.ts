import { describe, expect, it } from 'vitest';
import {
  acceptInvitationSchema,
  changePasswordSchema,
  createRoleSchema,
  customRoleKey,
  emailSchema,
  opaqueTokenSchema,
  passwordSchema,
  registerSchema,
  slugify,
  tenantSlugSchema,
  updateMemberRolesSchema,
} from './auth.js';

const ok = (schema: { safeParse(v: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe('passwordSchema', () => {
  it.each(['correct-horse-9', 'Tr0ub4dor&3xyz', 'ñandú-azul-2026'])('accepts %s', (password) => {
    expect(ok(passwordSchema, password)).toBe(true);
  });

  it.each([
    ['too short', 'abc12345'],
    ['no number', 'onlyletters-here'],
    ['no letter', '12345678901234'],
    ['common', 'Password123'],
    ['too long', `a1${'x'.repeat(127)}`],
  ])('rejects a password that is %s', (_label, password) => {
    expect(ok(passwordSchema, password)).toBe(false);
  });
});

describe('emailSchema', () => {
  it('trims and lowercases', () => {
    expect(emailSchema.parse('  Maria.Santos@Example.COM ')).toBe('maria.santos@example.com');
  });

  it.each(['not-an-email', 'a@', '@b.com', ''])('rejects %j', (value) => {
    expect(ok(emailSchema, value)).toBe(false);
  });
});

describe('registerSchema', () => {
  const valid = {
    businessName: 'Manila Court Rentals',
    firstName: 'Maria',
    lastName: 'Santos',
    email: 'maria.santos@example.com',
    password: 'correct-horse-9',
  };

  it('accepts a valid registration', () => {
    expect(ok(registerSchema, valid)).toBe(true);
  });

  it('rejects a password containing the email name', () => {
    const result = registerSchema.safeParse({ ...valid, password: 'maria.santos-2026' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['password']);
  });

  it('strips unknown fields such as a client-supplied tenant or role', () => {
    const parsed = registerSchema.parse({ ...valid, tenantId: 'x', isPlatformAdmin: true });
    expect(parsed).not.toHaveProperty('tenantId');
    expect(parsed).not.toHaveProperty('isPlatformAdmin');
  });
});

describe('changePasswordSchema', () => {
  it('rejects reusing the current password', () => {
    expect(
      ok(changePasswordSchema, {
        currentPassword: 'correct-horse-9',
        newPassword: 'correct-horse-9',
      }),
    ).toBe(false);
  });
});

describe('tenant slugs', () => {
  it.each([
    ['Manila Court Rentals', 'manila-court-rentals'],
    ["  Jo's  Dress & Gown Co.  ", 'jo-s-dress-gown-co'],
    ['Niño Événements', 'nino-evenements'],
    ['---', ''],
  ])('slugify(%j) is %j', (name, expected) => {
    expect(slugify(name)).toBe(expected);
  });

  it.each(['manila-courts', 'abc', 'a1-b2-c3'])('accepts %s', (slug) => {
    expect(ok(tenantSlugSchema, slug)).toBe(true);
  });

  it.each([
    ['too short', 'ab'],
    ['leading hyphen', '-courts'],
    ['trailing hyphen', 'courts-'],
    ['uppercase is normalised, spaces are not', 'my courts'],
    ['reserved', 'admin'],
    ['reserved', 'api'],
    ['path traversal', '../etc'],
  ])('rejects a slug that is %s', (_label, slug) => {
    expect(ok(tenantSlugSchema, slug)).toBe(false);
  });
});

describe('opaqueTokenSchema', () => {
  it('accepts base64url and rejects anything else', () => {
    expect(ok(opaqueTokenSchema, 'A'.repeat(43))).toBe(true);
    expect(ok(opaqueTokenSchema, 'short')).toBe(false);
    expect(ok(opaqueTokenSchema, `${'A'.repeat(40)}' OR 1=1`)).toBe(false);
  });
});

describe('role and member schemas', () => {
  it('rejects permissions that are not in the catalogue', () => {
    expect(ok(createRoleSchema, { name: 'Helper', permissions: ['members.read'] })).toBe(true);
    expect(ok(createRoleSchema, { name: 'Helper', permissions: ['platform.everything'] })).toBe(
      false,
    );
  });

  it('rejects duplicate role IDs and an empty list', () => {
    const id = '0195a1e2-7c3b-7d4e-8f5a-6b7c8d9e0f1a';
    expect(ok(updateMemberRolesSchema, { roleIds: [id] })).toBe(true);
    expect(ok(updateMemberRolesSchema, { roleIds: [id, id] })).toBe(false);
    expect(ok(updateMemberRolesSchema, { roleIds: [] })).toBe(false);
  });

  it('derives custom role keys that satisfy the database format', () => {
    expect(customRoleKey('Night shift')).toBe('CUSTOM_NIGHT_SHIFT');
    expect(customRoleKey('!!!')).toBe('CUSTOM_ROLE');
    expect(customRoleKey('Événements & Co')).toMatch(/^[A-Z][A-Z0-9_]{1,62}$/);
  });

  it('requires a password to accept an invitation', () => {
    expect(ok(acceptInvitationSchema, { token: 'A'.repeat(43), password: '' })).toBe(false);
  });
});
