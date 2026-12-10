import { Injectable } from '@nestjs/common';
import { Decimal, ZERO, type Prisma } from '@rentflow/database';
import {
  RentalErrorCodes,
  type CheckOutReadiness,
  type CheckOutUnit,
  type InspectionInfo,
  type PaginationMeta,
  type Readings,
  type RentalAction,
  type RentalDetail,
  type RentalItemInfo,
  type RentalSummary,
  type RentalUnitKind,
  type ReturnPreview,
} from '@rentflow/types';
import {
  totalPages,
  type ChargeWaiveInput,
  type CheckInInput,
  type CheckOutInput,
  type RentalChargeInput,
  type RentalExtendInput,
  type RentalQuery,
} from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  isOverlapViolation,
  notAvailable,
  stockInUse,
} from '../../bookings/application/allocation.js';
import { addOnsOf } from '../../bookings/application/bookings.service.js';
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
import { QuoteService } from '../../pricing/application/quote.service.js';
import { loadEffectiveRules } from '../../pricing/application/rental-rules.service.js';
import { blockedWindow, lateFee } from '../../pricing/domain/rental-rules.js';
import {
  chargeHasMoney,
  handoverShortfall,
  loadPosition,
} from '../../payments/application/finance.support.js';
import { ContractsService } from './contracts.service.js';
import { Notifier } from '../../notifications/application/notifier.service.js';

const MINUTE = 60_000;
/** A rental cannot be extended to run longer than this in total. */
const MAX_RENTAL_MS = 5 * 366 * 24 * 60 * MINUTE;
/** How far the clock of the person at the desk may differ from the server's. */
const CLOCK_TOLERANCE_MS = 2 * MINUTE;

const wrongStatus = (message: string) =>
  new AppException(409, RentalErrorCodes.INVALID_STATUS, message);

const summaryInclude = {
  booking: {
    select: {
      id: true,
      reference: true,
      status: true,
      currency: true,
      totalAmount: true,
      depositAmount: true,
    },
  },
  customer: true,
  branch: { select: { id: true, name: true, timezone: true } },
  items: {
    include: {
      bookingItem: {
        include: {
          product: { select: { id: true, name: true } },
          variant: { select: { id: true, name: true } },
        },
      },
      asset: { select: { id: true, assetTag: true } },
      resource: { select: { id: true, name: true } },
    },
    orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
  },
  charges: { orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }] },
} satisfies Prisma.RentalInclude;
type RentalRow = Prisma.RentalGetPayload<{ include: typeof summaryInclude }>;
type ItemRow = RentalRow['items'][number];

const kindOf = (item: { assetId: string | null; resourceId: string | null }): RentalUnitKind =>
  item.assetId ? 'ASSET' : item.resourceId ? 'RESOURCE' : 'QUANTITY';

const labelOf = (item: ItemRow): string =>
  item.asset?.assetTag ?? item.resource?.name ?? item.bookingItem.product.name;

const readingsOf = (value: unknown): Readings =>
  value && typeof value === 'object' ? (value as Readings) : {};

const toItem = (item: ItemRow): RentalItemInfo => ({
  id: item.id,
  bookingItemId: item.bookingItemId,
  kind: kindOf(item),
  product: item.bookingItem.product,
  variant: item.bookingItem.variant,
  asset: item.asset,
  resource: item.resource,
  label: labelOf(item),
  quantity: item.quantity,
  quantityDamaged: item.quantityDamaged,
  quantityMissing: item.quantityMissing,
  outReadings: readingsOf(item.outReadings),
  inReadings: item.inReadings === null ? null : readingsOf(item.inReadings),
  outCondition: item.outCondition,
  inCondition: item.inCondition,
});

function itemSummary(items: readonly ItemRow[]): string {
  const byProduct = new Map<string, { name: string; quantity: number; units: string[] }>();
  for (const item of items) {
    const entry = byProduct.get(item.bookingItemId) ?? {
      name: item.bookingItem.product.name,
      quantity: 0,
      units: [],
    };
    entry.quantity += item.quantity;
    const unit = item.asset?.assetTag ?? item.resource?.name;
    if (unit) entry.units.push(unit);
    byProduct.set(item.bookingItemId, entry);
  }
  return [...byProduct.values()]
    .map((entry) =>
      entry.units.length > 0
        ? `${entry.name} (${entry.units.join(', ')})`
        : entry.quantity > 1
          ? `${entry.name} × ${entry.quantity}`
          : entry.name,
    )
    .join(', ');
}

const toSummary = (row: RentalRow, fallbackTimezone: string, now: Date): RentalSummary => ({
  id: row.id,
  booking: { id: row.booking.id, reference: row.booking.reference, status: row.booking.status },
  customer: { id: row.customer.id, displayName: customerName(row.customer) },
  branch: { id: row.branch.id, name: row.branch.name },
  status: row.status,
  overdue: row.status === 'ACTIVE' && row.dueAt < now,
  checkedOutAt: row.checkedOutAt.toISOString(),
  dueAt: row.dueAt.toISOString(),
  returnedAt: row.returnedAt?.toISOString() ?? null,
  itemSummary: itemSummary(row.items),
  timezone: row.branch.timezone ?? fallbackTimezone,
  currency: row.booking.currency,
  chargesOutstanding: row.charges
    .filter((charge) => charge.status === 'PENDING')
    .reduce((total, charge) => total.plus(charge.amount), ZERO)
    .toFixed(2),
});

/** The parts of a unit's inspection that are the same at hand-over and at return. */
interface InspectionInput {
  readings: Readings;
  condition?: string | undefined;
  checklist: { label: string; result: 'OK' | 'ISSUE' | 'NOT_APPLICABLE'; notes: string }[];
  photoIds: string[];
  notes: string;
}

