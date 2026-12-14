'use client';

import { PAYMENT_METHOD_LABELS, type PaymentInfo } from '@rentflow/types';
import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
} from '@rentflow/ui';
import { MapPin } from 'lucide-react';
import { useState } from 'react';
import { TextLink } from '@/components/text-link';
import { useAuth } from '@/lib/auth';
import { formatTime } from '@/components/bookings/time';
import { formatDate, formatMoney } from '@/lib/format';
import { PaymentStatusBadge, personName, targetLabel } from './labels';
import { MethodTile } from './method-icon';
import { isPositive } from './money';
import { RejectDialog, VerifyDialog } from './payment-dialogs';
import { ReceiptButton } from './receipt-button';

interface PaymentsTableProps {
  payments: readonly PaymentInfo[];
  /** Dims the rows while a newer page loads. */
  stale?: boolean;
  /** Adds the booking, customer, and branch, on a page that lists payments of many bookings. */
  showBooking?: boolean;
  /** Offers Refund on payments that allow it. Left out where the booking's balance is not at hand. */
  onRefund?: (payment: PaymentInfo) => void;
}

/**
 * Payments with what each one paid for and what may be done with it. Which
 * buttons appear is decided by the server, per payment and per person.
 */
export function PaymentsTable({
  payments,
  stale = false,
  showBooking = false,
  onRefund,
}: PaymentsTableProps) {
  const { can } = useAuth();
  const [verifying, setVerifying] = useState<PaymentInfo | null>(null);
  const [rejecting, setRejecting] = useState<PaymentInfo | null>(null);
  const linkBookings = can('bookings.read');

  return (
    <>
      <Table aria-busy={stale}>
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40">
            <TableHead>Date</TableHead>
            {showBooking && <TableHead>Booking</TableHead>}
            <TableHead>Method</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead>Paid for</TableHead>
            <TableHead>Recorded by</TableHead>
            <TableHead className="text-right">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className={stale ? 'opacity-60' : undefined}>
          {payments.map((payment) => {
            const money = (amount: string) => formatMoney(amount, payment.currency);
            // Online payments are settled by the gateway; staff only look at them.
            const actions = payment.method === 'ONLINE' ? [] : payment.actions;
            const name = `the payment of ${money(payment.amount)}`;
            const when = payment.receivedAt ?? payment.createdAt;
            return (
              <TableRow key={payment.id}>
                <TableCell className="whitespace-nowrap">
                  <span className="block font-medium">{formatDate(when, payment.timezone)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {formatTime(when, payment.timezone)}
                  </span>
                </TableCell>
                {showBooking && (
                  <TableCell className="whitespace-nowrap">
                    {linkBookings ? (
                      <TextLink
                        href={`/app/bookings/${payment.booking.id}`}
                        className="font-mono font-semibold"
                      >
                        {payment.booking.reference}
                      </TextLink>
                    ) : (
                      <span className="font-mono font-semibold">{payment.booking.reference}</span>
                    )}
                    <span className="block text-sm">{payment.customer.displayName}</span>
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <MapPin aria-hidden="true" className="size-3" />
                      {payment.branch.name}
                    </span>
                  </TableCell>
                )}
                <TableCell className="min-w-48">
                  <span className="flex items-start gap-2.5">
                    <MethodTile method={payment.method} status={payment.status} />
                    <span className="flex min-w-0 flex-col">
                      <span className="whitespace-nowrap font-medium">
                        {PAYMENT_METHOD_LABELS[payment.method]}
                      </span>
                      {payment.reference && (
                        <span className="break-words text-xs text-muted-foreground">
                          Ref. <span className="font-mono">{payment.reference}</span>
                        </span>
                      )}
                      {payment.receipt && (
                        <span className="text-xs text-muted-foreground">
                          Receipt {payment.receipt.number}
                        </span>
                      )}
                    </span>
                  </span>
                </TableCell>
                <TableCell>
                  <span className="whitespace-nowrap">
                    <PaymentStatusBadge status={payment.status} />
                  </span>
                  {payment.failureReason && (
                    <span className="mt-1 block max-w-xs break-words text-xs text-muted-foreground">
                      {payment.failureReason}
                    </span>
                  )}
                </TableCell>
                <TableCell
                  className={cn(
                    'whitespace-nowrap text-right font-semibold tabular-nums',
                    payment.status === 'FAILED' && 'text-muted-foreground line-through',
                  )}
                >
                  {money(payment.amount)}
                  {isPositive(payment.refundedAmount) && (
                    <span className="block text-xs text-muted-foreground">
                      <span className="font-normal">{money(payment.refundedAmount)} refunded</span>
                    </span>
                  )}
                </TableCell>
                <TableCell className="min-w-40 max-w-xs text-sm">
                  {payment.allocations.length === 0 ? (
                    '—'
                  ) : (
                    <ul className="flex flex-col gap-0.5">
                      {payment.allocations.map((part) => (
                        <li key={part.id} className="break-words">
                          {targetLabel(part.targetType, part.charge)}
                          {payment.allocations.length > 1 && (
                            <span className="tabular-nums text-muted-foreground">
                              {' '}
                              {money(part.amount)}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {payment.note && (
                    <span className="mt-1 block break-words text-xs text-muted-foreground">
                      {payment.note}
                    </span>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm">
                  {payment.provider === 'manual' ? personName(payment.recordedBy) : 'Paid online'}
                  {payment.verifiedBy && (
                    <span className="block text-xs text-muted-foreground">
                      {payment.status === 'FAILED' ? 'Rejected' : 'Verified'} by{' '}
                      {payment.verifiedBy.name}
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-2">
                    {actions.includes('verify') && (
                      <Button
                        size="sm"
                        aria-label={`Verify ${name}`}
                        onClick={() => setVerifying(payment)}
                      >
                        Verify
                      </Button>
                    )}
                    {actions.includes('reject') && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-destructive"
                        aria-label={`Reject ${name}`}
                        onClick={() => setRejecting(payment)}
                      >
                        Reject
                      </Button>
                    )}
                    {onRefund && actions.includes('refund') && (
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Refund ${name}`}
                        onClick={() => onRefund(payment)}
                      >
                        Refund
                      </Button>
                    )}
                    {payment.actions.includes('receipt') && <ReceiptButton payment={payment} />}
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <VerifyDialog payment={verifying} onClose={() => setVerifying(null)} />
      <RejectDialog payment={rejecting} onClose={() => setRejecting(null)} />
    </>
  );
}
