import { Field, Input, Select } from '@rentflow/ui';
import type { ReactNode } from 'react';
import { wholeNumber } from './form-issues';

export type DurationUnit = 'MINUTE' | 'HOUR' | 'DAY';

/** A length of time as it is typed: a number and the unit it is in. */
export interface DurationDraft {
  amount: string;
  unit: DurationUnit;
}

const UNIT_MINUTES: Record<DurationUnit, number> = { MINUTE: 1, HOUR: 60, DAY: 1440 };
const UNIT_LABELS: Record<DurationUnit, string> = {
  MINUTE: 'minutes',
  HOUR: 'hours',
  DAY: 'days',
};

/** Shows stored minutes in the largest unit that holds them exactly. */
export function toDurationDraft(
  minutes: number | null | undefined,
  emptyUnit: DurationUnit = 'HOUR',
): DurationDraft {
  if (minutes === null || minutes === undefined) return { amount: '', unit: emptyUnit };
  if (minutes > 0 && minutes % 1440 === 0) return { amount: String(minutes / 1440), unit: 'DAY' };
  if (minutes > 0 && minutes % 60 === 0) return { amount: String(minutes / 60), unit: 'HOUR' };
  return { amount: String(minutes), unit: 'MINUTE' };
}

/** The minutes a draft stands for. Null when left empty; NaN when it is not a whole number. */
export function durationMinutes(draft: DurationDraft): number | null {
  const amount = wholeNumber(draft.amount);
  return amount === null ? null : amount * UNIT_MINUTES[draft.unit];
}

interface DurationInputProps {
  label: string;
  hint?: ReactNode;
  error?: string;
  value: DurationDraft;
  onChange: (value: DurationDraft) => void;
  placeholder?: string;
  className?: string;
}

/** A length of time entered as a number with a choice of minutes, hours, or days. */
export function DurationInput({
  label,
  hint,
  error,
  value,
  onChange,
  placeholder,
  className,
}: DurationInputProps) {
  return (
    <Field label={label} hint={hint} error={error} className={className}>
      {(control) => (
        <div className="flex gap-2">
          <Input
            {...control}
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            placeholder={placeholder}
            className="min-w-0 flex-1"
            value={value.amount}
            onChange={(event) => onChange({ ...value, amount: event.target.value })}
          />
          <Select
            aria-label={`${label}: unit`}
            className="w-28 shrink-0"
            value={value.unit}
            onChange={(event) => onChange({ ...value, unit: event.target.value as DurationUnit })}
          >
            {(Object.keys(UNIT_LABELS) as DurationUnit[]).map((unit) => (
              <option key={unit} value={unit}>
                {UNIT_LABELS[unit]}
              </option>
            ))}
          </Select>
        </div>
      )}
    </Field>
  );
}
