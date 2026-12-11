'use client';

import { cn } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

/** True while the platform marks its plan prices as demo prices. False until known. */
export function useDemoPrices(): boolean {
  const notice = useQuery({
    queryKey: queryKeys.pricingNotice,
    queryFn: ({ signal }) => api.pricingNotice({ signal }),
    staleTime: 5 * 60_000,
  });
  return notice.data?.demoPrices ?? false;
}

/** The label that goes beside a price that is not final. */
export function DemoPriceBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-warning',
        className,
      )}
    >
      Demo price
    </span>
  );
}

/** One sentence for above a list of plans. Renders nothing once prices are final. */
export function DemoPriceNotice({ className }: { className?: string }) {
  if (!useDemoPrices()) return null;
  return (
    <p
      role="note"
      className={cn(
        'rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground',
        className,
      )}
    >
      <strong className="font-semibold">Demo prices.</strong> The amounts shown are for
      demonstration only and are not the actual prices.
    </p>
  );
}
