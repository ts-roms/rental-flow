import { randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import {
  ErrorCodes,
  RentalErrorCodes,
  STORE_IMAGES_PER_PRODUCT,
  StorefrontErrorCodes,
  type PermissionKey,
  type StoreImageInfo,
  type StoreImageKind,
  type StoreImageTicket,
  type StorefrontChecklistItem,
  type StorefrontSettings,
  type TenantDomainInfo,
} from '@rentflow/types';
import type {
  StoreImageUpdateInput,
  StoreImageUploadInput,
  StorefrontSettingsInput,
  TenantDomainInput,
} from '@rentflow/validation';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { StorageService } from '../../../common/storage/storage.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { isUniqueViolation } from '../../auth/infrastructure/identity.repository.js';
import { conflict, invalid, notFound } from '../../catalog/application/catalog.support.js';
import { EntitlementsService } from '../../entitlements/entitlements.service.js';
import { domainRecord, imagePath, provesControl } from '../domain/storefront.js';

/** Looks up TXT records. Replaced in tests, which have no DNS to ask. */
export interface TxtResolver {
  resolveTxt(name: string): Promise<string[][]>;
}
export const TXT_RESOLVER = Symbol('TXT_RESOLVER');

const PENDING_LIFETIME_MS = 60 * 60 * 1000;
const MAX_DOMAINS = 5;

const UPLOAD_PERMISSION: Record<StoreImageKind, PermissionKey> = {
  LOGO: 'settings.manage',
  BANNER: 'settings.manage',
  PRODUCT: 'catalog.manage',
};

const forbidden = (message: string) => new AppException(403, ErrorCodes.FORBIDDEN, message);

type ImageRow = Prisma.StoreImageGetPayload<object>;
type DomainRow = Prisma.TenantDomainGetPayload<object>;

const toImage = (slug: string, row: ImageRow): StoreImageInfo => ({
  id: row.id,
  kind: row.kind,
  productId: row.productId,
  fileName: row.fileName,
  mimeType: row.mimeType,
  sizeBytes: row.sizeBytes,
  altText: row.altText,
  sortOrder: row.sortOrder,
  path: imagePath(slug, row.id),
  createdAt: row.createdAt.toISOString(),
});

const toDomain = (row: DomainRow): TenantDomainInfo => ({
  id: row.id,
  domain: row.domain,
  verified: row.verifiedAt !== null,
  verifiedAt: row.verifiedAt?.toISOString() ?? null,
  lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
  lastCheckError: row.lastCheckError,
  record: domainRecord(row.domain, row.verificationToken),
  createdAt: row.createdAt.toISOString(),
});

/** What a business sets up for its public site: wording, pictures, and its own domain. */
@Injectable()
export class StorefrontAdminService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly storage: StorageService,
    private readonly entitlements: EntitlementsService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: ApiEnv,
    @Inject(TXT_RESOLVER) private readonly dns: TxtResolver,
  ) {}

  // --- Settings ----------------------------------------------------------------------

  settings(): Promise<StorefrontSettings> {
    return this.tenantDb.run((tx, tenantId) => this.load(tx, tenantId));
  }

  updateSettings(input: StorefrontSettingsInput): Promise<StorefrontSettings> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const before = await this.load(tx, tenantId);
      const data = {
        storefrontEnabled: input.enabled,
        storefrontTagline: input.tagline,
        storefrontAbout: input.about,
        onlineBookingEnabled: input.onlineBookingEnabled,
        onlineHoldMinutes: input.onlineHoldMinutes,
        paymentInstructions: input.paymentInstructions,
      };
      await tx.businessSettings.upsert({
        where: { tenantId },
        create: { tenantId, ...data },
        update: data,
      });
      const after = await this.load(tx, tenantId);
      const keys = [
        'enabled',
        'tagline',
        'about',
        'onlineBookingEnabled',
        'onlineHoldMinutes',
        'paymentInstructions',
      ] as const;
      const changed = keys.filter((key) => after[key] !== before[key]);
      if (changed.length > 0) {
        await this.audit.record(tx, {
          action: 'storefront.updated',
          entityType: 'tenant',
          entityId: tenantId,
          metadata: { changed, enabled: after.enabled },
        });
      }
      return after;
    });
  }

  // --- Pictures ----------------------------------------------------------------------

  /** Reserves a place for a picture and returns the link to send it to. */
  async requestImageUpload(
    principal: Principal,
    input: StoreImageUploadInput,
  ): Promise<StoreImageTicket> {
    this.requireImagePermission(principal, input.kind);
    const { row, stale, slug } = await this.tenantDb.run(async (tx, tenantId) => {
      if (input.productId) {
        const product = await tx.rentalProduct.findFirst({
          where: { tenantId, id: input.productId },
          select: { id: true },
        });
        if (!product) throw invalid('productId', 'That product was not found');
        const existing = await tx.storeImage.count({
          where: { tenantId, productId: product.id },
        });
        if (existing >= STORE_IMAGES_PER_PRODUCT) {
          throw conflict(
            `A product can have at most ${STORE_IMAGES_PER_PRODUCT} pictures. Remove one first.`,
          );
        }
      }
      // Unfinished uploads stop counting against the storage limit after an hour.
      const stale = await tx.storeImage.findMany({
        where: {
          tenantId,
          status: 'PENDING',
          createdAt: { lt: new Date(Date.now() - PENDING_LIFETIME_MS) },
        },
        select: { id: true, storageKey: true },
        take: 50,
      });
      if (stale.length > 0) {
        await tx.storeImage.deleteMany({
          where: { tenantId, id: { in: stale.map((image) => image.id) }, status: 'PENDING' },
        });
      }
      await this.entitlements.assertCanStore(tx, tenantId, input.sizeBytes);
      const last = await tx.storeImage.aggregate({
        where: { tenantId, kind: input.kind, productId: input.productId },
        _max: { sortOrder: true },
      });
      const row = await tx.storeImage.create({
        data: {
          tenantId,
          kind: input.kind,
          productId: input.productId,
          storageKey: `${tenantId}/store/${input.kind.toLowerCase()}/${randomUUID()}`,
          fileName: input.fileName,
          mimeType: input.mimeType,
          sizeBytes: input.sizeBytes,
          altText: input.altText,
          sortOrder: (last._max.sortOrder ?? -1) + 1,
          uploadedById: principal.userId,
        },
      });
      return { row, stale, slug: await this.slugOf(tx, tenantId) };
    });
    for (const image of stale) {
      await this.storage.remove(image.storageKey).catch(() => undefined);
    }
    const signed = await this.storage.signUpload(row.storageKey, row.mimeType, row.sizeBytes);
    return {
      image: toImage(slug, row),
      upload: {
        url: signed.url,
        method: 'PUT',
        headers: signed.headers,
        expiresAt: signed.expiresAt.toISOString(),
      },
    };
  }

  /**
   * Confirms that the picture arrived, and publishes it. A new logo or banner
   * replaces the one before it.
   */
  async completeImage(principal: Principal, id: string): Promise<StoreImageInfo> {
    const pending = await this.tenantDb.run((tx, tenantId) => this.image(tx, tenantId, id));
    this.requireImagePermission(principal, pending.kind);
    if (pending.status === 'PENDING') {
      const stored = await this.storage.head(pending.storageKey);
      if (!stored) {
        throw new AppException(
          409,
          RentalErrorCodes.UPLOAD_INCOMPLETE,
          'The picture has not arrived yet. Send it to the upload link first.',
        );
      }
      if (
        stored.sizeBytes !== pending.sizeBytes ||
        !(await this.storage.hasContentOfType(pending.storageKey, pending.mimeType))
      ) {
        await this.storage.remove(pending.storageKey);
        await this.tenantDb.run((tx, tenantId) =>
          tx.storeImage.deleteMany({ where: { tenantId, id, status: 'PENDING' } }),
        );
        throw invalid('file', 'The file that arrived is not the one that was announced');
      }
    }
    const { row, replaced, slug } = await this.tenantDb.run(async (tx, tenantId) => {
      await tx.storeImage.updateMany({
        where: { tenantId, id, status: 'PENDING' },
        data: { status: 'READY', readyAt: new Date() },
      });
      const replaced =
        pending.kind === 'PRODUCT'
          ? []
          : await tx.storeImage.findMany({
              where: { tenantId, kind: pending.kind, id: { not: id } },
              select: { id: true, storageKey: true },
            });
      if (replaced.length > 0) {
        await tx.storeImage.deleteMany({
          where: { tenantId, id: { in: replaced.map((image) => image.id) } },
        });
      }
      if (pending.status === 'PENDING') {
        await this.audit.record(tx, {
          action: 'storefront.image_added',
          entityType: 'store_image',
          entityId: id,
          metadata: { kind: pending.kind, productId: pending.productId },
        });
      }
      return {
        row: await tx.storeImage.findFirstOrThrow({ where: { tenantId, id } }),
        replaced,
        slug: await this.slugOf(tx, tenantId),
      };
    });
    for (const image of replaced) {
      await this.storage.remove(image.storageKey).catch(() => undefined);
    }
    return toImage(slug, row);
  }

  /** The published pictures of one product, in the order they are shown. */
  productImages(productId: string): Promise<StoreImageInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const rows = await tx.storeImage.findMany({
        where: { tenantId, productId, status: 'READY' },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      });
      const slug = await this.slugOf(tx, tenantId);
      return rows.map((row) => toImage(slug, row));
    });
  }

  updateImage(
    principal: Principal,
    id: string,
    input: StoreImageUpdateInput,
  ): Promise<StoreImageInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const row = await this.image(tx, tenantId, id);
      this.requireImagePermission(principal, row.kind);
      const updated = await tx.storeImage.update({
        where: { id: row.id },
        data: { altText: input.altText, sortOrder: input.sortOrder },
      });
      return toImage(await this.slugOf(tx, tenantId), updated);
    });
  }

  async removeImage(principal: Principal, id: string): Promise<void> {
    const row = await this.tenantDb.run(async (tx, tenantId) => {
      const row = await this.image(tx, tenantId, id);
      this.requireImagePermission(principal, row.kind);
      await tx.storeImage.deleteMany({ where: { tenantId, id } });
      await this.audit.record(tx, {
        action: 'storefront.image_removed',
        entityType: 'store_image',
        entityId: id,
        metadata: { kind: row.kind, productId: row.productId },
      });
      return row;
    });
    await this.storage.remove(row.storageKey).catch(() => undefined);
  }

  // --- Domains -----------------------------------------------------------------------

  domains(): Promise<TenantDomainInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const rows = await tx.tenantDomain.findMany({
        where: { tenantId },
        orderBy: { createdAt: 'asc' },
      });
      return rows.map(toDomain);
    });
  }

  async addDomain(principal: Principal, input: TenantDomainInput): Promise<TenantDomainInfo> {
    const own = new URL(this.env.APP_URL).hostname.toLowerCase();
    if (input.domain === own || input.domain.endsWith(`.${own}`)) {
      throw invalid('domain', 'Use a domain of your own, not an address of this service');
    }
    try {
      return await this.tenantDb.run(async (tx, tenantId) => {
        const count = await tx.tenantDomain.count({ where: { tenantId } });
        if (count >= MAX_DOMAINS) {
          throw conflict(`A business can have at most ${MAX_DOMAINS} domains. Remove one first.`);
        }
        const row = await tx.tenantDomain.create({
          data: {
            tenantId,
            domain: input.domain,
            verificationToken: randomBytes(24).toString('hex'),
            createdById: principal.userId,
          },
        });
        await this.audit.record(tx, {
          action: 'storefront.domain_added',
          entityType: 'tenant_domain',
          entityId: row.id,
          metadata: { domain: row.domain },
        });
        return toDomain(row);
      });
    } catch (error) {
      // The same answer whether the domain is this business's or another's.
      if (isUniqueViolation(error)) {
        throw new AppException(
          409,
          StorefrontErrorCodes.DOMAIN_TAKEN,
          'That domain is already in use.',
        );
      }
      throw error;
    }
  }

  /**
   * Looks for the DNS record that proves control. The lookup happens outside
   * the database transaction; only its result is written.
   */
  async verifyDomain(id: string, now = new Date()): Promise<TenantDomainInfo> {
    const row = await this.tenantDb.run((tx, tenantId) => this.domain(tx, tenantId, id));
    const record = domainRecord(row.domain, row.verificationToken);
    let problem = '';
    try {
      const found = await this.dns.resolveTxt(record.name);
      if (!provesControl(found, row.verificationToken)) {
        problem = `A TXT record was found at ${record.name}, but not with the value shown here.`;
      }
    } catch {
      problem = `No TXT record was found at ${record.name}. DNS changes can take a few hours to show.`;
    }
    return this.tenantDb.run(async (tx, tenantId) => {
      const updated = await tx.tenantDomain.update({
        where: { id: row.id },
        data: {
          lastCheckedAt: now,
          lastCheckError: problem,
          // A domain that stops proving control stops being served.
          verifiedAt: problem ? null : (row.verifiedAt ?? now),
        },
      });
      if ((row.verifiedAt === null) !== (updated.verifiedAt === null)) {
        await this.audit.record(tx, {
          action: updated.verifiedAt
            ? 'storefront.domain_verified'
            : 'storefront.domain_unverified',
          entityType: 'tenant_domain',
          entityId: row.id,
          metadata: { domain: row.domain },
        });
      }
      void tenantId;
      return toDomain(updated);
    });
  }

  removeDomain(id: string): Promise<void> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const row = await this.domain(tx, tenantId, id);
      await tx.tenantDomain.deleteMany({ where: { tenantId, id } });
      await this.audit.record(tx, {
        action: 'storefront.domain_removed',
        entityType: 'tenant_domain',
        entityId: id,
        metadata: { domain: row.domain },
      });
    });
  }

  // --- Internals ---------------------------------------------------------------------

  private requireImagePermission(principal: Principal, kind: StoreImageKind): void {
    if (!principal.permissions.has(UPLOAD_PERMISSION[kind])) {
      throw forbidden('You are not allowed to change these pictures.');
    }
  }

  private async image(tx: TenantTx, tenantId: string, id: string): Promise<ImageRow> {
    const row = await tx.storeImage.findFirst({ where: { tenantId, id } });
    if (!row) throw notFound('picture');
    return row;
  }

  private async domain(tx: TenantTx, tenantId: string, id: string): Promise<DomainRow> {
    const row = await tx.tenantDomain.findFirst({ where: { tenantId, id } });
    if (!row) throw notFound('domain');
    return row;
  }

  private async slugOf(tx: TenantTx, tenantId: string): Promise<string> {
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { slug: true } });
    return tenant?.slug ?? '';
  }

  private async load(tx: TenantTx, tenantId: string): Promise<StorefrontSettings> {
    const [tenant, settings, pictures, active, unpriced] = await Promise.all([
      tx.tenant.findUnique({ where: { id: tenantId }, select: { slug: true } }),
      tx.businessSettings.findUnique({ where: { tenantId } }),
      tx.storeImage.findMany({
        where: { tenantId, status: 'READY', kind: { in: ['LOGO', 'BANNER'] } },
        orderBy: { createdAt: 'desc' },
      }),
      tx.rentalProduct.count({
        where: { tenantId, status: 'ACTIVE', category: { status: 'ACTIVE' } },
      }),
      tx.rentalProduct.count({
        where: { tenantId, status: 'ACTIVE', category: { status: 'ACTIVE' }, rates: { none: {} } },
      }),
    ]);
    const slug = tenant?.slug ?? '';
    const picture = (kind: 'LOGO' | 'BANNER') => {
      const row = pictures.find((image) => image.kind === kind);
      return row ? toImage(slug, row) : null;
    };
    const logo = picture('LOGO');
    const checklist: StorefrontChecklistItem[] = [
      {
        key: 'products',
        label: 'At least one active product',
        done: active > 0,
        required: true,
      },
      {
        key: 'rates',
        label:
          unpriced > 0
            ? `A rate for every active product (${unpriced} without one cannot be booked)`
            : 'A rate for every active product',
        done: active > 0 && unpriced === 0,
        required: false,
      },
      {
        key: 'contact',
        label: 'A contact phone number or email address',
        done: Boolean(settings?.contactPhone || settings?.contactEmail),
        required: false,
      },
      {
        key: 'policies',
        label: 'A cancellation policy for customers to accept',
        done: Boolean(settings?.cancellationPolicy),
        required: false,
      },
      { key: 'logo', label: 'A logo', done: logo !== null, required: false },
    ];
    return {
      slug,
      enabled: settings?.storefrontEnabled ?? false,
      tagline: settings?.storefrontTagline ?? '',
      about: settings?.storefrontAbout ?? '',
      onlineBookingEnabled: settings?.onlineBookingEnabled ?? true,
      onlineHoldMinutes: settings?.onlineHoldMinutes ?? 1440,
      paymentInstructions: settings?.paymentInstructions ?? '',
      logo,
      banner: picture('BANNER'),
      visibleProducts: active,
      checklist,
    };
  }
}
