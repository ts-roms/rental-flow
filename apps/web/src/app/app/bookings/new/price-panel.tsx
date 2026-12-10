'use client';

import { ApiError } from '@rentflow/sdk';
import { PricingErrorCodes } from '@rentflow/types';
import { Alert, Skeleton } from '@rentflow/ui';
import type { QuoteBody } from '@rentflow/validation';
import { useQueries } from '@tanstack/react-query';
import { useMemo } from 'react';
import { sumMoney } from '@/components/bookings/money';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { errorMessage, hasErrorCode } from '@/lib/errors';
import { formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { useDebounced } from '@/lib/use-debounced';

interface PricePanelProps {
  /** One quote request per item, in order. Null while the item is incomplete. */
  requests: readonly (QuoteBody | null)[];
  /** How many bookings a repeating series makes. One for a single booking. */
  bookings: number;
  canSeeProducts: boolean;
}

/** A live price for the booking being entered: each item, then the booking as a whole. */
export function PricePanel({ requests, bookings, canSeeProducts }: PricePanelProps) {
  // Quotes are limited per minute, so they are asked for once typing has stopped.
  const key = JSON.stringify(requests);
  const settledKey = useDebounced(key, 600);
  const settled = useMemo(() => JSON.parse(settledKey) as (QuoteBody | null)[], [settledKey]);
  const quotes = useQueries({
    queries: settled.map((body) => ({
      queryKey: queryKeys.pricing.quote(body),
      queryFn: ({ signal }: { signal: AbortSignal }) => {
        if (!body) throw new Error('Nothing to quote');
        return api.pricing.quote(body, { signal });
      },
      enabled: body !== null,
      staleTime: 30_000,
      retry: (count: number, error: unknown) => !(error instanceof ApiError) && count < 1,
    })),
  });
  const waiting = key !== settledKey;

  if (requests.every((request) => request === null)) {
    return (
      <p className="text-sm text-muted-foreground">
        Choose a branch, a period, and a product to see the price.
      </p>
    );
  }

  const done = quotes.map((quote) => quote.data);
  const complete =
    !waiting && settled.every((body) => body !== null) && done.every((quote) => quote);
  const currency = done.find((quote) => quote)?.breakdown.currency ?? '';
  const total = (pick: (index: number) => string) =>
    complete ? sumMoney(done.map((_quote, index) => pick(index))) : null;
  const charges = total((index) => done[index]?.breakdown.chargesTotal ?? '');
  const deposit = total((index) => done[index]?.breakdown.deposit ?? '');
  const payable = total((index) => done[index]?.breakdown.totalPayable ?? '');
  const issues = done.flatMap((quote) =>
    (quote?.issues ?? []).map((issue) => `${quote?.product.name}: ${issue.message}`),
  );
  const quoted = done.filter((quote) => quote !== undefined);
  // The code counts as applied when any item takes it, as it does when booking.
  const codeRefused =
    settled.some((body) => body?.discountCode) &&
    quoted.length > 0 &&
    quoted.every((quote) => quote.discountCodeMessage)
      ? (quoted[0]?.discountCodeMessage ?? null)
      : null;
  const amount = (value: string | null) => (value === null ? '—' : formatMoney(value, currency));

  return (
    <div className="flex flex-col gap-3" aria-live="polite" aria-busy={waiting}>
      <ul className="flex flex-col divide-y divide-border">
        {settled.map((body, index) => {
          const quote = quotes[index];
          const data = quote?.data;
          const noRate = hasErrorCode(quote?.error, PricingErrorCodes.NO_RATE);
          return (
            <li key={index} className="flex flex-col gap-1 py-2 text-sm">
              {body === null ? (
                <span className="text-muted-foreground">Item {index + 1}: not complete yet</span>
              ) : data ? (
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0">
                    {data.breakdown.quantity > 1 &&
                      `${data.breakdown.quantity.toLocaleString()} × `}
                    {data.product.name}
                    {data.variant && ` (${data.variant.name})`}
                  </span>
                  <span className="shrink-0 whitespace-nowrap tabular-nums">
                    {formatMoney(data.breakdown.totalPayable, data.breakdown.currency)}
                  </span>
                </span>
              ) : quote?.isError ? (
                <span className={noRate ? 'text-warning' : 'text-destructive'}>
                  Item {index + 1}: {errorMessage(quote.error, 'We could not work out the price.')}
                  {noRate && canSeeProducts && (
                    <>
                      {' '}
                      <TextLink href={`/app/products/${body.productId}`}>Set its rates</TextLink>
                    </>
                  )}
                </span>
              ) : (
                <Skeleton className="h-5 w-full" />
              )}
            </li>
          );
        })}
      </ul>

      <dl className="flex flex-col gap-1.5 border-t border-border pt-3 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">Rental charges</dt>
          <dd className="tabular-nums">{amount(charges)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">Refundable deposit</dt>
          <dd className="tabular-nums">{amount(deposit)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3 text-base font-semibold">
          <dt>Total to pay</dt>
          <dd className="tabular-nums">{amount(payable)}</dd>
        </div>
      </dl>
      {bookings > 1 && (
        <p className="text-xs text-muted-foreground">
          This is the price of the first booking. Each of the {bookings.toLocaleString()} bookings
          in the series is priced for its own dates.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        A preview. The price is fixed when the booking is made.
      </p>

      {codeRefused && (
        <Alert variant="info" title="The discount code would not be applied">
          {codeRefused}
        </Alert>
      )}
      {issues.length > 0 && (
        <Alert variant="warning" title="This period breaks the rental rules:">
          <ul className="list-disc pl-5">
            {issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </Alert>
      )}
    </div>
  );
}
