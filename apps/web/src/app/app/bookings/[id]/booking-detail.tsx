'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  BOOKING_CHANNEL_LABELS,
  BOOKING_STATUS_LABELS,
  type BookingAction,
  type BookingDetail,
  type BookingItemInfo,
} from '@rentflow/types';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Field,
  Spinner,
  Textarea,
} from '@rentflow/ui';
import { bookingNoteSchema, type BookingNoteInput } from '@rentflow/validation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { MessageSquare } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { BookingStatusBadge, TimezoneNote } from '@/components/bookings/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { Detail, DetailList } from '@/components/detail-list';
import { PageHeader } from '@/components/page-header';
import { BookingFinancePanel } from '@/components/payments/booking-finance-panel';
import { QuoteResult } from '@/components/pricing/quote-result';
import { AgreementSummary } from '@/components/rentals/agreement-panel';
import { RequirePermission } from '@/components/require-permission';
import { BookingRequestsCard } from '@/components/storefront-admin/booking-requests-card';
import { SubmitButton } from '@/components/submit-button';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage, reportFormError } from '@/lib/errors';
import { formatDateTime, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import {
  DecisionDialog,
  RescheduleDialog,
  useBookingSaved,
  type Decision,
} from './booking-actions';

const PARENTS = [{ href: '/app/bookings', label: 'Bookings' }];

function ItemCard({ booking, item }: { booking: BookingDetail; item: BookingItemInfo }) {
  const { can } = useAuth();
  const money = (amount: string) => formatMoney(amount, booking.currency);
  const held = item.allocations.filter((allocation) => allocation.active);
  const name = item.variant ? `${item.product.name} (${item.variant.name})` : item.product.name;

  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium">
            {item.quantity > 1 && `${item.quantity.toLocaleString()} × `}
            {can('catalog.read') ? (
              <TextLink href={`/app/products/${item.product.id}`}>{name}</TextLink>
            ) : (
              name
            )}
          </span>
          <span className="text-sm text-muted-foreground">
            {held.length > 0
              ? `Holding: ${held.map((allocation) => allocation.label).join(', ')}`
              : 'Nothing is held for this item.'}
          </span>
        </div>
        <div className="flex flex-col text-sm sm:items-end">
          <span className="font-medium tabular-nums">{money(item.totalAmount)}</span>
          <span className="text-xs text-muted-foreground">
            {money(item.rentalCharges)} charges + {money(item.depositAmount)} deposit
          </span>
        </div>
      </div>
      <details className="rounded-md border border-border">
        <summary className="cursor-pointer rounded-md px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Price breakdown
        </summary>
        <div className="flex flex-col gap-3 border-t border-border p-3">
          <p className="text-xs text-muted-foreground">
            This price was fixed on {formatDateTime(item.pricing.quotedAt, booking.timezone)}. It
            does not change when rates or rules change later.
          </p>
          <QuoteResult quote={item.pricing.quote} booked />
        </div>
      </details>
    </li>
  );
}

