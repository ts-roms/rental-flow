'use client';

import { Alert, Field, Input, Skeleton } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { TimezoneNote } from './labels';
import { formatTime, isDateKey } from './time';

interface SlotPickerProps {
  productId: string;
  branchId: string;
  /** The date to open on, "YYYY-MM-DD". */
  defaultDate: string;
  /** The slot that is chosen now, to mark it. */
  selected?: { startsAt: string; resourceId: string | undefined };
  onPick: (slot: { startsAt: string; endsAt: string; resourceId: string }) => void;
}

/** The bookable slots of one day for each resource of a product. Free ones can be clicked. */
export function SlotPicker({
  productId,
  branchId,
  defaultDate,
  selected,
  onPick,
}: SlotPickerProps) {
  const [date, setDate] = useState(defaultDate);
  const valid = isDateKey(date);
  const query = { productId, branchId, date };
  const slots = useQuery({
    queryKey: queryKeys.bookings.slots(query),
    queryFn: ({ signal }) => api.availability.slots(query, { signal }),
    enabled: valid,
    staleTime: 15_000,
  });

  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-muted/40 p-3">
      <Field label="Day" hint="A calendar date at the branch." className="max-w-48">
        {(props) => (
          <Input
            type="date"
            {...props}
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        )}
      </Field>
      {!valid ? (
        <p className="text-sm text-muted-foreground">Choose a day to see its slots.</p>
      ) : slots.isPending ? (
        <div role="status" aria-label="Loading the slots" className="flex flex-col gap-2">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : slots.isError ? (
        <Alert variant="danger" title="We could not load the slots">
          {errorMessage(slots.error)}
        </Alert>
      ) : slots.data.resources.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          This product has no active resource at this branch.
        </p>
      ) : (
        <>
          {slots.data.resources.map(({ resource, slots: list }) => (
            <div key={resource.id} className="flex flex-col gap-1.5">
              <p className="text-sm font-medium">{resource.name}</p>
              {list.length === 0 ? (
                <p className="text-sm text-muted-foreground">Closed on this day.</p>
              ) : (
                <ul className="flex flex-wrap gap-1.5">
                  {list.map((slot) => {
                    const time = `${formatTime(slot.startsAt, slots.data.timezone)} – ${formatTime(slot.endsAt, slots.data.timezone)}`;
                    const chosen =
                      selected?.resourceId === resource.id &&
                      Date.parse(selected.startsAt) === Date.parse(slot.startsAt);
                    return (
                      <li key={slot.startsAt}>
                        <button
                          type="button"
                          disabled={!slot.free}
                          aria-pressed={chosen}
                          aria-label={`${resource.name}, ${time}${slot.free ? '' : ', taken'}`}
                          onClick={() => onPick({ ...slot, resourceId: resource.id })}
                          className={`rounded-md border px-2 py-1 text-xs font-medium tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            chosen
                              ? 'border-primary bg-primary text-primary-foreground'
                              : slot.free
                                ? 'border-border bg-background hover:bg-muted'
                                : 'cursor-not-allowed border-border bg-muted text-muted-foreground line-through opacity-60'
                          }`}
                        >
                          {time}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            Choosing a slot sets the start and end of the booking. Struck-through slots are taken or
            already past.
          </p>
          <TimezoneNote timezone={slots.data.timezone} />
        </>
      )}
    </div>
  );
}