/**
 * The rental desk: handing a confirmed booking over, changing it while it is
 * out, and taking it back.
 *
 * Money is recorded here as charges that are owed. Collecting them, and
 * collecting and returning the deposit, is Phase 8.
 */
@Injectable()
export class RentalsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly quotes: QuoteService,
    private readonly contracts: ContractsService,
    private readonly documents: DocumentsService,
    private readonly notifier: Notifier,
  ) {}

  // --- Reading -----------------------------------------------------------------------

  list(
    principal: Principal,
    query: RentalQuery,
    now = new Date(),
  ): Promise<{ items: RentalSummary[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const search = query.q
        ? {
            OR: [
              { booking: { reference: { contains: query.q, mode: 'insensitive' as const } } },
              { customer: { firstName: { contains: query.q, mode: 'insensitive' as const } } },
              { customer: { lastName: { contains: query.q, mode: 'insensitive' as const } } },
              { customer: { companyName: { contains: query.q, mode: 'insensitive' as const } } },
              {
                items: {
                  some: {
                    asset: { assetTag: { contains: query.q, mode: 'insensitive' as const } },
                  },
                },
              },
            ],
          }
        : {};
      const where: Prisma.RentalWhereInput = {
        tenantId,
        ...branchScope(principal),
        ...(query.branchId ? { AND: [{ branchId: query.branchId }] } : {}),
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(query.overdue
          ? { status: 'ACTIVE', dueAt: { lt: now } }
          : query.status
            ? { status: query.status }
            : {}),
        ...search,
      };
      const [total, rows, tenant] = await Promise.all([
        tx.rental.count({ where }),
        tx.rental.findMany({
          where,
          include: summaryInclude,
          // What is out comes first, the soonest due at the top.
          orderBy: [{ status: 'asc' }, { dueAt: 'asc' }, { id: 'asc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        tx.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true } }),
      ]);
      const timezone = tenant?.timezone ?? 'Asia/Manila';
      return {
        items: rows.map((row) => toSummary(row, timezone, now)),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: totalPages(total, query.pageSize),
        },
      };
    });
  }

  get(principal: Principal, id: string): Promise<RentalDetail> {
    return this.tenantDb.run((tx, tenantId) => this.detail(tx, tenantId, principal, id));
  }

  /** What stands between a booking and its hand-over. */
  readiness(principal: Principal, bookingId: string, now = new Date()): Promise<CheckOutReadiness> {
    return this.tenantDb.run((tx, tenantId) =>
      this.assess(tx, tenantId, principal, bookingId, now),
    );
  }

  private async assess(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    bookingId: string,
    now: Date,
  ): Promise<CheckOutReadiness> {
    const booking = await tx.booking.findFirst({
      where: { tenantId, id: bookingId, ...branchScope(principal) },
      include: {
        customer: true,
        branch: { select: { id: true, name: true } },
        items: {
          include: {
            product: { select: { id: true, name: true } },
            variant: { select: { id: true, name: true } },
            allocations: {
              where: { active: true },
              include: {
                asset: {
                  select: { id: true, assetTag: true, condition: true, operationalStatus: true },
                },
                resource: { select: { id: true, name: true, status: true } },
              },
              orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
      },
    });
    if (!booking) throw notFound('booking');
    const [{ timezone, currency }, contract, documents] = await Promise.all([
      placeOf(tx, tenantId, booking.branchId),
      this.contracts.current(tx, tenantId, bookingId),
      principal.permissions.has('customers.read')
        ? this.documents.customerDocumentsIn(tx, tenantId, booking.customerId, now)
        : [],
    ]);

    const units: CheckOutUnit[] = booking.items.flatMap((item) =>
      item.allocations.map((unit) => ({
        allocationId: unit.id,
        bookingItemId: item.id,
        kind: unit.kind as RentalUnitKind,
        product: item.product,
        variant: item.variant,
        asset: unit.asset,
        resource: unit.resource,
        label: unit.asset?.assetTag ?? unit.resource?.name ?? item.product.name,
        quantity: unit.quantity,
      })),
    );

    const problems: string[] = [];
    const warnings: string[] = [];
    if (booking.status !== 'CONFIRMED') {
      problems.push(
        `This booking is ${booking.status.toLowerCase().replace('_', ' ')}. Only a confirmed booking can be handed over.`,
      );
    } else {
      if (now >= booking.endsAt) {
        problems.push(
          'The booked period has ended. Reschedule the booking before handing it over.',
        );
      }
      if (units.length === 0) problems.push('This booking holds no units.');
    }
    if (booking.customer.status !== 'ACTIVE') {
      problems.push(
        `${customerName(booking.customer)} is ${booking.customer.status.toLowerCase()}, so nothing can be handed over to them.`,
      );
    }
    const assetIds = units.flatMap((unit) => (unit.asset ? [unit.asset.id] : []));
    const out =
      assetIds.length > 0
        ? await tx.rentalItem.findMany({
            where: {
              tenantId,
              assetId: { in: assetIds },
              rental: { status: 'ACTIVE', bookingId: { not: bookingId } },
            },
            select: {
              assetId: true,
              rental: { select: { booking: { select: { reference: true } } } },
            },
          })
        : [];
    const outWith = new Map(out.map((row) => [row.assetId, row.rental.booking.reference]));
    for (const unit of units) {
      if (!unit.asset) continue;
      if (unit.asset.operationalStatus !== 'AVAILABLE') {
        problems.push(
          `${unit.asset.assetTag} is marked ${unit.asset.operationalStatus.toLowerCase()} and cannot go out. Choose another unit by rescheduling, or make it available.`,
        );
      }
      const other = outWith.get(unit.asset.id);
      if (other) problems.push(`${unit.asset.assetTag} is still out on rental ${other}.`);
    }
    for (const { resource } of booking.items.flatMap((item) => item.allocations)) {
      if (resource && resource.status !== 'ACTIVE') {
        problems.push(
          `${resource.name} is ${resource.status === 'MAINTENANCE' ? 'under maintenance' : 'not in use'} and cannot be handed over. Finish the maintenance, or move the booking.`,
        );
      }
    }

    if (booking.status === 'CONFIRMED' && now < booking.startsAt) {
      warnings.push(
        `The rental starts on ${spoken(booking.startsAt, timezone)}. Handing over now is early.`,
      );
    }
    if (principal.permissions.has('customers.read')) {
      if (!documents.some((document) => document.verifiedAt && !document.expired)) {
        warnings.push('No verified, unexpired identity document is on file for this customer.');
      }
      for (const document of documents.filter((each) => each.expired)) {
        warnings.push(`A document on file expired on ${document.expiresOn}.`);
      }
    }
    return {
      booking: {
        id: booking.id,
        reference: booking.reference,
        status: booking.status,
        startsAt: booking.startsAt.toISOString(),
        endsAt: booking.endsAt.toISOString(),
        timezone,
        branch: booking.branch,
        totalAmount: booking.totalAmount.toFixed(2),
        depositAmount: booking.depositAmount.toFixed(2),
        currency,
      },
      customer: {
        id: booking.customer.id,
        displayName: customerName(booking.customer),
        email: booking.customer.email,
        phone: booking.customer.phone,
        documents,
      },
      contract,
      units,
      problems,
      paymentProblems: await this.paymentProblems(tx, tenantId, bookingId),
      warnings,
      needsContract: contract?.status !== 'ACKNOWLEDGED',
    };
  }

  // --- Check-out ----------------------------------------------------------------------

  /**
   * Hands a confirmed booking over. Everything the booking holds goes out
   * together. Refused while anything stands in the way; an agreement that has
   * not been acknowledged stands in the way unless a manager says otherwise.
   */
  checkOut(principal: Principal, input: CheckOutInput, now = new Date()): Promise<RentalDetail> {
    if (input.withoutContract && !principal.permissions.has('rentals.manage')) {
      throw forbidden('You are not allowed to hand over without an acknowledged agreement.');
    }
    if (input.withoutPayment && !principal.permissions.has('rentals.manage')) {
      throw forbidden('You are not allowed to hand over before payment.');
    }
    return this.guarded(
      this.tenantDb.run(
        async (tx, tenantId) => {
          await lockBooking(tx, tenantId, input.bookingId);
          const ready = await this.assess(tx, tenantId, principal, input.bookingId, now);
          const problems = [...ready.problems];
          if (ready.needsContract && !input.withoutContract) {
            problems.push(
              ready.contract
                ? 'The customer has not acknowledged the rental agreement yet.'
                : 'No rental agreement has been issued for this booking.',
            );
          }
          if (!input.withoutPayment) problems.push(...ready.paymentProblems);
          if (problems.length > 0) {
            throw new AppException(
              409,
              RentalErrorCodes.NOT_READY,
              'This booking cannot be handed over yet.',
              problems.map((message) => ({ path: 'booking', message })),
            );
          }
          const byAllocation = new Map(ready.units.map((unit) => [unit.allocationId, unit]));
          for (const [index, unit] of input.units.entries()) {
            const known = byAllocation.get(unit.allocationId);
            if (!known) {
              throw invalid(`units.${index}.allocationId`, 'That unit is not part of this booking');
            }
            if (unit.condition && !known.asset) {
              throw invalid(
                `units.${index}.condition`,
                'A condition is recorded for individually tracked items only',
              );
            }
            await this.documents.requirePhotos(
              tx,
              tenantId,
              input.bookingId,
              unit.photoIds,
              `units.${index}.photoIds`,
            );
          }

          // Handing over early takes the units from now, which must not run
          // into anyone else's booking of them.
          const early = await tx.bookingAllocation.findMany({
            where: {
              tenantId,
              active: true,
              item: { bookingId: input.bookingId },
              startsAt: { gt: now },
            },
            select: { id: true, startsAt: true, balanceId: true, quantity: true },
          });
          for (const allocation of early) {
            if (allocation.balanceId) {
              await this.assertStockFree(tx, tenantId, allocation.balanceId, allocation.quantity, {
                from: now,
                until: allocation.startsAt,
              });
            }
          }
          if (early.length > 0) {
            await tx.bookingAllocation.updateMany({
              where: { tenantId, id: { in: early.map((allocation) => allocation.id) } },
              data: { startsAt: now },
            });
          }

          const rental = await tx.rental.create({
            data: {
              tenantId,
              bookingId: input.bookingId,
              branchId: ready.booking.branch.id,
              customerId: ready.customer.id,
              checkedOutAt: now,
              dueAt: new Date(ready.booking.endsAt),
              checkedOutById: principal.userId,
              withoutContract: ready.needsContract,
              checkOutNotes: input.notes,
            },
          });
          const allocations = await tx.bookingAllocation.findMany({
            where: { tenantId, id: { in: ready.units.map((unit) => unit.allocationId) } },
            select: { id: true, balanceId: true },
          });
          const balanceOf = new Map(allocations.map((row) => [row.id, row.balanceId]));
          const detailOf = new Map(input.units.map((unit) => [unit.allocationId, unit]));
          for (const unit of ready.units) {
            const detail = detailOf.get(unit.allocationId);
            const item = await tx.rentalItem.create({
              data: {
                tenantId,
                rentalId: rental.id,
                bookingItemId: unit.bookingItemId,
                assetId: unit.asset?.id ?? null,
                resourceId: unit.resource?.id ?? null,
                balanceId:
                  unit.kind === 'QUANTITY' ? (balanceOf.get(unit.allocationId) ?? null) : null,
                quantity: unit.quantity,
                outReadings: (detail?.readings ?? {}) as Prisma.InputJsonValue,
                outCondition:
                  (detail?.condition as Prisma.RentalItemCreateManyInput['outCondition']) ??
                  unit.asset?.condition ??
                  null,
              },
            });
            if (detail) {
              await this.inspect(tx, tenantId, principal, {
                rentalId: rental.id,
                rentalItemId: item.id,
                assetId: unit.asset?.id ?? null,
                previousCondition: unit.asset?.condition ?? null,
                type: 'CHECK_OUT',
                input: detail,
                at: now,
                note: `Hand-over of ${ready.booking.reference}`,
              });
            }
          }
          await tx.booking.updateMany({
            where: { tenantId, id: input.bookingId },
            data: { status: 'CHECKED_OUT' },
          });
          await tx.bookingStatusHistory.create({
            data: {
              tenantId,
              bookingId: input.bookingId,
              fromStatus: 'CONFIRMED',
              toStatus: 'CHECKED_OUT',
              actorId: principal.userId,
              reason: ready.needsContract ? 'Handed over without an acknowledged agreement' : '',
            },
          });
          await this.audit.record(tx, {
            action: 'rental.checked_out',
            entityType: 'rental',
            entityId: rental.id,
            metadata: {
              bookingId: input.bookingId,
              reference: ready.booking.reference,
              units: ready.units.length,
              withoutContract: ready.needsContract,
              withoutPayment: ready.paymentProblems.length > 0,
              early: early.length > 0,
            },
          });
          return this.detail(tx, tenantId, principal, rental.id);
        },
        { timeoutMs: 20_000 },
      ),
      'One of these units is booked by someone else before this rental starts, so it cannot go out yet.',
    );
  }

  // --- While it is out -----------------------------------------------------------------

  /**
   * Moves the return time later. The units must be free for the extra time;
   * the extra time is priced at today's prices and owed as a charge, leaving
   * the price fixed at booking untouched.
   */
  extend(
    principal: Principal,
    id: string,
    input: RentalExtendInput,
    now = new Date(),
  ): Promise<RentalDetail> {
    const newDue = new Date(input.newDueAt);
    return this.guarded(
      this.tenantDb.run(
        async (tx, tenantId) => {
          const rental = await this.locked(tx, tenantId, principal, id);
          if (rental.status !== 'ACTIVE') {
            throw wrongStatus('This rental has been returned and cannot be extended.');
          }
          if (newDue <= rental.dueAt) {
            throw invalid('newDueAt', 'Choose a time after the current return time');
          }
          if (newDue.getTime() - rental.checkedOutAt.getTime() > MAX_RENTAL_MS) {
            throw invalid('newDueAt', 'A rental can run for at most five years');
          }
          const booking = await tx.booking.findFirstOrThrow({
            where: { tenantId, id: rental.bookingId },
            include: {
              customer: { select: { groupTag: true } },
              items: {
                include: { allocations: { where: { active: true } } },
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
              },
            },
          });
          const { timezone } = await placeOf(tx, tenantId, booking.branchId);

          let charges = ZERO;
          const quotes: unknown[] = [];
          for (const item of booking.items) {
            const product = await loadPricedProduct(tx, tenantId, item.productId);
            if (!product) throw notFound('product');
            const rules = await loadEffectiveRules(tx, tenantId, product);
            const until = blockedWindow(rules, booking.startsAt, newDue).until;
            for (const allocation of item.allocations) {
              if (until <= allocation.endsAt) continue;
              if (allocation.balanceId) {
                await this.assertStockFree(
                  tx,
                  tenantId,
                  allocation.balanceId,
                  allocation.quantity,
                  {
                    from: allocation.endsAt,
                    until,
                  },
                );
              }
              // For assets and resources the exclusion constraint decides.
              await tx.bookingAllocation.updateMany({
                where: { tenantId, id: allocation.id },
                data: { endsAt: until },
              });
            }
            const quote = await this.quotes.quoteIn(
              tx,
              tenantId,
              principal,
              {
                productId: item.productId,
                variantId: item.variantId,
                branchId: booking.branchId,
                start: booking.startsAt.toISOString(),
                end: newDue.toISOString(),
                quantity: item.quantity,
                addOns: addOnsOf(item.pricingSnapshot),
                discountCode: booking.discountCode,
                customerTag: booking.customer.groupTag,
              },
              now,
              { heldDiscountId: booking.discountId },
            );
            charges = charges.plus(quote.breakdown.chargesTotal);
            quotes.push(quote);
          }
          const earlier = await tx.rentalExtension.aggregate({
            where: { tenantId, rentalId: id },
            _sum: { priceDelta: true },
          });
          const already = booking.rentalCharges.plus(earlier._sum.priceDelta ?? ZERO);
          const delta = Decimal.max(charges.minus(already), ZERO);

          await tx.booking.updateMany({
            where: { tenantId, id: booking.id },
            data: { endsAt: newDue },
          });
          await tx.bookingItem.updateMany({
            where: { tenantId, bookingId: booking.id },
            data: { endsAt: newDue },
          });
          await tx.rental.updateMany({ where: { tenantId, id }, data: { dueAt: newDue } });
          const moved = `Extended from ${spoken(rental.dueAt, timezone)} to ${spoken(newDue, timezone)}`;
          const charge = delta.gt(ZERO)
            ? await tx.rentalCharge.create({
                data: {
                  tenantId,
                  rentalId: id,
                  type: 'EXTENSION',
                  description: moved,
                  amount: delta,
                  createdById: principal.userId,
                },
              })
            : null;
          await tx.rentalExtension.create({
            data: {
              tenantId,
              rentalId: id,
              previousDueAt: rental.dueAt,
              newDueAt: newDue,
              priceDelta: delta,
              snapshot: {
                version: 1,
                quotedAt: now.toISOString(),
                quotes,
              } as Prisma.InputJsonValue,
              reason: input.reason,
              chargeId: charge?.id ?? null,
              createdById: principal.userId,
            },
          });
          await tx.bookingStatusHistory.create({
            data: {
              tenantId,
              bookingId: booking.id,
              fromStatus: 'CHECKED_OUT',
              toStatus: 'CHECKED_OUT',
              actorId: principal.userId,
              reason: input.reason ? `${moved}. ${input.reason}` : `${moved}.`,
            },
          });
          await this.audit.record(tx, {
            action: 'rental.extended',
            entityType: 'rental',
            entityId: id,
            metadata: {
              from: rental.dueAt.toISOString(),
              to: newDue.toISOString(),
              priceDelta: delta.toFixed(2),
              reason: input.reason,
            },
          });
          return this.detail(tx, tenantId, principal, id);
        },
        { timeoutMs: 20_000 },
      ),
      'Something in this rental is booked by someone else during the extra time.',
    );
  }

  /** Adds a charge: a service, damage found later, something missing. */
  addCharge(principal: Principal, id: string, input: RentalChargeInput): Promise<RentalDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await this.locked(tx, tenantId, principal, id);
      const charge = await tx.rentalCharge.create({
        data: {
          tenantId,
          rentalId: id,
          type: input.type,
          description: input.description,
          amount: new Decimal(input.amount),
          createdById: principal.userId,
        },
      });
      await this.audit.record(tx, {
        action: 'rental.charge_added',
        entityType: 'rental',
        entityId: id,
        metadata: { chargeId: charge.id, type: input.type, amount: charge.amount.toFixed(2) },
      });
      return this.detail(tx, tenantId, principal, id);
    });
  }

  /** Lets a charge go. The charge stays on record, marked waived, with the reason. */
  waiveCharge(
    principal: Principal,
    id: string,
    chargeId: string,
    input: ChargeWaiveInput,
  ): Promise<RentalDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await this.locked(tx, tenantId, principal, id);
      const charge = await tx.rentalCharge.findFirst({
        where: { tenantId, id: chargeId, rentalId: id },
      });
      if (!charge) throw notFound('charge');
      if (charge.status !== 'PENDING') throw wrongStatus('This charge has already been waived.');
      if (await chargeHasMoney(tx, tenantId, chargeId)) {
        throw conflict(
          'Money has already been put towards this charge. Refund it first, then waive the charge.',
        );
      }
      await tx.rentalCharge.updateMany({
        where: { tenantId, id: chargeId, status: 'PENDING' },
        data: { status: 'WAIVED', waivedReason: input.reason, waivedById: principal.userId },
      });
      await this.audit.record(tx, {
        action: 'rental.charge_waived',
        entityType: 'rental',
        entityId: id,
        metadata: { chargeId, amount: charge.amount.toFixed(2), reason: input.reason },
      });
      return this.detail(tx, tenantId, principal, id);
    });
  }

  // --- Check-in -------------------------------------------------------------------------

  /** The late fee a return at `returnedAt` (default: now) would bring. */
  returnPreview(
    principal: Principal,
    id: string,
    returnedAt: string | undefined,
    now = new Date(),
  ): Promise<ReturnPreview> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const rental = await tx.rental.findFirst({
        where: { tenantId, id, ...branchScope(principal) },
        include: summaryInclude,
      });
      if (!rental) throw notFound('rental');
      const at = returnedAt ? new Date(returnedAt) : (rental.returnedAt ?? now);
      const lines = await this.lateFees(tx, tenantId, rental, at);
      return {
        dueAt: rental.dueAt.toISOString(),
        returnedAt: at.toISOString(),
        lateMinutes: Math.max(0, Math.floor((at.getTime() - rental.dueAt.getTime()) / MINUTE)),
        lateFee: lines.reduce((total, line) => total.plus(line.amount), ZERO).toFixed(2),
        lines: lines.map((line) => ({
          rentalItemId: line.rentalItemId,
          label: line.label,
          amount: line.amount.toFixed(2),
        })),
        currency: rental.booking.currency,
      };
    });
  }

  private async lateFees(
    tx: TenantTx,
    tenantId: string,
    rental: RentalRow,
    returnedAt: Date,
  ): Promise<{ rentalItemId: string; label: string; amount: Decimal }[]> {
    const lines: { rentalItemId: string; label: string; amount: Decimal }[] = [];
    const rulesOf = new Map<string, Awaited<ReturnType<typeof loadEffectiveRules>>>();
    for (const item of rental.items) {
      const productId = item.bookingItem.product.id;
      let rules = rulesOf.get(productId);
      if (!rules) {
        const product = await loadPricedProduct(tx, tenantId, productId);
        if (!product) continue;
        rules = await loadEffectiveRules(tx, tenantId, product);
        rulesOf.set(productId, rules);
      }
      const amount = lateFee(rules, rental.dueAt, returnedAt, item.quantity);
      if (amount.gt(ZERO)) lines.push({ rentalItemId: item.id, label: labelOf(item), amount });
    }
    return lines;
  }

  /**
   * Takes a rental back. Every unit comes back in the same step. Records what
   * was seen, charges the late fee and any damage, frees the units, and decides
   * for each asset whether it can go straight out again.
   */
  checkIn(
    principal: Principal,
    id: string,
    input: CheckInInput,
    now = new Date(),
  ): Promise<RentalDetail> {
    const manage = principal.permissions.has('rentals.manage');
    if (input.waiveLateFee && !manage) {
      throw forbidden('You are not allowed to waive a late fee.');
    }
    return this.tenantDb.run(
      async (tx, tenantId) => {
        const locked = await this.locked(tx, tenantId, principal, id);
        if (locked.status !== 'ACTIVE') throw wrongStatus('This rental has already been returned.');
        const rental = await tx.rental.findFirstOrThrow({
          where: { tenantId, id },
          include: summaryInclude,
        });

        let returnedAt = now;
        if (input.returnedAt) {
          returnedAt = new Date(input.returnedAt);
          if (returnedAt.getTime() > now.getTime() + CLOCK_TOLERANCE_MS) {
            throw invalid('returnedAt', 'The return cannot be in the future');
          }
          if (returnedAt < rental.checkedOutAt) {
            throw invalid('returnedAt', 'The return cannot be before the hand-over');
          }
          if (returnedAt.getTime() < now.getTime() - CLOCK_TOLERANCE_MS && !manage) {
            throw forbidden('You are not allowed to record a return at an earlier time.');
          }
          if (returnedAt > now) returnedAt = now;
        }

        const byId = new Map(rental.items.map((item) => [item.id, item]));
        const listed = new Set(input.items.map((item) => item.rentalItemId));
        for (const [index, entry] of input.items.entries()) {
          if (!byId.has(entry.rentalItemId)) {
            throw invalid(`items.${index}.rentalItemId`, 'That item is not part of this rental');
          }
        }
        const missing = rental.items.filter((item) => !listed.has(item.id));
        if (missing.length > 0) {
          throw invalid(
            'items',
            `Everything comes back together. Not listed: ${missing.map(labelOf).join(', ')}`,
          );
        }

        const reference = rental.booking.reference;
        for (const [index, entry] of input.items.entries()) {
          const item = byId.get(entry.rentalItemId)!;
          const kind = kindOf(item);
          const path = `items.${index}`;
          if (kind !== 'QUANTITY' && (entry.quantityDamaged > 0 || entry.quantityMissing > 0)) {
            throw invalid(`${path}.quantityDamaged`, 'Counts are for counted stock only');
          }
          if (entry.quantityDamaged + entry.quantityMissing > item.quantity) {
            throw invalid(
              `${path}.quantityMissing`,
              `Only ${item.quantity} went out, so at most ${item.quantity} can be damaged or missing`,
            );
          }
          if (kind !== 'ASSET' && (entry.condition || entry.assetStatus !== 'AVAILABLE')) {
            throw invalid(
              `${path}.condition`,
              'Condition and status are recorded for individually tracked items only',
            );
          }
          await this.documents.requirePhotos(
            tx,
            tenantId,
            rental.bookingId,
            entry.photoIds,
            `${path}.photoIds`,
          );

          const asset = item.assetId
            ? await tx.asset.findFirst({
                where: { tenantId, id: item.assetId },
                select: {
                  id: true,
                  condition: true,
                  operationalStatus: true,
                  productId: true,
                  variantId: true,
                  branchId: true,
                },
              })
            : null;
          const inspectionId = await this.inspect(tx, tenantId, principal, {
            rentalId: id,
            rentalItemId: item.id,
            assetId: item.assetId,
            previousCondition: asset?.condition ?? null,
            type: 'CHECK_IN',
            input: entry,
            at: returnedAt,
            note: `Return of ${reference}`,
          });
          await tx.rentalItem.updateMany({
            where: { tenantId, id: item.id },
            data: {
              inReadings: entry.readings as Prisma.InputJsonValue,
              inCondition:
                (entry.condition as Prisma.RentalItemCreateManyInput['inCondition']) ??
                asset?.condition ??
                null,
              quantityDamaged: entry.quantityDamaged,
              quantityMissing: entry.quantityMissing,
            },
          });

          for (const damage of entry.damages) {
            const charge = damage.chargeAmount
              ? await tx.rentalCharge.create({
                  data: {
                    tenantId,
                    rentalId: id,
                    type: 'DAMAGE',
                    description: `${labelOf(item)}: ${damage.description}`,
                    amount: new Decimal(damage.chargeAmount),
                    createdById: principal.userId,
                  },
                })
              : null;
            await tx.damageReport.create({
              data: {
                tenantId,
                rentalId: id,
                inspectionId,
                assetId: item.assetId,
                severity: damage.severity,
                description: damage.description,
                estimatedCost: damage.estimatedCost ? new Decimal(damage.estimatedCost) : null,
                chargeId: charge?.id ?? null,
              },
            });
          }
          if (entry.missingCharge) {
            await tx.rentalCharge.create({
              data: {
                tenantId,
                rentalId: id,
                type: 'MISSING_ITEM',
                description: `${labelOf(item)}: missing at return`,
                amount: new Decimal(entry.missingCharge),
                createdById: principal.userId,
              },
            });
          }

          if (
            asset &&
            entry.assetStatus !== asset.operationalStatus &&
            asset.operationalStatus !== 'RETIRED'
          ) {
            await tx.asset.updateMany({
              where: { tenantId, id: asset.id },
              data: { operationalStatus: entry.assetStatus },
            });
            await tx.inventoryMovement.create({
              data: {
                tenantId,
                type: 'ASSET_STATUS_CHANGED',
                productId: asset.productId,
                variantId: asset.variantId,
                assetId: asset.id,
                branchId: asset.branchId,
                reason: `Return of ${reference}`,
                details: { from: asset.operationalStatus, to: entry.assetStatus },
                performedById: principal.userId,
              },
            });
          }
          if (item.balanceId && (entry.quantityDamaged > 0 || entry.quantityMissing > 0)) {
            await this.takeFromStock(tx, tenantId, principal, item.balanceId, {
              damaged: entry.quantityDamaged,
              missing: entry.quantityMissing,
              reason: `Return of ${reference}`,
            });
          }
        }

        const late = await this.lateFees(tx, tenantId, rental, returnedAt);
        for (const line of late) {
          await tx.rentalCharge.create({
            data: {
              tenantId,
              rentalId: id,
              type: 'LATE_FEE',
              description: `${line.label}: returned late`,
              amount: line.amount,
              createdById: principal.userId,
              ...(input.waiveLateFee
                ? {
                    status: 'WAIVED',
                    waivedReason: input.waiveReason,
                    waivedById: principal.userId,
                  }
                : {}),
            },
          });
        }

        await tx.rental.updateMany({
          where: { tenantId, id },
          data: {
            status: 'RETURNED',
            returnedAt,
            checkedInById: principal.userId,
            checkInNotes: input.notes,
          },
        });
        await tx.bookingAllocation.updateMany({
          where: { tenantId, active: true, item: { bookingId: rental.bookingId } },
          data: { active: false, releasedAt: now },
        });
        await tx.booking.updateMany({
          where: { tenantId, id: rental.bookingId },
          data: { status: 'COMPLETED', closedAt: now },
        });
        await tx.bookingStatusHistory.create({
          data: {
            tenantId,
            bookingId: rental.bookingId,
            fromStatus: 'CHECKED_OUT',
            toStatus: 'COMPLETED',
            actorId: principal.userId,
            reason: '',
          },
        });
        await this.notifier.booking(tx, tenantId, rental.bookingId, 'rental.returned');
        await this.audit.record(tx, {
          action: 'rental.checked_in',
          entityType: 'rental',
          entityId: id,
          metadata: {
            reference,
            returnedAt: returnedAt.toISOString(),
            lateFee: late.reduce((total, line) => total.plus(line.amount), ZERO).toFixed(2),
            lateFeeWaived: input.waiveLateFee && late.length > 0,
            damages: input.items.reduce((count, entry) => count + entry.damages.length, 0),
          },
        });
        return this.detail(tx, tenantId, principal, id);
      },
      { timeoutMs: 20_000 },
    );
  }

  // --- Shared steps -----------------------------------------------------------------------

  /** Maps a clash with someone else's booking, caught by the database, to a 409. */
  /** What the business's hand-over payment rule still asks for. */
  private async paymentProblems(
    tx: TenantTx,
    tenantId: string,
    bookingId: string,
  ): Promise<string[]> {
    const [settings, position] = await Promise.all([
      tx.businessSettings.findUnique({
        where: { tenantId },
        select: { handoverPayment: true },
      }),
      loadPosition(tx, tenantId, bookingId),
    ]);
    if (!position || position.booking.status !== 'CONFIRMED') return [];
    return handoverShortfall(
      position,
      settings?.handoverPayment ?? 'FULL',
      (amount) => `${position.booking.currency} ${amount.toFixed(2)}`,
    );
  }

  private async guarded<T>(work: Promise<T>, message: string): Promise<T> {
    try {
      return await work;
    } catch (error) {
      if (isOverlapViolation(error)) throw notAvailable(message);
      if ((error as { code?: string } | null)?.code === 'P2002') {
        throw conflict(
          'This was changed by someone else at the same moment. Look again and retry.',
        );
      }
      throw error;
    }
  }

  /** Reads a rental this person may see and locks its booking, so changes queue up. */
  private async locked(tx: TenantTx, tenantId: string, principal: Principal, id: string) {
    const found = await tx.rental.findFirst({
      where: { tenantId, id, ...branchScope(principal) },
      select: { bookingId: true },
    });
    if (!found) throw notFound('rental');
    await lockBooking(tx, tenantId, found.bookingId);
    return tx.rental.findFirstOrThrow({ where: { tenantId, id } });
  }

  /** Counted stock must not already be promised to others for this extra time. */
  private async assertStockFree(
    tx: TenantTx,
    tenantId: string,
    balanceId: string,
    quantity: number,
    window: { from: Date; until: Date },
  ): Promise<void> {
    const rows = await tx.$queryRaw<{ quantity_total: number; quantity_unavailable: number }[]>`
      SELECT quantity_total, quantity_unavailable FROM inventory_balances
       WHERE tenant_id = ${tenantId}::uuid AND id = ${balanceId}::uuid FOR UPDATE`;
    const balance = rows[0];
    if (!balance) throw notFound('stock');
    const used = await stockInUse(tx, tenantId, balanceId, window.from, window.until);
    if (used + quantity > balance.quantity_total - balance.quantity_unavailable) {
      throw notAvailable('Other bookings need these units during the extra time.');
    }
  }

  /**
   * Units that came back unusable are held back from renting; units that did
   * not come back are written off. This records what happened: it is not
   * refused because later bookings were counting on those units.
   */
  private async takeFromStock(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    balanceId: string,
    change: { damaged: number; missing: number; reason: string },
  ): Promise<void> {
    await tx.$queryRaw`
      SELECT id FROM inventory_balances
       WHERE tenant_id = ${tenantId}::uuid AND id = ${balanceId}::uuid FOR UPDATE`;
    const balance = await tx.inventoryBalance.findFirstOrThrow({
      where: { tenantId, id: balanceId },
    });
    await tx.inventoryBalance.updateMany({
      where: { tenantId, id: balanceId },
      data: {
        quantityTotal: { decrement: change.missing },
        quantityUnavailable: { increment: change.damaged },
      },
    });
    const base = {
      tenantId,
      productId: balance.productId,
      variantId: balance.variantId,
      branchId: balance.branchId,
      reason: change.reason,
      performedById: principal.userId,
    };
    if (change.missing > 0) {
      await tx.inventoryMovement.create({
        data: { ...base, type: 'WRITE_OFF', quantityDelta: -change.missing },
      });
    }
    if (change.damaged > 0) {
      await tx.inventoryMovement.create({
        data: { ...base, type: 'MARK_UNAVAILABLE', unavailableDelta: change.damaged },
      });
    }
  }

  /** Records one unit's inspection, and the asset's condition when it changed. */
  private async inspect(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    record: {
      rentalId: string;
      rentalItemId: string;
      assetId: string | null;
      previousCondition: string | null;
      type: 'CHECK_OUT' | 'CHECK_IN';
      input: InspectionInput;
      at: Date;
      note: string;
    },
  ): Promise<string> {
    const condition = (record.input.condition ??
      null) as Prisma.InspectionCreateManyInput['condition'];
    const inspection = await tx.inspection.create({
      data: {
        tenantId,
        rentalId: record.rentalId,
        rentalItemId: record.rentalItemId,
        assetId: record.assetId,
        type: record.type,
        condition: condition ?? null,
        notes: record.input.notes,
        performedById: principal.userId,
        performedAt: record.at,
      },
    });
    if (record.input.checklist.length > 0) {
      await tx.inspectionItem.createMany({
        data: record.input.checklist.map((entry, index) => ({
          tenantId,
          inspectionId: inspection.id,
          label: entry.label,
          result: entry.result,
          notes: entry.notes,
          sortOrder: index,
        })),
      });
    }
    if (record.input.photoIds.length > 0) {
      await tx.inspectionPhoto.createMany({
        data: record.input.photoIds.map((documentId) => ({
          tenantId,
          inspectionId: inspection.id,
          documentId,
        })),
      });
    }
    if (record.assetId && condition && condition !== record.previousCondition) {
      await tx.asset.updateMany({ where: { tenantId, id: record.assetId }, data: { condition } });
      await tx.assetConditionLog.create({
        data: {
          tenantId,
          assetId: record.assetId,
          condition,
          notes: record.note,
          recordedById: principal.userId,
        },
      });
    }
    return inspection.id;
  }

  private async detail(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    id: string,
    now = new Date(),
  ): Promise<RentalDetail> {
    const row = await tx.rental.findFirst({
      where: { tenantId, id, ...branchScope(principal) },
      include: summaryInclude,
    });
    if (!row) throw notFound('rental');
    const [inspections, extensions, contract, tenant] = await Promise.all([
      tx.inspection.findMany({
        where: { tenantId, rentalId: id },
        include: {
          items: { orderBy: { sortOrder: 'asc' } },
          photos: { include: { document: true } },
          damages: {
            include: {
              asset: { select: { id: true, assetTag: true } },
              charge: { select: { id: true, amount: true, status: true } },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          },
        },
        orderBy: [{ performedAt: 'asc' }, { id: 'asc' }],
      }),
      tx.rentalExtension.findMany({
        where: { tenantId, rentalId: id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.contracts.current(tx, tenantId, row.bookingId),
      tx.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true } }),
    ]);
    const names = await userNames(tx, [
      row.checkedOutById,
      row.checkedInById,
      ...row.charges.map((charge) => charge.createdById),
      ...extensions.map((extension) => extension.createdById),
      ...inspections.flatMap((inspection) => [
        inspection.performedById,
        ...inspection.photos.map((photo) => photo.document.uploadedById),
      ]),
    ]);
    const person = (userId: string | null) =>
      userId ? { id: userId, name: names.get(userId) ?? 'Someone' } : null;
    const labels = new Map(row.items.map((item) => [item.id, labelOf(item)]));

    const actions: RentalAction[] = [];
    if (row.status === 'ACTIVE' && principal.permissions.has('rentals.process')) {
      actions.push('check_in');
    }
    if (principal.permissions.has('rentals.manage')) {
      if (row.status === 'ACTIVE') actions.push('extend');
      actions.push('add_charge', 'waive_charge');
    }

    return {
      ...toSummary(row, tenant?.timezone ?? 'Asia/Manila', now),
      customerContact: { email: row.customer.email, phone: row.customer.phone },
      withoutContract: row.withoutContract,
      checkOutNotes: row.checkOutNotes,
      checkInNotes: row.checkInNotes,
      checkedOutBy: person(row.checkedOutById),
      checkedInBy: person(row.checkedInById),
      items: row.items.map(toItem),
      inspections: inspections.map((inspection): InspectionInfo => ({
        id: inspection.id,
        type: inspection.type,
        rentalItemId: inspection.rentalItemId,
        label: labels.get(inspection.rentalItemId) ?? '',
        condition: inspection.condition,
        notes: inspection.notes,
        performedAt: inspection.performedAt.toISOString(),
        performedBy: person(inspection.performedById),
        items: inspection.items.map((entry) => ({
          label: entry.label,
          result: entry.result,
          notes: entry.notes,
        })),
        photos: inspection.photos.map((photo) => toDocumentInfo(photo.document, names)),
        damages: inspection.damages.map((damage) => ({
          id: damage.id,
          severity: damage.severity,
          description: damage.description,
          estimatedCost: damage.estimatedCost?.toFixed(2) ?? null,
          status: damage.status,
          asset: damage.asset,
          charge: damage.charge
            ? {
                id: damage.charge.id,
                amount: damage.charge.amount.toFixed(2),
                status: damage.charge.status,
              }
            : null,
        })),
      })),
      charges: row.charges.map((charge) => ({
        id: charge.id,
        type: charge.type,
        description: charge.description,
        amount: charge.amount.toFixed(2),
        status: charge.status,
        waivedReason: charge.waivedReason,
        createdAt: charge.createdAt.toISOString(),
        createdBy: person(charge.createdById),
      })),
      extensions: extensions.map((extension) => ({
        id: extension.id,
        previousDueAt: extension.previousDueAt.toISOString(),
        newDueAt: extension.newDueAt.toISOString(),
        priceDelta: extension.priceDelta.toFixed(2),
        reason: extension.reason,
        createdAt: extension.createdAt.toISOString(),
        createdBy: person(extension.createdById),
      })),
      contract,
      bookingTotal: row.booking.totalAmount.toFixed(2),
      bookingDeposit: row.booking.depositAmount.toFixed(2),
      actions,
    };
  }
}
