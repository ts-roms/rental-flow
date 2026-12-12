'use client';

import { cn } from '@rentflow/ui';

/**
 * A row of status choices with a count on each, as on the other lists. The
 * counts are optional: a choice whose count has not loaded shows none.
 */
export function StatusTabs<T extends string>({
  label,
  tabs,
  selected,
  counts,
  urgent,
  onSelect,
}: {
  /** Names the group for assistive technology: "Show work orders by status". */
  label: string;
  tabs: readonly { value: T; label: string }[];
  selected: T;
  counts: readonly (number | undefined)[];
  /** Choices whose count is drawn in warning colours when above zero. */
  urgent?: readonly T[];
  onSelect: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-muted p-1"
    >
      {tabs.map((tab, index) => {
        const isSelected = tab.value === selected;
        const total = counts[index];
        const warn = urgent?.includes(tab.value) && total !== undefined && total > 0;
        return (
          <button
            key={tab.value}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onSelect(tab.value)}
            className={cn(
              'inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              isSelected
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {tab.label}
            {total !== undefined && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-px text-xs tabular-nums',
                  warn
                    ? 'bg-warning text-white'
                    : isSelected
                      ? 'bg-primary/10 text-primary'
                      : 'bg-background/70',
                )}
              >
                {total.toLocaleString()}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
