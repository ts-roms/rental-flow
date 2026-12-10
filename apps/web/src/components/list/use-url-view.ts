'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { withQuery } from '@/lib/url-state';

/**
 * Keeps a list's page, search, filters, and sort in the query string, so the
 * view can be bookmarked, shared, and walked through with back and forward.
 */
export function useUrlView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return {
    params,
    show: (next: Record<string, string | number | undefined>) =>
      router.push(withQuery(pathname, next)),
  };
}
