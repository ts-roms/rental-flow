import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'prisma/config';

// Prisma does not read .env on its own. Load the workspace-root file when it
// exists; variables already present in the environment take precedence.
const rootEnv = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Migrations run as the schema owner, never as the runtime role.
    // The placeholder lets `prisma generate` run where no database is configured.
    url: process.env.DATABASE_MIGRATION_URL ?? 'postgresql://unset:unset@localhost:5432/unset',
  },
});
