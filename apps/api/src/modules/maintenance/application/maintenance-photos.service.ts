import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  MAINTENANCE_PHOTOS_PER_ORDER,
  MaintenanceErrorCodes,
  type DownloadLink,
  type MaintenancePhotoTicket,
  type WorkOrderDetail,
} from '@rentflow/types';
import type { MaintenancePhotoInput } from '@rentflow/validation';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import { TenantDb } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { StorageService } from '../../../common/storage/storage.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { conflict, invalid, notFound } from '../../catalog/application/catalog.support.js';
import { EntitlementsService } from '../../entitlements/entitlements.service.js';
import { MaintenanceService } from './maintenance.service.js';

/** An upload that was never finished stops counting after an hour. */
const PENDING_LIFETIME_MS = 60 * 60 * 1000;

/**
 * Before and after photographs of a work order. Files are private: they are
 * sent straight to storage with a short-lived link, and looked at through
 * another one. Who may do either follows the work order's branch.
 */
@Injectable()
export class MaintenancePhotosService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly storage: StorageService,
    private readonly entitlements: EntitlementsService,
    private readonly audit: AuditService,
    private readonly maintenance: MaintenanceService,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {}

  /** Reserves a place for a photograph and returns the link to send it to. */
  async requestUpload(
    principal: Principal,
    workOrderId: string,
    input: MaintenancePhotoInput,
  ): Promise<MaintenancePhotoTicket> {
    const maxBytes = this.env.STORAGE_MAX_UPLOAD_MB * 1024 * 1024;
    if (input.sizeBytes > maxBytes) {
      throw invalid('sizeBytes', `Files can be at most ${this.env.STORAGE_MAX_UPLOAD_MB} MB`);
    }
    const { photoId, document, stale } = await this.tenantDb.run(async (tx, tenantId) => {
      const order = await this.maintenance.lockOrder(tx, tenantId, principal, workOrderId);
      if (order.status === 'CANCELLED') {
        throw conflict('A cancelled work order takes no photographs.');
      }
      const cutoff = new Date(Date.now() - PENDING_LIFETIME_MS);
      const stale = await tx.document.findMany({
        where: { tenantId, workOrderId, status: 'PENDING', createdAt: { lt: cutoff } },
        select: { id: true, storageKey: true },
        take: 50,
      });
      if (stale.length > 0) {
        const ids = stale.map((row) => row.id);
        await tx.maintenancePhoto.deleteMany({ where: { tenantId, documentId: { in: ids } } });
        await tx.document.deleteMany({ where: { tenantId, id: { in: ids }, status: 'PENDING' } });
      }
      const count = await tx.maintenancePhoto.count({ where: { tenantId, workOrderId } });
      if (count >= MAINTENANCE_PHOTOS_PER_ORDER) {
        throw conflict(
          `A work order holds at most ${MAINTENANCE_PHOTOS_PER_ORDER} photographs. Remove one first.`,
        );
      }
      await this.entitlements.assertCanStore(tx, tenantId, input.sizeBytes);
      const document = await tx.document.create({
        data: {
          tenantId,
          kind: 'MAINTENANCE_PHOTO',
          storageKey: `${tenantId}/maintenance_photo/${randomUUID()}`,
          fileName: input.fileName,
          mimeType: input.mimeType,
          sizeBytes: input.sizeBytes,
          workOrderId,
          uploadedById: principal.userId,
        },
      });
      const photo = await tx.maintenancePhoto.create({
        data: { tenantId, workOrderId, documentId: document.id, stage: input.stage },
        select: { id: true },
      });
      return { photoId: photo.id, document, stale };
    });
    for (const row of stale) await this.storage.remove(row.storageKey).catch(() => undefined);
    const signed = await this.storage.signUpload(
      document.storageKey,
      document.mimeType,
      document.sizeBytes,
    );
    return {
      photoId,
      upload: {
        url: signed.url,
        method: 'PUT',
        headers: signed.headers,
        expiresAt: signed.expiresAt.toISOString(),
      },
    };
  }

  /** Confirms the file arrived, and that it is the size that was announced. */
  async complete(
    principal: Principal,
    workOrderId: string,
    photoId: string,
  ): Promise<WorkOrderDetail> {
    const document = await this.find(principal, workOrderId, photoId);
    if (document.status === 'PENDING') {
      const stored = await this.storage.head(document.storageKey);
      if (!stored) {
        throw new AppException(
          409,
          MaintenanceErrorCodes.UPLOAD_INCOMPLETE,
          'The photograph has not arrived yet. Send it to the upload link first.',
        );
      }
      if (
        stored.sizeBytes !== document.sizeBytes ||
        !(await this.storage.hasContentOfType(document.storageKey, document.mimeType))
      ) {
        await this.storage.remove(document.storageKey);
        await this.tenantDb.run(async (tx, tenantId) => {
          await tx.maintenancePhoto.deleteMany({ where: { tenantId, id: photoId } });
          await tx.document.deleteMany({ where: { tenantId, id: document.id, status: 'PENDING' } });
        });
        throw invalid('file', 'The file that arrived is not the one that was announced');
      }
    }
    return this.tenantDb.run(async (tx, tenantId) => {
      await tx.document.updateMany({
        where: { tenantId, id: document.id, status: 'PENDING' },
        data: { status: 'READY', readyAt: new Date() },
      });
      return this.maintenance.orderDetail(tx, tenantId, principal, workOrderId);
    });
  }

  /** A link that shows the photograph for a short time. The request is recorded. */
  async view(principal: Principal, workOrderId: string, photoId: string): Promise<DownloadLink> {
    const document = await this.find(principal, workOrderId, photoId);
    if (document.status !== 'READY') throw notFound('photograph');
    await this.tenantDb.run((tx, tenantId) =>
      tx.documentDownload.create({
        data: { tenantId, documentId: document.id, userId: principal.userId },
      }),
    );
    const signed = await this.storage.signView(document.storageKey, document.mimeType);
    return {
      url: signed.url,
      expiresAt: signed.expiresAt.toISOString(),
      fileName: document.fileName,
      mimeType: document.mimeType,
    };
  }

  async remove(
    principal: Principal,
    workOrderId: string,
    photoId: string,
  ): Promise<WorkOrderDetail> {
    const document = await this.find(principal, workOrderId, photoId);
    const detail = await this.tenantDb.run(async (tx, tenantId) => {
      await tx.maintenancePhoto.deleteMany({ where: { tenantId, id: photoId } });
      await tx.document.deleteMany({ where: { tenantId, id: document.id } });
      await this.audit.record(tx, {
        action: 'maintenance.photo_removed',
        entityType: 'maintenance_work_order',
        entityId: workOrderId,
        metadata: { fileName: document.fileName },
      });
      return this.maintenance.orderDetail(tx, tenantId, principal, workOrderId);
    });
    await this.storage.remove(document.storageKey).catch(() => undefined);
    return detail;
  }

  /** The photograph's file, if this person reaches the work order it belongs to. */
  private find(principal: Principal, workOrderId: string, photoId: string) {
    return this.tenantDb.run(async (tx, tenantId) => {
      // Answers "not found" for a work order of a branch this person does not reach.
      await this.maintenance.orderDetail(tx, tenantId, principal, workOrderId);
      const photo = await tx.maintenancePhoto.findFirst({
        where: { tenantId, id: photoId, workOrderId },
        select: { document: true },
      });
      if (!photo) throw notFound('photograph');
      return photo.document;
    });
  }
}
