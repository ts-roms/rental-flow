'use client';

import { CUSTOMER_REQUEST_TYPE_LABELS } from '@rentflow/types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { ErrorState } from '@/components/data-state';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { cn } from '@rentflow/ui';
import {
  REQUEST_TYPE_ICONS,
  REQUEST_TYPE_TONES,
  RequestStatusBadge,
  requestedTimes,
  requestInboxHref,
} from './request-labels';

const SHOWN = 10;

/**
 * What the customer asked for about one booking. Nothing is shown for a
 * booking without requests, which is most of them.
 */
export function BookingRequestsCard({ bookingId }: { bookingId: string }) {
  const query = { bookingId, pageSize: SHOWN };
  const requests = useQuery({
    queryKey: queryKeys.customerRequests.list(query),
    queryFn: ({ signal }) => api.customerRequests.list(query, { signal }),
  });

  if (requests.isPending) return null;
  if (requests.isError) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Customer requests</CardTitle>
        </CardHeader>
        <ErrorState
          subject="the customer's requests"
          error={requests.error}
          onRetry={() => void requests.refetch()}
          retrying={requests.isFetching}
        />
      </Card>
    );
  }
  const { items, pagination } = requests.data;
  if (items.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Customer requests</CardTitle>
        <CardDescription>
          What the customer asked for on the public site. Requests are answered in the inbox;
          answering one does not change this booking.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ul className="flex flex-col divide-y divide-border">
          {items.map((request) => {
            const times = requestedTimes(request);
            const Icon = REQUEST_TYPE_ICONS[request.type];
            return (
              <li key={request.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                <span
                  aria-hidden="true"
                  className={cn(
                    'inline-flex size-9 shrink-0 items-center justify-center rounded-lg',
                    REQUEST_TYPE_TONES[request.type],
                  )}
                >
                  <Icon className="size-4" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {CUSTOMER_REQUEST_TYPE_LABELS[request.type]}
                      <RequestStatusBadge status={request.status} />
                    </span>
                    <TextLink href={requestInboxHref(bookingId, request.id)} className="text-sm">
                      {request.status === 'OPEN' ? 'Answer' : 'Open'}
                      <span className="sr-only">
                        {' '}
                        the {CUSTOMER_REQUEST_TYPE_LABELS[request.type].toLowerCase()} request
                      </span>
                    </TextLink>
                  </div>
                  <p className="line-clamp-2 whitespace-pre-wrap break-words text-sm">
                    {request.message}
                  </p>
                  {times && <p className="text-sm">Asked for: {times}</p>}
                  <p className="text-xs text-muted-foreground">
                    Received {formatDateTime(request.createdAt, request.timezone)}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
        {pagination.total > items.length && (
          <TextLink href={requestInboxHref(bookingId)} className="text-sm">
            All {pagination.total.toLocaleString()} requests about this booking
          </TextLink>
        )}
      </CardContent>
    </Card>
  );
}
