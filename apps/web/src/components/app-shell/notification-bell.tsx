'use client';

import { Button, EmptyState, Spinner } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { Bell, BellOff } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { MessageList } from '@/components/notifications/message-list';
import { useStaffInbox } from '@/components/notifications/use-staff-inbox';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';

export const NOTIFICATIONS_HREF = '/app/notifications';

/** How many of the latest messages the panel under the bell shows. */
const LATEST = 8;
const LATEST_QUERY = { page: 1, pageSize: LATEST };

/** The bell in the top bar: how many messages are unread, and the latest of them on request. */
export function NotificationBell() {
  const { session } = useAuth();
  const pathname = usePathname();
  const panelId = useId();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // Remembering which page the panel was opened on closes it on any navigation.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const inbox = useStaffInbox();

  const summary = useQuery({
    queryKey: queryKeys.notifications.inboxSummary,
    queryFn: ({ signal }) => api.notifications.inbox.summary({ signal }),
    // Messages arrive at any time; the count follows without a reload.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const latest = useQuery({
    queryKey: queryKeys.notifications.inboxList(LATEST_QUERY),
    queryFn: ({ signal }) => api.notifications.inbox.list(LATEST_QUERY, { signal }),
    enabled: open,
    // Opening the panel always shows what is true now.
    staleTime: 0,
  });

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) {
        setOpenOn(null);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setOpenOn(null);
      trigger.current?.focus();
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const unread = summary.data?.unread ?? 0;
  const label =
    unread === 0
      ? 'Notifications'
      : `Notifications, ${unread.toLocaleString()} unread ${unread === 1 ? 'message' : 'messages'}`;

  return (
    <div ref={container} className="relative">
      <Button
        ref={trigger}
        variant="ghost"
        size="icon"
        className="relative"
        aria-label={label}
        title="Notifications"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpenOn(open ? null : pathname)}
      >
        <Bell aria-hidden="true" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-destructive px-1 py-0.5 text-center text-[0.625rem] font-semibold leading-none text-destructive-foreground ring-2 ring-card tabular-nums"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </Button>

      {open && (
        <section
          id={panelId}
          aria-label="Latest notifications"
          className="fixed inset-x-3 top-16 z-40 flex max-h-[min(32rem,calc(100dvh-5rem))] flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-raised animate-pop sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96"
        >
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
            <h2 className="text-sm font-semibold">Notifications</h2>
            <Button
              variant="ghost"
              size="sm"
              disabled={unread === 0 || inbox.markingAll}
              onClick={inbox.markAllRead}
            >
              {inbox.markingAll && <Spinner />}
              Mark all as read
            </Button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {latest.isPending ? (
              <RowsSkeleton label="Loading your notifications" rows={3} />
            ) : latest.isError ? (
              <ErrorState
                subject="your notifications"
                error={latest.error}
                onRetry={() => void latest.refetch()}
                retrying={latest.isFetching}
              />
            ) : latest.data.items.length === 0 ? (
              <EmptyState
                icon={<BellOff />}
                title="No notifications yet"
                description="New bookings, customer requests and other things that need you will show here."
              />
            ) : (
              <MessageList
                compact
                messages={latest.data.items}
                timezone={session?.tenant?.timezone}
                hasLink={inbox.hasLink}
                onOpen={(message) => {
                  // A message that leads nowhere is only marked as read; the list stays open.
                  if (inbox.hasLink(message)) setOpenOn(null);
                  inbox.open(message);
                }}
              />
            )}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-sm">
            <Link
              href={NOTIFICATIONS_HREF}
              onClick={() => setOpenOn(null)}
              className="rounded font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              See all
            </Link>
            <Link
              href={`${NOTIFICATIONS_HREF}?tab=preferences`}
              onClick={() => setOpenOn(null)}
              className="rounded text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              My preferences
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
