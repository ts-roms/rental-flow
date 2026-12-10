'use client';

import {
  DEPOSIT_MOVEMENT_LABELS,
  PAYMENT_METHOD_LABELS,
  type BookingFinance,
  type BookingFinanceAction,
  type DepositMovementInfo,
  type RefundInfo,
} from '@rentflow/types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { chargeLabel, personName, RefundStatusBadge, targetLabel } from './labels';
import { isPositive } from './money';
import {
  DeductDepositDialog,
  RefundDialog,
  TakePaymentDialog,
  type RefundRequest,
} from './payment-dialogs';
import { PaymentsTable } from './payments-table';

/** What a booking owes and has paid. Only for people who may read payments. */
export function useBookingFinance(
  bookingId: string,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.bookings.finance(bookingId),
    queryFn: ({ signal }) => api.payments.forBooking(bookingId, { signal }),
    enabled,
  });
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-border">
      <h3 className="px-5 pt-4 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Quiet({ children }: { children: ReactNode }) {
  return <p className="px-5 pb-5 pt-2 text-sm text-muted-foreground">{children}</p>;
}

function BalanceTable({ finance }: { finance: BookingFinance }) {
  const money = (amount: string) => formatMoney(amount, finance.currency);
  const { deposit } = finance;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>What is owed</TableHead>
          <TableHead className="text-right">Due</TableHead>
          <TableHead className="text-right">Paid</TableHead>
          <TableHead className="text-right">Still owed</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell className="font-medium">Rental charges</TableCell>
          <TableCell className="text-right tabular-nums">{money(finance.charges.due)}</TableCell>
          <TableCell className="text-right tabular-nums">{money(finance.charges.paid)}</TableCell>
          <TableCell className="text-right tabular-nums">
            {money(finance.charges.outstanding)}
          </TableCell>
        </TableRow>
        <TableRow>
          <TableCell>
            <span className="font-medium">Security deposit</span>
            <span className="block text-xs text-muted-foreground">
              Held for the customer, not income. Collected {money(deposit.collected)} · used{' '}
              {money(deposit.deducted)} · refunded {money(deposit.refunded)}
            </span>
          </TableCell>
          <TableCell className="text-right tabular-nums">{money(deposit.required)}</TableCell>
          <TableCell className="whitespace-nowrap text-right tabular-nums">
            {money(deposit.held)}
            <span className="block text-xs text-muted-foreground">held now</span>
          </TableCell>
          <TableCell className="text-right tabular-nums">{money(deposit.outstanding)}</TableCell>
        </TableRow>
        {finance.extraCharges.map((charge) => (
          <TableRow key={charge.id}>
            <TableCell>
              <span className="flex flex-wrap items-center gap-2">
                <span className="break-words font-medium">{chargeLabel(charge)}</span>
                {charge.status === 'WAIVED' && <Badge variant="neutral">Waived</Badge>}
              </span>
            </TableCell>
            <TableCell className="text-right tabular-nums">{money(charge.due)}</TableCell>
            <TableCell className="text-right tabular-nums">{money(charge.paid)}</TableCell>
            <TableCell className="text-right tabular-nums">{money(charge.outstanding)}</TableCell>
          </TableRow>
        ))}
        <TableRow>
          <TableCell className="font-semibold">Total</TableCell>
          <TableCell className="text-right font-semibold tabular-nums">
            {money(finance.totalDue)}
          </TableCell>
          <TableCell className="text-right font-semibold tabular-nums">
            {money(finance.totalPaid)}
          </TableCell>
          <TableCell className="text-right text-base font-semibold tabular-nums">
            {money(finance.totalOutstanding)}
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  );
}

function RefundsList({ finance }: { finance: BookingFinance }) {
  const newestFirst = [...finance.refunds].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (newestFirst.length === 0) return <Quiet>Nothing has been paid back.</Quiet>;
  return (
    <ul className="flex flex-col divide-y divide-border px-5 pb-3 pt-1">
      {newestFirst.map((refund: RefundInfo) => (
        <li key={refund.id} className="flex flex-col gap-1 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{targetLabel(refund.targetType, refund.charge)}</span>
              <RefundStatusBadge status={refund.status} />
            </span>
            <span className="font-medium tabular-nums">
              {formatMoney(refund.amount, refund.currency)}
            </span>
          </div>
          <p className="break-words text-sm">{refund.reason}</p>
          {refund.failureReason && (
            <p className="break-words text-sm text-destructive">{refund.failureReason}</p>
          )}
          <p className="text-xs text-muted-foreground">
            {PAYMENT_METHOD_LABELS[refund.method]}
            {refund.reference && ` · ref. ${refund.reference}`} · {personName(refund.createdBy)} ·{' '}
            {formatDateTime(refund.processedAt ?? refund.createdAt, finance.timezone)}
          </p>
        </li>
      ))}
    </ul>
  );
}

function movementText(movement: DepositMovementInfo): string {
  if (movement.type !== 'DEDUCTED') return DEPOSIT_MOVEMENT_LABELS[movement.type];
  return `Used for ${movement.charge ? chargeLabel(movement.charge) : 'the rental charges'}`;
}

