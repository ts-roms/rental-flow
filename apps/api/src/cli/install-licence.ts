/**
 * On-premises only: installs a licence from a file, without signing in.
 *
 *   node dist/cli/install-licence.js /path/to/rentflow.lic
 *   node dist/cli/install-licence.js - < rentflow.lic      (from standard input)
 *
 * The same checks apply as on the licence page: the file must be signed by a
 * key this build trusts and be usable today. The API picks the new licence up
 * within half a minute; no restart is needed.
 */
import { readFileSync } from 'node:fs';
import { apiEnvSchema, loadRootEnvFile, parseEnv } from '@rentflow/config/env';
import { createPrismaClient, licenceStanding, loadLicence, saveLicence } from '@rentflow/database';
import {
  evaluateLicence,
  normaliseLicenceText,
  trustedKeys,
  verifyLicence,
} from '@rentflow/licensing';

async function main(): Promise<void> {
  loadRootEnvFile();
  const env = parseEnv(apiEnvSchema);
  if (env.DEPLOYMENT_MODE !== 'onprem') {
    throw new Error('Licences apply to on-premises installations (DEPLOYMENT_MODE=onprem).');
  }
  const source = process.argv[2];
  if (!source) throw new Error('Give the licence file, or - to read it from standard input.');
  const token = normaliseLicenceText(readFileSync(source === '-' ? 0 : source, 'utf8'));

  const result = verifyLicence(token, trustedKeys(env.NODE_ENV));
  if (!result.ok) throw new Error(`Licence rejected: ${result.message}`);
  const { licence } = result;

  const db = createPrismaClient(env.DATABASE_PLATFORM_URL);
  try {
    // Judged at the recorded clock, like the API does, never an earlier time.
    const { judgedAt } = licenceStanding(await loadLicence(db, env.NODE_ENV), new Date());
    const { state } = evaluateLicence(licence, judgedAt);
    if (state === 'EXPIRED' || state === 'NOT_YET_VALID') {
      throw new Error(
        state === 'EXPIRED'
          ? `Licence rejected: it expired on ${licence.expiresAt.toISOString().slice(0, 10)}.`
          : `Licence rejected: it starts on ${licence.notBefore.toISOString().slice(0, 10)}.`,
      );
    }
    await db.$transaction(async (tx) => {
      await saveLicence(tx, {
        token,
        installedAt: new Date().toISOString(),
        installedBy: 'server',
      });
      await tx.auditLog.create({
        data: {
          action: 'platform.licence_installed',
          entityType: 'licence',
          metadata: {
            licenceId: licence.id,
            customer: licence.customer.name,
            edition: licence.edition,
            expiresAt: licence.expiresAt.toISOString(),
            via: 'cli',
          },
        },
      });
    });
    process.stdout.write(
      `Licence for ${licence.customer.name} (${licence.edition}) installed. Valid until ${licence.expiresAt.toISOString().slice(0, 10)}.\n`,
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
