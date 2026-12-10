'use client';

import { Badge, Button, Card, EmptyState, Spinner } from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { BellOff } from 'lucide-react';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import { MessageList } from '@/components/notifications/message-list';
import { useStaffInbox } from '@/components/notifications/use-staff-inbox';
import { Switch } from '@/components/storefront-admin/switch';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import { parsePage } from '@/lib/url-state';

const PAGE_SIZE = 20;

/** The signed-in person's own messages, newest first. */
export function MessagesTab() {
  const { session } = useAuth();
  const { params, show } = useUrlView();
  const inbox = useStaffInbox();

  const page = parsePage(params.get('page'));
  const unreadOnly = params.get('unread') === '1';
  const go = (next: { page?: number; unreadOnly?: boolean }) =>
    show({
      page: next.page ?? 1,
      unread: (next.unreadOnly ?? unreadOnly) ? '1' : undefined,
    });

  const query = { page, pageSize: PAGE_SIZE, unread: unreadOnly ? true : undefined };
  const messages = useQuery({
    queryKey: queryKeys.notifications.inboxList(query),
    queryFn: ({ signal }) => api.notifications.inbox.list(query, { signal }),
    placeholderData: keepPreviousData,
  });
  const summary = useQuery({
    queryKey: queryKeys.notifications.inboxSummary,
    queryFn: ({ signal }) => api.notifications.inbox.summary({ signal }),
  });
  const unread = summary.data?.unread;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-border px-5 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <span className="flex items-center gap-2">
            <span className="text-muted-foreground">Unread:</span>
            {unread !== undefined ? (
              <Badge variant={unread > 0 ? 'info' : 'neutral'}>{unread.toLocaleString()}</Badge>
            ) : (
              <span className="text-muted-foreground">{summary.isError ? 'unknown' : '…'}</span>
            )}
          </span>
          <span className="flex items-center gap-2">
            <Switch
              label="Show unread messages only"
              checked={unreadOnly}
              onChange={(checked) => go({ unreadOnly: checked })}
            />
            {/* The switch carries its own name for assistive technology. */}
            <span aria-hidden="true">Unread only</span>
          </span>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={!unread || inbox.markingAll}
          onClick={inbox.markAllRead}
        >
          {inbox.markingAll && <Spinner />}
          Mark all as read
        </Button>
      </div>

      <PagedList
        query={messages}
        subject="your messages"
        onPageChange={(next) => go({ page: next })}
        empty={
          <EmptyState
            icon={<BellOff />}
            title={
              page > 1
                ? 'Nothing on this page'
                : unreadOnly
                  ? 'You have read everything'
                  : 'No messages yet'
            }
            description={
              page > 1
                ? undefined
                : unreadOnly
                  ? 'New messages show here until you open them or mark them as read.'
                  : 'New bookings, customer requests and other things that need you will show here.'
            }
            action={
              page > 1 ? (
                <Button variant="outline" onClick={() => go({ page: 1 })}>
                  Back to the first page
                </Button>
              ) : (
                unreadOnly && (
                  <Button variant="outline" onClick={() => go({ unreadOnly: false })}>
                    Show all messages
                  </Button>
                )
              )
            }
          />
        }
      >
        {(items, stale) => (
          <MessageList
            messages={items}
            stale={stale}
            timezone={session?.tenant?.timezone}
            hasLink={inbox.hasLink}
            onOpen={inbox.open}
            onMarkRead={inbox.markRead}
          />
        )}
      </PagedList>
    </Card>
  );
}
