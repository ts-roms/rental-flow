'use client';

import { ApiError } from '@rentflow/sdk';
import type { StoreAvailability, StoreQuote } from '@rentflow/types';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { api } from '@/lib/api';
import { portalKeys, storeKeys } from '@/lib/store-keys';
import { useDebounced } from '@/lib/use-debounced';

/** What a customer is asking for: one product for one period. */
export interface OfferRequest {
  productId: string;
  variantId: string | null;
  branchId: string;
  /** ISO instants. */
  startsAt: string;
  endsAt: string;
  quantity: number;
  addOns: { addOnId: string; quantity: number }[];
  discountCode: string | null;
}

export interface OfferState<T> {
  /** The answer for the request as it stands. Undefined while it is being fetched. */
  data: T | undefined;
  /** True from the moment the request changes until its answer arrives. */
  checking: boolean;
  error: unknown;
}

/** A request once it has stopped changing: the API allows a limited number of calls a minute. */
function useSettled<T>(request: T | null): { settled: T | null; key: string; settledKey: string } {
  const key = request ? JSON.stringify(request) : '';
  const settledKey = useDebounced(key, 400);
  const settled = useMemo(() => (settledKey ? (JSON.parse(settledKey) as T) : null), [settledKey]);
  return { settled, key, settledKey };
}

// A refusal such as "choose a variant" will not change by asking again.
const retry = (count: number, error: unknown) => !(error instanceof ApiError) && count < 1;

/** Whether the request can be booked, and how many units are free. */
export function useStoreAvailability(
  slug: string,
  request: OfferRequest | null,
): OfferState<StoreAvailability> {
  // Add-ons and discount codes do not change what is free.
  const wanted = useMemo(
    () =>
      request && {
        productId: request.productId,
        variantId: request.variantId ?? undefined,
        branchId: request.branchId,
        startsAt: request.startsAt,
        endsAt: request.endsAt,
        quantity: request.quantity,
      },
    [request],
  );
  const { settled, key, settledKey } = useSettled(wanted);
  const query = useQuery({
    queryKey: storeKeys.availability(slug, settled),
    queryFn: ({ signal }) => {
      if (!settled) throw new Error('Nothing to check');
      return api.store(slug).availability(settled, { signal });
    },
    enabled: settled !== null,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
    retry,
  });
  if (!request) return { data: undefined, checking: false, error: null };
  const current = key === settledKey && !query.isPlaceholderData;
  return {
    data: current ? query.data : undefined,
    checking: !current || query.isFetching,
    error: current ? query.error : null,
  };
}

/**
 * The price of the request. With `asCustomer` the signed-in customer's own
 * pricing applies; otherwise it is the price any visitor would see.
 */
export function useStoreQuote(
  slug: string,
  request: OfferRequest | null,
  { asCustomer = false }: { asCustomer?: boolean } = {},
): OfferState<StoreQuote> {
  const { settled, key, settledKey } = useSettled(request);
  const query = useQuery({
    queryKey: asCustomer ? portalKeys.quote(slug, settled) : storeKeys.quote(slug, settled),
    queryFn: ({ signal }) => {
      if (!settled) throw new Error('Nothing to price');
      return asCustomer
        ? api.portal(slug).quote(settled, { signal })
        : api.store(slug).quote(settled, { signal });
    },
    enabled: settled !== null,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    retry,
  });
  if (!request) return { data: undefined, checking: false, error: null };
  const current = key === settledKey && !query.isPlaceholderData;
  return {
    data: current ? query.data : undefined,
    checking: !current || query.isFetching,
    error: current ? query.error : null,
  };
}
