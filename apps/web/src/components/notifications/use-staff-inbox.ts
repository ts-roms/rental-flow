'use client';

import type { InboxNotification, InboxSummary } from '@rentflow/types';
import { useToast } from '@rentflow/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { safeAppLink } from './labels';

/**
 * What can be done with a staff member's own messages. Every change updates
 * the unread count under the bell and reloads the lists.
 */
export function useStaffInbox() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { toast } = useToast();

  const settled = (summary: InboxSummary) => {
    queryClient.setQueryData(queryKeys.notifications.inboxSummary, summary);
    void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.inboxLists });
  };
  const failed = (error: unknown) =>
    toast({
      variant: 'error',
      title: 'The messages could not be marked as read',
      description: errorMessage(error),
    });

  const read = useMutation({
    mutationFn: (id: string) => api.notifications.inbox.read(id),
    onSuccess: settled,
    onError: failed,
  });
  const readAll = useMutation({
    mutationFn: () => api.notifications.inbox.readAll(),
    onSuccess: settled,
    onError: failed,
  });

  return {
    hasLink: (message: InboxNotification) => safeAppLink(message.link) !== null,
    markRead: (message: InboxNotification) => read.mutate(message.id),
    /** Marks the message as read and goes where it points, when it points somewhere. */
    open: (message: InboxNotification) => {
      if (message.readAt === null) read.mutate(message.id);
      const link = safeAppLink(message.link);
      if (link) router.push(link);
    },
    markAllRead: () => readAll.mutate(),
    markingAll: readAll.isPending,
  };
}
