'use client';

import type { RentalDetail } from '@rentflow/types';
import { useToast } from '@rentflow/ui';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';

/**
 * Stores a rental the API sent back after a change and refreshes everything
 * that shows it: the rental desk, its booking, and the units it holds.
 */
export function useRentalSaved() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  return (title: string, saved: RentalDetail, { units = false }: { units?: boolean } = {}) => {
    toast({ title, description: saved.booking.reference });
    queryClient.setQueryData(queryKeys.rentals.detail(saved.id), saved);
    void queryClient.invalidateQueries({ queryKey: queryKeys.rentals.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.bookings.all });
    // Handing over and taking back change what assets and stock are doing.
    if (units) void queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
  };
}
