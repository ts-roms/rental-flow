import type { BillingOverview } from '@rentflow/types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';

/**
 * A change to the subscription. Every one returns the new billing overview,
 * and may change what the session's plan allows.
 */
export function useBillingAction<TVariables = void>(
  action: (variables: TVariables) => Promise<BillingOverview>,
  onDone: (overview: BillingOverview, variables: TVariables) => void,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSuccess: async (overview, variables) => {
      queryClient.setQueryData(queryKeys.billing.overview, overview);
      onDone(overview, variables);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.billing.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.me }),
      ]);
    },
  });
}
