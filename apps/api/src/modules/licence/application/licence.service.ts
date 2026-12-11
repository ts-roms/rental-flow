import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  licenceStanding,
  loadLicence,
  measureUsage,
  recordClock,
  saveLicence,
  setEntitlementSource,
  type LicenceSnapshot,
  type LicenceStanding,
} from '@rentflow/database';
import {
  evaluateLicence,
  normaliseLicenceText,
  trustedKeys,
  verifyLicence,
  type Licence,
} from '@rentflow/licensing';
import {
  SaasErrorCodes,
  type DeploymentInfo,
  type LicenceDetails,
  type LicenceNotice,
  type LicenceStatus,
} from '@rentflow/types';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import { PlatformPrismaService } from '../../../common/database/platform-prisma.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import { AppLogger } from '../../../common/logging/app-logger.js';

/** How often the stored licence is read again, for a licence installed through another process. */
const REFRESH_INTERVAL_MS = 30_000;

const EMPTY: LicenceSnapshot = { loaded: { kind: 'missing' }, clockHighWater: null };

const date = (value: Date) =>
  value.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

function details(licence: Licence): LicenceDetails {
  return {
    id: licence.id,
    customer: licence.customer.name,
    reference: licence.customer.reference,
    edition: licence.edition,
    issuedAt: licence.issuedAt.toISOString(),
    notBefore: licence.notBefore.toISOString(),
    expiresAt: licence.expiresAt.toISOString(),
    graceDays: licence.graceDays,
    features: [...licence.features],
    limits: { ...licence.limits },
    note: licence.note,
  };
}

/**
 * The licence of an on-premises installation.
 *
 * On start-up in on-premises mode it registers itself as the entitlement
 * source, after which every feature and limit check in the API follows the
 * licence. In cloud mode it does nothing at all: no source is registered and
 * subscriptions decide as they always have.
 *
 * The verified licence is held in memory and judged against the clock on
 * every call, so expiry takes effect at its exact moment without a restart.
 */
