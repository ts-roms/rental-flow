'use client';

import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';

/**
 * Refreshes everything that shows money after a payment, refund, or deposit
 * change: the booking and its balance, the rental and its hand-over
 * readiness, the payment and refund lists, and the finance reports.
 */
export function useFinanceChanged() {
  const queryClient = useQueryClient();
  return () => {
    // The booking's balance lives under the bookings, readiness under the rentals.
    void queryClient.invalidateQueries({ queryKey: queryKeys.bookings.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.rentals.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.payments.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.finance.all });
  };
}
