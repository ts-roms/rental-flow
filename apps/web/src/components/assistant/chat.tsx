'use client';

import type { AiConversationDetail, AiStatus } from '@rentflow/types';
import { Alert, Button, Card, EmptyState } from '@rentflow/ui';
import { aiChatSchema, type AiChatInput } from '@rentflow/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessagesSquare } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { Composer } from './composer';
import { ConversationList, conversationListKey } from './conversation-list';
import { assistantErrorMessage, isAssistantOff } from './errors';
import { AnswerBubble, AnswerWaiting, QuestionBubble, QuestionChips } from './message';
import { useAssistantUrl } from './use-assistant-url';

const CHAT_LIMIT = 'You can ask up to 30 questions a minute.';

/** The conversations on one side and the open one on the other. */
export function Chat({ status }: { status: AiStatus }) {
  const queryClient = useQueryClient();
  const url = useAssistantUrl();
  const [draft, setDraft] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);
  // A conversation the first question just started, until the address names it.
  const [adopted, setAdopted] = useState<string | null>(null);
  if (url.c && adopted) setAdopted(null);
  const activeId = url.c ?? adopted ?? undefined;

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(activeId);
  useEffect(() => {
    activeRef.current = activeId;
  }, [activeId]);

  const conversation = useQuery({
    queryKey: queryKeys.ai.conversation(activeId ?? 'none'),
    queryFn: ({ signal }) => api.ai.conversations.get(activeId ?? '', { signal }),
    enabled: activeId !== undefined,
  });

  const chat = useMutation({
    mutationFn: (input: AiChatInput) => api.ai.chat(input),
    onSuccess: (reply, input) => {
      const id = reply.conversation.id;
      const key = queryKeys.ai.conversation(id);
      const known = queryClient.getQueryData<AiConversationDetail>(key);
      if (known || !input.conversationId) {
        queryClient.setQueryData<AiConversationDetail>(key, {
          ...reply.conversation,
          messages: [...(known?.messages ?? []), reply.question, reply.answer],
        });
      } else {
        void queryClient.invalidateQueries({ queryKey: key });
      }
      void queryClient.invalidateQueries({ queryKey: conversationListKey });
      // A first question starts a conversation: name it in the address, unless the person has moved on.
      if (!input.conversationId && activeRef.current === undefined) {
        setAdopted(id);
        url.replace({ c: id });
      }
    },
    onError: (error, input) => {
      // The question goes back in the box so it is not lost.
      setDraft((current) => current || input.message);
      if (isAssistantOff(error)) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.ai.status });
      }
    },
  });

  // What the request in flight (or the one that failed) belongs to, to keep it out of other conversations.
  const mine = chat.variables?.conversationId === activeId;
  const waiting = chat.isPending && mine;
  const failed = chat.isError && mine;
  const messages = activeId ? (conversation.data?.messages ?? []) : [];
  const lastAnswerId = messages.findLast((message) => message.role === 'ASSISTANT')?.id;

  // The newest message stays in view.
  useEffect(() => {
    const thread = threadRef.current;
    if (thread) thread.scrollTop = thread.scrollHeight;
  }, [messages.length, waiting, activeId]);

  // The box is switched off while a question is on its way, which drops focus: give it back.
  const wasSending = useRef(false);
  useEffect(() => {
    if (wasSending.current && !chat.isPending) inputRef.current?.focus();
    wasSending.current = chat.isPending;
  }, [chat.isPending]);

  function ask(text: string) {
    if (chat.isPending) return;
    const parsed = aiChatSchema.safeParse({ message: text, conversationId: activeId });
    if (!parsed.success) {
      setInvalid(parsed.error.issues[0]?.message ?? 'Write a question');
      return;
    }
    setInvalid(null);
    setDraft('');
    chat.mutate(parsed.data);
  }

  function open(id: string | undefined) {
    setAdopted(null);
    setInvalid(null);
    if (!chat.isPending) chat.reset();
    url.show({ c: id });
    if (id === undefined) inputRef.current?.focus();
  }

  const title = activeId ? (conversation.data?.title ?? 'Conversation') : 'New conversation';

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <ConversationList
        activeId={activeId}
        onOpen={open}
        onDeleted={(id) => {
          if (id !== activeRef.current) return;
          setAdopted(null);
          url.replace({ c: undefined });
        }}
      />

      <Card className="flex min-w-0 flex-col">
        <div className="flex flex-col gap-1 border-b border-border px-5 py-3">
          <h2 className="truncate text-base font-semibold leading-tight">{title}</h2>
          {status.builtIn && (
            <p className="text-xs text-muted-foreground">
              Answers are worked out from your records by built-in rules. Nothing is sent to an
              outside service.
            </p>
          )}
        </div>

        <div
          ref={threadRef}
          tabIndex={0}
          role="log"
          aria-live="polite"
          aria-label="Questions and answers"
          className="h-[55dvh] min-h-80 overflow-y-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {activeId && conversation.isPending ? (
            <RowsSkeleton label="Loading the conversation" />
          ) : activeId && conversation.isError && !conversation.data ? (
            <div className="flex flex-col">
              <ErrorState
                error={conversation.error}
                onRetry={() => void conversation.refetch()}
                retrying={conversation.isFetching}
                subject="this conversation"
              />
              <div className="px-5 pb-5">
                <Button variant="outline" size="sm" onClick={() => open(undefined)}>
                  Start a new conversation
                </Button>
              </div>
            </div>
          ) : messages.length === 0 && !waiting ? (
            <EmptyState
              icon={<MessagesSquare />}
              title="Ask about your business"
              description={
                status.examples.length > 0
                  ? 'Write a question below, or start with one of these.'
                  : 'Write a question below.'
              }
              action={
                status.examples.length > 0 && (
                  <QuestionChips
                    label="Questions to try"
                    questions={status.examples}
                    onAsk={ask}
                    disabled={chat.isPending}
                    className="justify-center"
                  />
                )
              }
            />
          ) : (
            <ul className="flex flex-col gap-4 p-5">
              {messages.map((message) =>
                message.role === 'USER' ? (
                  <QuestionBubble key={message.id} content={message.content} />
                ) : (
                  <AnswerBubble
                    key={message.id}
                    message={message}
                    conversationId={activeId ?? ''}
                    latest={message.id === lastAnswerId && !waiting}
                    onAsk={ask}
                    asking={chat.isPending}
                  />
                ),
              )}
              {waiting && chat.variables && (
                <>
                  <QuestionBubble content={chat.variables.message} waiting />
                  <AnswerWaiting />
                </>
              )}
            </ul>
          )}
        </div>

        {(failed || invalid) && (
          <Alert
            variant="danger"
            className="mx-4 mb-3"
            title={failed ? 'Your question was not answered' : undefined}
          >
            {failed ? assistantErrorMessage(chat.error, CHAT_LIMIT) : invalid}
          </Alert>
        )}
        <Composer
          value={draft}
          onChange={(value) => {
            setDraft(value);
            if (invalid) setInvalid(null);
          }}
          onSend={() => ask(draft)}
          sending={chat.isPending}
          inputRef={inputRef}
        />
      </Card>
    </div>
  );
}
