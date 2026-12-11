import { Skeleton, Spinner } from '@rentflow/ui';

/**
 * Placeholders shown while a page is on its way: the shape of what is coming,
 * so the layout does not jump when it arrives. Each says what is loading to
 * assistive technology once, on its outer element.
 */

/** A staff or admin page: a heading, then a card of rows. */
export function PageSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading the page" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-full max-w-md" />
      </div>
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 shadow-card">
        <div className="flex flex-wrap gap-3">
          <Skeleton className="h-9 w-full max-w-xs" />
          <Skeleton className="h-9 w-28" />
        </div>
        {Array.from({ length: rows }, (_, index) => (
          <Skeleton key={index} className="h-10 w-full" />
        ))}
      </div>
    </div>
  );
}

/** A page of the public site: a heading, then a grid of cards. */
export function StorePageSkeleton({ cards = 6 }: { cards?: number }) {
  return (
    <div role="status" aria-label="Loading the page" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-4 w-full max-w-sm" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: cards }, (_, index) => (
          <div
            key={index}
            className="flex flex-col gap-3 overflow-hidden rounded-2xl border border-border bg-card p-3"
          >
            <Skeleton className="aspect-[4/3] w-full rounded-xl" />
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** A sign-in style form: a title, fields and a button. */
export function FormSkeleton({ fields = 2 }: { fields?: number }) {
  return (
    <div role="status" aria-label="Loading the form" className="flex w-full flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
      {Array.from({ length: fields }, (_, index) => (
        <div key={index} className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-9 w-full" />
        </div>
      ))}
      <Skeleton className="h-9 w-full" />
    </div>
  );
}

/** For a spot too small or too unknown for a shaped placeholder. */
export function LoadingSpinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex min-h-40 items-center justify-center text-muted-foreground">
      <Spinner label={label} className="size-6" />
    </div>
  );
}
