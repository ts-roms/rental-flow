import { useId, type ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface RadioOption<T extends string> {
  value: T;
  label: ReactNode;
  description?: ReactNode;
}

export interface RadioGroupProps<T extends string> {
  /** Names the group for assistive technology. */
  legend: string;
  /** Shows the legend above the options instead of only announcing it. */
  showLegend?: boolean;
  options: readonly RadioOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** `segmented` lays the options out as one joined control; `stacked` lists them. */
  layout?: 'segmented' | 'stacked';
  className?: string;
}

const focusWithin =
  'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background';

/** A single choice among a few options, built on native radio inputs. */
export function RadioGroup<T extends string>({
  legend,
  showLegend = false,
  options,
  value,
  onChange,
  disabled = false,
  layout = 'stacked',
  className,
}: RadioGroupProps<T>) {
  const name = useId();
  const segmented = layout === 'segmented';

  return (
    <fieldset disabled={disabled} className={cn('min-w-0', className)}>
      <legend className={showLegend ? 'mb-2 text-sm font-medium' : 'sr-only'}>{legend}</legend>
      <div
        className={
          segmented
            ? 'inline-flex rounded-md border border-border bg-background p-0.5'
            : 'flex flex-col gap-3'
        }
      >
        {options.map((option) => {
          const id = `${name}-${option.value}`;
          const checked = option.value === value;
          if (segmented) {
            return (
              <label
                key={option.value}
                htmlFor={id}
                className={cn(
                  'cursor-pointer rounded px-3 py-1 text-sm font-medium',
                  focusWithin,
                  checked
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                  disabled && 'cursor-not-allowed opacity-50',
                )}
              >
                <input
                  id={id}
                  type="radio"
                  name={name}
                  value={option.value}
                  checked={checked}
                  onChange={() => onChange(option.value)}
                  className="sr-only"
                />
                {option.label}
              </label>
            );
          }
          return (
            <div key={option.value} className="flex items-start gap-3">
              <input
                id={id}
                type="radio"
                name={name}
                value={option.value}
                checked={checked}
                onChange={() => onChange(option.value)}
                aria-describedby={option.description ? `${id}-description` : undefined}
                className="mt-0.5 size-4 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50"
              />
              <div className="flex flex-col gap-0.5 text-sm">
                <label htmlFor={id} className="font-medium">
                  {option.label}
                </label>
                {option.description && (
                  <span id={`${id}-description`} className="text-muted-foreground">
                    {option.description}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
