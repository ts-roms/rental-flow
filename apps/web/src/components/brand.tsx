import { cn } from '@rentflow/ui';

/** The RentFlow mark: a tile with the initial. Decorative; the name beside it is the label. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-indigo-500 via-indigo-600 to-violet-600 text-lg font-black leading-none text-white shadow-sm ring-1 ring-inset ring-white/15',
        className,
      )}
    >
      R
    </span>
  );
}

/** The mark with the product name and a line saying which area this is. */
export function Brand({ subtitle, className }: { subtitle: string; className?: string }) {
  return (
    <span className={cn('flex min-w-0 items-center gap-3', className)}>
      <BrandMark />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate text-lg font-bold tracking-tight">RentFlow</span>
        <span className="truncate text-xs opacity-75">{subtitle}</span>
      </span>
    </span>
  );
}
