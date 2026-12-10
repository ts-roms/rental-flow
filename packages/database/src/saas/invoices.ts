import type { InvoiceInfo, PlatformSettings } from '@rentflow/types';
import type { Prisma } from '../generated/client.js';
import { Decimal, ZERO, addDays, money, roundMoney, taxOn } from './money.js';

type Tx = Prisma.TransactionClient;

/** A rule of the billing domain was broken. The API turns this into an error response. */
export class BillingError extends Error {
  constructor(
    public readonly code:
      'INVALID_STATE' | 'PLAN_LIMIT_REACHED' | 'NOT_FOUND' | 'VALIDATION_FAILED' | 'CONFLICT',
    message: string,
    public readonly path?: string,
  ) {
    super(message);
    this.name = 'BillingError';
  }
}

export const invoiceInclude = {
  lines: { orderBy: { id: 'asc' } },
  payments: { orderBy: { receivedAt: 'asc' } },
  tenant: { select: { id: true, name: true, slug: true } },
} as const satisfies Prisma.InvoiceInclude;

export type InvoiceWithDetails = Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>;

export const paidOn = (invoice: { payments: { amount: Decimal }[] }): Decimal =>
  invoice.payments.reduce((sum, payment) => sum.add(payment.amount), ZERO);

export function toInvoiceInfo(invoice: InvoiceWithDetails, now = new Date()): InvoiceInfo {
  const amountPaid = paidOn(invoice);
  const balance =
    invoice.status === 'OPEN' ? Decimal.max(invoice.total.sub(amountPaid), ZERO) : ZERO;
  return {
    id: invoice.id,
    number: invoice.number,
    status: invoice.status,
    currency: invoice.currency,
    periodStart: invoice.periodStart.toISOString(),
    periodEnd: invoice.periodEnd.toISOString(),
    subtotal: money(invoice.subtotal),
    taxRate: money(invoice.taxRate),
    tax: money(invoice.tax),
    total: money(invoice.total),
    amountPaid: money(amountPaid),
    balance: money(balance),
    issuedAt: invoice.issuedAt.toISOString(),
    dueAt: invoice.dueAt.toISOString(),
    paidAt: invoice.paidAt?.toISOString() ?? null,
    overdue: invoice.status === 'OPEN' && invoice.dueAt < now,
    lines: invoice.lines.map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unitAmount: money(line.unitAmount),
      amount: money(line.amount),
    })),
    payments: invoice.payments.map((payment) => ({
      id: payment.id,
      amount: money(payment.amount),
      method: payment.method,
      reference: payment.reference,
      receivedAt: payment.receivedAt.toISOString(),
    })),
    tenant: invoice.tenant,
  };
}

export interface InvoiceLineDraft {
  description: string;
  /** May be negative for a credit. */
  amount: Decimal;
}

/**
 * Issues an invoice. Totals are computed here, once, from the lines; a
 * database trigger then keeps them from ever changing.
 *
 * An invoice that comes to zero (a credit covered everything) is issued as
 * PAID so the record exists but nobody is asked to pay nothing.
 */
export async function issueInvoice(
  tx: Tx,
  input: {
    tenantId: string;
    subscriptionId: string;
    currency: string;
    periodStart: Date;
    periodEnd: Date;
    lines: InvoiceLineDraft[];
    settings: PlatformSettings;
    now: Date;
  },
): Promise<{ id: string; total: Decimal }> {
  const lines = input.lines.map((line) => ({ ...line, amount: roundMoney(line.amount) }));
  const sum = lines.reduce((total, line) => total.add(line.amount), ZERO);
  const subtotal = Decimal.max(sum, ZERO);
  const taxRate = new Decimal(input.settings.taxRate);
  const tax = taxOn(subtotal, taxRate);
  const total = subtotal.add(tax);
  const settled = total.lte(0);

  const [{ nextval }] = await tx.$queryRaw<[{ nextval: bigint }]>`
    SELECT nextval('invoice_number_seq')`;
  const number = `INV-${input.now.getUTCFullYear()}-${String(nextval).padStart(6, '0')}`;

  const invoice = await tx.invoice.create({
    data: {
      tenantId: input.tenantId,
      subscriptionId: input.subscriptionId,
      number,
      status: settled ? 'PAID' : 'OPEN',
      currency: input.currency,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      subtotal,
      taxRate,
      tax,
      total,
      issuedAt: input.now,
      dueAt: addDays(input.now, input.settings.invoiceDueDays),
      paidAt: settled ? input.now : null,
      lines: {
        // The tenant comes from the invoice through the composite foreign key.
        create: lines.map((line) => ({
          description: line.description,
          quantity: 1,
          unitAmount: line.amount,
          amount: line.amount,
        })),
      },
    },
    select: { id: true, total: true },
  });
  return invoice;
}

