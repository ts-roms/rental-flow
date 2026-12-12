'use client';

import type { AiConversationSummary } from '@rentflow/types';
import { Button, Card, ConfirmDialog, Skeleton, Spinner, cn, useToast } from '@rentflow/ui';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { relativeTime, useNow } from '@/components/notifications/relative-time';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';

const STEP = 30;
/** The most the API returns in one page. */
const MOST = 100;

const GROUPS = ['Today', 'Yesterday', 'Previous 7 days', 'Older'] as const;

/** Which heading a conversation goes under, by when it was last added to, in local time. */
function groupOf(updatedAt: string, now: number): (typeof GROUPS)[number] {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const at = Date.parse(updatedAt);
  const day = 86_400_000;
  if (at >= startOfToday.getTime()) return 'Today';
  if (at >= startOfToday.getTime() - day) return 'Yesterday';
  if (at >= startOfToday.getTime() - 7 * day) return 'Previous 7 days';
  return 'Older';
}

/** Every query for the list of conversations, without the conversations themselves. */
export const conversationListKey = [...queryKeys.ai.conversations, 'list'] as const;

interface ConversationListProps {
  activeId: string | undefined;
  /** Opens a conversation, or a new one when no id is given. */
  onOpen: (id: string | undefined) => void;
  /** Called after a conversation is deleted. */
  onDeleted: (id: string) => void;
}

/** The signed-in person's own conversations, newest first. Nobody else sees them. */
export function ConversationList({ activeId, onOpen, onDeleted }: ConversationListProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const now = useNow();
  const bodyId = useId();
  // On a small screen the list is folded away until asked for.
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(STEP);
  const [deleting, setDeleting] = useState<AiConversationSummary | null>(null);

  const list = useQuery({
    queryKey: [...conversationListKey, limit],
    queryFn: ({ signal }) => api.ai.conversations.list({ page: 1, pageSize: limit }, { signal }),
    placeholderData: keepPreviousData,
  });

  const remove = useMutation({
    mutationFn: (conversation: AiConversationSummary) =>
      api.ai.conversations.remove(conversation.id),
    onSuccess: async (_result, conversation) => {
      setDeleting(null);
      toast({ title: 'Conversation deleted', description: conversation.title });
      onDeleted(conversation.id);
      queryClient.removeQueries({ queryKey: queryKeys.ai.conversation(conversation.id) });
      await queryClient.invalidateQueries({ queryKey: conversationListKey });
    },
  });

  function open(id: string | undefined) {
    setExpanded(false);
    onOpen(id);
  }

  const items = list.data?.items ?? [];
  const total = list.data?.pagination.total ?? 0;

  return (
    <Card className="flex flex-col self-start overflow-hidden rounded-2xl lg:sticky lg:top-20">
      <div className="flex flex-col gap-2 p-3">
        <Button className="w-full" onClick={() => open(undefined)}>
          <Plus aria-hidden="true" />
          New conversation
        </Button>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() => setExpanded((open) => !open)}
          className="flex items-center gap-1.5 rounded px-2 py-1 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
        >
          <ChevronDown
            aria-hidden="true"
            className={cn('size-4 transition-transform', expanded && 'rotate-180')}
          />
          Your conversations
          {total > 0 && <span className="font-normal text-muted-foreground">({total})</span>}
        </button>
        <h2 className="hidden px-2 pt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground lg:block">
          Your conversations
        </h2>
      </div>

      <div
        id={bodyId}
        className={cn('border-t border-border', expanded ? 'block' : 'hidden', 'lg:block')}
      >
        {list.isPending ? (
          <div
            role="status"
            aria-label="Loading your conversations"
            className="flex flex-col gap-2 p-3"
          >
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-10 w-full" />
            ))}
          </div>
        ) : list.isError && !list.data ? (
          <div className="flex flex-col items-start gap-2 p-4 text-sm">
            <p role="alert" className="text-destructive">
              We could not load your conversations. {errorMessage(list.error)}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void list.refetch()}
              disabled={list.isFetching}
            >
              {list.isFetching && <Spinner />}
              Retry
            </Button>
          </div>
        ) : items.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">
            No conversations yet. Ask a question to start one. Only you can see yours.
          </p>
        ) : (
          <>
            <div className="flex max-h-[calc(100dvh-20rem)] min-h-40 flex-col gap-3 overflow-y-auto p-2">
              {GROUPS.map((name) => ({
                name,
                items: items.filter((item) => groupOf(item.updatedAt, now) === name),
              }))
                .filter((group) => group.items.length > 0)
                .map((group) => (
                  <section key={group.name} aria-label={group.name}>
                    <h3 className="px-3 pb-1 text-[0.6875rem] font-medium text-muted-foreground">
                      {group.name}
                    </h3>
                    <ul className="flex flex-col gap-0.5">
                      {group.items.map((conversation) => {
                        const active = conversation.id === activeId;
                        return (
                          <li
                            key={conversation.id}
                            className={cn(
                              'flex items-center gap-1 rounded-lg',
                              active ? 'bg-primary/10' : 'hover:bg-muted',
                            )}
                          >
                            <button
                              type="button"
                              aria-current={active ? 'true' : undefined}
                              onClick={() => open(conversation.id)}
                              className="flex min-w-0 flex-1 flex-col rounded-lg px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <span
                                className={cn(
                                  'truncate text-sm font-medium',
                                  active && 'text-primary',
                                )}
                              >
                                {conversation.title}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {relativeTime(conversation.updatedAt, now)}
                              </span>
                            </button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="mr-1 px-2 text-muted-foreground hover:text-destructive"
                              aria-label={`Delete conversation: ${conversation.title}`}
                              onClick={() => {
                                remove.reset();
                                setDeleting(conversation);
                              }}
                            >
                              <Trash2 aria-hidden="true" />
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
            </div>
            {total > items.length && limit < MOST && (
              <div className="border-t border-border p-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  disabled={list.isFetching}
                  onClick={() => setLimit((current) => Math.min(current + STEP, MOST))}
                >
                  {list.isFetching && <Spinner />}
                  Show older conversations
                </Button>
              </div>
            )}
            {total > items.length && limit >= MOST && (
              <p className="border-t border-border p-3 text-xs text-muted-foreground">
                Showing your {MOST} latest conversations of {total.toLocaleString()}. Delete some to
                reach older ones.
              </p>
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={deleting !== null}
        title="Delete this conversation?"
        description={
          <>
            <span className="font-medium text-foreground">{deleting?.title}</span> and its questions
            and answers will be deleted. This cannot be undone. Your business records are not
            affected.
          </>
        }
        confirmLabel="Delete conversation"
        destructive
        pending={remove.isPending}
        error={remove.isError ? errorMessage(remove.error) : undefined}
        onConfirm={() => deleting && remove.mutate(deleting)}
        onCancel={() => setDeleting(null)}
      />
    </Card>
  );
}
