'use client';

import type { InboxNotification, InboxSummary } from '@rentflow/types';
import { Button, Card, EmptyState, Spinner, useToast } from '@rentflow/ui';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellOff } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import { MessageList } from '@/components/notifications/message-list';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { safeStorePath } from '@/lib/store';
import { portalKeys } from '@/lib/store-keys';
import { parsePage } from '@/lib/url-state';
import { useStore } from './store-context';

const PAGE_SIZE = 10;

/** How many of the customer's messages are unread. Shared by the account menu and this page. */
export function usePortalUnread() {
  const { slug } = useStore();
  return useQuery({
    queryKey: portalKeys.notificationSummary(slug),
    queryFn: ({ signal }) => api.portal(slug).notifications.summary({ signal }),
    // Messages arrive at any time; the count follows without a reload.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}

export function AccountNotifications() {
  const { slug, info, href } = useStore();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { params, show } = useUrlView();
  const page = parsePage(params.get('page'));

  const messages = useQuery({
    queryKey: portalKeys.notifications(slug, { page }),
    queryFn: ({ signal }) =>
      api.portal(slug).notifications.list({ page, pageSize: PAGE_SIZE }, { signal }),
    placeholderData: keepPreviousData,
  });
  const unread = usePortalUnread().data?.unread;

  const settled = (summary: InboxSummary) => {
    queryClient.setQueryData(portalKeys.notificationSummary(slug), summary);
    void queryClient.invalidateQueries({ queryKey: portalKeys.notificationLists(slug) });
  };
  const failed = (error: unknown) =>
    toast({
      variant: 'error',
      title: 'The messages could not be marked as read',
      description: errorMessage(error),
    });
  const read = useMutation({
    mutationFn: (id: string) => api.portal(slug).notifications.read(id),
    onSuccess: settled,
    onError: failed,
  });
  const readAll = useMutation({
    mutationFn: () => api.portal(slug).notifications.readAll(),
    onSuccess: settled,
    onError: failed,
  });

  /** Where a message leads inside this store, or null. Links to anywhere else are not followed. */
  const destination = (message: InboxNotification): string | null =>
    safeStorePath(slug, message.link, '') || null;

  function open(message: InboxNotification) {
    if (message.readAt === null) read.mutate(message.id);
    const inner = destination(message);
    if (inner) router.push(href(inner));
  }

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-xl font-semibold tracking-tight">Your notifications</h1>
          <p className="text-sm text-muted-foreground">
            Messages from {info.name} about your bookings, payments and rentals. You can choose
            which reminders you get on your{' '}
            <TextLink href={href('/account/profile')}>profile</TextLink>.
          </p>
        </div>
        <Button
          variant="outline"
          disabled={!unread || readAll.isPending}
          onClick={() => readAll.mutate()}
        >
          {readAll.isPending && <Spinner />}
          Mark all as read
        </Button>
      </div>

      <Card>
        <PagedList
          query={messages}
          subject="your notifications"
          onPageChange={(next) => show({ page: next })}
          empty={
            <EmptyState
              icon={<BellOff />}
              title={page > 1 ? 'Nothing on this page' : 'No notifications yet'}
              description={
                page > 1
                  ? undefined
                  : `When ${info.name} confirms a booking, receives a payment or answers a request, the message shows here.`
              }
              action={
                page > 1 && (
                  <Button variant="outline" onClick={() => show({})}>
                    Back to the first page
                  </Button>
                )
              }
            />
          }
        >
          {(items, stale) => (
            <MessageList
              messages={items}
              stale={stale}
              timezone={info.timezone}
              hasLink={(message) => destination(message) !== null}
              onOpen={open}
              onMarkRead={(message) => read.mutate(message.id)}
            />
          )}
        </PagedList>
      </Card>
    </>
  );
}
