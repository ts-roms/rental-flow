'use client';

import type { InboxNotification } from '@rentflow/types';
import { Button, cn } from '@rentflow/ui';
import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatDateTime } from '@/lib/format';
import { relativeTime, useNow } from './relative-time';

interface MessageListProps {
  messages: InboxNotification[];
  /** The time zone full dates are shown in when hovering over "2 hours ago". */
  timezone: string | undefined;
  /** True while a newer page loads behind the one shown. */
  stale?: boolean;
  /** Shows two lines of each message instead of all of it, for the short list under the bell. */
  compact?: boolean;
  /** Whether the message leads somewhere when opened. */
  hasLink: (message: InboxNotification) => boolean;
  /** Opening a message marks it as read and follows its link, when it has one. */
  onOpen: (message: InboxNotification) => void;
  /** Adds a "Mark as read" button to unread messages. */
  onMarkRead?: (message: InboxNotification) => void;
  /** Blocks the buttons while a change is being saved. */
  disabled?: boolean;
}

/** A person's messages, newest first, with unread ones marked. */
export function MessageList({
  messages,
  timezone,
  stale = false,
  compact = false,
  hasLink,
  onOpen,
  onMarkRead,
  disabled = false,
}: MessageListProps) {
  const now = useNow();

  return (
    <ul className={cn('flex flex-col divide-y divide-border', stale && 'opacity-60')}>
      {messages.map((message) => {
        const unread = message.readAt === null;
        const leads = hasLink(message);
        const padding = compact ? 'px-4 py-3' : 'px-5 py-4';

        const content: ReactNode = (
          <>
            <span
              aria-hidden="true"
              className={cn(
                'mt-1.5 size-2 shrink-0 rounded-full',
                unread ? 'bg-primary' : 'bg-transparent',
              )}
            />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span
                className={cn(
                  'break-words text-sm',
                  unread ? 'font-semibold text-foreground' : 'font-medium text-foreground',
                )}
              >
                {unread && <span className="sr-only">Unread: </span>}
                {message.subject}
              </span>
              <span
                className={cn(
                  'whitespace-pre-line break-words text-sm text-muted-foreground',
                  compact && 'line-clamp-2',
                )}
              >
                {message.body}
              </span>
              <time
                dateTime={message.createdAt}
                title={formatDateTime(message.createdAt, timezone)}
                className="text-xs text-muted-foreground"
              >
                {relativeTime(message.createdAt, now)}
              </time>
            </span>
            {leads && (
              <ChevronRight
                aria-hidden="true"
                className="mt-1 size-4 shrink-0 text-muted-foreground"
              />
            )}
          </>
        );

        return (
          <li
            key={message.id}
            // On a phone the "Mark as read" button sits under the message instead of squeezing it.
            className={cn('flex flex-col sm:flex-row sm:items-start', unread && 'bg-primary/5')}
          >
            {unread || leads ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onOpen(message)}
                className={cn(
                  'flex min-w-0 flex-1 items-start gap-3 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed',
                  padding,
                )}
              >
                {content}
                <span className="sr-only">
                  {leads ? '. Opens what this message is about.' : '. Marks this message as read.'}
                </span>
              </button>
            ) : (
              <div className={cn('flex min-w-0 flex-1 items-start gap-3', padding)}>{content}</div>
            )}
            {onMarkRead && unread && (
              <Button
                variant="ghost"
                size="sm"
                className="mb-3 ml-10 shrink-0 self-start sm:m-3 sm:ml-0"
                disabled={disabled}
                aria-label={`Mark as read: ${message.subject}`}
                onClick={() => onMarkRead(message)}
              >
                Mark as read
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
