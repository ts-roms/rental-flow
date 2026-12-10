'use client';

import { ConfirmDialog, useToast } from '@rentflow/ui';
import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';

interface ConfirmActionProps<T> {
  /** The record the action applies to. Null keeps the dialog closed. */
  target: T | null;
  onClose: () => void;
  title: string;
  description: (target: T) => ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  action: (target: T) => Promise<unknown>;
  /** The toast shown once the action succeeded. */
  success: (target: T) => { title: string; description?: string };
  /** Runs after success and before lists refresh, for example to leave a deleted record's page. */
  onSuccess?: (target: T) => void;
  /** The queries to refresh afterwards. Defaults to the catalogue and inventory. */
  invalidate?: QueryKey;
}

/**
 * Asks before a catalogue or inventory change that cannot simply be undone,
 * runs it, and shows the API's own explanation inside the dialog when it is
 * refused (for example because the record is still in use).
 */
export function ConfirmAction<T>({
  target,
  onClose,
  title,
  description,
  confirmLabel,
  destructive = true,
  action,
  success,
  onSuccess,
  invalidate = queryKeys.catalog.all,
}: ConfirmActionProps<T>) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const run = useMutation({
    mutationFn: action,
    onSuccess: async (_result, subject) => {
      toast(success(subject));
      onClose();
      onSuccess?.(subject);
      await queryClient.invalidateQueries({ queryKey: invalidate });
    },
  });

  function close() {
    onClose();
    run.reset();
  }

  return (
    <ConfirmDialog
      open={target !== null}
      destructive={destructive}
      title={title}
      description={target ? description(target) : ''}
      confirmLabel={confirmLabel}
      pending={run.isPending}
      error={run.isError ? errorMessage(run.error) : undefined}
      onCancel={close}
      onConfirm={() => {
        if (target) run.mutate(target);
      }}
    />
  );
}
