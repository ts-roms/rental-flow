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
    <Card className="flex flex-col self-start">
      <div className="flex items-center justify-between gap-2 p-3">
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
        <h2 className="hidden px-2 text-sm font-semibold lg:block">Your conversations</h2>
        <Button variant="outline" size="sm" onClick={() => open(undefined)}>
          <Plus aria-hidden="true" />
          New conversation
        </Button>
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
            <ul className="flex max-h-[28rem] flex-col gap-0.5 overflow-y-auto p-2">
              {items.map((conversation) => {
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
                        className={cn('truncate text-sm font-medium', active && 'text-primary')}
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
