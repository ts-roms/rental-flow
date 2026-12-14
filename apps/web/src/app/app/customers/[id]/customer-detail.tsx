'use client';

import type { BookingSummary, CustomerInfo, RentalSummary } from '@rentflow/types';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  cn,
} from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  ArrowRight,
  Building2,
  CalendarCheck,
  CalendarClock,
  ClipboardList,
  Mail,
  Phone,
  Plus,
  Tag,
  TriangleAlert,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { initialsOf } from '@/components/avatar';
import { CustomerForm } from '@/components/bookings/customer-form';
import {
  BookingStatusBadge,
  CustomerStatusBadge,
  formatPeriod,
} from '@/components/bookings/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth, useTimezone } from '@/lib/auth';
import { formatDate, formatDateTime, formatMoney } from '@/lib/format';
import { useCustomer } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';
import { CustomerDocuments } from './customer-documents';

const PARENTS = [{ href: '/app/customers', label: 'Customers' }];

/** How many of the customer's latest bookings the page lists. */
const RECENT = 5;

/** A card heading with its icon tile, a line on what it holds, and room for an action. */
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
    <CardHeader className="flex flex-row flex-wrap items-start gap-3 space-y-0">
      <span
        aria-hidden="true"
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary [&_svg]:size-5"
      >
        <Icon />
      </span>
      <div className="flex min-w-48 flex-1 flex-col gap-0.5">
        <CardTitle className="text-base leading-tight">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </div>
      {aside}
    </CardHeader>
  );
}

/** One figure about the customer, read from the records. Unknown while loading or on error. */
function Figure({
  icon: Icon,
  label,
  value,
  tone = 'primary',
}: {
  icon: LucideIcon;
  label: string;
  value: number | undefined;
  tone?: 'primary' | 'success' | 'warning' | 'destructive';
}) {
  const alarming = tone === 'destructive' && value !== undefined && value > 0;
  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-xl border bg-card p-3 sm:flex-row sm:items-center sm:gap-3 sm:p-4',
        alarming ? 'border-destructive/40 bg-destructive/5' : 'border-border',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex size-10 shrink-0 items-center justify-center rounded-lg',
          tone === 'success'
            ? 'bg-success/15 text-success'
            : tone === 'warning'
              ? 'bg-warning/15 text-warning'
              : tone === 'destructive'
                ? alarming
                  ? 'bg-destructive/15 text-destructive'
                  : 'bg-muted text-muted-foreground'
                : 'bg-primary/10 text-primary',
        )}
      >
        <Icon className="size-5" />
      </span>
      <div className="flex min-w-0 flex-col">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className={cn('text-xl font-semibold tabular-nums', alarming && 'text-destructive')}>
          {value === undefined ? '…' : value.toLocaleString()}
        </span>
      </div>
    </div>
  );
}

