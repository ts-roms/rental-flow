'use client';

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
    <div
      role="tablist"
      aria-label={label}
      className="flex gap-1 overflow-x-auto border-b border-border"
    >
      {tabs.map((value) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={current === value}
          onClick={() => onChange(value)}
          className={`-mb-px whitespace-nowrap rounded-t-md border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            current === value
              ? 'border-primary text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          {labels[value]}
        </button>
      ))}
    </div>
  );
}