function NotesCard({ booking }: { booking: BookingDetail }) {
  const { can } = useAuth();
  const saved = useBookingSaved();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<BookingNoteInput>({
    resolver: zodResolver(bookingNoteSchema),
    defaultValues: { body: '' },
  });
  const onSubmit = handleSubmit(async (values) => {
    try {
      saved('Note added', await api.bookings.addNote(booking.id, values));
      reset();
    } catch (error) {
      reportFormError(error, setError, { fields: ['body'] });
    }
  });
  const notes = [...booking.notes].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Internal notes</CardTitle>
        <CardDescription>For your team only. The customer does not see them.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {can('bookings.create') && (
          <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
            {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
            <Field label="Add a note" error={errors.body?.message}>
              {(props) => <Textarea rows={2} maxLength={2000} {...props} {...register('body')} />}
            </Field>
            <div>
              <SubmitButton pending={isSubmitting} variant="outline">
                Add note
              </SubmitButton>
            </div>
          </form>
        )}
        {notes.length === 0 ? (
          <EmptyState icon={<MessageSquare />} title="No notes yet" className="py-6" />
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {notes.map((note) => (
              <li key={note.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
                <p className="whitespace-pre-wrap break-words text-sm">{note.body}</p>
                <p className="text-xs text-muted-foreground">
                  {note.author?.name ?? 'Someone no longer on the team'} ·{' '}
                  {formatDateTime(note.createdAt, booking.timezone)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function HistoryCard({ booking }: { booking: BookingDetail }) {
  const history = [...booking.history].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <Card>
      <CardHeader>
        <CardTitle>History</CardTitle>
        <CardDescription>Newest first.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="flex flex-col divide-y divide-border">
          {history.map((entry) => (
            <li key={entry.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {entry.fromStatus === null ? (
                  <>
                    <span className="text-muted-foreground">Created as</span>
                    <BookingStatusBadge status={entry.toStatus} />
                  </>
                ) : entry.fromStatus === entry.toStatus ? (
                  <>
                    <span className="text-muted-foreground">Changed while</span>
                    <BookingStatusBadge status={entry.toStatus} />
                  </>
                ) : (
                  <>
                    <BookingStatusBadge status={entry.fromStatus} />
                    <span aria-hidden="true" className="text-muted-foreground">
                      →
                    </span>
                    <span className="sr-only">
                      changed from {BOOKING_STATUS_LABELS[entry.fromStatus]} to
                    </span>
                    <BookingStatusBadge status={entry.toStatus} />
                  </>
                )}
              </div>
              {entry.reason && <p className="break-words text-sm">{entry.reason}</p>}
              <p className="text-xs text-muted-foreground">
                {entry.actor?.name ?? 'Automatically'} ·{' '}
                {formatDateTime(entry.createdAt, booking.timezone)}
              </p>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

/** Every agreement generated for the booking, newest first, with the replaced ones kept. */
function AgreementsCard({ booking }: { booking: BookingDetail }) {
  const contracts = useQuery({
    queryKey: queryKeys.rentals.contracts(booking.id),
    queryFn: ({ signal }) => api.contracts.forBooking(booking.id, { signal }),
  });
  const newestFirst = [...(contracts.data ?? [])].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Agreements</CardTitle>
        <CardDescription>
          Generated at the hand-over. Each file opens through a short-lived link, and every opening
          is recorded.
        </CardDescription>
      </CardHeader>
      {contracts.data ? (
        <CardContent>
          {newestFirst.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No agreement has been generated for this booking.
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {newestFirst.map((contract) => (
                <li key={contract.id} className="py-3 first:pt-0 last:pb-0">
                  <AgreementSummary contract={contract} timezone={booking.timezone} />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      ) : contracts.isPending ? (
        <RowsSkeleton label="Loading the agreements" rows={2} />
      ) : (
        <ErrorState
          subject="the agreements"
          error={contracts.error}
          onRetry={() => void contracts.refetch()}
          retrying={contracts.isFetching}
        />
      )}
    </Card>
  );
}

function BookingView({ booking }: { booking: BookingDetail }) {
  const { can } = useAuth();
  const saved = useBookingSaved();
  const [decision, setDecision] = useState<Decision | null>(null);
  const [rescheduling, setRescheduling] = useState(false);
  const confirm = useMutation({
    mutationFn: () => api.bookings.confirm(booking.id),
    onSuccess: (result) => saved('Booking confirmed', result),
  });
  const money = (amount: string) => formatMoney(amount, booking.currency);
  const allowed = (action: BookingAction) => booking.actions.includes(action);
  const tz = booking.timezone;
  const canSeeRentals = can('rentals.read');
  const canHandOver = booking.status === 'CONFIRMED' && can('rentals.process') && canSeeRentals;
  const handedOver = booking.status === 'CHECKED_OUT' || booking.status === 'COMPLETED';
  // The rental is found through the booking's reference, then matched on the booking itself.
  const rental = useQuery({
    queryKey: queryKeys.rentals.ofBooking(booking.id),
    queryFn: async ({ signal }) => {
      const found = await api.rentals.list({ q: booking.reference, pageSize: 20 }, { signal });
      return found.items.find((item) => item.booking.id === booking.id) ?? null;
    },
    enabled: handedOver && canSeeRentals,
  });

  return (
    <>
      <PageHeader
        parents={PARENTS}
        title={booking.reference}
        description={`${BOOKING_CHANNEL_LABELS[booking.channel]} booking · created ${formatDateTime(booking.createdAt, tz)}`}
        badge={<BookingStatusBadge status={booking.status} />}
        actions={
          (booking.actions.length > 0 || canHandOver || rental.data) && (
            <div className="flex flex-wrap gap-2">
              {canHandOver && (
                <Button asChild>
                  <Link href={`/app/bookings/${booking.id}/check-out`}>Hand over</Link>
                </Button>
              )}
              {rental.data && (
                <Button asChild variant="outline">
                  <Link href={`/app/rentals/${rental.data.id}`}>
                    {rental.data.status === 'ACTIVE' ? 'Open the rental' : 'See the rental'}
                  </Link>
                </Button>
              )}
              {allowed('confirm') && (
                <Button onClick={() => confirm.mutate()} disabled={confirm.isPending}>
                  {confirm.isPending && <Spinner />}
                  Confirm
                </Button>
              )}
              {allowed('reschedule') && (
                <Button variant="outline" onClick={() => setRescheduling(true)}>
                  Reschedule
                </Button>
              )}
              {allowed('no_show') && (
                <Button variant="outline" onClick={() => setDecision('no_show')}>
                  No-show
                </Button>
              )}
              {allowed('reject') && (
                <Button
                  variant="outline"
                  className="text-destructive"
                  onClick={() => setDecision('reject')}
                >
                  Reject
                </Button>
              )}
              {allowed('cancel') && (
                <Button
                  variant="outline"
                  className="text-destructive"
                  onClick={() => setDecision('cancel')}
                >
                  Cancel booking
                </Button>
              )}
            </div>
          )
        }
      />

      {confirm.isError && (
        <Alert variant="danger" title="The booking was not confirmed">
          {errorMessage(confirm.error)}
        </Alert>
      )}
      {booking.status === 'PENDING' && booking.holdExpiresAt && (
        <Alert variant="warning" title={`Held until ${formatDateTime(booking.holdExpiresAt, tz)}`}>
          If it is not confirmed by then, the booking expires and its units are freed.
        </Alert>
      )}
      {booking.cancellationReason && (
        <Alert variant="info" title="Reason given when it was closed">
          {booking.cancellationReason}
        </Alert>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Customer</CardTitle>
          </CardHeader>
          <CardContent>
            <DetailList>
              <Detail label="Name">
                {can('customers.read') ? (
                  <TextLink href={`/app/customers/${booking.customer.id}`}>
                    {booking.customer.displayName}
                  </TextLink>
                ) : (
                  booking.customer.displayName
                )}
              </Detail>
              <Detail label="Email">{booking.customerContact.email ?? '—'}</Detail>
              <Detail label="Phone">{booking.customerContact.phone || '—'}</Detail>
              <Detail label="Other bookings">
                <TextLink href={`/app/bookings?customerId=${booking.customer.id}`}>
                  All bookings of this customer
                </TextLink>
              </Detail>
            </DetailList>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Where and when</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <DetailList>
              <Detail label="Branch">{booking.branch.name}</Detail>
              <Detail label="Starts">{formatDateTime(booking.startsAt, tz)}</Detail>
              <Detail label="Ends">{formatDateTime(booking.endsAt, tz)}</Detail>
              {booking.confirmedAt && (
                <Detail label="Confirmed">{formatDateTime(booking.confirmedAt, tz)}</Detail>
              )}
              {booking.closedAt && (
                <Detail label="Closed">{formatDateTime(booking.closedAt, tz)}</Detail>
              )}
            </DetailList>
            <TimezoneNote timezone={tz} />
          </CardContent>
        </Card>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card>
          <CardHeader>
            <CardTitle>Items</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y divide-border">
              {booking.items.map((item) => (
                <ItemCard key={item.id} booking={booking} item={item} />
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Totals</CardTitle>
          </CardHeader>
          <CardContent>
            <DetailList>
              <Detail label="Rental charges">
                <span className="tabular-nums">{money(booking.rentalCharges)}</span>
              </Detail>
              <Detail label="Refundable deposit">
                <span className="tabular-nums">{money(booking.depositAmount)}</span>
              </Detail>
              <Detail label="Total">
                <span className="text-base font-semibold tabular-nums">
                  {money(booking.totalAmount)}
                </span>
              </Detail>
              <Detail label="Discount code">{booking.discountCode ?? 'None'}</Detail>
            </DetailList>
          </CardContent>
        </Card>
      </div>

      <BookingRequestsCard bookingId={booking.id} />

      <BookingFinancePanel bookingId={booking.id} />

      {booking.customerNote && (
        <Card>
          <CardHeader>
            <CardTitle>Note for the customer</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-wrap break-words text-sm">{booking.customerNote}</p>
          </CardContent>
        </Card>
      )}

      {booking.series.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Repeating series</CardTitle>
            <CardDescription>
              The other bookings made together with this one. Each is changed on its own.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y divide-border">
              {booking.series.map((other) => (
                <li
                  key={other.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm first:pt-0 last:pb-0"
                >
                  <span className="flex flex-wrap items-baseline gap-x-3">
                    <TextLink href={`/app/bookings/${other.id}`}>{other.reference}</TextLink>
                    <span className="text-muted-foreground">
                      {formatDateTime(other.startsAt, tz)}
                    </span>
                  </span>
                  <BookingStatusBadge status={other.status} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {canSeeRentals && <AgreementsCard booking={booking} />}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <NotesCard booking={booking} />
        <HistoryCard booking={booking} />
      </div>

      <DecisionDialog booking={booking} decision={decision} onClose={() => setDecision(null)} />
      <RescheduleDialog
        booking={booking}
        open={rescheduling}
        onClose={() => setRescheduling(false)}
      />
    </>
  );
}

function BookingLoader({ id }: { id: string }) {
  const booking = useQuery({
    queryKey: queryKeys.bookings.detail(id),
    queryFn: ({ signal }) => api.bookings.get(id, { signal }),
  });
  // Data from an earlier load stays on screen if a background refresh fails.
  if (booking.data) return <BookingView key={booking.data.id} booking={booking.data} />;
  return (
    <>
      <PageHeader parents={PARENTS} title="Booking" />
      <Card>
        {booking.isPending ? (
          <RowsSkeleton label="Loading the booking" rows={8} />
        ) : (
          <ErrorState
            subject="this booking"
            error={booking.error}
            onRetry={() => void booking.refetch()}
            retrying={booking.isFetching}
          />
        )}
      </Card>
    </>
  );
}

export function BookingDetailPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="bookings.read">
      <BookingLoader id={id} />
    </RequirePermission>
  );
}
