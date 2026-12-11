import type { FeatureKey, PlanLimits, UsageInfo } from './saas.js';

/**
 * How this installation is run. `cloud` is the hosted service: many
 * businesses, subscriptions and invoices. `onprem` is one customer's own
 * server: one business, entitled by a signed licence file instead of a plan.
 */
export type DeploymentMode = 'cloud' | 'onprem';
export const DEPLOYMENT_MODES: readonly DeploymentMode[] = ['cloud', 'onprem'];

/**
 *   VALID          works
 *   EXPIRING       works; expiry is 30 days away or fewer
 *   GRACE          expired, still works until the grace period ends
 *   EXPIRED        read-only
 *   NOT_YET_VALID  read-only; the licence starts in the future
 *   MISSING        read-only; no licence has been installed
 *   INVALID        read-only; the stored licence no longer verifies
 */
export type LicenceState =
  'VALID' | 'EXPIRING' | 'GRACE' | 'EXPIRED' | 'NOT_YET_VALID' | 'MISSING' | 'INVALID';

/** What everyone signed in is told about the licence. Null in cloud mode. */
export interface LicenceNotice {
  state: LicenceState;
  /** True when the business cannot make changes. */
  readOnly: boolean;
  expiresAt: string | null;
  /** When the grace period ends and the installation becomes read-only. */
  graceEndsAt: string | null;
  /** Whole days until expiry; zero or negative once it has passed. */
  daysRemaining: number | null;
  graceDaysRemaining: number;
}

export interface DeploymentInfo {
  mode: DeploymentMode;
  licence: LicenceNotice | null;
}

export interface LicenceDetails {
  id: string;
  customer: string;
  reference: string | null;
  edition: string;
  issuedAt: string;
  notBefore: string;
  expiresAt: string;
  graceDays: number;
  features: FeatureKey[];
  limits: PlanLimits;
  note: string | null;
}

/** The licence page of the platform administrator. */
export interface LicenceStatus extends LicenceNotice {
  /** One sentence saying where things stand and what to do. */
  message: string;
  licence: LicenceDetails | null;
  installedAt: string | null;
  /** Email of whoever installed it, or "server" for the command line. */
  installedBy: string | null;
  /** The business this installation serves, and what it uses of the limits. */
  business: { id: string; name: string } | null;
  usage: UsageInfo | null;
  /** The server clock is behind a time it has already recorded. */
  clockBehind: boolean;
}
