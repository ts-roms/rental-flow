import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import type { ContractInfo, ContractTemplateInfo, EffectiveRentalRules } from '@rentflow/types';
import type {
  ContractAcknowledgeInput,
  ContractIssueInput,
  ContractTemplateInput,
} from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { currentRequestContext, type Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  forbidden,
  lockBooking,
  placeOf,
  spoken,
} from '../../bookings/application/bookings.support.js';
import {
  branchScope,
  conflict,
  invalid,
  notFound,
} from '../../catalog/application/catalog.support.js';
import { customerName } from '../../customers/application/customers.service.js';
import { DocumentsService, toDocumentInfo } from '../../documents/application/documents.service.js';
import { userNames } from '../../inventory/application/inventory.support.js';
import { loadPricedProduct } from '../../pricing/application/pricing.support.js';
import { loadEffectiveRules } from '../../pricing/application/rental-rules.service.js';
import { buildContractPdf } from '../domain/contract-pdf.js';
import {
  DEFAULT_CONTRACT_BODY,
  DEFAULT_CONTRACT_NAME,
  contractMoney,
  renderTemplate,
  unknownFields,
  type ContractValues,
} from '../domain/contract-template.js';

const contractInclude = { document: true } as const;
type ContractRow = Prisma.RentalContractGetPayload<{ include: typeof contractInclude }>;
type TemplateRow = Prisma.DocumentTemplateGetPayload<object>;

interface StoredAcknowledgment {
  signerName: string;
  method: 'IN_PERSON' | 'REMOTE';
  note: string;
  recordedById: string | null;
}

const acknowledgmentOf = (value: unknown): StoredAcknowledgment | null => {
  if (!value || typeof value !== 'object') return null;
  const record = value as Partial<StoredAcknowledgment>;
  return {
    signerName: String(record.signerName ?? ''),
    method: record.method === 'REMOTE' ? 'REMOTE' : 'IN_PERSON',
    note: String(record.note ?? ''),
    recordedById: record.recordedById ?? null,
  };
};

export const toContractInfo = (row: ContractRow, names: Map<string, string>): ContractInfo => {
  const person = (id: string | null) => (id ? { id, name: names.get(id) ?? 'Someone' } : null);
  const acknowledgment = acknowledgmentOf(row.acknowledgment);
  return {
    id: row.id,
    bookingId: row.bookingId,
    number: row.number,
    status: row.status,
    templateVersion: row.templateVersion,
    document: toDocumentInfo(row.document, names),
    acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
    acknowledgment: acknowledgment
      ? {
          signerName: acknowledgment.signerName,
          method: acknowledgment.method,
          note: acknowledgment.note,
          recordedBy: person(acknowledgment.recordedById),
        }
      : null,
    signatureProvider: row.signatureProvider,
    createdAt: row.createdAt.toISOString(),
    createdBy: person(row.createdById),
  };
};

/** Everyone named on these contracts, for display. */
export const contractPeople = (rows: readonly ContractRow[]): (string | null)[] =>
  rows.flatMap((row) => [
    row.createdById,
    row.document.uploadedById,
    acknowledgmentOf(row.acknowledgment)?.recordedById ?? null,
  ]);

function lateFeeSentence(rules: EffectiveRentalRules, currency: string): string {
  if (Number(rules.lateFeeAmount) <= 0) return 'No late fee applies.';
  const per = rules.lateFeeUnit === 'DAY' ? 'day' : 'hour';
  const grace =
    rules.lateFeeGraceMinutes > 0 ? ` after ${rules.lateFeeGraceMinutes} minutes' grace` : '';
  const cap = rules.lateFeeCap
    ? `, up to ${contractMoney(rules.lateFeeCap, currency)} per unit`
    : '';
  return `A late fee of ${contractMoney(rules.lateFeeAmount, currency)} per started ${per}, per unit, applies${grace}${cap}.`;
}

