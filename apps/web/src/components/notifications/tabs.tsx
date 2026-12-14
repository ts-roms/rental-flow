'use client';

import { cn, tabClasses, tabListClasses } from '@rentflow/ui';
import type { LucideIcon } from 'lucide-react';

interface TabsProps<T extends string> {
  /** Names the set of tabs for assistive technology. */
  label: string;
  tabs: readonly T[];
  labels: Record<T, string>;
  /** An icon before each label, if the page gives them. */
  icons?: Record<T, LucideIcon>;
  current: T;
  onChange: (tab: T) => void;
}

/** The row of tabs above a tabbed page. The open tab is kept in the address by the caller. */
export function Tabs<T extends string>({
  label,
  tabs,
  labels,
  icons,
  current,
  onChange,
}: TabsProps<T>) {
  return (
    <div role="tablist" aria-label={label} className={tabListClasses}>
      {tabs.map((value) => {
        const Icon: LucideIcon | undefined = icons?.[value];
        return (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={current === value}
            onClick={() => onChange(value)}
            className={cn(
              tabClasses(current === value),
              Icon && 'inline-flex items-center gap-1.5',
            )}
          >
            {Icon && <Icon aria-hidden="true" className="size-4 shrink-0" />}
            {labels[value]}
          </button>
        );
      })}
    </div>
  );
}
