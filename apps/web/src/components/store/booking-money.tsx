'use client';

import { newIdempotencyKey } from '@rentflow/sdk';
import {
  DEPOSIT_MOVEMENT_LABELS,
  PAYMENT_METHOD_LABELS,
  type PortalBookingDetail,
  type PortalCheckout,
  type PortalPayment,
} from '@rentflow/types';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Spinner,
  useToast,
} from '@rentflow/ui';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState, type ReactNode } from 'react';
import { Detail, DetailList } from '@/components/detail-list';
import { chargeLabel, PaymentStatusBadge, RefundStatusBadge } from '@/components/payments/labels';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDateTime, formatMoney } from '@/lib/format';
import { openDownload } from './open-download';
import { usePortalChanged } from './requests';
import { useStore } from './store-context';

const isOwed = (amount: string) => Number(amount) > 0;

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-1">
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

/**
 * Opens the business's acknowledgment of a payment. It is issued the first
 * time it is asked for and is the same document afterwards.
 */
function ReceiptButton({ payment, currency }: { payment: PortalPayment; currency: string }) {
  const { slug } = useStore();
  const { toast } = useToast();
  const changed = usePortalChanged();
  const [opening, setOpening] = useState(false);

  async function open() {
    setOpening(true);
    try {
      await openDownload(() => api.portal(slug).receipt(payment.id));
      // A receipt issued just now has a number to show.
      if (!payment.receipt) void changed();
    } catch (error) {
      toast({
        variant: 'error',
        title: 'The receipt could not be opened',
        description: errorMessage(error),
      });
    } finally {
      setOpening(false);
    }
  }

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={opening}
      aria-label={`Receipt for the payment of ${formatMoney(payment.amount, currency)}`}
      onClick={() => void open()}
    >
      {opening && <Spinner />}
      Receipt
    </Button>
  );
}

/**
 * Starts an online payment for what is owed. The page never records a payment
 * itself: the booking shows as paid only once the server has confirmed it.
 */
