'use client';

import {
  CUSTOMER_REQUEST_STATUS_LABELS,
  CUSTOMER_REQUEST_TYPE_LABELS,
  type CustomerRequestInfo,
  type CustomerRequestStatus,
} from '@rentflow/types';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Inbox } from 'lucide-react';
import { FilterForm, FilterSelect } from '@/components/list/filter-form';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import {
  REQUEST_STATUSES,
  REQUEST_TYPES,
  RequestStatusBadge,
  requestedTimes,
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

function RequestsTable({
  requests,
  stale,
  canAnswer,
  onOpen,
}: {
  requests: CustomerRequestInfo[];
  stale: boolean;
  canAnswer: boolean;
  onOpen: (request: CustomerRequestInfo) => void;
}) {
  const { can } = useAuth();
  const seesCustomers = can('customers.read');

  return (
    <Table className={stale ? 'opacity-60' : undefined}>
      <TableHeader>
        <TableRow>
          <TableHead>Request</TableHead>
          <TableHead>Customer</TableHead>
          <TableHead>Booking</TableHead>
          <TableHead>What was asked</TableHead>
          <TableHead>Received</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {requests.map((request) => {
          const times = requestedTimes(request);
          const type = CUSTOMER_REQUEST_TYPE_LABELS[request.type];
          return (
            <TableRow key={request.id}>
              <TableCell>
                <span className="flex flex-col items-start gap-1">
                  <span className="font-medium">{type}</span>
                  <RequestStatusBadge status={request.status} />
                </span>
              </TableCell>
              <TableCell>
                <span className="flex flex-col">
                  {seesCustomers ? (
                    <TextLink href={`/app/customers/${request.customer.id}`}>
                      {request.customer.displayName}
                    </TextLink>
                  ) : (
                    <span className="font-medium">{request.customer.displayName}</span>
                  )}
                  <span className="break-all text-xs text-muted-foreground">
                    {request.customer.email ?? request.customer.phone}
                  </span>
                </span>
              </TableCell>
              <TableCell>
                {request.booking ? (
                  <TextLink href={`/app/bookings/${request.booking.id}`}>
                    {request.booking.reference}
                  </TextLink>
                ) : (
                  <span className="text-muted-foreground">No booking</span>
                )}
              </TableCell>
              <TableCell className="max-w-xs">
                <span className="flex flex-col gap-1">
                  <span className="line-clamp-2 whitespace-pre-wrap break-words">
                    {request.message}
                  </span>
                  {times && (
                    <span className="text-xs text-muted-foreground">New time: {times}</span>
                  )}
                </span>
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {formatDateTime(request.createdAt, request.timezone)}
              </TableCell>
              <TableCell className="text-right">
                <Button
                  variant={request.status === 'OPEN' && canAnswer ? 'primary' : 'outline'}
                  size="sm"
                  aria-label={`${request.status === 'OPEN' && canAnswer ? 'Answer' : 'Open'} the ${type.toLowerCase()} request of ${request.customer.displayName}`}
                  onClick={() => onOpen(request)}
                >
                  {request.status === 'OPEN' && canAnswer ? 'Answer' : 'Open'}
                </Button>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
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

  return (
    <>
      <Alert variant="info" title="Answering does not change a booking">
        An answer is only recorded and shown to the customer. Cancel, reschedule, or extend the
        booking with the usual tools first, then answer here to say what you did.
      </Alert>

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3 text-sm">
          <span className="text-muted-foreground">Waiting for an answer:</span>
          {waiting.data ? (
            <Badge variant={waiting.data.open > 0 ? 'warning' : 'neutral'}>
              {waiting.data.open.toLocaleString()}
            </Badge>
          ) : (
            <span className="text-muted-foreground">{waiting.isError ? 'unknown' : '…'}</span>
          )}
        </div>
        <FilterForm
          resetKey={[view.status ?? ALL, view.type].join('|')}
          filtered={filtered}
          searchable={false}
          onClear={() => show({})}
          onApply={(read) =>
            go({
              page: 1,
              status: parseChoice(read('status'), REQUEST_STATUSES),
              type: parseChoice(read('type'), REQUEST_TYPES),
            })
          }
        >
          <FilterSelect
            name="status"
            label="Status"
            allLabel="All statuses"
            defaultValue={view.status}
            options={REQUEST_STATUSES.map((status) => ({
              value: status,
              label: CUSTOMER_REQUEST_STATUS_LABELS[status],
            }))}
          />
          <FilterSelect
            name="type"
            label="Type"
            allLabel="All types"
            defaultValue={view.type}
            options={REQUEST_TYPES.map((type) => ({
              value: type,
              label: CUSTOMER_REQUEST_TYPE_LABELS[type],
            }))}
          />
        </FilterForm>
        {view.booking && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3 text-sm">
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
              <RequestsTable
                requests={items}
                stale={stale}
                canAnswer={canAnswer}
                onOpen={(request) => go({ open: request.id })}
              />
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
