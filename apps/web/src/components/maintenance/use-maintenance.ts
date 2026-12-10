'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useAuth } from '@/lib/auth';
import { useBranches } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';

/**
 * Refreshes everything that shows maintenance after a change. Work that takes
 * a unit out of service also holds its time in the calendar, so availability
 * follows. Pass `units` when the unit's own status may have changed (work
 * started, completed, or cancelled).
 */
export function useMaintenanceChanged() {
  const queryClient = useQueryClient();
  return useCallback(
    ({ units = false, calendar = true }: { units?: boolean; calendar?: boolean } = {}) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.maintenance.all });
      // Availability, the timeline, and blocks all live under the bookings.
      if (calendar) void queryClient.invalidateQueries({ queryKey: queryKeys.bookings.all });
      // Asset and resource pages, and the lists that show their status.
      if (units) void queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
    },
    [queryClient],
  );
}

/**
 * The time zone of a branch, for showing and entering times as a clock at the
 * branch shows them. Falls back to the business's own time zone when the
 * branch is unknown or the member may not read branches.
 */
export function useBranchTimezone(): (branchId: string | undefined) => string | undefined {
  const { can, session } = useAuth();
  const branches = useBranches({ enabled: can('branches.read') });
  const fallback = session?.tenant?.timezone;
  const list = branches.data;
  return useCallback(
    (branchId) =>
      (branchId && list?.find((branch) => branch.id === branchId)?.timezone) || fallback,
    [list, fallback],
  );
}
