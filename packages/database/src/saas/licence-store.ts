import {
  evaluateLicence,
  trustedKeys,
  verifyLicence,
  type Licence,
  type LicenceEvaluation,
  type LicenceRejection,
} from '@rentflow/licensing';
import type { LicenceState } from '@rentflow/types';
import type { Prisma, PrismaClient } from '../generated/client.js';
import { NO_ENTITLEMENTS, type EntitlementGrant } from './entitlements.js';

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * The installed licence is kept as the signed text exactly as it was issued,
 * and verified again every time it is read. Whoever runs the server can edit
 * the database, so nothing derived from the licence is ever stored and
 * trusted: an edited row simply stops verifying.
 */
const LICENCE_KEY = 'licence';
const CLOCK_KEY = 'licence.clock';

/** How far the clock must advance before the recorded time is written again. */
const CLOCK_WRITE_INTERVAL_MS = 60 * 60 * 1000;
/** A clock this far behind its own record is reported to the administrator. */
const CLOCK_TOLERANCE_MS = 24 * 60 * 60 * 1000;

export interface StoredLicence {
  token: string;
  installedAt: string;
  /** Email of the administrator, or "server" for the command line. */
  installedBy: string;
}

export type LoadedLicence =
  | { kind: 'missing' }
  | { kind: 'invalid'; reason: LicenceRejection; message: string; stored: StoredLicence }
  | { kind: 'verified'; licence: Licence; stored: StoredLicence };

export interface LicenceSnapshot {
  loaded: LoadedLicence;
  /** The latest time this installation has recorded seeing, if any. */
  clockHighWater: Date | null;
}

function asStored(value: unknown): StoredLicence | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.token !== 'string') return null;
  return {
    token: row.token,
    installedAt: typeof row.installedAt === 'string' ? row.installedAt : new Date(0).toISOString(),
    installedBy: typeof row.installedBy === 'string' ? row.installedBy : 'server',
  };
}

/** Reads the stored licence and verifies it against the keys this build trusts. */
export async function loadLicence(db: Db, nodeEnv: string | undefined): Promise<LicenceSnapshot> {
  const rows = await db.platformSetting.findMany({
    where: { key: { in: [LICENCE_KEY, CLOCK_KEY] } },
  });
  const stored = asStored(rows.find((row) => row.key === LICENCE_KEY)?.value);
  const clock = rows.find((row) => row.key === CLOCK_KEY)?.value;
  const recorded =
    typeof clock === 'object' && clock !== null && !Array.isArray(clock)
      ? new Date(String((clock as Record<string, unknown>).highWater))
      : null;
  const clockHighWater = recorded && !Number.isNaN(recorded.getTime()) ? recorded : null;

  if (!stored) return { loaded: { kind: 'missing' }, clockHighWater };
  const result = verifyLicence(stored.token, trustedKeys(nodeEnv));
  return {
    loaded: result.ok
      ? { kind: 'verified', licence: result.licence, stored }
      : { kind: 'invalid', reason: result.reason, message: result.message, stored },
    clockHighWater,
  };
}

/** Stores a licence. The caller has already verified it. */
export async function saveLicence(db: Db, stored: StoredLicence): Promise<void> {
  const value = { ...stored };
  await db.platformSetting.upsert({
    where: { key: LICENCE_KEY },
    create: { key: LICENCE_KEY, value },
    update: { value },
  });
}

/**
 * Remembers the latest time seen, so that setting the server's clock back does
 * not bring an expired licence back to life. Written at most once an hour.
 * Returns the record now in force.
 */
export async function recordClock(db: Db, snapshot: LicenceSnapshot, now: Date): Promise<Date> {
  const previous = snapshot.clockHighWater;
  if (previous && now.getTime() - previous.getTime() < CLOCK_WRITE_INTERVAL_MS) return previous;
  const value = { highWater: now.toISOString() };
  await db.platformSetting.upsert({
    where: { key: CLOCK_KEY },
    create: { key: CLOCK_KEY, value },
    update: { value },
  });
  return now;
}

export interface LicenceStanding {
  state: LicenceState;
  usable: boolean;
  evaluation: LicenceEvaluation | null;
  /** The time the licence was judged at: never earlier than the recorded clock. */
  judgedAt: Date;
  clockBehind: boolean;
  grant: EntitlementGrant;
}

/**
 * Where the installation stands at `now`. Pure: the snapshot was read earlier,
 * and this is called on every request.
 *
 * An expired licence keeps its features, so that what the business already
 * has stays readable; `usable: false` is what stops changes. A missing or
 * unverifiable licence grants nothing.
 */
export function licenceStanding(snapshot: LicenceSnapshot, now: Date): LicenceStanding {
  const highWater = snapshot.clockHighWater;
  const judgedAt = highWater && highWater > now ? highWater : now;
  const clockBehind =
    highWater !== null && highWater.getTime() - now.getTime() > CLOCK_TOLERANCE_MS;
  const { loaded } = snapshot;

  if (loaded.kind !== 'verified') {
    return {
      state: loaded.kind === 'missing' ? 'MISSING' : 'INVALID',
      usable: false,
      evaluation: null,
      judgedAt,
      clockBehind,
      grant: NO_ENTITLEMENTS,
    };
  }
  const evaluation = evaluateLicence(loaded.licence, judgedAt);
  return {
    state: evaluation.state,
    usable: evaluation.usable,
    evaluation,
    judgedAt,
    clockBehind,
    grant: {
      usable: evaluation.usable,
      features: evaluation.state === 'NOT_YET_VALID' ? [] : loaded.licence.features,
      limits: loaded.licence.limits,
    },
  };
}
