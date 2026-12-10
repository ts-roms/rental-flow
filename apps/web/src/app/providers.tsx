'use client';

import { ApiError } from '@rentflow/sdk';
import { ToastProvider } from '@rentflow/ui';
import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { AuthProvider } from '@/lib/auth';
import { AppQueryClient } from '@/lib/query-client';
import { followDeviceTheme } from '@/lib/theme';

/** One retry for transport and server failures. A 4xx answer will not change by asking again. */
function shouldRetry(failureCount: number, error: unknown): boolean {
  const refused = error instanceof ApiError && error.status >= 400 && error.status < 500;
  return !refused && failureCount < 1;
}

export function Providers({ children }: { children: ReactNode }) {
  // One client per browser session; created lazily so it is never shared between requests.
  const [queryClient] = useState(
    () =>
      new AppQueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, retry: shouldRetry, refetchOnWindowFocus: false },
        },
      }),
  );
  // With no theme chosen, a change of the device's setting shows at once.
  useEffect(followDeviceTheme, []);
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ToastProvider>{children}</ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
