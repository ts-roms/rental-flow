/**
 * Creates a platform administrator, or promotes an existing user to one.
 *
 *   PLATFORM_ADMIN_EMAIL=… PLATFORM_ADMIN_PASSWORD=… pnpm --filter @rentflow/api platform-admin
 *
 * There is deliberately no HTTP route for this: the first administrator has
 * to come from someone with access to the server. The password is read from
 * the environment and never printed.
 */
import { apiEnvSchema, loadRootEnvFile, parseEnv } from '@rentflow/config/env';
import { createPrismaClient } from '@rentflow/database';
import { emailSchema, passwordSchema } from '@rentflow/validation';
import { PasswordService } from '../common/security/password.service.js';

async function main(): Promise<void> {
  loadRootEnvFile();
  const env = parseEnv(apiEnvSchema);

  const email = emailSchema.safeParse(process.env.PLATFORM_ADMIN_EMAIL);
  if (!email.success) throw new Error('PLATFORM_ADMIN_EMAIL must be a valid email address.');
  const db = createPrismaClient(env.DATABASE_PLATFORM_URL);
  try {
    const existing = await db.user.findUnique({ where: { email: email.data } });
    if (existing) {
      await db.$transaction([
        db.user.update({ where: { id: existing.id }, data: { isPlatformAdmin: true } }),
        db.auditLog.create({
          data: {
            action: 'platform.admin_granted',
            entityType: 'user',
            entityId: existing.id,
            metadata: { via: 'cli' },
          },
        }),
      ]);
      process.stdout.write(`Existing user ${email.data} is now a platform administrator.\n`);
      return;
    }

    const password = passwordSchema.safeParse(process.env.PLATFORM_ADMIN_PASSWORD);
    if (!password.success) {
      throw new Error(
        `PLATFORM_ADMIN_PASSWORD does not meet the password policy: ${password.error.issues
          .map((issue) => issue.message)
          .join('; ')}`,
      );
    }
    const passwordHash = await new PasswordService().hash(password.data);
    await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: email.data,
          firstName: process.env.PLATFORM_ADMIN_FIRST_NAME?.trim() || 'Platform',
          lastName: process.env.PLATFORM_ADMIN_LAST_NAME?.trim() || 'Administrator',
          passwordHash,
          isPlatformAdmin: true,
          // Whoever runs this controls the server; the address needs no proof.
          emailVerifiedAt: new Date(),
        },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: {
          action: 'platform.admin_created',
          entityType: 'user',
          entityId: user.id,
          metadata: { via: 'cli' },
        },
      });
    });
    process.stdout.write(`Platform administrator ${email.data} created.\n`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
