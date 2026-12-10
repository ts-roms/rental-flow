'use client';

import type { StoreSlot } from '@rentflow/types';
import { Alert, Button, Skeleton } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { formatLongDate, formatTime } from '@/components/bookings/time';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { storeKeys } from '@/lib/store-keys';

export interface SlotRange {
  startsAt: string;
  endsAt: string;
}

const same = (a: string, b: string) => Date.parse(a) === Date.parse(b);

/**
 * What the choice becomes when a slot is clicked. Slots next to the chosen run
 * extend it, its first or last slot shrinks it, anything else starts over:
 * the result is always one unbroken stretch of time.
 */
function nextRange(slots: readonly StoreSlot[], index: number, range: SlotRange | null) {
  const slot = slots[index];
  if (!slot) return range;
  const single = { startsAt: slot.startsAt, endsAt: slot.endsAt };
  if (!range) return single;
  const first = slots.findIndex((item) => same(item.startsAt, range.startsAt));
  const last = slots.findIndex((item) => same(item.endsAt, range.endsAt));
  if (first < 0 || last < 0) return single;
  if (index === first && index === last) return null;
  if (index === first)
    return { startsAt: slots[first + 1]?.startsAt ?? range.startsAt, endsAt: range.endsAt };
  if (index === last)
    return { startsAt: range.startsAt, endsAt: slots[last - 1]?.endsAt ?? range.endsAt };
  // Only extend across slots that really touch: a break in the day is not bookable time.
  if (index === first - 1 && same(slot.endsAt, range.startsAt)) {
    return { startsAt: slot.startsAt, endsAt: range.endsAt };
  }
  if (index === last + 1 && same(slot.startsAt, range.endsAt)) {
    return { startsAt: range.startsAt, endsAt: slot.endsAt };
  }
  return single;
}

interface SlotChoiceProps {
  slug: string;
  productId: string;
  branchId: string;
  /** "YYYY-MM-DD" at the branch. */
  date: string;
  value: SlotRange | null;
  onChange: (range: SlotRange | null) => void;
}

/** The slots of one day for a court or room. One or more slots in a row can be chosen. */
export function SlotChoice({ slug, productId, branchId, date, value, onChange }: SlotChoiceProps) {
  const query = { productId, branchId, date };
  const day = useQuery({
    queryKey: storeKeys.slots(slug, query),
    queryFn: ({ signal }) => api.store(slug).slots(query, { signal }),
    staleTime: 15_000,
  });

  if (day.isPending) {
    return (
      <div role="status" aria-label="Loading the slots" className="grid grid-cols-2 gap-2">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-10 w-full rounded-lg" />
        ))}
      </div>
    );
  }
  if (day.isError) {
    return (
      <Alert variant="danger" title="We could not load the slots">
        <p>{errorMessage(day.error)}</p>
        <Button
          variant="outline"
          size="sm"
          className="mt-2"
          onClick={() => void day.refetch()}
          disabled={day.isFetching}
        >
          Retry
        </Button>
      </Alert>
    );
  }
  const { slots, timezone, closedReason } = day.data;
  if (closedReason || slots.length === 0) {
    return (
      <p className="rounded-lg border border-border bg-muted px-3 py-2.5 text-sm text-muted-foreground">
        {closedReason ?? 'Nothing can be booked on this day.'}
      </p>
    );
  }

  const inRange = (slot: StoreSlot) =>
    value !== null &&
    Date.parse(slot.startsAt) >= Date.parse(value.startsAt) &&
    Date.parse(slot.endsAt) <= Date.parse(value.endsAt);

  return (
    <div className="flex flex-col gap-2">
      <ul aria-label={`Slots on ${formatLongDate(date)}`} className="grid grid-cols-2 gap-2">
        {slots.map((slot, index) => {
          const time = `${formatTime(slot.startsAt, timezone)} – ${formatTime(slot.endsAt, timezone)}`;
          const chosen = inRange(slot);
          const free = slot.free > 0;
          return (
            <li key={slot.startsAt}>
              <button
                type="button"
                disabled={!free}
                aria-pressed={chosen}
                aria-label={`${time}${free ? '' : ', taken'}`}
                onClick={() => onChange(nextRange(slots, index, value))}
                className={`w-full rounded-lg border px-2 py-2.5 text-sm font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background ${
                  chosen
                    ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                    : free
                      ? 'border-border bg-card hover:border-primary/40 hover:bg-secondary'
                      : 'cursor-not-allowed border-border bg-muted text-muted-foreground line-through opacity-60'
                }`}
              >
                {time}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">
        Choose one slot, or several in a row for a longer booking. Struck-through slots are taken or
        already past.
      </p>
    </div>
  );
}
