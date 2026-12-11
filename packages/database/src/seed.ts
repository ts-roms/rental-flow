// Reference-data seed: permission catalogue, system-role templates, and the
// initial subscription plans.
// Safe to run repeatedly and required after every deploy that changes them.
// It creates no tenants, users, or business data.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { syncAccessCatalogue } from './access-sync.js';
import { createPrismaClient } from './index.js';
import { ensureInitialPlans } from './saas/plans.js';
import { provisionTenantDefaults } from './saas/subscriptions.js';

const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const url = process.env.DATABASE_PLATFORM_URL;
if (!url) {
  process.stderr.write('DATABASE_PLATFORM_URL is not set.\n');
  process.exit(1);
}

const prisma = createPrismaClient(url);
try {
  await syncAccessCatalogue(prisma);
  const count = await prisma.permission.count();
  process.stdout.write(`Access catalogue synchronised: ${count} permissions.\n`);

  const created = await ensureInitialPlans(prisma);
  process.stdout.write(`Subscription plans: ${created} created; existing plans left unchanged.\n`);

  // Tenants created before subscriptions, branches, and settings existed.
  const incomplete = await prisma.tenant.findMany({
    where: { OR: [{ subscription: null }, { businessSettings: null }, { branches: { none: {} } }] },
    select: { id: true },
  });
  for (const tenant of incomplete) {
    await prisma.$transaction((tx) => provisionTenantDefaults(tx, tenant.id));
  }
  if (incomplete.length > 0) {
    process.stdout.write(`Completed defaults for ${incomplete.length} existing tenants.\n`);
  }

  // Categories made from a template before categories remembered which one:
  // the audit entry did. Counted towards the plan's business-type limit.
  const marked = await prisma.$executeRaw`
    UPDATE rental_categories AS c
    SET template_key = a.metadata ->> 'template'
    FROM audit_logs AS a
    WHERE c.template_key IS NULL
      AND a.tenant_id = c.tenant_id
      AND a.entity_type = 'category'
      AND a.action = 'category.created'
      AND a.entity_id = c.id::text
      AND jsonb_typeof(a.metadata) = 'object'
      AND a.metadata ? 'template'`;
  if (marked > 0) {
    process.stdout.write(`Marked ${marked} existing categories with their business type.\n`);
  }
} finally {
  await prisma.$disconnect();
}
