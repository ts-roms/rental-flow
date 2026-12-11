/**
 * Public keys this build trusts to sign licences, by key id.
 *
 * A value is the base64 of the key's SubjectPublicKeyInfo (what
 * `pnpm --filter @rentflow/licensing licence keygen` prints). Public keys are
 * safe to commit. The matching private keys are NOT in this repository and
 * must never be: whoever holds one can issue licences.
 *
 * To start issuing licences: run `licence keygen`, keep the private key file
 * somewhere safe outside the repository, and add the printed line here before
 * building the images that ship to customers. Until a key is listed, a
 * production build accepts no licence at all.
 *
 * To replace a key: add the new one under a new id and keep the old entry for
 * as long as licences signed with it are in use.
 */
export const PRODUCTION_PUBLIC_KEYS: Readonly<Record<string, string>> = {};

/**
 * DEVELOPMENT AND TESTS ONLY. Its private half is committed in dev-key.ts, so
 * anyone can sign with it. `trustedKeys` leaves it out whenever NODE_ENV is
 * staging or production.
 */
export const DEV_KEY_ID = 'dev-only';
export const DEV_PUBLIC_KEY = 'MCowBQYDK2VwAyEAQ73qrXJpRK2DH6gbaVBOMAzink47Eu11mwgglpkwtxU=';

/** The keys a process running as `nodeEnv` accepts. */
export function trustedKeys(nodeEnv: string | undefined): Readonly<Record<string, string>> {
  if (nodeEnv === 'development' || nodeEnv === 'test') {
    return { ...PRODUCTION_PUBLIC_KEYS, [DEV_KEY_ID]: DEV_PUBLIC_KEY };
  }
  // Anything else, including an unset or misspelt NODE_ENV, gets no dev key.
  return PRODUCTION_PUBLIC_KEYS;
}
