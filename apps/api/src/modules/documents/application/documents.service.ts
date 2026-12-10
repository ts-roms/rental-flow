import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import {
  RentalErrorCodes,
  type CustomerDocumentInfo,
  type DocumentDownloadInfo,
  type DocumentInfo,
  type DocumentKind,
  type DownloadLink,
  type PermissionKey,
  type UploadTicket,
} from '@rentflow/types';
import type {
  CustomerDocumentInput,
  DocumentQuery,
  UploadRequestInput,
} from '@rentflow/validation';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import { currentRequestContext, type Principal } from '../../../common/http/request-context.js';
import { StorageService } from '../../../common/storage/storage.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { forbidden } from '../../bookings/application/bookings.support.js';
import {
  branchScope,
  inUse,
  invalid,
  notFound,
} from '../../catalog/application/catalog.support.js';
import { EntitlementsService } from '../../entitlements/entitlements.service.js';
import { userNames } from '../../inventory/application/inventory.support.js';

type DocumentRow = Prisma.DocumentGetPayload<object>;

/** What a person needs in order to add a file of each kind. */
const UPLOAD_PERMISSION: Record<UploadRequestInput['kind'], PermissionKey> = {
  INSPECTION_PHOTO: 'rentals.process',
  BOOKING_ATTACHMENT: 'bookings.create',
  CUSTOMER_DOCUMENT: 'customers.manage',
};

/** An upload that was never finished is cleared after this long. */
const PENDING_LIFETIME_MS = 60 * 60 * 1000;

export const toDocumentInfo = (row: DocumentRow, names: Map<string, string>): DocumentInfo => ({
  id: row.id,
  kind: row.kind,
  status: row.status,
  fileName: row.fileName,
  mimeType: row.mimeType,
  sizeBytes: row.sizeBytes,
  createdAt: row.createdAt.toISOString(),
  uploadedBy: row.uploadedById
    ? { id: row.uploadedById, name: names.get(row.uploadedById) ?? 'Someone' }
    : null,
});

const localDay = (value: Date | null): string | null =>
  value ? value.toISOString().slice(0, 10) : null;

/**
 * Private files: photographs, attachments, customer documents, and generated
 * agreements. A file is never served by this API. Reading one means asking for
 * a link, which is checked against the reader's permissions and branches,
 * recorded, and valid only briefly.
 */
