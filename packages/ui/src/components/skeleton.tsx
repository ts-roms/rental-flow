import type { HTMLAttributes } from 'react';
import { cn } from '../lib/cn';

/** Placeholder block shown while content loads. Hidden from assistive technology. */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn('skeleton-sheen animate-shimmer rounded-md bg-muted', className)}
      {...props}
    />
  );
}