@Injectable()
export class LicenceService implements OnModuleInit, OnModuleDestroy {
  private snapshot: LicenceSnapshot = EMPTY;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly platform: PlatformPrismaService,
    private readonly logger: AppLogger,
  ) {}

  get onPremises(): boolean {
    return this.env.DEPLOYMENT_MODE === 'onprem';
  }

  async onModuleInit(): Promise<void> {
    if (!this.onPremises) return;
    if (Object.keys(trustedKeys(this.env.NODE_ENV)).length === 0) {
      this.logger.error(
        'This build contains no licence verification key, so no licence can be accepted. Add the public key to packages/licensing/src/keys.ts and rebuild.',
      );
    }
    await this.refresh();
    setEntitlementSource(() => this.standing().grant);
    this.timer = setInterval(() => {
      this.refresh().catch((error: unknown) => {
        // Keep judging the licence already in memory.
        this.logger.warn(`Could not re-read the licence: ${String(error)}`);
      });
    }, REFRESH_INTERVAL_MS);
    this.timer.unref();
    this.logger.log(`On-premises mode. Licence state: ${this.standing().state}.`);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.onPremises) setEntitlementSource(null);
  }

  /** Reads the stored licence again and moves the recorded clock forward. */
  async refresh(): Promise<void> {
    const db = this.platform.client;
    const snapshot = await loadLicence(db, this.env.NODE_ENV);
    const clockHighWater = await recordClock(db, snapshot, new Date());
    this.snapshot = { ...snapshot, clockHighWater };
  }

  standing(now = new Date()): LicenceStanding {
    return licenceStanding(this.snapshot, now);
  }

  /** What every signed-in person is told. Null on the hosted service. */
  notice(now = new Date()): LicenceNotice | null {
    if (!this.onPremises) return null;
    const standing = this.standing(now);
    const { loaded } = this.snapshot;
    const { evaluation } = standing;
    return {
      state: standing.state,
      readOnly: !standing.usable,
      expiresAt: loaded.kind === 'verified' ? loaded.licence.expiresAt.toISOString() : null,
      graceEndsAt: evaluation?.graceEndsAt.toISOString() ?? null,
      daysRemaining: evaluation?.daysRemaining ?? null,
      graceDaysRemaining: evaluation?.graceDaysRemaining ?? 0,
    };
  }

  deployment(): DeploymentInfo {
    return { mode: this.env.DEPLOYMENT_MODE, licence: this.notice() };
  }

  /** The licence page: the notice, the licence itself, and usage against its limits. */
  async status(): Promise<LicenceStatus> {
    this.assertOnPremises();
    await this.refresh();
    const now = new Date();
    const standing = this.standing(now);
    const { loaded } = this.snapshot;
    const db = this.platform.client;
    const business = await db.tenant.findFirst({
      where: { status: { not: 'ARCHIVED' } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true },
    });
    return {
      ...this.notice(now)!,
      message: this.describe(standing),
      licence: loaded.kind === 'verified' ? details(loaded.licence) : null,
      installedAt: loaded.kind === 'missing' ? null : loaded.stored.installedAt,
      installedBy: loaded.kind === 'missing' ? null : loaded.stored.installedBy,
      business,
      usage: business ? await measureUsage(db, business.id, now) : null,
      clockBehind: standing.clockBehind,
    };
  }

  /**
   * Installs a licence. Refused unless it verifies and is usable right now, so
   * a working installation can never be made read-only by an upload.
   */
  async install(
    text: string,
    by: { userId: string | null; label: string },
  ): Promise<LicenceStatus> {
    this.assertOnPremises();
    const token = normaliseLicenceText(text);
    const result = verifyLicence(token, trustedKeys(this.env.NODE_ENV));
    if (!result.ok) throw this.rejected(result.message);

    const now = this.standing().judgedAt;
    const evaluation = evaluateLicence(result.licence, now);
    if (evaluation.state === 'EXPIRED') {
      throw this.rejected(
        `This licence expired on ${date(result.licence.expiresAt)}. Ask your supplier for a current one.`,
      );
    }
    if (evaluation.state === 'NOT_YET_VALID') {
      throw this.rejected(
        `This licence starts on ${date(result.licence.notBefore)}. Install it on or after that day.`,
      );
    }

    const db = this.platform.client;
    await db.$transaction(async (tx) => {
      await saveLicence(tx, {
        token,
        installedAt: new Date().toISOString(),
        installedBy: by.label,
      });
      await tx.auditLog.create({
        data: {
          actorUserId: by.userId,
          action: 'platform.licence_installed',
          entityType: 'licence',
          entityId: null,
          metadata: {
            licenceId: result.licence.id,
            customer: result.licence.customer.name,
            edition: result.licence.edition,
            expiresAt: result.licence.expiresAt.toISOString(),
            via: by.userId ? 'web' : 'cli',
          },
        },
      });
    });
    return this.status();
  }

  private assertOnPremises(): void {
    if (!this.onPremises) {
      throw new AppException(404, SaasErrorCodes.ON_PREMISES_ONLY, 'Not found.');
    }
  }

  private rejected(message: string): AppException {
    return new AppException(422, SaasErrorCodes.LICENCE_REJECTED, message);
  }

  private describe(standing: LicenceStanding): string {
    const { loaded } = this.snapshot;
    if (loaded.kind === 'missing') {
      return 'No licence is installed. The business can be viewed but not changed until one is.';
    }
    if (loaded.kind === 'invalid') {
      return `The installed licence is not accepted: ${loaded.message} The business is read-only until a valid licence is installed.`;
    }
    const expires = date(loaded.licence.expiresAt);
    const evaluation = standing.evaluation!;
    const days = (count: number) => `${count} ${count === 1 ? 'day' : 'days'}`;
    switch (standing.state) {
      case 'VALID':
        return `The licence is valid until ${expires}.`;
      case 'EXPIRING':
        return `The licence expires on ${expires}, in ${days(evaluation.daysRemaining)}. Ask your supplier for a renewal.`;
      case 'GRACE':
        return `The licence expired on ${expires}. Everything keeps working for ${days(evaluation.graceDaysRemaining)} more, until ${date(evaluation.graceEndsAt)}; after that the business becomes read-only.`;
      case 'NOT_YET_VALID':
        return `The licence starts on ${date(loaded.licence.notBefore)}. Until then the business is read-only.`;
      default:
        return `The licence expired on ${expires} and its grace period has ended. The business is read-only until a new licence is installed.`;
    }
  }
}
