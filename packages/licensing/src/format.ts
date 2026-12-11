import { FEATURE_KEYS, type FeatureKey, type PlanLimits } from '@rentflow/types';

/**
 * A licence file is one line of text:
 *
 *   RENTFLOW-LICENCE-1.<payload>.<signature>
 *
 * `payload` is the base64url of a JSON document (LicencePayload) and
 * `signature` the base64url of an Ed25519 signature over the ASCII bytes of
 * everything before the last dot. Nothing in it is secret; what makes it a
 * licence is that only the holder of the private key can produce the signature.
 */
export const LICENCE_PREFIX = 'RENTFLOW-LICENCE-1';
export const LICENCE_VERSION = 1;

export interface LicencePayload {
  v: typeof LICENCE_VERSION;
  /** Unique per issued licence. */
  id: string;
  /** Which signing key was used, so keys can be replaced over time. */
  kid: string;
  customer: {
    name: string;
    /** The supplier's own reference for the customer or contract. */
    reference?: string;
  };
  /** Shown to people: "Professional", "Enterprise", ... Decides nothing. */
  edition: string;
  /** ISO 8601, UTC. */
  issuedAt: string;
  /** The licence is not usable before this moment. Defaults to issuedAt. */
  notBefore?: string;
  expiresAt: string;
  /** Days after expiry during which everything still works. */
  graceDays: number;
  /** Feature keys from FEATURES. Keys this build does not know are ignored. */
  features: string[];
  /** A null limit means unlimited. */
  limits: PlanLimits;
  note?: string;
}

/** A verified licence, with dates parsed and features narrowed to known keys. */
export interface Licence {
  id: string;
  keyId: string;
  customer: { name: string; reference: string | null };
  edition: string;
  issuedAt: Date;
  notBefore: Date;
  expiresAt: Date;
  graceDays: number;
  features: FeatureKey[];
  limits: PlanLimits;
  note: string | null;
}

export const MAX_GRACE_DAYS = 90;
/** A licence file is small; anything larger is not one. */
export const MAX_LICENCE_LENGTH = 8192;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const text = (value: unknown, max = 200): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;

function date(value: unknown): Date | undefined {
  if (typeof value !== 'string') return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

const limit = (value: unknown): value is number | null =>
  value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 0);

/**
 * Checks the shape of a payload. Returns the licence, or a sentence saying
 * what is wrong. Called only after the signature has been verified, and by the
 * issuing tool before signing, so a malformed licence is never issued.
 */
export function parsePayload(raw: unknown): Licence | string {
  if (!isRecord(raw)) return 'The licence is not a document.';
  if (raw.v !== LICENCE_VERSION) return 'The licence was made for a different version of RentFlow.';
  if (!text(raw.id, 64)) return 'The licence has no identifier.';
  if (!text(raw.kid, 64)) return 'The licence does not say which key signed it.';
  if (!isRecord(raw.customer) || !text(raw.customer.name)) return 'The licence names no customer.';
  if (!text(raw.edition, 60)) return 'The licence has no edition.';

  const issuedAt = date(raw.issuedAt);
  const expiresAt = date(raw.expiresAt);
  const notBefore = raw.notBefore === undefined ? issuedAt : date(raw.notBefore);
  if (!issuedAt || !expiresAt || !notBefore) return 'The licence has an unreadable date.';
  if (expiresAt <= notBefore) return 'The licence ends before it starts.';

  const { graceDays } = raw;
  if (
    typeof graceDays !== 'number' ||
    !Number.isInteger(graceDays) ||
    graceDays < 0 ||
    graceDays > MAX_GRACE_DAYS
  ) {
    return `The grace period must be between 0 and ${MAX_GRACE_DAYS} days.`;
  }

  if (!Array.isArray(raw.features) || !raw.features.every((key) => typeof key === 'string')) {
    return 'The licence has an unreadable feature list.';
  }
  const listed = new Set(raw.features as string[]);

  const limits = raw.limits;
  if (
    !isRecord(limits) ||
    !limit(limits.maxUsers) ||
    !limit(limits.maxBranches) ||
    !limit(limits.maxStorageMb) ||
    !limit(limits.maxBookingsPerMonth) ||
    // Licences issued before business types were limited do not have it: unlimited.
    !(limits.maxBusinessTypes === undefined || limit(limits.maxBusinessTypes))
  ) {
    return 'The licence has unreadable limits.';
  }

  const reference = raw.customer.reference;
  return {
    id: raw.id,
    keyId: raw.kid,
    customer: { name: raw.customer.name, reference: text(reference) ? reference : null },
    edition: raw.edition,
    issuedAt,
    notBefore,
    expiresAt,
    graceDays,
    features: FEATURE_KEYS.filter((key) => listed.has(key)),
    limits: {
      maxUsers: limits.maxUsers,
      maxBranches: limits.maxBranches,
      maxStorageMb: limits.maxStorageMb,
      maxBookingsPerMonth: limits.maxBookingsPerMonth,
      maxBusinessTypes: limits.maxBusinessTypes ?? null,
    },
    note: text(raw.note, 500) ? raw.note : null,
  };
}