function PayOnline({ booking }: { booking: PortalBookingDetail }) {
  const { slug } = useStore();
  const changed = usePortalChanged();
  // One key per attempt: a retry after a dropped connection repeats the key so
  // the server starts one payment, and a finished attempt gets a new key.
  const key = useRef<string | null>(null);
  const [started, setStarted] = useState<PortalCheckout | null>(null);

  const pay = useMutation({
    mutationFn: () => {
      key.current ??= newIdempotencyKey();
      return api.portal(slug).bookings.pay(booking.id, key.current);
    },
    onSuccess: (checkout) => {
      key.current = null;
      if (checkout.checkoutUrl && /^https?:\/\//i.test(checkout.checkoutUrl)) {
        window.location.assign(checkout.checkoutUrl);
        return;
      }
      setStarted(checkout);
      void changed();
    },
  });

  if (started) {
    return (
      <Alert variant="info" title="Your payment was started">
        A payment of {formatMoney(started.amount, started.currency)} is in progress. It shows here
        as paid once it has been confirmed.
        {started.sandbox && ' This site uses a test payment setup: no money moves.'}
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {pay.isError && (
        <Alert variant="danger" title="The payment could not be started">
          {errorMessage(pay.error)}
        </Alert>
      )}
      <div>
        <Button onClick={() => pay.mutate()} disabled={pay.isPending || pay.isSuccess}>
          {(pay.isPending || pay.isSuccess) && <Spinner />}
          Pay {formatMoney(booking.money.totalOutstanding, booking.money.currency)} online
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        You are taken to the payment provider to pay. The booking updates here once the payment is
        confirmed.
      </p>
    </div>
  );
}

/** What the booking costs, what has been paid, the deposit, and how to pay what is owed. */
export function BookingMoney({ booking }: { booking: PortalBookingDetail }) {
  const { money: m, timezone } = booking;
  const money = (amount: string) => formatMoney(amount, m.currency);
  const owes = isOwed(m.totalOutstanding);
  const hasDeposit = isOwed(m.deposit.required) || m.depositHistory.length > 0;

  return (
    <Card className="rounded-2xl">
      <CardHeader>
        <CardTitle>Payments</CardTitle>
        <CardDescription>
          {owes ? `${money(m.totalOutstanding)} still to pay.` : 'Nothing to pay right now.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <Group title="Summary">
          <DetailList>
            <Detail label="Rental charges">{money(m.charges.due)}</Detail>
            <Detail label="Paid towards the charges">{money(m.charges.paid)}</Detail>
            {isOwed(m.charges.outstanding) && (
              <Detail label="Charges still to pay">{money(m.charges.outstanding)}</Detail>
            )}
            <Detail label="Total charges, deposit not included">{money(m.totalDue)}</Detail>
            <Detail label="Total paid">{money(m.totalPaid)}</Detail>
            <Detail label="Still to pay, deposit included">{money(m.totalOutstanding)}</Detail>
          </DetailList>
          {isOwed(m.pendingPayments) && (
            <p className="text-sm text-muted-foreground">
              {money(m.pendingPayments)} has been recorded and is waiting to be confirmed by the
              business. It is not counted as paid yet.
            </p>
          )}
        </Group>

        {owes && booking.paymentInstructions && (
          <Alert variant="info" title="How to pay">
            <p className="whitespace-pre-line break-words">{booking.paymentInstructions}</p>
          </Alert>
        )}
        {booking.actions.includes('pay_online') && <PayOnline booking={booking} />}

        {hasDeposit && (
          <Group title="Refundable deposit">
            <DetailList>
              <Detail label="Required">{money(m.deposit.required)}</Detail>
              <Detail label="Collected">{money(m.deposit.collected)}</Detail>
              {isOwed(m.deposit.outstanding) && (
                <Detail label="Still to pay">{money(m.deposit.outstanding)}</Detail>
              )}
              <Detail label="Held by the business">{money(m.deposit.held)}</Detail>
              {isOwed(m.deposit.deducted) && (
                <Detail label="Deducted">{money(m.deposit.deducted)}</Detail>
              )}
              {isOwed(m.deposit.refunded) && (
                <Detail label="Returned to you">{money(m.deposit.refunded)}</Detail>
              )}
            </DetailList>
            {m.depositHistory.length > 0 && (
              <ul aria-label="Deposit history" className="mt-1 flex flex-col gap-1 text-sm">
                {m.depositHistory.map((entry) => (
                  <li key={entry.id} className="flex flex-wrap justify-between gap-x-4">
                    <span className="text-muted-foreground">
                      {DEPOSIT_MOVEMENT_LABELS[entry.type]} ·{' '}
                      {formatDateTime(entry.createdAt, timezone)}
                    </span>
                    <span className="tabular-nums">{money(entry.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Group>
        )}

        {m.extraCharges.length > 0 && (
          <Group title="Extra charges">
            <ul className="flex flex-col divide-y divide-border">
              {m.extraCharges.map((charge) => (
                <li key={charge.id} className="flex flex-col gap-0.5 py-2 text-sm">
                  <div className="flex items-baseline justify-between gap-4">
                    <span className="min-w-0 break-words font-medium">{chargeLabel(charge)}</span>
                    <span className="shrink-0 tabular-nums">{money(charge.amount)}</span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    Paid {money(charge.paid)}
                    {isOwed(charge.outstanding) && ` · ${money(charge.outstanding)} still to pay`}
                  </span>
                </li>
              ))}
            </ul>
          </Group>
        )}

        <Group title="Payments made">
          {m.payments.length === 0 ? (
            <p className="text-sm text-muted-foreground">No payments have been recorded yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {m.payments.map((payment) => (
                <li
                  key={payment.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 text-sm"
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium tabular-nums">{money(payment.amount)}</span>
                      <PaymentStatusBadge status={payment.status} />
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {PAYMENT_METHOD_LABELS[payment.method]} ·{' '}
                      {formatDateTime(payment.receivedAt ?? payment.createdAt, timezone)}
                      {isOwed(payment.refundedAmount) &&
                        ` · ${money(payment.refundedAmount)} paid back`}
                      {payment.receipt && ` · Receipt ${payment.receipt.number}`}
                    </span>
                  </div>
                  {payment.status === 'SUCCEEDED' && (
                    <ReceiptButton payment={payment} currency={m.currency} />
                  )}
                </li>
              ))}
            </ul>
          )}
          {m.payments.some((payment) => payment.status === 'SUCCEEDED') && (
            <p className="text-xs text-muted-foreground">
              A receipt here is the business&rsquo;s acknowledgment that it received your payment.
              Ask the business if you need an official receipt or invoice.
            </p>
          )}
        </Group>

        {m.refunds.length > 0 && (
          <Group title="Money paid back">
            <ul className="flex flex-col divide-y divide-border">
              {m.refunds.map((refund) => (
                <li
                  key={refund.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-sm"
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium tabular-nums">{money(refund.amount)}</span>
                      <RefundStatusBadge status={refund.status} />
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {refund.ofDeposit ? 'Deposit returned' : 'Payment refunded'} ·{' '}
                      {PAYMENT_METHOD_LABELS[refund.method]} ·{' '}
                      {formatDateTime(refund.createdAt, timezone)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </Group>
        )}
      </CardContent>
    </Card>
  );
}