export interface PaymentInput {
  amount: string;
  method: 'CASH' | 'BANK_TRANSFER' | 'GATEWAY' | 'OTHER';
  reference: string;
  notes: string;
  receivedAt: Date;
  idempotencyKey: string;
  recordedById: string | null;
}

/**
 * Records money received for an invoice. Must run inside a transaction.
 *
 * - The invoice row is locked, so two payments at once cannot both be counted
 *   against the same balance.
 * - The same idempotency key records nothing the second time and reports the
 *   first result.
 * - A payment may be partial but never more than the balance.
 */
export async function recordPayment(
  tx: Tx,
  invoiceId: string,
  input: PaymentInput,
  now: Date,
): Promise<{ duplicate: boolean; paidInFull: boolean; subscriptionId: string; tenantId: string }> {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM invoices WHERE id = ${invoiceId}::uuid FOR UPDATE`;
  if (locked.length === 0) throw new BillingError('NOT_FOUND', 'That invoice was not found.');

  const invoice = await tx.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    include: { payments: true },
  });
  const result = { subscriptionId: invoice.subscriptionId, tenantId: invoice.tenantId };

  const earlier = await tx.subscriptionPayment.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (earlier) {
    if (earlier.invoiceId !== invoiceId) {
      throw new BillingError('CONFLICT', 'This payment key was already used for another invoice.');
    }
    return { ...result, duplicate: true, paidInFull: invoice.status === 'PAID' };
  }

  if (invoice.status !== 'OPEN') {
    throw new BillingError(
      'INVALID_STATE',
      invoice.status === 'PAID' ? 'This invoice is already paid.' : 'This invoice was voided.',
    );
  }
  const amount = new Decimal(input.amount);
  const balance = invoice.total.sub(paidOn(invoice));
  if (amount.gt(balance)) {
    throw new BillingError(
      'VALIDATION_FAILED',
      `The amount is more than the balance of ${money(balance)}.`,
      'amount',
    );
  }

  await tx.subscriptionPayment.create({
    data: {
      tenantId: invoice.tenantId,
      invoiceId,
      amount,
      method: input.method,
      reference: input.reference || null,
      notes: input.notes || null,
      idempotencyKey: input.idempotencyKey,
      receivedAt: input.receivedAt,
      recordedById: input.recordedById,
    },
  });

  const paidInFull = amount.eq(balance);
  if (paidInFull) {
    await tx.invoice.update({ where: { id: invoiceId }, data: { status: 'PAID', paidAt: now } });
  }
  return { ...result, duplicate: false, paidInFull };
}

/** Voids an open invoice that has received no money. */
export async function voidInvoice(
  tx: Tx,
  invoiceId: string,
  reason: string,
  now: Date,
): Promise<{ subscriptionId: string; tenantId: string }> {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM invoices WHERE id = ${invoiceId}::uuid FOR UPDATE`;
  if (locked.length === 0) throw new BillingError('NOT_FOUND', 'That invoice was not found.');
  const invoice = await tx.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    include: { payments: true },
  });
  if (invoice.status !== 'OPEN') {
    throw new BillingError('INVALID_STATE', 'Only an open invoice can be voided.');
  }
  if (invoice.payments.length > 0) {
    throw new BillingError(
      'INVALID_STATE',
      'This invoice has received payments and cannot be voided.',
    );
  }
  await tx.invoice.update({
    where: { id: invoiceId },
    data: { status: 'VOID', voidedAt: now, voidReason: reason },
  });
  return { subscriptionId: invoice.subscriptionId, tenantId: invoice.tenantId };
}
