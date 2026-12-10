'use client';

import type { BranchInfo } from '@rentflow/types';
import { useAuth } from '@/lib/auth';
import { useBranches } from '@/lib/queries';

const NONE: readonly BranchInfo[] = [];

/**
 * The branches this member may choose in a form: active ones among those the
 * API lets them use. Empty when they may not read branches at all.
 */
export function useActiveBranches(): { branches: readonly BranchInfo[]; ready: boolean } {
  const { can } = useAuth();
  const allowed = can('branches.read');
  const query = useBranches({ enabled: allowed });
  return {
    branches: query.data?.filter((branch) => branch.status === 'ACTIVE') ?? NONE,
    ready: !allowed || !query.isPending,
  };
}

/** Options for a branch filter: every branch the member may see, active or not. */
export function useBranchFilterOptions(): { value: string; label: string }[] {
  const { can } = useAuth();
  const query = useBranches({ enabled: can('branches.read') });
  return (query.data ?? []).map((branch) => ({ value: branch.id, label: branch.name }));
}
