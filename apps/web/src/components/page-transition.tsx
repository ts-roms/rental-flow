'use client';

import { cn } from '@rentflow/ui';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/**
 * Eases a page in when the address changes. Keyed by the path, so moving
 * between pages plays it and changing a filter or tab on one page does not.
 */
export function PageTransition({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  return (
    <div key={pathname} className={cn('animate-enter', className)}>
      {children}
    </div>
  );
}