function DepositHistory({ finance }: { finance: BookingFinance }) {
  const newestFirst = [...finance.depositMovements].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  if (newestFirst.length === 0) return <Quiet>No deposit has been collected.</Quiet>;
  return (
    <ol className="flex flex-col divide-y divide-border px-5 pb-3 pt-1">
      {newestFirst.map((movement) => (
        <li key={movement.id} className="flex flex-col gap-1 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
            <span className="break-words font-medium">{movementText(movement)}</span>
            <span className="tabular-nums">
              {movement.type === 'COLLECTED' ? '+' : '−'}
              {formatMoney(movement.amount, finance.currency)}
            </span>
          </div>
          {movement.reason && <p className="break-words text-sm">{movement.reason}</p>}
          <p className="text-xs text-muted-foreground">
            {personName(movement.createdBy)} ·{' '}
            {formatDateTime(movement.createdAt, finance.timezone)}
          </p>
        </li>
      ))}
    </ol>
  );
}

function FinanceView({ finance }: { finance: BookingFinance }) {
  const [paying, setPaying] = useState(false);
  const [deducting, setDeducting] = useState(false);
  const [refunding, setRefunding] = useState<RefundRequest | null>(null);
  const money = (amount: string) => formatMoney(amount, finance.currency);
  const allowed = (action: BookingFinanceAction) => finance.actions.includes(action);
  const newestFirst = [...finance.payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle>Payments and deposit</CardTitle>
          <CardDescription>
            What this booking owes, what has been paid, and the deposit held. Every figure is worked
            out from the records below.
          </CardDescription>
        </div>
        {finance.actions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {allowed('record_payment') && (
              <Button onClick={() => setPaying(true)}>Take payment</Button>
            )}
            {allowed('deduct_deposit') && (
              <Button variant="outline" onClick={() => setDeducting(true)}>
                Use deposit
              </Button>
            )}
            {allowed('refund') && (
              <Button variant="outline" onClick={() => setRefunding({})}>
                Refund
              </Button>
            )}
          </div>
        )}
      </CardHeader>

      {(isPositive(finance.pendingPayments) || finance.cancellation) && (
        <div className="flex flex-col gap-3 px-5 pb-5">
          {isPositive(finance.pendingPayments) && (
            <Alert
              variant="warning"
              title={`${money(finance.pendingPayments)} awaiting confirmation`}
            >
              Recorded but not yet checked against the bank or wallet statement, so it is not
              counted as paid.
            </Alert>
          )}
          {finance.cancellation && (
            <Alert variant="info" title="This booking was cancelled">
              The cancellation terms in force today suggest giving back{' '}
              {money(finance.cancellation.suggestedRefund)} ({finance.cancellation.refundPercent}%)
              of the rental charges paid. This is only a suggestion: nothing is paid back until
              someone records a refund, and your team decides the amount.
            </Alert>
          )}
        </div>
      )}

      <div className="border-t border-border">
        <BalanceTable finance={finance} />
      </div>

      <Section title="Payments">
        {newestFirst.length === 0 ? (
          <Quiet>No payment has been recorded for this booking.</Quiet>
        ) : (
          <div className="pt-2">
            <PaymentsTable
              payments={newestFirst}
              onRefund={
                allowed('refund') ? (payment) => setRefunding({ paymentId: payment.id }) : undefined
              }
            />
          </div>
        )}
      </Section>
      <div className="grid lg:grid-cols-2 lg:divide-x lg:divide-border">
        <Section title="Refunds">
          <RefundsList finance={finance} />
        </Section>
        <Section title="Deposit history">
          <DepositHistory finance={finance} />
        </Section>
      </div>

      <TakePaymentDialog finance={finance} open={paying} onClose={() => setPaying(false)} />
      <DeductDepositDialog finance={finance} open={deducting} onClose={() => setDeducting(false)} />
      <RefundDialog finance={finance} request={refunding} onClose={() => setRefunding(null)} />
    </>
  );
}

/**
 * A booking's money: its balance, payments, refunds, and deposit, with the
 * actions the server allows this person. Renders nothing for people who may
 * not read payments.
 */
export function BookingFinancePanel({ bookingId }: { bookingId: string }) {
  const { can } = useAuth();
  const allowed = can('payments.read');
  const finance = useBookingFinance(bookingId, { enabled: allowed });
  if (!allowed) return null;
  return (
    <Card>
      {/* Figures from an earlier load stay on screen if a background refresh fails. */}
      {finance.data ? (
        <FinanceView finance={finance.data} />
      ) : (
        <>
          <CardHeader>
            <CardTitle>Payments and deposit</CardTitle>
          </CardHeader>
          {finance.isPending ? (
            <RowsSkeleton label="Loading the payments" rows={5} />
          ) : (
            <ErrorState
              subject="the payments"
              error={finance.error}
              onRetry={() => void finance.refetch()}
              retrying={finance.isFetching}
            />
          )}
        </>
      )}
    </Card>
  );
}

/**
 * The Take payment action on its own, for pages that show why money is
 * needed (the hand-over). Renders nothing when the person may not take a
 * payment or nothing is owed.
 */
export function TakePaymentButton({ bookingId }: { bookingId: string }) {
  const { can } = useAuth();
  const [paying, setPaying] = useState(false);
  const finance = useBookingFinance(bookingId, {
    enabled: can('payments.read') && can('payments.record'),
  });
  if (!finance.data?.actions.includes('record_payment')) return null;
  return (
    <>
      <Button onClick={() => setPaying(true)}>Take payment</Button>
      <TakePaymentDialog finance={finance.data} open={paying} onClose={() => setPaying(false)} />
    </>
  );
}
