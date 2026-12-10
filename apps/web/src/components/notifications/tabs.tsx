'use client';

import { tabClasses, tabListClasses } from '@rentflow/ui';
interface TabsProps<T extends string> {
  /** Names the set of tabs for assistive technology. */
  label: string;
  tabs: readonly T[];
  labels: Record<T, string>;
  current: T;
  onChange: (tab: T) => void;
}

/** The row of tabs above a tabbed page. The open tab is kept in the address by the caller. */
export function Tabs<T extends string>({ label, tabs, labels, current, onChange }: TabsProps<T>) {
  return (
    <div role="tablist" aria-label={label} className={tabListClasses}>
      {tabs.map((value) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={current === value}
          onClick={() => onChange(value)}
          className={tabClasses(current === value)}
        >
          {labels[value]}
        </button>
      ))}
    </div>
  );
}
