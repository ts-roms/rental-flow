'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  BOOKING_CHANNEL_LABELS,
  BOOKING_STATUS_LABELS,
  type BookingAction,
  type BookingDetail,
  type BookingItemInfo,
  type BookingStatus,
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
  cn,
} from '@rentflow/ui';
import { bookingNoteSchema, type BookingNoteInput } from '@rentflow/validation';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Ban,
  CalendarClock,
  CalendarX2,
  Check,
  ChevronDown,
  FileText,
  History,
  Mail,
  MapPin,
  MessageSquare,
  Package,
  Phone,
  Repeat,
  UserRound,
  UserX,
  X,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { initialsOf } from '@/components/avatar';
import { BookingStatusBadge, TimezoneNote, isClosedStatus } from '@/components/bookings/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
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

/** A card heading with an icon tile, in the style of the New booking steps. */
function SectionHeader({
  icon: Icon,
  title,
  description,
  aside,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  aside?: ReactNode;
}) {
  return (
    <CardHeader className="flex flex-row items-start gap-3 space-y-0">
      <span
        aria-hidden="true"
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary [&_svg]:size-5"
      >
        <Icon />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <CardTitle className="text-base leading-tight">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </div>
      {aside}
    </CardHeader>
  );
}

/** How long the booking runs, in words: "2 days 3 hours", "90 minutes" is "1 hour 30 minutes". */
function durationOf(startsAt: string, endsAt: string): string {
  let minutes = Math.max(0, Math.round((Date.parse(endsAt) - Date.parse(startsAt)) / 60_000));
  const days = Math.floor(minutes / 1440);
  minutes -= days * 1440;
  const hours = Math.floor(minutes / 60);
  minutes -= hours * 60;
  const part = (count: number, unit: string) => `${count} ${unit}${count === 1 ? '' : 's'}`;
  const parts = [
    days > 0 && part(days, 'day'),
    hours > 0 && part(hours, 'hour'),
    minutes > 0 && part(minutes, 'minute'),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : 'No time';
}

/** The usual way through a booking. A closed booking stops where it was closed. */
const TRACK: readonly { status: BookingStatus; label: string }[] = [
  { status: 'PENDING', label: 'Requested' },
  { status: 'CONFIRMED', label: 'Confirmed' },
  { status: 'CHECKED_OUT', label: 'Handed over' },
  { status: 'COMPLETED', label: 'Returned' },
];

function StatusTrack({ booking }: { booking: BookingDetail }) {
  const closed = isClosedStatus(booking.status) || booking.status === 'DRAFT';
  const reached = new Set<BookingStatus>(booking.history.map((entry) => entry.toStatus));
  reached.add(booking.status);
  // Where along the usual way the booking got to.
  const at = closed
    ? TRACK.reduce((last, step, index) => (reached.has(step.status) ? index : last), -1)
    : TRACK.findIndex((step) => step.status === booking.status);
  const steps = closed
    ? [
        ...TRACK.slice(0, at + 1),
        { status: booking.status, label: BOOKING_STATUS_LABELS[booking.status] },
      ]
    : TRACK;
  const current = closed ? steps.length - 1 : at;

  return (
    <Card className="px-5 py-4">
      <ol aria-label="Progress of the booking" className="flex items-center gap-2 overflow-x-auto">
        {steps.map((step, index) => {
          const done = index < current || (index === current && step.status === 'COMPLETED');
          const isCurrent = index === current;
          const stopped = closed && isCurrent;
          return (
            <li
              key={step.status}
              aria-current={isCurrent ? 'step' : undefined}
              className="flex min-w-0 flex-1 items-center gap-2"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'inline-flex size-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold',
                  stopped
                    ? 'border-destructive bg-destructive text-white'
                    : done
                      ? 'border-success bg-success text-white'
                      : isCurrent
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border text-muted-foreground',
                )}
              >
                {stopped ? (
                  <X className="size-3.5" />
                ) : done ? (
                  <Check className="size-3.5" />
                ) : (
                  index + 1
                )}
              </span>
              <span
                className={cn(
                  'whitespace-nowrap text-sm',
                  isCurrent ? 'font-semibold' : done ? 'font-medium' : 'text-muted-foreground',
                )}
              >
                {step.label}
                <span className="sr-only">
                  {stopped
                    ? ' (closed here)'
                    : done
                      ? ' (done)'
                      : isCurrent
                        ? ' (now)'
                        : ' (to come)'}
                </span>
              </span>
              {index < steps.length - 1 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'h-0.5 min-w-4 flex-1 rounded-full',
                    index < current ? 'bg-success' : 'bg-border',
                  )}
                />
              )}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function ItemCard({ booking, item }: { booking: BookingDetail; item: BookingItemInfo }) {
  const { can } = useAuth();
  const money = (amount: string) => formatMoney(amount, booking.currency);
  const held = item.allocations.filter((allocation) => allocation.active);
  const name = item.variant ? `${item.product.name} (${item.variant.name})` : item.product.name;

  return (
    <li className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
        >
          <Package className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="font-semibold">
            {can('catalog.read') ? (
              <TextLink href={`/app/products/${item.product.id}`}>{name}</TextLink>
            ) : (
              name
            )}
            {item.quantity > 1 && (
              <span className="ml-2 rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                × {item.quantity.toLocaleString()}
              </span>
            )}
          </span>
          {held.length > 0 ? (
            <>
              <span className="sr-only">
                Holding: {held.map((allocation) => allocation.label).join(', ')}
              </span>
              <span aria-hidden="true" className="flex flex-wrap gap-1.5">
                {held.map((allocation) => (
                  <span
                    key={allocation.label}
                    className="rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono text-xs"
                  >
                    {allocation.label}
                  </span>
                ))}
              </span>
            </>
          ) : (
            <span className="text-sm text-muted-foreground">Nothing is held for this item.</span>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end text-sm">
          <span className="font-semibold tabular-nums">{money(item.totalAmount)}</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {money(item.rentalCharges)} + {money(item.depositAmount)} deposit
          </span>
        </div>
      </div>
      <details className="group rounded-lg border border-border bg-muted/30">
        <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          Price breakdown
          <ChevronDown
            aria-hidden="true"
            className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
          />
        </summary>
        <div className="flex flex-col gap-3 border-t border-border bg-card p-3">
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
      <SectionHeader
        icon={MessageSquare}
        title="Internal notes"
        description="For your team only. The customer does not see them."
      />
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
              <li key={note.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                <span
                  aria-hidden="true"
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground"
                >
                  {initialsOf(note.author?.name ?? '?')}
                </span>
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">
                      {note.author?.name ?? 'Someone no longer on the team'}
                    </span>{' '}
                    · {formatDateTime(note.createdAt, booking.timezone)}
                  </p>
                  <p className="whitespace-pre-wrap break-words text-sm">{note.body}</p>
                </div>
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
      <SectionHeader icon={History} title="History" description="Newest first." />
      <CardContent>
        <ol className="flex flex-col">
          {history.map((entry, index) => (
            <li
              key={entry.id}
              className="relative flex flex-col gap-1 pb-5 pl-6 last:pb-0 before:absolute before:left-[0.3125rem] before:top-2 before:h-full before:w-px before:bg-border last:before:hidden"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'absolute left-0 top-1.5 size-2.5 rounded-full ring-4 ring-card',
                  index === 0 ? 'bg-primary' : 'bg-muted-foreground/40',
                )}
              />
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
      <SectionHeader
        icon={FileText}
        title="Agreements"
        description="Generated at the hand-over. Each file opens through a short-lived link, and every opening is recorded."
      />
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

  const manage = (['reschedule', 'no_show', 'reject', 'cancel'] as const).filter(allowed);
  const customerName = booking.customer.displayName;

  return (
    <>
      <PageHeader
        parents={PARENTS}
        title={booking.reference}
        description={`${BOOKING_CHANNEL_LABELS[booking.channel]} booking · created ${formatDateTime(booking.createdAt, tz)}`}
        badge={<BookingStatusBadge status={booking.status} />}
        actions={
          (allowed('confirm') || canHandOver || rental.data) && (
            <div className="flex flex-wrap gap-2">
              {rental.data && (
                <Button asChild variant="outline">
                  <Link href={`/app/rentals/${rental.data.id}`}>
                    {rental.data.status === 'ACTIVE' ? 'Open the rental' : 'See the rental'}
                  </Link>
                </Button>
              )}
              {canHandOver && (
                <Button asChild>
                  <Link href={`/app/bookings/${booking.id}/check-out`}>Hand over</Link>
                </Button>
              )}
              {allowed('confirm') && (
                <Button onClick={() => confirm.mutate()} disabled={confirm.isPending}>
                  {confirm.isPending ? <Spinner /> : <Check aria-hidden="true" />}
                  Confirm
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

      <StatusTrack booking={booking} />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <div className="grid items-stretch gap-6 md:grid-cols-2">
            <Card>
              <SectionHeader icon={UserRound} title="Customer" />
              <CardContent className="flex flex-col gap-4">
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary"
                  >
                    {initialsOf(customerName)}
                  </span>
                  <span className="min-w-0 truncate font-semibold">
                    {can('customers.read') ? (
                      <TextLink href={`/app/customers/${booking.customer.id}`}>
                        {customerName}
                      </TextLink>
                    ) : (
                      customerName
                    )}
                  </span>
                </div>
                <ul className="flex flex-col gap-2 text-sm">
                  <li className="flex items-center gap-2">
                    <Mail aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    <span className="sr-only">Email:</span>
                    {booking.customerContact.email ? (
                      <a
                        href={`mailto:${booking.customerContact.email}`}
                        className="truncate hover:underline"
                      >
                        {booking.customerContact.email}
                      </a>
                    ) : (
                      <span className="text-muted-foreground">No email</span>
                    )}
                  </li>
                  <li className="flex items-center gap-2">
                    <Phone aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    <span className="sr-only">Phone:</span>
                    {booking.customerContact.phone ? (
                      <a href={`tel:${booking.customerContact.phone}`} className="hover:underline">
                        {booking.customerContact.phone}
                      </a>
                    ) : (
                      <span className="text-muted-foreground">No phone</span>
                    )}
                  </li>
                </ul>
                <TextLink
                  href={`/app/bookings?customerId=${booking.customer.id}`}
                  className="text-sm"
                >
                  All bookings of this customer
                </TextLink>
              </CardContent>
            </Card>

            <Card>
              <SectionHeader icon={CalendarClock} title="Where and when" />
              <CardContent className="flex flex-col gap-4">
                <p className="flex items-center gap-2 text-sm">
                  <MapPin aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                  <span className="sr-only">Branch:</span>
                  <span className="font-medium">{booking.branch.name}</span>
                </p>
                <dl className="flex flex-col gap-2">
                  <div className="flex items-baseline justify-between gap-3 rounded-lg bg-muted/50 px-3 py-2">
                    <dt className="text-xs text-muted-foreground">Starts</dt>
                    <dd className="text-right text-sm font-medium">
                      {formatDateTime(booking.startsAt, tz)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 rounded-lg bg-muted/50 px-3 py-2">
                    <dt className="text-xs text-muted-foreground">Ends</dt>
                    <dd className="text-right text-sm font-medium">
                      {formatDateTime(booking.endsAt, tz)}
                    </dd>
                  </div>
                </dl>
                <p className="text-sm text-muted-foreground">
                  Runs for{' '}
                  <span className="font-medium text-foreground">
                    {durationOf(booking.startsAt, booking.endsAt)}
                  </span>
                </p>
                <TimezoneNote timezone={tz} />
              </CardContent>
            </Card>
          </div>

          <Card>
            <SectionHeader
              icon={Package}
              title="Items"
              description={`${booking.items.length} ${booking.items.length === 1 ? 'product' : 'products'} on this booking.`}
            />
            <CardContent>
              <ul className="flex flex-col gap-3">
                {booking.items.map((item) => (
                  <ItemCard key={item.id} booking={booking} item={item} />
                ))}
              </ul>
            </CardContent>
          </Card>

          <BookingRequestsCard bookingId={booking.id} />

          <BookingFinancePanel bookingId={booking.id} />

          {booking.customerNote && (
            <Card>
              <SectionHeader icon={MessageSquare} title="Note for the customer" />
              <CardContent>
                <p className="whitespace-pre-wrap break-words rounded-lg bg-muted/50 p-3 text-sm">
                  {booking.customerNote}
                </p>
              </CardContent>
            </Card>
          )}

          {booking.series.length > 0 && (
            <Card>
              <SectionHeader
                icon={Repeat}
                title="Repeating series"
                description="The other bookings made together with this one. Each is changed on its own."
              />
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

          <div className="grid items-start gap-6 xl:grid-cols-2">
            <NotesCard booking={booking} />
            <HistoryCard booking={booking} />
          </div>
        </div>

        <aside aria-label="Booking summary" className="flex flex-col gap-6 lg:sticky lg:top-20">
          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle className="text-base">Summary</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 pt-5">
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">Total</span>
                <span className="text-2xl font-semibold tabular-nums">
                  {money(booking.totalAmount)}
                </span>
              </div>
              <dl className="flex flex-col gap-2 text-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Rental charges</dt>
                  <dd className="tabular-nums">{money(booking.rentalCharges)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Refundable deposit</dt>
                  <dd className="tabular-nums">{money(booking.depositAmount)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Discount code</dt>
                  <dd className="font-mono text-xs">{booking.discountCode ?? 'None'}</dd>
                </div>
              </dl>
              <dl className="flex flex-col gap-2 border-t border-border pt-4 text-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Came from</dt>
                  <dd>{BOOKING_CHANNEL_LABELS[booking.channel]}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Created</dt>
                  <dd className="text-right">{formatDateTime(booking.createdAt, tz)}</dd>
                </div>
                {booking.confirmedAt && (
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Confirmed</dt>
                    <dd className="text-right">{formatDateTime(booking.confirmedAt, tz)}</dd>
                  </div>
                )}
                {booking.closedAt && (
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Closed</dt>
                    <dd className="text-right">{formatDateTime(booking.closedAt, tz)}</dd>
                  </div>
                )}
              </dl>
            </CardContent>
          </Card>

          {manage.length > 0 && (
            <Card>
              <CardHeader className="border-b border-border">
                <CardTitle className="text-base">Manage booking</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-2 pt-5">
                {allowed('reschedule') && (
                  <Button
                    variant="outline"
                    className="justify-start"
                    onClick={() => setRescheduling(true)}
                  >
                    <CalendarClock aria-hidden="true" />
                    Reschedule
                  </Button>
                )}
                {allowed('no_show') && (
                  <Button
                    variant="outline"
                    className="justify-start"
                    onClick={() => setDecision('no_show')}
                  >
                    <UserX aria-hidden="true" />
                    No-show
                  </Button>
                )}
                {allowed('reject') && (
                  <Button
                    variant="outline"
                    className="justify-start text-destructive"
                    onClick={() => setDecision('reject')}
                  >
                    <Ban aria-hidden="true" />
                    Reject
                  </Button>
                )}
                {allowed('cancel') && (
                  <Button
                    variant="outline"
                    className="justify-start text-destructive"
                    onClick={() => setDecision('cancel')}
                  >
                    <CalendarX2 aria-hidden="true" />
                    Cancel booking
                  </Button>
                )}
              </CardContent>
            </Card>
          )}
        </aside>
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
