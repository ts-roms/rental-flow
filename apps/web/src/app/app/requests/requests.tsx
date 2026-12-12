'use client';

import {
  CUSTOMER_REQUEST_STATUS_LABELS,
  CUSTOMER_REQUEST_TYPE_LABELS,
  type CustomerRequestInfo,
  type CustomerRequestStatus,
} from '@rentflow/types';
import { Badge, Button, Card, EmptyState, cn } from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowRight, CalendarClock, Clock, Inbox, Info } from 'lucide-react';
import { initialsOf } from '@/components/avatar';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import {
  REQUEST_STATUSES,
  REQUEST_TYPES,
  REQUEST_TYPE_ICONS,
  REQUEST_TYPE_TONES,
  RequestStatusBadge,
  requestedTimes,
  waitedFor,
} from '@/components/storefront-admin/request-labels';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parseId, parsePage } from '@/lib/url-state';
import { RequestDialog } from './request-dialog';

const PAGE_SIZE = 20;

/** The inbox opens on what still waits. "all" in the address lifts the status filter. */
const DEFAULT_STATUS: CustomerRequestStatus = 'OPEN';
const ALL = 'all';

function statusParam(status: CustomerRequestStatus | undefined): string | undefined {
  if (status === undefined) return ALL;
  return status === DEFAULT_STATUS ? undefined : status;
}

/** The status tabs, in the order a request moves through them. */
const STATUS_TABS: readonly { value: CustomerRequestStatus | undefined; label: string }[] = [
  { value: 'OPEN', label: 'Waiting' },
  { value: 'RESOLVED', label: CUSTOMER_REQUEST_STATUS_LABELS.RESOLVED },
  { value: 'DECLINED', label: CUSTOMER_REQUEST_STATUS_LABELS.DECLINED },
  { value: 'WITHDRAWN', label: CUSTOMER_REQUEST_STATUS_LABELS.WITHDRAWN },
  { value: undefined, label: 'All' },
];

function RequestCard({
  request,
  canAnswer,
  onOpen,
}: {
  request: CustomerRequestInfo;
  canAnswer: boolean;
  onOpen: () => void;
}) {
  const { can } = useAuth();
  const times = requestedTimes(request);
  const type = CUSTOMER_REQUEST_TYPE_LABELS[request.type];
  const Icon = REQUEST_TYPE_ICONS[request.type];
  const answer = request.status === 'OPEN' && canAnswer;
  const name = request.customer.displayName;

  return (
    <li className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-start">
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex size-10 shrink-0 items-center justify-center rounded-xl',
          REQUEST_TYPE_TONES[request.type],
        )}
      >
        <Icon className="size-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold">{type}</h3>
          <RequestStatusBadge status={request.status} />
          {request.booking ? (
            <TextLink href={`/app/bookings/${request.booking.id}`} className="font-mono text-xs">
              {request.booking.reference}
            </TextLink>
          ) : (
            <span className="text-xs text-muted-foreground">No booking</span>
          )}
        </div>
        <p className="line-clamp-3 whitespace-pre-wrap break-words text-sm">{request.message}</p>
        {times && (
          <p className="inline-flex w-fit items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-xs">
            <CalendarClock aria-hidden="true" className="size-3.5 text-muted-foreground" />
            New time: {times}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-[0.625rem] font-semibold text-foreground"
            >
              {initialsOf(name)}
            </span>
            {can('customers.read') ? (
              <TextLink href={`/app/customers/${request.customer.id}`} className="font-medium">
                {name}
              </TextLink>
            ) : (
              <span className="font-medium text-foreground">{name}</span>
            )}
            <span className="break-all">{request.customer.email ?? request.customer.phone}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock aria-hidden="true" className="size-3.5" />
            {formatDateTime(request.createdAt, request.timezone)}
            {request.status === 'OPEN' && (
              <span className="font-medium text-warning">
                {' '}
                · waiting {waitedFor(request.createdAt)}
              </span>
            )}
          </span>
        </div>
      </div>
      <Button
        variant={answer ? 'primary' : 'outline'}
        size="sm"
        className="shrink-0 self-start"
        aria-label={`${answer ? 'Answer' : 'Open'} the ${type.toLowerCase()} request of ${name}`}
        onClick={onOpen}
      >
        {answer ? 'Answer' : 'Open'}
        <ArrowRight aria-hidden="true" />
      </Button>
    </li>
  );
}

