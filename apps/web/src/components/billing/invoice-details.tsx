import type { InvoiceInfo } from '@rentflow/types';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@rentflow/ui';
import { Detail, DetailList } from '@/components/detail-list';
import { formatDate, formatDateTime, formatMoney, formatPercent } from '@/lib/format';
import { InvoiceStatusBadge, PAYMENT_METHOD_LABELS } from './status-badges';

interface InvoiceDetailsProps {
  invoice: InvoiceInfo;
  timezone: string | undefined;
  /** Names the business the invoice belongs to. For platform administrators. */
  showTenant?: boolean;
}

/** The full content of one invoice: what was charged, what was paid, and what is still owed. */
export function InvoiceDetails({ invoice, timezone, showTenant = false }: InvoiceDetailsProps) {
  const money = (amount: string) => formatMoney(amount, invoice.currency);

  return (
    <div className="flex flex-col gap-5">
      <DetailList>
        {showTenant && <Detail label="Business">{invoice.tenant.name}</Detail>}
        <Detail label="Status">
          <InvoiceStatusBadge invoice={invoice} />
        </Detail>
        <Detail label="Period">
          {formatDate(invoice.periodStart, timezone)} – {formatDate(invoice.periodEnd, timezone)}
        </Detail>
        <Detail label="Issued">{formatDate(invoice.issuedAt, timezone)}</Detail>
        <Detail label="Due">{formatDate(invoice.dueAt, timezone)}</Detail>
        {invoice.paidAt && <Detail label="Paid">{formatDate(invoice.paidAt, timezone)}</Detail>}
      </DetailList>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Charges</h3>
        <div className="rounded-md border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Unit price</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoice.lines.map((line, index) => (
                <TableRow key={index}>
                  <TableCell className="min-w-40">{line.description}</TableCell>
                  <TableCell className="text-right tabular-nums">{line.quantity}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">
                    {money(line.unitAmount)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">
                    {money(line.amount)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <DetailList>
          <Detail label="Subtotal">{money(invoice.subtotal)}</Detail>
          <Detail label={`Tax (${formatPercent(invoice.taxRate)})`}>{money(invoice.tax)}</Detail>
          <Detail label="Total">{money(invoice.total)}</Detail>
          <Detail label="Payments received">{money(invoice.amountPaid)}</Detail>
          <Detail label="Balance">{money(invoice.balance)}</Detail>
        </DetailList>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Payments</h3>
        {invoice.payments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No payments have been recorded.</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {invoice.payments.map((payment) => (
              <li
                key={payment.id}
                className="flex flex-wrap items-baseline justify-between gap-2 py-2"
              >
                <span>
                  {formatDateTime(payment.receivedAt, timezone)} ·{' '}
                  {PAYMENT_METHOD_LABELS[payment.method]}
                  {payment.reference && (
                    <span className="text-muted-foreground"> · Ref. {payment.reference}</span>
                  )}
                </span>
                <span className="font-medium tabular-nums">{money(payment.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
