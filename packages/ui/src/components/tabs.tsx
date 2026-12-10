import { cn } from '../lib/cn';

/**
 * The look of a row of tabs. Pages keep their own `role="tablist"` markup and
 * state, so these are classes rather than a component. The row's baseline is an
 * inset line rather than a border, so the selected tab's underline covers it
 * without spilling out of a row that scrolls sideways.
 */
export const tabListClasses =
  'flex gap-1 overflow-x-auto shadow-[inset_0_-1px_0_var(--color-border)]';

export function tabClasses(selected: boolean, className?: string): string {
  return cn(
    'inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors focus-visible:rounded-t-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    selected
      ? 'border-primary text-primary'
      : 'border-transparent text-muted-foreground hover:border-border hover:text-foreground',
    className,
  );
}

/** A count beside a tab's label, such as the number of rentals overdue. */
export function tabCountClasses(selected: boolean): string {
  return cn(
    'rounded-full px-1.5 py-0.5 text-xs font-semibold leading-none tabular-nums',
    selected ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
  );
}
