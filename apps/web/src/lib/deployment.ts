'use client';

import type { DeploymentMode } from '@rentflow/types';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';

/**
 * Hosted service or a self-hosted installation. Undefined until known.
 *
 * Signed-in pages read it from the session; pages for visitors ask the API.
 * It only decides what the screens offer - the API refuses what does not
 * belong to the mode it runs in, whatever a screen shows.
 */
export function useDeploymentMode(): DeploymentMode | undefined {
  const { session } = useAuth();
  const fromSession = session?.deployment.mode;
  const asked = useQuery({
    queryKey: queryKeys.deployment,
    queryFn: ({ signal }) => api.deployment({ signal }),
    enabled: fromSession === undefined,
    staleTime: Infinity,
  });
  return fromSession ?? asked.data?.mode;
}

export function useOnPremises(): boolean {
  return useDeploymentMode() === 'onprem';
}
