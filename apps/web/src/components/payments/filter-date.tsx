'use client';

import { Input, Label } from '@rentflow/ui';
import { useId } from 'react';
import { isDateKey } from '@/components/bookings/time';

/** A day filter inside a filter form. It applies with the form's Search button. */
export function FilterDate({
  name,
  label,
  defaultValue,
}: {
  name: string;
  label: string;
  defaultValue: string | undefined;
}) {
  const id = useId();
  return (
    <div className="flex basis-full flex-col gap-1.5 sm:w-40 sm:basis-auto">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} name={name} type="date" defaultValue={defaultValue ?? ''} />
    </div>
  );
}

/** A day ("YYYY-MM-DD") from the query string or a date input, or undefined. */
export function parseDay(value: string | null): string | undefined {
  return isDateKey(value) ? value : undefined;
}

/** The two ends of a period in order, whichever way round they were entered. */
export function orderedDays(
  from: string | undefined,
  to: string | undefined,
): { from: string | undefined; to: string | undefined } {
  return from && to && from > to ? { from: to, to: from } : { from, to };
}
