'use client';

import { ApiError } from '@rentflow/sdk';
import {
  BOOKING_STATUS_LABELS,
  type CustomerRequestType,
  type PortalBookingAction,
  type PortalBookingDetail,
  type PortalContract,
} from '@rentflow/types';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  Field,
  Skeleton,
  Spinner,
  Textarea,
  useToast,
} from '@rentflow/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';
import { BookingStatusBadge, formatPeriod, TimezoneNote } from '@/components/bookings/labels';
import { ErrorState } from '@/components/data-state';
import { Detail, DetailList } from '@/components/detail-list';
import { ContractStatusBadge, RentalStatusBadge } from '@/components/rentals/labels';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { portalKeys, storeKeys } from '@/lib/store-keys';
import { BookingMoney } from './booking-money';
import { openDownload } from './open-download';
import { PageNotFound } from './page-not-found';
import { PriceBreakdownList } from './price-breakdown';
import { RequestDialog, RequestList, usePortalChanged } from './requests';
import { useStore } from './store-context';
import { PageHeading } from './store-ui';

const REQUEST_ACTIONS: readonly {
  action: PortalBookingAction;
  type: CustomerRequestType;
  label: string;
}[] = [
  { action: 'request_reschedule', type: 'RESCHEDULE', label: 'Ask to change the dates' },
  { action: 'request_extension', type: 'EXTENSION', label: 'Ask for more time' },
  { action: 'request_cancellation', type: 'CANCELLATION', label: 'Ask to cancel' },
];