/** Who the customer is and how to reach them. */
function ProfileCard({ customer }: { customer: CustomerInfo }) {
  const timezone = useTimezone();
  const contact = [customer.firstName, customer.lastName].filter(Boolean).join(' ');
  const company = customer.type === 'COMPANY';
  return (
    <Card>
      <CardContent className="flex flex-col gap-5 pt-5">
        <div className="flex flex-wrap items-center gap-4">
          <span
            aria-hidden="true"
            className="inline-flex size-14 shrink-0 items-center justify-center rounded-full bg-primary/10 text-lg font-semibold text-primary"
          >
            {company ? <Building2 className="size-6" /> : initialsOf(customer.displayName)}
          </span>
          <dl className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <dt className="sr-only">Email</dt>
              <dd className="inline-flex min-w-0 items-center gap-1.5">
                <Mail aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                {customer.email ? (
                  <a href={`mailto:${customer.email}`} className="break-all hover:underline">
                    {customer.email}
                  </a>
                ) : (
                  <span className="text-muted-foreground">No email</span>
                )}
              </dd>
              <dt className="sr-only">Phone</dt>
              <dd className="inline-flex items-center gap-1.5">
                <Phone aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                {customer.phone ? (
                  <a href={`tel:${customer.phone}`} className="hover:underline">
                    {customer.phone}
                  </a>
                ) : (
                  <span className="text-muted-foreground">No phone</span>
                )}
              </dd>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <dt className="sr-only">Kind</dt>
              <dd className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5">
                {company ? (
                  <Building2 aria-hidden="true" className="size-3.5" />
                ) : (
                  <UserRound aria-hidden="true" className="size-3.5" />
                )}
                {company ? 'Company' : 'Person'}
              </dd>
              {company && (
                <>
                  <dt className="sr-only">Contact person</dt>
                  <dd className="rounded-md bg-muted px-2 py-0.5">
                    Contact: {contact || 'none given'}
                  </dd>
                </>
              )}
              <dt className="sr-only">Group</dt>
              <dd className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5">
                <Tag aria-hidden="true" className="size-3.5" />
                {customer.groupTag ? `Group ${customer.groupTag}` : 'No group'}
              </dd>
              <dt className="sr-only">Customer since</dt>
              <dd>Customer since {formatDate(customer.createdAt, timezone)}</dd>
            </div>
          </dl>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Notes
          </span>
          {customer.notes ? (
            <p className="whitespace-pre-wrap break-words rounded-lg bg-muted/50 px-3 py-2 text-sm">
              {customer.notes}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">No notes about this customer.</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/** When an active rental is due, against now, in words. */
function dueWords(rental: RentalSummary, now: number): { text: string; late: boolean } {
  const left = Date.parse(rental.dueAt) - now;
  const hours = Math.round(Math.abs(left) / 3_600_000);
  const span = hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} d`;
  return left < 0 ? { text: `${span} late`, late: true } : { text: `due in ${span}`, late: false };
}

/** What the customer has out right now. Hidden when nothing is out. */
function OutNowCard({ rentals }: { rentals: RentalSummary[] }) {
  const [now] = useState(() => Date.now());
  if (rentals.length === 0) return null;
  return (
    <Card>
      <SectionHeader
        icon={ArrowLeftRight}
        title="Out now"
        description="Rentals this customer has not brought back yet."
      />
      <CardContent>
        <ul className="flex flex-col divide-y divide-border">
          {rentals.map((rental) => {
            const due = dueWords(rental, now);
            return (
              <li
                key={rental.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0"
              >
                <span className="flex min-w-0 flex-col">
                  <TextLink
                    href={`/app/rentals/${rental.id}`}
                    className="font-mono text-sm font-semibold"
                  >
                    {rental.booking.reference}
                  </TextLink>
                  <span className="text-sm text-muted-foreground">{rental.itemSummary}</span>
                </span>
                <span className="flex flex-col text-sm sm:items-end">
                  <span>Due {formatDateTime(rental.dueAt, rental.timezone)}</span>
                  <span
                    className={cn(
                      'text-xs font-medium',
                      due.late ? 'text-destructive' : 'text-muted-foreground',
                    )}
                  >
                    {due.text}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

/** The customer's latest bookings, newest first, with a way to the rest. */
function RecentBookingsCard({
  customer,
  bookings,
  total,
  failed,
  onRetry,
}: {
  customer: CustomerInfo;
  bookings: BookingSummary[] | undefined;
  total: number | undefined;
  failed: unknown;
  onRetry: () => void;
}) {
  const { can } = useAuth();
  const allHref = `/app/bookings?customerId=${customer.id}`;
  return (
    <Card>
      <SectionHeader
        icon={ClipboardList}
        title="Latest bookings"
        description="The newest first."
        aside={
          total !== undefined &&
          total > RECENT && (
            <Button asChild variant="outline" size="sm">
              <Link href={allHref}>
                All {total.toLocaleString()} bookings
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          )
        }
      />
      {bookings ? (
        bookings.length === 0 ? (
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">This customer has no bookings yet.</p>
            {can('bookings.create') && (
              <Button asChild size="sm">
                <Link href={`/app/bookings/new?customerId=${customer.id}`}>
                  <Plus aria-hidden="true" />
                  New booking
                </Link>
              </Button>
            )}
          </CardContent>
        ) : (
          <ul className="flex flex-col divide-y divide-border border-t border-border">
            {bookings.map((booking) => (
              <li
                key={booking.id}
                className="grid grid-cols-1 gap-x-4 gap-y-1 px-5 py-3 sm:grid-cols-[8rem_minmax(0,1fr)_auto] sm:items-center"
              >
                <TextLink
                  href={`/app/bookings/${booking.id}`}
                  className="w-fit font-mono text-sm font-semibold"
                >
                  {booking.reference}
                </TextLink>
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm">
                    {formatPeriod(booking.startsAt, booking.endsAt, booking.timezone)}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {booking.itemSummary} · {booking.branch.name}
                  </span>
                </span>
                <span className="flex items-center gap-3 sm:justify-end">
                  <BookingStatusBadge status={booking.status} />
                  <span className="whitespace-nowrap text-sm font-semibold tabular-nums">
                    {formatMoney(booking.totalAmount, booking.currency)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )
      ) : failed ? (
        <ErrorState subject="the bookings" error={failed} onRetry={onRetry} />
      ) : (
        <RowsSkeleton label="Loading the bookings" rows={3} />
      )}
    </Card>
  );
}

/** The figures and lists from the customer's bookings and rentals. */
function Activity({ customer }: { customer: CustomerInfo }) {
  const { can } = useAuth();
  const seesBookings = can('bookings.read');
  const seesRentals = can('rentals.read');
  const id = customer.id;

  const recentQuery = { page: 1, pageSize: RECENT, customerId: id };
  const recent = useQuery({
    queryKey: queryKeys.bookings.list(recentQuery),
    queryFn: ({ signal }) => api.bookings.list(recentQuery, { signal }),
    enabled: seesBookings,
  });
  const comingQuery = { page: 1, pageSize: 1, customerId: id, status: 'CONFIRMED' as const };
  const coming = useQuery({
    queryKey: queryKeys.bookings.list(comingQuery),
    queryFn: ({ signal }) => api.bookings.list(comingQuery, { signal }),
    enabled: seesBookings,
  });
  const doneQuery = { page: 1, pageSize: 1, customerId: id, status: 'COMPLETED' as const };
  const done = useQuery({
    queryKey: queryKeys.bookings.list(doneQuery),
    queryFn: ({ signal }) => api.bookings.list(doneQuery, { signal }),
    enabled: seesBookings,
  });
  const outQuery = { page: 1, pageSize: 20, customerId: id, status: 'ACTIVE' as const };
  const out = useQuery({
    queryKey: queryKeys.rentals.list(outQuery),
    queryFn: ({ signal }) => api.rentals.list(outQuery, { signal }),
    enabled: seesRentals,
  });

  const overdueQuery = { page: 1, pageSize: 1, customerId: id, overdue: true };
  const overdue = useQuery({
    queryKey: queryKeys.rentals.list(overdueQuery),
    queryFn: ({ signal }) => api.rentals.list(overdueQuery, { signal }),
    enabled: seesRentals,
  });

  if (!seesBookings && !seesRentals) return null;
  const outItems = out.data?.items ?? [];

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {seesBookings && (
          <>
            <Figure
              icon={ClipboardList}
              label="Bookings in all"
              value={recent.data?.pagination.total}
            />
            <Figure
              icon={CalendarClock}
              label="Confirmed, not yet handed over"
              value={coming.data?.pagination.total}
              tone="warning"
            />
            <Figure
              icon={CalendarCheck}
              label="Completed"
              value={done.data?.pagination.total}
              tone="success"
            />
          </>
        )}
        {seesRentals && (
          <Figure
            icon={TriangleAlert}
            label="Overdue now"
            value={overdue.data?.pagination.total}
            tone="destructive"
          />
        )}
      </div>
      {seesRentals && <OutNowCard rentals={outItems} />}
      {seesBookings && (
        <RecentBookingsCard
          customer={customer}
          bookings={recent.data?.items}
          total={recent.data?.pagination.total}
          failed={recent.isError ? recent.error : null}
          onRetry={() => void recent.refetch()}
        />
      )}
    </>
  );
}

function CustomerView({ customer }: { customer: CustomerInfo }) {
  const { can } = useAuth();
  const canManage = can('customers.manage');
  const [editing, setEditing] = useState(false);

  return (
    <>
      <PageHeader
        parents={PARENTS}
        title={customer.displayName}
        description={customer.type === 'COMPANY' ? 'Company customer' : 'Customer'}
        badge={<CustomerStatusBadge status={customer.status} />}
        actions={
          <div className="flex flex-wrap gap-2">
            {canManage && (
              <Button variant="outline" onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
            {can('bookings.create') && customer.status === 'ACTIVE' && (
              <Button asChild>
                <Link href={`/app/bookings/new?customerId=${customer.id}`}>
                  <Plus aria-hidden="true" />
                  New booking
                </Link>
              </Button>
            )}
          </div>
        }
      />

      <ProfileCard customer={customer} />
      <Activity customer={customer} />
      <CustomerDocuments customerId={customer.id} canManage={canManage} />

      <Dialog
        open={editing}
        onClose={() => setEditing(false)}
        size="lg"
        title={`Edit ${customer.displayName}`}
      >
        {editing && (
          <CustomerForm
            customer={customer}
            onSaved={() => setEditing(false)}
            onCancel={() => setEditing(false)}
          />
        )}
      </Dialog>
    </>
  );
}

function CustomerLoader({ id }: { id: string }) {
  const customer = useCustomer(id);
  // Data from an earlier load stays on screen if a background refresh fails.
  if (customer.data) return <CustomerView customer={customer.data} />;
  return (
    <>
      <PageHeader parents={PARENTS} title="Customer" />
      <Card>
        {customer.isPending ? (
          <RowsSkeleton label="Loading the customer" rows={6} />
        ) : (
          <ErrorState
            subject="this customer"
            error={customer.error}
            onRetry={() => void customer.refetch()}
            retrying={customer.isFetching}
          />
        )}
      </Card>
    </>
  );
}

export function CustomerDetailPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="customers.read">
      <CustomerLoader id={id} />
    </RequirePermission>
  );
}
