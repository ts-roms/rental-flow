import { PERMISSION_KEYS, type PermissionKey } from '@rentflow/types';
import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

// ---------------------------------------------------------------------------
// Password policy
// ---------------------------------------------------------------------------

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** Passwords so common that length alone does not make them acceptable. */
const COMMON_PASSWORDS = new Set([
  'password123',
  'password1234',
  'passw0rd123',
  '1234567890',
  '12345678910',
  '0123456789',
  'qwertyuiop',
  'qwerty12345',
  'qwerty123456',
  'iloveyou123',
  'letmein12345',
  'welcome12345',
  'admin123456',
  'administrator',
  'changeme123',
  'abc1234567',
  '1q2w3e4r5t',
  '1q2w3e4r5t6y',
  'rentflow123',
]);

export const PASSWORD_RULES = [
  `At least ${PASSWORD_MIN_LENGTH} characters`,
  'At least one letter and one number',
  'Not a commonly used password',
  'Does not contain your email name',
] as const;

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters`)
  .refine((value) => /\p{L}/u.test(value) && /\d/.test(value), {
    message: 'Include at least one letter and one number',
  })
  .refine((value) => !COMMON_PASSWORDS.has(value.toLowerCase()), {
    message: 'This password is too common',
  });

/** True when the password contains the name part of the email address (4+ characters). */
export function passwordContainsEmailName(password: string, email: string): boolean {
  const local = email.split('@')[0]?.toLowerCase();
  return !!local && local.length >= 4 && password.toLowerCase().includes(local);
}

export const PASSWORD_CONTAINS_EMAIL_MESSAGE = 'The password must not contain your email name';

function refinePasswordAgainstEmail(
  data: { email?: string; password?: string },
  ctx: z.RefinementCtx,
  path: string,
): void {
  if (data.email && data.password && passwordContainsEmailName(data.password, data.email)) {
    ctx.addIssue({ code: 'custom', path: [path], message: PASSWORD_CONTAINS_EMAIL_MESSAGE });
  }
}

// ---------------------------------------------------------------------------
// Shared fields
// ---------------------------------------------------------------------------

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Enter a valid email address'));

const personName = z.string().trim().min(1, 'Required').max(80);

/** Opaque token from an emailed link (base64url of 32 random bytes). */
export const opaqueTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{32,128}$/, 'The link is invalid');

const uuid = z.uuid();

// ---------------------------------------------------------------------------
// Tenant slug
// ---------------------------------------------------------------------------

/** Slugs that would collide with application routes or look official. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  'app',
  'api',
  'admin',
  'platform',
  'auth',
  'login',
  'logout',
  'register',
  'signup',
  'signin',
  'account',
  'accept-invite',
  'forgot-password',
  'reset-password',
  'verify-email',
  'health',
  'docs',
  'static',
  'assets',
  'public',
  'www',
  'mail',
  'support',
  'help',
  'status',
  'billing',
  'pricing',
  'about',
  'terms',
  'privacy',
  'rentflow',
  '_next',
]);

export const tenantSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9]([a-z0-9-]{1,61})[a-z0-9]$/,
    'Use 3 to 63 lowercase letters, numbers, or hyphens, starting and ending with a letter or number',
  )
  .refine((value) => !RESERVED_SLUGS.has(value), { message: 'This address is reserved' });

/** Derives a URL slug from a business name. May return a value that still fails `tenantSlugSchema`. */
export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/g, '');
}

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------

/** A new business starts with one business type; its plan decides how many more. */
export const MAX_BUSINESS_TYPES_AT_SIGN_UP = 1;

export const registerSchema = z
  .object({
    businessName: z.string().trim().min(2, 'Enter your business name').max(120),
    firstName: personName,
    lastName: personName,
    email: emailSchema,
    password: passwordSchema,
    /**
     * What the business rents out: a key from the public list of business types.
     * It sets up a ready-made category. None is fine. More can be added later,
     * as far as the plan allows.
     */
    businessTypes: z
      .array(z.string().trim().min(1).max(60))
      .max(MAX_BUSINESS_TYPES_AT_SIGN_UP, 'Choose one business type')
      .optional(),
  })
  .superRefine((data, ctx) => refinePasswordAgainstEmail(data, ctx, 'password'));
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  // Not the password policy: existing passwords are only compared, never judged.
  password: z.string().min(1, 'Enter your password').max(PASSWORD_MAX_LENGTH),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: opaqueTokenSchema,
  password: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const verifyEmailSchema = z.object({ token: opaqueTokenSchema });
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password').max(PASSWORD_MAX_LENGTH),
    newPassword: passwordSchema,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    path: ['newPassword'],
    message: 'Choose a password you have not just used',
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/** A signed-in person changing the name on their own account. */
export const updateProfileSchema = z.object({ firstName: personName, lastName: personName });
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const switchTenantSchema = z.object({ tenantId: uuid });
export type SwitchTenantInput = z.infer<typeof switchTenantSchema>;

// ---------------------------------------------------------------------------
// Invitations and members
// ---------------------------------------------------------------------------

export const createInvitationSchema = z.object({
  email: emailSchema,
  roleId: uuid,
});
export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

/**
 * Accepting an invitation. A new person supplies a name and chooses a password;
 * a person who already has an account confirms that account's password.
 */
export const acceptInvitationSchema = z.object({
  token: opaqueTokenSchema,
  firstName: personName.optional(),
  lastName: personName.optional(),
  password: z.string().min(1, 'Enter a password').max(PASSWORD_MAX_LENGTH),
});
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

export const updateMemberRolesSchema = z.object({
  roleIds: z
    .array(uuid)
    .min(1, 'Select at least one role')
    .max(20)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'Duplicate roles' }),
});
export type UpdateMemberRolesInput = z.infer<typeof updateMemberRolesSchema>;

export const updateMemberStatusSchema = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) });
export type UpdateMemberStatusInput = z.infer<typeof updateMemberStatusSchema>;

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

const permissionKeys = z
  .array(z.enum(PERMISSION_KEYS as [PermissionKey, ...PermissionKey[]]))
  .max(PERMISSION_KEYS.length)
  .refine((keys) => new Set(keys).size === keys.length, { message: 'Duplicate permissions' });

export const createRoleSchema = z.object({
  name: z.string().trim().min(2, 'Enter a role name').max(60),
  description: z.string().trim().max(200).default(''),
  permissions: permissionKeys,
});
export type CreateRoleInput = z.infer<typeof createRoleSchema>;

export const updateRoleSchema = createRoleSchema;

/** What a built-in role may do. Its name and description are not the business's to change. */
export const updateRolePermissionsSchema = createRoleSchema.pick({ permissions: true });
export type UpdateRolePermissionsInput = z.infer<typeof updateRolePermissionsSchema>;
export type UpdateRoleInput = CreateRoleInput;

/** Derives the stored key of a custom role from its name, for example "Night shift" → CUSTOM_NIGHT_SHIFT. */
export function customRoleKey(name: string): string {
  const base = slugify(name).replace(/-/g, '_').toUpperCase().slice(0, 50) || 'ROLE';
  return `CUSTOM_${base}`;
}

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------

export const auditQuerySchema = paginationQuerySchema.pick({ page: true, pageSize: true }).extend({
  action: z.string().trim().max(80).optional(),
  entityType: z.string().trim().max(80).optional(),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;

export const idParamSchema = uuid;
