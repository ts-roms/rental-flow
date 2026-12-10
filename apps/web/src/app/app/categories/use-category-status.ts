'use client';

import type { CatalogStatus, CategoryInfo } from '@rentflow/types';
import { useToast } from '@rentflow/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';

/** Archives or restores a category. Both are reversible, so neither asks first. */
export function useCategoryStatus() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: ({ category, status }: { category: CategoryInfo; status: CatalogStatus }) =>
      api.categories.updateStatus(category.id, { status }),
    onSuccess: async (saved, { status }) => {
      toast({
        title: status === 'ARCHIVED' ? 'Category archived' : 'Category restored',
        description: saved.name,
      });
      queryClient.setQueryData(queryKeys.catalog.category(saved.id), saved);
      await queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
    },
    onError: (error, { status }) =>
      toast({
        variant: 'error',
        title:
          status === 'ARCHIVED'
            ? 'Could not archive the category'
            : 'Could not restore the category',
        description: errorMessage(error),
      }),
  });
}