/**
 * Rental agreements: the wording, and the PDF issued for a booking.
 *
 * Acknowledgment here is a record, made by staff, that the customer accepted
 * the agreement. It is not an electronic signature. `signatureProvider` and
 * `signatureRef` are where a signing service's reference goes once one is
 * connected; today the provider is always "none".
 */
@Injectable()
export class ContractsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly documents: DocumentsService,
    private readonly audit: AuditService,
  ) {}

  // --- Wording ---------------------------------------------------------------------------

  /** Every version, newest first. A business that has none gets the built-in wording. */
  templates(): Promise<ContractTemplateInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await this.activeTemplate(tx, tenantId);
      const rows = await tx.documentTemplate.findMany({
        where: { tenantId, type: 'RENTAL_AGREEMENT' },
        orderBy: { version: 'desc' },
        take: 50,
      });
      const names = await userNames(
        tx,
        rows.map((row) => row.createdById),
      );
      return rows.map((row) => this.toTemplate(row, names));
    });
  }

  /** Saves new wording as the next version and puts it in force. Older versions are kept. */
  saveTemplate(principal: Principal, input: ContractTemplateInput): Promise<ContractTemplateInfo> {
    const unknown = unknownFields(input.body);
    if (unknown.length > 0) {
      throw invalid(
        'body',
        `These placeholders are not known: ${unknown.map((key) => `{{${key}}}`).join(', ')}`,
      );
    }
    return this.tenantDb.run(async (tx, tenantId) => {
      // One writer at a time, so two saves cannot take the same version number.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`contract-template:${tenantId}`}, 0))`;
      const current = await this.activeTemplate(tx, tenantId);
      await tx.documentTemplate.updateMany({
        where: { tenantId, type: 'RENTAL_AGREEMENT', isActive: true },
        data: { isActive: false },
      });
      const latest = await tx.documentTemplate.aggregate({
        where: { tenantId, type: 'RENTAL_AGREEMENT' },
        _max: { version: true },
      });
      const row = await tx.documentTemplate.create({
        data: {
          tenantId,
          type: 'RENTAL_AGREEMENT',
          name: input.name,
          body: input.body,
          version: (latest._max.version ?? current.version) + 1,
          createdById: principal.userId,
        },
      });
      await this.audit.record(tx, {
        action: 'contract_template.saved',
        entityType: 'document_template',
        entityId: row.id,
        metadata: { version: row.version, name: row.name },
      });
      return this.toTemplate(row, await userNames(tx, [row.createdById]));
    });
  }

  private toTemplate(row: TemplateRow, names: Map<string, string>): ContractTemplateInfo {
    return {
      id: row.id,
      name: row.name,
      version: row.version,
      body: row.body,
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
      createdBy: row.createdById
        ? { id: row.createdById, name: names.get(row.createdById) ?? 'Someone' }
        : null,
      isDefault: row.createdById === null && row.version === 1,
    };
  }

  /** The wording in force, creating the built-in one the first time it is needed. */
  private async activeTemplate(tx: TenantTx, tenantId: string): Promise<TemplateRow> {
    const where = { tenantId, type: 'RENTAL_AGREEMENT' as const, isActive: true };
    const existing = await tx.documentTemplate.findFirst({ where });
    if (existing) return existing;
    await tx.documentTemplate.createMany({
      data: [
        {
          tenantId,
          type: 'RENTAL_AGREEMENT',
          name: DEFAULT_CONTRACT_NAME,
          body: DEFAULT_CONTRACT_BODY,
          version: 1,
        },
      ],
      skipDuplicates: true,
    });
    return tx.documentTemplate.findFirstOrThrow({ where });
  }

  // --- Agreements ---------------------------------------------------------------------------

  /** Every agreement issued for a booking, newest first. */
  listForBooking(principal: Principal, bookingId: string): Promise<ContractInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const booking = await tx.booking.findFirst({
        where: { tenantId, id: bookingId, ...branchScope(principal) },
        select: { id: true },
      });
      if (!booking) throw notFound('booking');
      const rows = await tx.rentalContract.findMany({
        where: { tenantId, bookingId },
        include: contractInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      const names = await userNames(tx, contractPeople(rows));
      return rows.map((row) => toContractInfo(row, names));
    });
  }

  /** The agreement in force for a booking, if any. */
  async current(tx: TenantTx, tenantId: string, bookingId: string): Promise<ContractInfo | null> {
    const row = await tx.rentalContract.findFirst({
      where: { tenantId, bookingId, status: { not: 'VOID' } },
      include: contractInclude,
    });
    if (!row) return null;
    return toContractInfo(row, await userNames(tx, contractPeople([row])));
  }

  /**
   * Generates the agreement for a booking from the wording in force and stores
   * it as a PDF. An earlier agreement that nobody acknowledged is replaced; an
   * acknowledged one is replaced only when asked, by someone allowed to.
   */
  issue(
    principal: Principal,
    bookingId: string,
    input: ContractIssueInput,
    now = new Date(),
  ): Promise<ContractInfo> {
    return this.tenantDb.run(
      async (tx, tenantId) => {
        await lockBooking(tx, tenantId, bookingId);
        const booking = await tx.booking.findFirst({
          where: { tenantId, id: bookingId, ...branchScope(principal) },
          include: {
            customer: true,
            branch: { select: { id: true, name: true } },
            items: {
              include: {
                product: { select: { id: true, name: true } },
                variant: { select: { name: true } },
                allocations: {
                  where: { active: true },
                  include: {
                    asset: { select: { assetTag: true } },
                    resource: { select: { name: true } },
                  },
                },
              },
              orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            },
          },
        });
        if (!booking) throw notFound('booking');
        if (booking.status !== 'CONFIRMED' && booking.status !== 'CHECKED_OUT') {
          throw conflict(
            'An agreement can be issued once the booking is confirmed, and until the rental is returned.',
          );
        }
        const existing = await tx.rentalContract.findFirst({
          where: { tenantId, bookingId, status: { not: 'VOID' } },
          select: { id: true, status: true },
        });
        if (existing?.status === 'ACKNOWLEDGED') {
          if (!input.replaceAcknowledged) {
            throw conflict(
              'The customer has already acknowledged an agreement for this booking. Replace it only if the booking has changed.',
            );
          }
          if (!principal.permissions.has('rentals.manage')) {
            throw forbidden('You are not allowed to replace an acknowledged agreement.');
          }
        }
        if (existing) {
          await tx.rentalContract.updateMany({
            where: { tenantId, id: existing.id },
            data: { status: 'VOID' },
          });
        }

        const template = await this.activeTemplate(tx, tenantId);
        const [{ timezone, currency }, settings, tenant, issued] = await Promise.all([
          placeOf(tx, tenantId, booking.branchId),
          tx.businessSettings.findUnique({ where: { tenantId } }),
          tx.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
          tx.rentalContract.count({ where: { tenantId, bookingId } }),
        ]);
        const number = `${booking.reference}-A${issued + 1}`;
        const businessName = settings?.legalName || tenant?.name || 'The business';

        const lateFees = new Set<string>();
        const lines: string[] = [];
        for (const item of booking.items) {
          const units = item.allocations
            .map((unit) => unit.asset?.assetTag ?? unit.resource?.name)
            .filter((label): label is string => Boolean(label));
          const name = item.variant
            ? `${item.product.name} (${item.variant.name})`
            : item.product.name;
          lines.push(
            `- ${item.quantity} x ${name}${units.length > 0 ? `: ${units.join(', ')}` : ''}`,
          );
          const priced = await loadPricedProduct(tx, tenantId, item.productId);
          if (priced) {
            const sentence = lateFeeSentence(
              await loadEffectiveRules(tx, tenantId, priced),
              currency,
            );
            lateFees.add(booking.items.length > 1 ? `${item.product.name}: ${sentence}` : sentence);
          }
        }
        const address = [
          settings?.addressLine,
          settings?.city,
          settings?.province,
          settings?.postalCode,
        ]
          .filter(Boolean)
          .join(', ');
        const values: ContractValues = {
          'business.name': businessName,
          'business.address': address,
          'business.phone': settings?.contactPhone ?? '',
          'business.email': settings?.contactEmail ?? '',
          'branch.name': booking.branch.name,
          'contract.number': number,
          'contract.date': spoken(now, timezone),
          'booking.reference': booking.reference,
          'customer.name': customerName(booking.customer),
          'customer.email': booking.customer.email ?? '',
          'customer.phone': booking.customer.phone,
          'rental.start': spoken(booking.startsAt, timezone),
          'rental.end': spoken(booking.endsAt, timezone),
          items: lines.join('\n'),
          'charges.total': contractMoney(booking.rentalCharges.toFixed(2), currency),
          'deposit.total': contractMoney(booking.depositAmount.toFixed(2), currency),
          total: contractMoney(booking.totalAmount.toFixed(2), currency),
          lateFee: [...lateFees].join(' '),
        };
        const bytes = await buildContractPdf({
          title: `Rental agreement ${number}`,
          businessName,
          text: renderTemplate(template.body, values),
          footer: `${number} · template version ${template.version}`,
        });
        const document = await this.documents.storeGenerated(tx, tenantId, {
          kind: 'CONTRACT',
          bookingId,
          fileName: `${number}.pdf`,
          mimeType: 'application/pdf',
          bytes,
          createdById: principal.userId,
        });
        const row = await tx.rentalContract.create({
          data: {
            tenantId,
            bookingId,
            number,
            templateId: template.id,
            templateVersion: template.version,
            documentId: document.id,
            createdById: principal.userId,
          },
          include: contractInclude,
        });
        await this.audit.record(tx, {
          action: 'contract.issued',
          entityType: 'rental_contract',
          entityId: row.id,
          metadata: {
            number,
            bookingId,
            templateVersion: template.version,
            checksum: document.checksum,
            replaced: existing?.id ?? null,
          },
        });
        return toContractInfo(row, await userNames(tx, contractPeople([row])));
      },
      { timeoutMs: 20_000 },
    );
  }

  /** Records that the customer accepted the agreement as issued. */
  acknowledge(
    principal: Principal,
    id: string,
    input: ContractAcknowledgeInput,
    now = new Date(),
  ): Promise<ContractInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const contract = await tx.rentalContract.findFirst({
        where: { tenantId, id, booking: branchScope(principal) },
        include: contractInclude,
      });
      if (!contract) throw notFound('agreement');
      if (contract.status !== 'ISSUED') {
        throw conflict(
          contract.status === 'ACKNOWLEDGED'
            ? 'This agreement has already been acknowledged.'
            : 'This agreement was replaced by a newer one.',
        );
      }
      const context = currentRequestContext();
      const changed = await tx.rentalContract.updateMany({
        where: { tenantId, id, status: 'ISSUED' },
        data: {
          status: 'ACKNOWLEDGED',
          acknowledgedAt: now,
          acknowledgment: {
            signerName: input.signerName,
            method: input.method,
            note: input.note,
            recordedById: principal.userId,
            // Ties the acknowledgment to the exact file that was shown.
            documentChecksum: contract.document.checksum,
            ip: context?.ip ?? null,
            userAgent: context?.userAgent ?? null,
          },
        },
      });
      if (changed.count === 0) throw conflict('This agreement was changed by someone else.');
      await this.audit.record(tx, {
        action: 'contract.acknowledged',
        entityType: 'rental_contract',
        entityId: id,
        metadata: { number: contract.number, signerName: input.signerName, method: input.method },
      });
      const row = await tx.rentalContract.findFirstOrThrow({
        where: { tenantId, id },
        include: contractInclude,
      });
      return toContractInfo(row, await userNames(tx, contractPeople([row])));
    });
  }
}
