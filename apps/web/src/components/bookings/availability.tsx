'use client';

import { ApiError } from '@rentflow/sdk';
import type { AvailabilityInfo } from '@rentflow/types';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { useDebounced } from '@/lib/use-debounced';

export interface AvailabilityRequest {
  productId: string;
  variantId?: string;
  branchId: string;
  /** ISO instants. */
  startsAt: string;
  endsAt: string;
  quantity: number;
  excludeBookingId?: string;
}

export interface AvailabilityState {
  /** The answer for the request as it stands. Undefined while it is being fetched. */
  data: AvailabilityInfo | undefined;
  /** True from the moment the request changes until its answer arrives. */
  checking: boolean;
  error: unknown;
}

/**
 * How many units are free for a request, asked once the request has stopped
 * changing: the API allows a limited number of checks per minute.
 */
export function useAvailability(request: AvailabilityRequest | null): AvailabilityState {
  const key = request ? JSON.stringify(request) : '';
  const settledKey = useDebounced(key, 400);
  const settled = useMemo(
    () => (settledKey ? (JSON.parse(settledKey) as AvailabilityRequest) : null),
    [settledKey],
  );
  const query = useQuery({
    queryKey: queryKeys.bookings.availability(settled),
    queryFn: ({ signal }) => {
      if (!settled) throw new Error('Nothing to check');
      return api.availability.check(settled, { signal });
    },
    enabled: settled !== null,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
    // A refusal such as "choose a variant" will not change by asking again.
    retry: (count, error) => !(error instanceof ApiError) && count < 1,
  });
  if (!request) return { data: undefined, checking: false, error: null };
  const current = key === settledKey && !query.isPlaceholderData;
  return {
    data: current ? query.data : undefined,
    checking: !current || query.isFetching,
    error: current ? query.error : null,
  };
}

/** One line saying whether the request can be booked, or why not. */
export function AvailabilityNote({ state }: { state: AvailabilityState }) {
  const { data, checking, error } = state;
  if (error) {
    return (
      <p role="alert" className="text-sm font-medium text-destructive">
        {errorMessage(error, 'We could not check availability.')}
      </p>
    );
  }
  if (!data) {
    return checking ? (
      <p role="status" className="text-sm text-muted-foreground">
        Checking availability…
      </p>
    ) : null;
  }
  const count = `${data.available.toLocaleString()} of ${data.total.toLocaleString()} free`;
  if (data.scheduleIssues.length > 0) {
    return (
      <div role="status" className="text-sm font-medium text-warning">
        <p>Not available at this time:</p>
        <ul className="list-disc pl-5 font-normal">
          {data.scheduleIssues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      </div>
    );
  }
  return data.canBook ? (
    <p role="status" className="text-sm font-medium text-success">
      {count}
    </p>
  ) : (
    <p role="status" className="text-sm font-medium text-destructive">
      Not available: {count}
      {data.requested > 1 ? `, ${data.requested.toLocaleString()} needed` : ''}.
    </p>
  );
}