function RequestsView() {
  const { can } = useAuth();
  const canAnswer = can('bookings.manage');
  const { params, show } = useUrlView();

  const rawStatus = params.get('status');
  const view = {
    page: parsePage(params.get('page')),
    // Undefined means every status.
    status:
      rawStatus === ALL ? undefined : (parseChoice(rawStatus, REQUEST_STATUSES) ?? DEFAULT_STATUS),
    type: parseChoice(params.get('type'), REQUEST_TYPES),
    booking: parseId(params.get('booking')),
    open: parseId(params.get('open')),
  };
  /** The address for a view. The open request is dropped unless it is named. */
  const go = (next: Partial<typeof view>) => {
    const merged = { ...view, open: undefined, ...next };
    show({
      page: merged.page,
      status: statusParam(merged.status),
      type: merged.type,
      booking: merged.booking,
      open: merged.open,
    });
  };

  const query = {
    page: view.page,
    pageSize: PAGE_SIZE,
    status: view.status,
    type: view.type,
    bookingId: view.booking,
  };
  const filtered = view.status !== DEFAULT_STATUS || Boolean(view.type || view.booking);

  const requests = useQuery({
    queryKey: queryKeys.customerRequests.list(query),
    queryFn: ({ signal }) => api.customerRequests.list(query, { signal }),
    placeholderData: keepPreviousData,
  });
  const waiting = useQuery({
    queryKey: queryKeys.customerRequests.openCount,
    queryFn: ({ signal }) => api.customerRequests.openCount({ signal }),
  });
  const opened = view.open
    ? (requests.data?.items.find((request) => request.id === view.open) ?? null)
    : null;

  const waitingCount = waiting.data?.open;

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
        <Card className="flex items-center gap-4 p-5">
          <span
            aria-hidden="true"
            className={cn(
              'inline-flex size-12 shrink-0 items-center justify-center rounded-xl',
              waitingCount ? 'bg-warning/15 text-warning' : 'bg-muted text-muted-foreground',
            )}
          >
            <Inbox className="size-6" />
          </span>
          <div className="flex flex-col">
            <span className="text-sm text-muted-foreground">Waiting for an answer</span>
            <span className="text-2xl font-semibold tabular-nums">
              {waitingCount !== undefined
                ? waitingCount.toLocaleString()
                : waiting.isError
                  ? 'Unknown'
                  : '…'}
            </span>
          </div>
        </Card>
        <Card className="flex items-start gap-3 p-5">
          <Info aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="flex flex-col gap-0.5 text-sm">
            <span className="font-medium">Answering does not change a booking</span>
            <span className="text-muted-foreground">
              An answer is only recorded and shown to the customer. Cancel, reschedule, or extend
              the booking with the usual tools first, then answer here to say what you did.
            </span>
          </div>
        </Card>
      </div>

      <Card>
        <div className="flex flex-col gap-3 border-b border-border px-5 py-4">
          <div
            role="tablist"
            aria-label="Status"
            className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-muted p-1"
          >
            {STATUS_TABS.map((tab) => {
              const selected = view.status === tab.value;
              return (
                <button
                  key={tab.label}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => go({ page: 1, status: tab.value })}
                  className={cn(
                    'inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    selected
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {tab.label}
                  {tab.value === 'OPEN' && waitingCount !== undefined && waitingCount > 0 && (
                    <Badge variant="warning">{waitingCount.toLocaleString()}</Badge>
                  )}
                </button>
              );
            })}
          </div>
          <div role="group" aria-label="Type" className="flex flex-wrap gap-2">
            {[undefined, ...REQUEST_TYPES].map((type) => {
              const selected = view.type === type;
              const Icon = type ? REQUEST_TYPE_ICONS[type] : null;
              return (
                <button
                  key={type ?? 'all'}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => go({ page: 1, type })}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    selected
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground',
                  )}
                >
                  {Icon && <Icon aria-hidden="true" className="size-3.5" />}
                  {type ? CUSTOMER_REQUEST_TYPE_LABELS[type] : 'All types'}
                </button>
              );
            })}
          </div>
        </div>
        {view.booking && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-5 py-3 text-sm">
            <span>
              Only requests about{' '}
              <TextLink href={`/app/bookings/${view.booking}`}>one booking</TextLink> are shown.
            </span>
            <Button variant="ghost" size="sm" onClick={() => go({ page: 1, booking: undefined })}>
              Show requests about every booking
            </Button>
          </div>
        )}
        <PagedList
          query={requests}
          subject="the customer requests"
          onPageChange={(page) => go({ page })}
          empty={
            <EmptyState
              icon={<Inbox />}
              title={
                view.page > 1
                  ? 'Nothing on this page'
                  : view.status === 'OPEN' && !view.type && !view.booking
                    ? 'No requests are waiting'
                    : 'No requests match these filters'
              }
              description={
                view.status === 'OPEN' && !view.type && !view.booking
                  ? 'Requests customers send from the public site to cancel, change, or extend a booking, and their questions, appear here.'
                  : 'Try another status or type, or clear the filters.'
              }
              action={
                view.page > 1 ? (
                  <Button variant="outline" onClick={() => go({ page: 1 })}>
                    Back to the first page
                  </Button>
                ) : (
                  filtered && (
                    <Button variant="outline" onClick={() => show({})}>
                      Clear the filters
                    </Button>
                  )
                )
              }
            />
          }
        >
          {(items, stale) => (
            <>
              <ul
                aria-label="Customer requests"
                className={cn('flex flex-col divide-y divide-border', stale && 'opacity-60')}
              >
                {items.map((request) => (
                  <RequestCard
                    key={request.id}
                    request={request}
                    canAnswer={canAnswer}
                    onOpen={() => go({ open: request.id })}
                  />
                ))}
              </ul>
              <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
                Times are shown in the time of each booking&rsquo;s own branch.
                {view.status === 'OPEN' && ' The longest-waiting requests are listed first.'}
              </p>
            </>
          )}
        </PagedList>
      </Card>

      <RequestDialog request={opened} canAnswer={canAnswer} onClose={() => go({})} />
    </>
  );
}

export function CustomerRequests() {
  return (
    <>
      <PageHeader
        title="Customer requests"
        description="What customers asked for on the public site: cancellations, changes of dates, extensions, and questions."
      />
      <RequirePermission permission="bookings.read">
        <RequestsView />
      </RequirePermission>
    </>
  );
}
