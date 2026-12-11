import type { LicenceState } from '@rentflow/types';
import type { Licence } from './format.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long before expiry people start being told. */
export const EXPIRY_WARNING_DAYS = 30;

export interface LicenceEvaluation {
  state: Exclude<LicenceState, 'MISSING' | 'INVALID'>;
  /** Whether the business may make changes. */
  usable: boolean;
  /** Whole days until expiry; zero or negative once it has passed. */
  daysRemaining: number;
  /** When the grace period ends and the installation becomes read-only. */
  graceEndsAt: Date;
  /** Whole days of grace left; zero outside the grace period. */
  graceDaysRemaining: number;
}

/**
 * Where a verified licence stands at `now`:
 *
 *   NOT_YET_VALID  before notBefore               read-only
 *   VALID          more than 30 days to expiry    works
 *   EXPIRING       30 days or fewer to expiry     works, with a notice
 *   GRACE          expired, within graceDays      works, with a warning
 *   EXPIRED        past the grace period          read-only
 */
export function evaluateLicence(licence: Licence, now: Date): LicenceEvaluation {
  const time = now.getTime();
  const expires = licence.expiresAt.getTime();
  const graceEndsAt = new Date(expires + licence.graceDays * DAY_MS);
  const daysRemaining = Math.ceil((expires - time) / DAY_MS);
  const base = { daysRemaining, graceEndsAt, graceDaysRemaining: 0 };

  if (time < licence.notBefore.getTime()) return { ...base, state: 'NOT_YET_VALID', usable: false };
  if (time < expires) {
    return {
      ...base,
      state: daysRemaining <= EXPIRY_WARNING_DAYS ? 'EXPIRING' : 'VALID',
      usable: true,
    };
  }
  if (time < graceEndsAt.getTime()) {
    return {
      ...base,
      state: 'GRACE',
      usable: true,
      graceDaysRemaining: Math.ceil((graceEndsAt.getTime() - time) / DAY_MS),
    };
  }
  return { ...base, state: 'EXPIRED', usable: false };
}