function CancelDialog({
  booking,
  open,
  onClose,
}: {
  booking: PortalBookingDetail;
  open: boolean;
  onClose: () => void;
}) {
  const { slug } = useStore();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const changed = usePortalChanged();
  const formId = useId();
  const [reason, setReason] = useState('');

  const cancel = useMutation({
    mutationFn: () => api.portal(slug).bookings.cancel(booking.id, { reason: reason.trim() }),
    onSuccess: async (updated) => {
      queryClient.setQueryData(portalKeys.booking(slug, booking.id), updated);
      toast({ variant: 'success', title: `Booking ${booking.reference} cancelled` });
      close();
      void queryClient.invalidateQueries({ queryKey: storeKeys.availabilityAll(slug) });
      await changed();
    },
  });

  function close() {
    onClose();
    setReason('');
    cancel.reset();
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      size="sm"
      busy={cancel.isPending}
      title="Cancel this booking?"
      description={`Booking ${booking.reference} has not been confirmed yet, so you can cancel it yourself. The units held for you are released. This cannot be undone.`}
      footer={
        <>
          <Button variant="outline" onClick={close} disabled={cancel.isPending}>
            Keep the booking
          </Button>
          <Button type="submit" form={formId} variant="destructive" disabled={cancel.isPending}>
            {cancel.isPending && <Spinner />}
            Cancel the booking
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          cancel.mutate();
        }}
      >
        {cancel.isError && <Alert variant="danger">{errorMessage(cancel.error)}</Alert>}
        <Field label="Reason (optional)">
          {(control) => (
            <Textarea
              rows={3}
              maxLength={500}
              {...control}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

function Actions({ booking }: { booking: PortalBookingDetail }) {
  const [cancelling, setCancelling] = useState(false);
  const [requesting, setRequesting] = useState<CustomerRequestType | null>(null);
  const requests = REQUEST_ACTIONS.filter((item) => booking.actions.includes(item.action));
  const canCancel = booking.actions.includes('cancel');
  if (!canCancel && requests.length === 0) return null;

  return (
    <Card className="rounded-2xl">
      <CardHeader>
        <CardTitle>Need to change something?</CardTitle>
        {requests.length > 0 && (
          <CardDescription>
            These send a request to the business. Nothing changes until they answer.
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {requests.map((item) => (
          <Button key={item.type} variant="outline" onClick={() => setRequesting(item.type)}>
            {item.label}
          </Button>
        ))}
        {canCancel && (
          <Button variant="destructive" onClick={() => setCancelling(true)}>
            Cancel booking
          </Button>
        )}
      </CardContent>
      <CancelDialog booking={booking} open={cancelling} onClose={() => setCancelling(false)} />
      <RequestDialog type={requesting} booking={booking} onClose={() => setRequesting(null)} />
    </Card>
  );
}

function AgreementButton({ contract }: { contract: PortalContract }) {
  const { slug } = useStore();
  const { toast } = useToast();
  const [opening, setOpening] = useState(false);

  async function open() {
    setOpening(true);
    try {
      await openDownload(() => api.portal(slug).download(contract.documentId));
    } catch (error) {
      toast({
        variant: 'error',
        title: 'The agreement could not be opened',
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
      aria-label={`Download agreement ${contract.number}`}
      onClick={() => void open()}
    >
      {opening && <Spinner />}
      Download
    </Button>
  );
}

function Loading() {
  return (
    <div role="status" aria-label="Loading the booking" className="flex flex-col gap-4">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-56 w-full" />
    </div>
  );
}

export function BookingDetail({ id }: { id: string }) {
  const { slug, info, href } = useStore();
  const justBooked = useSearchParams().get('booked') === '1';
  const booking = useQuery({
    queryKey: portalKeys.booking(slug, id),
    queryFn: ({ signal }) => api.portal(slug).bookings.get(id, { signal }),
  });

  if (booking.isPending) return <Loading />;
  if (booking.isError) {
    const missing =
      booking.error instanceof ApiError &&
      (booking.error.status === 404 || booking.error.status === 400);
    if (missing) {
      return (
        <PageNotFound
          title="This booking could not be found"
          description="It may belong to another account. Your bookings are listed on your account page."
        />
      );
    }
    return (
      <Card className="rounded-2xl">
        <ErrorState
          subject="this booking"
          error={booking.error}
          onRetry={() => void booking.refetch()}
          retrying={booking.isFetching}
        />
      </Card>
    );
  }

  const b = booking.data;
  const tz = b.timezone;
  const waiting = b.status === 'PENDING';

  return (
    <>
      <div className="flex flex-col gap-3">
        <nav aria-label="Breadcrumb">
          <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            <li className="flex items-center gap-1.5">
              <Link
                href={href('/account/bookings')}
                className="rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Bookings
              </Link>
              <ChevronRight aria-hidden="true" className="size-3.5" />
            </li>
            <li aria-current="page" className="font-medium text-foreground">
              {b.reference}
            </li>
          </ol>
        </nav>
        <PageHeading
          title={`Booking ${b.reference}`}
          description={`${formatPeriod(b.startsAt, b.endsAt, tz)} · ${b.branch.name}`}
        >
          <BookingStatusBadge status={b.status} />
        </PageHeading>
      </div>

      {justBooked && waiting && (
        <Alert variant="success" title="Your booking was sent">
          {info.name} still has to confirm it.{' '}
          {b.holdExpiresAt
            ? `The units are held for you until ${formatDateTime(b.holdExpiresAt, tz)}; if it is not confirmed by then, the booking lapses.`
            : 'The units are held for you while you wait.'}{' '}
          You can follow it on this page.
        </Alert>
      )}
      {!justBooked && waiting && (
        <Alert variant="warning" title="Waiting for the business to confirm">
          {b.holdExpiresAt
            ? `The units are held for you until ${formatDateTime(b.holdExpiresAt, tz)}.`
            : 'The units are held for you while you wait.'}
        </Alert>
      )}
      {b.cancellationReason && (
        <Alert variant="info" title="Reason given for the cancellation">
          {b.cancellationReason}
        </Alert>
      )}

      <div className="grid items-start gap-6 md:grid-cols-2">
        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            <DetailList>
              <Detail label="When">{formatPeriod(b.startsAt, b.endsAt, tz)}</Detail>
              <Detail label="Branch">{b.branch.name}</Detail>
              <Detail label="Booked on">{formatDateTime(b.createdAt, tz)}</Detail>
              {b.customerNote && <Detail label="Your note">{b.customerNote}</Detail>}
            </DetailList>
            <TimezoneNote timezone={tz} className="mt-2" />
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>Status history</CardTitle>
          </CardHeader>
          <CardContent>
            {b.history.length === 0 ? (
              <p className="text-sm text-muted-foreground">No changes yet.</p>
            ) : (
              <ol className="flex flex-col gap-4 text-sm">
                {b.history.map((entry, index) => (
                  <li key={`${entry.status}-${entry.at}-${index}`} className="flex gap-3">
                    <span
                      aria-hidden="true"
                      className="mt-1.5 size-2.5 shrink-0 rounded-full bg-primary ring-4 ring-primary/15"
                    />
                    <span className="flex min-w-0 flex-col">
                      <span className="font-medium">{BOOKING_STATUS_LABELS[entry.status]}</span>
                      <span className="text-muted-foreground">{formatDateTime(entry.at, tz)}</span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>

      <Actions booking={b} />

      {b.rental && (
        <Card className="rounded-2xl">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>Rental</CardTitle>
            <RentalStatusBadge status={b.rental.status} overdue={b.rental.overdue} />
          </CardHeader>
          <CardContent>
            {b.rental.overdue && (
              <Alert variant="danger" title="This rental is overdue" className="mb-3">
                It was due back on {formatDateTime(b.rental.dueAt, tz)}. Return it or contact{' '}
                {info.name} as soon as you can; a late fee may apply.
              </Alert>
            )}
            <DetailList>
              <Detail label="Out since">{formatDateTime(b.rental.checkedOutAt, tz)}</Detail>
              <Detail label="Due back">{formatDateTime(b.rental.dueAt, tz)}</Detail>
              <Detail label="Returned">
                {b.rental.returnedAt ? formatDateTime(b.rental.returnedAt, tz) : 'Not yet'}
              </Detail>
            </DetailList>
            {b.rental.extensions.length > 0 && (
              <div className="mt-3 flex flex-col gap-1">
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Extensions
                </h3>
                <ul className="flex flex-col gap-1 text-sm">
                  {b.rental.extensions.map((extension) => (
                    <li key={extension.id}>
                      Moved from {formatDateTime(extension.previousDueAt, tz)} to{' '}
                      <span className="font-medium">{formatDateTime(extension.newDueAt, tz)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle>Items and price</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {b.items.map((item) => (
            <section key={item.id} aria-label={item.product.name} className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">
                {item.quantity > 1 ? `${item.quantity.toLocaleString()} × ` : ''}
                <Link
                  href={href(`/products/${item.product.slug}`)}
                  className="rounded underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {item.product.name}
                </Link>
                {item.variant ? ` (${item.variant.name})` : ''}
              </h3>
              <PriceBreakdownList
                breakdown={item.breakdown}
                totalLabel={b.items.length > 1 ? 'Total for this item' : 'Total'}
              />
            </section>
          ))}
        </CardContent>
      </Card>

      <BookingMoney booking={b} />

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle>Rental agreements</CardTitle>
        </CardHeader>
        <CardContent>
          {b.contracts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No agreement has been issued for this booking yet.
            </p>
          ) : (
            <>
              <ul className="flex flex-col divide-y divide-border">
                {b.contracts.map((contract) => (
                  <li
                    key={contract.id}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 text-sm"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{contract.number}</span>
                        <ContractStatusBadge status={contract.status} />
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Issued {formatDateTime(contract.issuedAt, tz)}
                        {contract.acknowledgedAt &&
                          ` · acknowledged ${formatDateTime(contract.acknowledgedAt, tz)}`}
                      </span>
                    </div>
                    <AgreementButton contract={contract} />
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted-foreground">
                &ldquo;Acknowledged&rdquo; records that the agreement was shown to and accepted by
                the customer with the business. It is a record of that acknowledgment, not a
                certified electronic signature.
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle>Your requests about this booking</CardTitle>
        </CardHeader>
        {b.requests.length === 0 ? (
          <CardContent>
            <p className="text-sm text-muted-foreground">You have not sent any.</p>
          </CardContent>
        ) : (
          <RequestList requests={b.requests} timezone={tz} showBooking={false} />
        )}
      </Card>
    </>
  );
}
