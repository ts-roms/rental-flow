import { Injectable } from '@nestjs/common';
import { DEFAULT_BUSINESS_HOURS, Prisma } from '@rentflow/database';
import {
  DEFAULT_IDLE_TIMEOUT_SECONDS,
  ErrorCodes,
  WEEKDAYS,
  type BusinessHours,
  type BusinessProfile,
  type HolidayInfo,
  type SignInRules,
} from '@rentflow/types';
import {
  businessHoursSchema,
  type CreateHolidayInput,
  type SignInRulesInput,
  type UpdateBusinessProfileInput,
} from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import { AuditService } from '../../audit/application/audit.service.js';

const notFound = (what: string) =>
  new AppException(404, ErrorCodes.NOT_FOUND, `${what} was not found.`);

export function hoursOf(value: unknown): BusinessHours {
  const parsed = businessHoursSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_BUSINESS_HOURS;
}

const toHoliday = (row: {
  id: string;
  date: Date;
  name: string;
  branchId: string | null;
}): HolidayInfo => ({
  id: row.id,
  date: row.date.toISOString().slice(0, 10),
  name: row.name,
  branchId: row.branchId,
});

/** The business's own profile, regional and tax settings, hours, policies, and holidays. */
@Injectable()
export class BusinessService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  get(): Promise<BusinessProfile> {
    return this.tenantDb.run((tx, tenantId) => this.load(tx, tenantId));
  }

  update(input: UpdateBusinessProfileInput): Promise<BusinessProfile> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const before = await this.load(tx, tenantId);
      // The tenant's database role may change these three columns and no others.
      await tx.tenant.update({
        where: { id: tenantId },
        data: { name: input.name, currency: input.currency, timezone: input.timezone },
      });
      const settings = {
        legalName: input.legalName,
        contactEmail: input.contactEmail,
        contactPhone: input.contactPhone,
        addressLine: input.addressLine,
        city: input.city,
        province: input.province,
        postalCode: input.postalCode,
        country: input.country,
        taxRegistrationNo: input.taxRegistrationNo,
        taxRate: new Prisma.Decimal(input.taxRate),
        taxInclusive: input.taxInclusive,
        businessHours: input.businessHours,
        bookingPolicy: input.bookingPolicy,
        rentalPolicy: input.rentalPolicy,
        cancellationPolicy: input.cancellationPolicy,
        ...(input.handoverPayment ? { handoverPayment: input.handoverPayment } : {}),
      };
      await tx.businessSettings.upsert({
        where: { tenantId },
        create: { tenantId, ...settings },
        update: settings,
      });
      const after = await this.load(tx, tenantId);
      const changed = (Object.keys(after) as (keyof BusinessProfile)[]).filter(
        (key) => JSON.stringify(after[key]) !== JSON.stringify(before[key]),
      );
      if (changed.length > 0) {
        await this.audit.record(tx, {
          action: 'business.updated',
          entityType: 'tenant',
          entityId: tenantId,
          metadata: { changed },
        });
      }
      return after;
    });
  }

  /** How the business's staff stay signed in. */
  signInRules(): Promise<SignInRules> {
    return this.tenantDb.run((tx, tenantId) => this.loadSignInRules(tx, tenantId));
  }

  /**
   * Changes how staff stay signed in. Sessions already open are not ended:
   * a new idle time-out applies to them from their next request, and one
   * session per person from the next time someone signs in.
   */
  updateSignInRules(input: SignInRulesInput): Promise<SignInRules> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const before = await this.loadSignInRules(tx, tenantId);
      const data = {
        singleSession: input.singleSession,
        idleTimeoutSeconds: input.idleTimeoutSeconds,
      };
      await tx.businessSettings.upsert({
        where: { tenantId },
        create: { tenantId, ...data },
        update: data,
      });
      if (
        before.singleSession !== input.singleSession ||
        before.idleTimeoutSeconds !== input.idleTimeoutSeconds
      ) {
        await this.audit.record(tx, {
          action: 'business.sign_in_rules_changed',
          entityType: 'tenant',
          entityId: tenantId,
          metadata: { before: { ...before }, after: { ...data } },
        });
      }
      return data;
    });
  }

  private async loadSignInRules(tx: TenantTx, tenantId: string): Promise<SignInRules> {
    const row = await tx.businessSettings.findUnique({
      where: { tenantId },
      select: { singleSession: true, idleTimeoutSeconds: true },
    });
    return row ?? { singleSession: true, idleTimeoutSeconds: DEFAULT_IDLE_TIMEOUT_SECONDS };
  }

  listHolidays(): Promise<HolidayInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const rows = await tx.holiday.findMany({
        where: { tenantId },
        orderBy: [{ date: 'asc' }, { name: 'asc' }],
      });
      return rows.map(toHoliday);
    });
  }

  createHoliday(input: CreateHolidayInput): Promise<HolidayInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      if (input.branchId) {
        const branch = await tx.branch.count({ where: { tenantId, id: input.branchId } });
        if (branch === 0) {
          throw new AppException(422, ErrorCodes.VALIDATION_FAILED, 'The request is invalid.', [
            { path: 'branchId', message: 'That branch does not exist' },
          ]);
        }
      }
      const date = new Date(`${input.date}T00:00:00.000Z`);
      const existing = await tx.holiday.count({
        where: { tenantId, date, branchId: input.branchId },
      });
      if (existing > 0) {
        throw new AppException(
          409,
          ErrorCodes.CONFLICT,
          'There is already a holiday on that date.',
        );
      }
      const row = await tx.holiday.create({
        data: { tenantId, date, name: input.name, branchId: input.branchId },
      });
      await this.audit.record(tx, {
        action: 'holiday.created',
        entityType: 'holiday',
        entityId: row.id,
        metadata: { date: input.date, name: input.name, branchId: input.branchId },
      });
      return toHoliday(row);
    });
  }

  removeHoliday(id: string): Promise<void> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const row = await tx.holiday.findFirst({ where: { tenantId, id } });
      if (!row) throw notFound('That holiday');
      await tx.holiday.deleteMany({ where: { tenantId, id } });
      await this.audit.record(tx, {
        action: 'holiday.deleted',
        entityType: 'holiday',
        entityId: id,
        metadata: { date: toHoliday(row).date, name: row.name },
      });
    });
  }

  private async load(tx: TenantTx, tenantId: string): Promise<BusinessProfile> {
    const tenant = await tx.tenant.findUnique({
      where: { id: tenantId },
      select: {
        name: true,
        slug: true,
        currency: true,
        timezone: true,
        businessSettings: true,
      },
    });
    if (!tenant) throw notFound('This business');
    const settings = tenant.businessSettings;
    const hours = hoursOf(settings?.businessHours);
    return {
      name: tenant.name,
      slug: tenant.slug,
      currency: tenant.currency,
      timezone: tenant.timezone,
      legalName: settings?.legalName ?? '',
      contactEmail: settings?.contactEmail ?? '',
      contactPhone: settings?.contactPhone ?? '',
      addressLine: settings?.addressLine ?? '',
      city: settings?.city ?? '',
      province: settings?.province ?? '',
      postalCode: settings?.postalCode ?? '',
      country: settings?.country ?? 'PH',
      taxRegistrationNo: settings?.taxRegistrationNo ?? '',
      taxRate: (settings?.taxRate ?? new Prisma.Decimal(0)).toFixed(2),
      taxInclusive: settings?.taxInclusive ?? false,
      businessHours: Object.fromEntries(WEEKDAYS.map((day) => [day, hours[day]])) as BusinessHours,
      bookingPolicy: settings?.bookingPolicy ?? '',
      rentalPolicy: settings?.rentalPolicy ?? '',
      cancellationPolicy: settings?.cancellationPolicy ?? '',
      handoverPayment: settings?.handoverPayment ?? 'FULL',
    };
  }
}
