/**
 * On-premises only: creates the one business this installation serves, with
 * its owner. Run once by the first-run script.
 *
 *   BUSINESS_NAME=… OWNER_EMAIL=… OWNER_PASSWORD=… node dist/cli/create-business.js
 *
 * Optional: OWNER_FIRST_NAME, OWNER_LAST_NAME, BUSINESS_SLUG.
 *
 * Safe to repeat: when a business already exists it says so and changes
 * nothing. There is deliberately no HTTP route for this - public sign-up is
 * switched off on-premises - so the business has to come from someone with
 * access to the server. The password is read from the environment and never
 * printed.
 */
import { apiEnvSchema, loadRootEnvFile, parseEnv } from '@rentflow/config/env';
import { createPrismaClient } from '@rentflow/database';
import { emailSchema, passwordSchema, slugify, tenantSlugSchema } from '@rentflow/validation';
import type { PlatformPrismaService } from '../common/database/platform-prisma.service.js';
import { PasswordService } from '../common/security/password.service.js';
import { IdentityRepository } from '../modules/auth/infrastructure/identity.repository.js';

async function main(): Promise<void> {
  loadRootEnvFile();
  const env = parseEnv(apiEnvSchema);
  if (env.DEPLOYMENT_MODE !== 'onprem') {
    throw new Error(
      'This command is for on-premises installations (DEPLOYMENT_MODE=onprem). On the hosted service businesses sign up for themselves.',
    );
  }

  const db = createPrismaClient(env.DATABASE_PLATFORM_URL);
  try {
    const existing = await db.tenant.findFirst({
      where: { status: { not: 'ARCHIVED' } },
      orderBy: { createdAt: 'asc' },
      select: { name: true },
    });
    if (existing) {
      process.stdout.write(
        `This installation already serves "${existing.name}". Nothing was changed.\n`,
      );
      return;
    }

    const businessName = process.env.BUSINESS_NAME?.trim();
    if (!businessName || businessName.length > 120) {
      throw new Error('BUSINESS_NAME is required (at most 120 characters).');
    }
    const email = emailSchema.safeParse(process.env.OWNER_EMAIL);
    if (!email.success) throw new Error('OWNER_EMAIL must be a valid email address.');
    const password = passwordSchema.safeParse(process.env.OWNER_PASSWORD);
    if (!password.success) {
      throw new Error(
        `OWNER_PASSWORD does not meet the password policy: ${password.error.issues
          .map((issue) => issue.message)
          .join('; ')}`,
      );
    }
    const candidate =
      process.env.BUSINESS_SLUG?.trim() || slugify(businessName).slice(0, 40).replace(/-+$/, '');
    const slug = tenantSlugSchema.safeParse(candidate).success ? candidate : 'business';

    const identity = new IdentityRepository({ client: db } as PlatformPrismaService);
    if (await identity.findUserByEmail(email.data)) {
      throw new Error(
        `A user with the address ${email.data} already exists. Use another address for the owner.`,
      );
    }
    const { tenantId, user, pendingApproval } = await identity.registerTenantOwner(
      {
        businessName,
        slug,
        currency: env.DEFAULT_CURRENCY,
        timezone: env.DEFAULT_TIMEZONE,
        email: email.data,
        firstName: process.env.OWNER_FIRST_NAME?.trim() || 'Business',
        lastName: process.env.OWNER_LAST_NAME?.trim() || 'Owner',
        passwordHash: await new PasswordService().hash(password.data),
      },
      {},
    );
    await db.$transaction([
      // Whoever runs this controls the server; the address needs no proof.
      db.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } }),
      // The approval queue belongs to the hosted service.
      ...(pendingApproval
        ? [
            db.tenant.update({
              where: { id: tenantId },
              data: { status: 'ACTIVE', approvedAt: new Date() },
            }),
          ]
        : []),
    ]);
    process.stdout.write(`Business "${businessName}" created with owner ${email.data}.\n`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