@Injectable()
export class DocumentsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly storage: StorageService,
    private readonly entitlements: EntitlementsService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {}

  // --- Uploads -----------------------------------------------------------------------

  /** Reserves a place for a file and returns the link to send it to. */
  async requestUpload(principal: Principal, input: UploadRequestInput): Promise<UploadTicket> {
    if (!principal.permissions.has(UPLOAD_PERMISSION[input.kind])) {
      throw forbidden('You are not allowed to add this kind of file.');
    }
    const maxBytes = this.env.STORAGE_MAX_UPLOAD_MB * 1024 * 1024;
    if (input.sizeBytes > maxBytes) {
      throw invalid('sizeBytes', `Files can be at most ${this.env.STORAGE_MAX_UPLOAD_MB} MB`);
    }
    const { row, stale, names } = await this.tenantDb.run(async (tx, tenantId) => {
      if (input.bookingId) {
        const booking = await tx.booking.findFirst({
          where: { tenantId, id: input.bookingId, ...branchScope(principal) },
          select: { id: true },
        });
        if (!booking) throw invalid('bookingId', 'That booking was not found');
      } else {
        const customer = await tx.customer.findFirst({
          where: { tenantId, id: input.customerId },
          select: { id: true },
        });
        if (!customer) throw invalid('customerId', 'That customer was not found');
      }
      // Unfinished uploads stop counting against the storage limit after an hour.
      const cutoff = new Date(Date.now() - PENDING_LIFETIME_MS);
      const stale = await tx.document.findMany({
        where: { tenantId, status: 'PENDING', createdAt: { lt: cutoff } },
        select: { id: true, storageKey: true },
        take: 50,
      });
      if (stale.length > 0) {
        await tx.document.deleteMany({
          where: { tenantId, id: { in: stale.map((document) => document.id) }, status: 'PENDING' },
        });
      }
      await this.entitlements.assertCanStore(tx, tenantId, input.sizeBytes);
      const row = await tx.document.create({
        data: {
          tenantId,
          kind: input.kind,
          storageKey: `${tenantId}/${input.kind.toLowerCase()}/${randomUUID()}`,
          fileName: input.fileName,
          mimeType: input.mimeType,
          sizeBytes: input.sizeBytes,
          bookingId: input.bookingId ?? null,
          customerId: input.customerId ?? null,
          uploadedById: principal.userId,
        },
      });
      return { row, stale, names: await userNames(tx, [principal.userId]) };
    });
    for (const document of stale) {
      await this.storage.remove(document.storageKey).catch(() => undefined);
    }
    const signed = await this.storage.signUpload(row.storageKey, row.mimeType, row.sizeBytes);
    return {
      document: toDocumentInfo(row, names),
      upload: {
        url: signed.url,
        method: 'PUT',
        headers: signed.headers,
        expiresAt: signed.expiresAt.toISOString(),
      },
    };
  }

  /**
   * Confirms that the file arrived. What is in storage must be the size that
   * was announced; anything else is thrown away.
   */
  async complete(principal: Principal, id: string): Promise<DocumentInfo> {
    const pending = await this.tenantDb.run((tx, tenantId) =>
      this.readable(tx, tenantId, principal, id, 'write'),
    );
    if (pending.status === 'READY') {
      return this.tenantDb.run(async (tx) =>
        toDocumentInfo(pending, await userNames(tx, [pending.uploadedById])),
      );
    }
    const stored = await this.storage.head(pending.storageKey);
    if (!stored) {
      throw new AppException(
        409,
        RentalErrorCodes.UPLOAD_INCOMPLETE,
        'The file has not arrived yet. Send it to the upload link first.',
      );
    }
    if (
      stored.sizeBytes !== pending.sizeBytes ||
      !(await this.storage.hasContentOfType(pending.storageKey, pending.mimeType))
    ) {
      await this.storage.remove(pending.storageKey);
      await this.tenantDb.run((tx, tenantId) =>
        tx.document.deleteMany({ where: { tenantId, id, status: 'PENDING' } }),
      );
      throw invalid('file', 'The file that arrived is not the one that was announced');
    }
    return this.tenantDb.run(async (tx, tenantId) => {
      await tx.document.updateMany({
        where: { tenantId, id, status: 'PENDING' },
        data: { status: 'READY', readyAt: new Date() },
      });
      const row = await tx.document.findFirstOrThrow({ where: { tenantId, id } });
      return toDocumentInfo(row, await userNames(tx, [row.uploadedById]));
    });
  }

  // --- Reading -----------------------------------------------------------------------

  /** Files of one booking. */
  list(principal: Principal, query: DocumentQuery): Promise<DocumentInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const booking = await tx.booking.findFirst({
        where: { tenantId, id: query.bookingId, ...branchScope(principal) },
        select: { id: true },
      });
      if (!booking) throw notFound('booking');
      const rows = await tx.document.findMany({
        where: {
          tenantId,
          bookingId: query.bookingId,
          status: 'READY',
          ...(query.kind ? { kind: query.kind } : {}),
          // Receipts are payment records: shown only to those who may see payments.
          ...(principal.permissions.has('payments.read') ? {} : { NOT: { kind: 'RECEIPT' } }),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 200,
      });
      const names = await userNames(
        tx,
        rows.map((row) => row.uploadedById),
      );
      return rows.map((row) => toDocumentInfo(row, names));
    });
  }

  /** Records the request and returns a link that opens the file for a short time. */
  async download(principal: Principal, id: string): Promise<DownloadLink> {
    const row = await this.tenantDb.run(async (tx, tenantId) => {
      const row = await this.readable(tx, tenantId, principal, id, 'read');
      if (row.status !== 'READY') throw notFound('file');
      await tx.documentDownload.create({
        data: {
          tenantId,
          documentId: id,
          userId: principal.userId,
          ipAddress: currentRequestContext()?.ip ?? null,
        },
      });
      return row;
    });
    const signed = await this.storage.signDownload(row.storageKey, row.fileName, row.mimeType);
    return {
      url: signed.url,
      expiresAt: signed.expiresAt.toISOString(),
      fileName: row.fileName,
      mimeType: row.mimeType,
    };
  }

  /** Who has been given a link to a file. */
  downloads(principal: Principal, id: string): Promise<DocumentDownloadInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await this.readable(tx, tenantId, principal, id, 'read');
      const rows = await tx.documentDownload.findMany({
        where: { tenantId, documentId: id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
      });
      const names = await userNames(
        tx,
        rows.map((row) => row.userId),
      );
      return rows.map((row) => ({
        id: row.id,
        user: row.userId ? { id: row.userId, name: names.get(row.userId) ?? 'Someone' } : null,
        createdAt: row.createdAt.toISOString(),
      }));
    });
  }

  /**
   * Removes an attachment, or a photograph that no inspection uses.
   * Agreements and photographs on record are kept.
   */
  async remove(principal: Principal, id: string): Promise<void> {
    const key = await this.tenantDb.run(async (tx, tenantId) => {
      const row = await this.readable(tx, tenantId, principal, id, 'write');
      if (row.kind === 'CONTRACT') throw inUse('Agreements are kept and cannot be removed.');
      if (row.kind === 'RECEIPT') throw inUse('Receipts are kept and cannot be removed.');
      if (row.kind === 'CUSTOMER_DOCUMENT') {
        throw inUse('Remove this from the customer’s documents instead.');
      }
      if (row.kind === 'INSPECTION_PHOTO') {
        const used = await tx.inspectionPhoto.count({ where: { tenantId, documentId: id } });
        if (used > 0) throw inUse('This photograph is part of an inspection and is kept.');
      }
      await tx.document.deleteMany({ where: { tenantId, id } });
      await this.audit.record(tx, {
        action: 'document.removed',
        entityType: 'document',
        entityId: id,
        metadata: { kind: row.kind, fileName: row.fileName },
      });
      return row.storageKey;
    });
    await this.storage.remove(key).catch(() => undefined);
  }

  // --- For other services ----------------------------------------------------------------

  /**
   * Stores a file the server generated and records it, inside the caller's
   * transaction. If the transaction later fails, the object is left unreferenced
   * in storage, which is harmless; the opposite order could record a file that
   * does not exist.
   */
  async storeGenerated(
    tx: TenantTx,
    tenantId: string,
    file: {
      kind: DocumentKind;
      bookingId: string;
      fileName: string;
      mimeType: string;
      bytes: Uint8Array;
      createdById: string | null;
    },
  ): Promise<DocumentRow> {
    await this.entitlements.assertCanStore(tx, tenantId, file.bytes.byteLength);
    const storageKey = `${tenantId}/${file.kind.toLowerCase()}/${randomUUID()}`;
    await this.storage.put(storageKey, file.bytes, file.mimeType);
    return tx.document.create({
      data: {
        tenantId,
        kind: file.kind,
        status: 'READY',
        storageKey,
        fileName: file.fileName,
        mimeType: file.mimeType,
        sizeBytes: file.bytes.byteLength,
        checksum: createHash('sha256').update(file.bytes).digest('hex'),
        bookingId: file.bookingId,
        uploadedById: file.createdById,
        readyAt: new Date(),
      },
    });
  }

  /**
   * Checks that these are finished photographs of this booking, for attaching
   * to an inspection. `path` says where in the request they were named.
   */
  async requirePhotos(
    tx: TenantTx,
    tenantId: string,
    bookingId: string,
    ids: readonly string[],
    path: string,
  ): Promise<void> {
    if (ids.length === 0) return;
    const found = await tx.document.findMany({
      where: {
        tenantId,
        id: { in: [...ids] },
        bookingId,
        kind: 'INSPECTION_PHOTO',
        status: 'READY',
        inspectionPhoto: null,
      },
      select: { id: true },
    });
    if (found.length !== ids.length) {
      throw invalid(
        path,
        'Each photograph must be uploaded for this booking, finished, and not already used',
      );
    }
  }

  /**
   * The document, if this person may see it. Files of a booking follow the
   * booking's branch; a customer's documents follow customer permissions.
   * Anything else answers as if the file did not exist.
   */
  private async readable(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    id: string,
    intent: 'read' | 'write',
  ): Promise<DocumentRow> {
    const row = await tx.document.findFirst({ where: { tenantId, id } });
    if (!row) throw notFound('file');
    // Maintenance photographs have their own routes, which check the work order's branch.
    if (row.workOrderId || !(row.bookingId || row.customerId)) throw notFound('file');
    const has = (permission: PermissionKey) => principal.permissions.has(permission);
    if (row.customerId) {
      if (!has(intent === 'read' ? 'customers.read' : 'customers.manage')) throw notFound('file');
      return row;
    }
    const allowed =
      intent === 'read'
        ? row.kind === 'RECEIPT'
          ? has('payments.read')
          : has('rentals.read') || has('bookings.read')
        : row.kind === 'BOOKING_ATTACHMENT'
          ? has('bookings.create')
          : has('rentals.process');
    if (!allowed) throw notFound('file');
    const booking = await tx.booking.findFirst({
      where: { tenantId, id: row.bookingId ?? undefined, ...branchScope(principal) },
      select: { id: true },
    });
    if (!booking) throw notFound('file');
    return row;
  }

  // --- Customer documents ---------------------------------------------------------------

  customerDocuments(customerId: string, now = new Date()): Promise<CustomerDocumentInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const customer = await tx.customer.count({ where: { tenantId, id: customerId } });
      if (customer === 0) throw notFound('customer');
      return this.customerDocumentsIn(tx, tenantId, customerId, now);
    });
  }

  async customerDocumentsIn(
    tx: TenantTx,
    tenantId: string,
    customerId: string,
    now = new Date(),
  ): Promise<CustomerDocumentInfo[]> {
    const rows = await tx.customerDocument.findMany({
      where: { tenantId, customerId },
      include: { document: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const names = await userNames(
      tx,
      rows.flatMap((row) => [row.verifiedById, row.document.uploadedById]),
    );
    const today = now.toISOString().slice(0, 10);
    return rows.map((row) => {
      const expiresOn = localDay(row.expiresOn);
      return {
        id: row.id,
        type: row.type,
        label: row.label,
        referenceHint: row.referenceHint,
        expiresOn,
        expired: expiresOn !== null && expiresOn < today,
        verifiedAt: row.verifiedAt?.toISOString() ?? null,
        verifiedBy: row.verifiedById
          ? { id: row.verifiedById, name: names.get(row.verifiedById) ?? 'Someone' }
          : null,
        document: toDocumentInfo(row.document, names),
      };
    });
  }

  addCustomerDocument(
    customerId: string,
    input: CustomerDocumentInput,
  ): Promise<CustomerDocumentInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const customer = await tx.customer.count({ where: { tenantId, id: customerId } });
      if (customer === 0) throw notFound('customer');
      const file = await tx.document.findFirst({
        where: {
          tenantId,
          id: input.documentId,
          customerId,
          kind: 'CUSTOMER_DOCUMENT',
          status: 'READY',
          customerDocument: null,
        },
        select: { id: true },
      });
      if (!file) {
        throw invalid(
          'documentId',
          'Upload the file for this customer first, and use each file once',
        );
      }
      const created = await tx.customerDocument.create({
        data: {
          tenantId,
          customerId,
          documentId: input.documentId,
          type: input.type,
          label: input.label,
          referenceHint: input.referenceHint,
          expiresOn: input.expiresOn ? new Date(`${input.expiresOn}T00:00:00Z`) : null,
        },
      });
      await this.audit.record(tx, {
        action: 'customer.document_added',
        entityType: 'customer',
        entityId: customerId,
        metadata: { customerDocumentId: created.id, type: input.type },
      });
      return this.customerDocumentsIn(tx, tenantId, customerId);
    });
  }

  /** Marks a document as checked against the original by a member of staff, or undoes that. */
  verifyCustomerDocument(
    principal: Principal,
    customerId: string,
    id: string,
    verified: boolean,
  ): Promise<CustomerDocumentInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const changed = await tx.customerDocument.updateMany({
        where: { tenantId, id, customerId },
        data: verified
          ? { verifiedAt: new Date(), verifiedById: principal.userId }
          : { verifiedAt: null, verifiedById: null },
      });
      if (changed.count === 0) throw notFound('document');
      await this.audit.record(tx, {
        action: verified ? 'customer.document_verified' : 'customer.document_unverified',
        entityType: 'customer',
        entityId: customerId,
        metadata: { customerDocumentId: id },
      });
      return this.customerDocumentsIn(tx, tenantId, customerId);
    });
  }

  async removeCustomerDocument(customerId: string, id: string): Promise<void> {
    const key = await this.tenantDb.run(async (tx, tenantId) => {
      const row = await tx.customerDocument.findFirst({
        where: { tenantId, id, customerId },
        include: { document: { select: { id: true, storageKey: true } } },
      });
      if (!row) throw notFound('document');
      // The file row goes too; the customer_documents row follows by cascade.
      await tx.document.deleteMany({ where: { tenantId, id: row.document.id } });
      await this.audit.record(tx, {
        action: 'customer.document_removed',
        entityType: 'customer',
        entityId: customerId,
        metadata: { customerDocumentId: id, type: row.type },
      });
      return row.document.storageKey;
    });
    await this.storage.remove(key).catch(() => undefined);
  }
}
