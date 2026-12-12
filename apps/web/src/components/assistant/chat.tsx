'use client';

import type { AiStatus } from '@rentflow/types';
import { Badge, Card } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { AssistantAvatar } from './assistant-avatar';
import { ChatThread } from './chat-thread';
import { ConversationList } from './conversation-list';
import { useAssistantUrl } from './use-assistant-url';

export { CHAT_LIMIT } from './chat-thread';

/** The conversations on one side and the open one on the other. */
export function Chat({ status }: { status: AiStatus }) {
  const url = useAssistantUrl();
  // A conversation the first question just started, until the address names it.
  const [adopted, setAdopted] = useState<string | null>(null);
  if (url.c && adopted) setAdopted(null);
  const activeId = url.c ?? adopted ?? undefined;

  const conversation = useQuery({
    queryKey: queryKeys.ai.conversation(activeId ?? 'none'),
    queryFn: ({ signal }) => api.ai.conversations.get(activeId ?? '', { signal }),
    enabled: activeId !== undefined,
  });

  function open(id: string | undefined) {
    setAdopted(null);
    url.show({ c: id });
  }

  const title = activeId ? (conversation.data?.title ?? 'Conversation') : 'New conversation';

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <ConversationList
        activeId={activeId}
        onOpen={open}
        onDeleted={(id) => {
          if (id !== activeId) return;
          setAdopted(null);
          url.replace({ c: undefined });
        }}
      />

      <Card className="flex h-[calc(100dvh-14rem)] min-h-[34rem] min-w-0 flex-col overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3.5">
          <AssistantAvatar />
          <div className="flex min-w-0 flex-1 flex-col">
            <h2 className="truncate text-base font-semibold leading-tight">{title}</h2>
            <p className="text-xs text-muted-foreground">
              Reads your records. It never changes a booking, payment, price or stock.
            </p>
          </div>
          {status.builtIn && (
            <Badge
              variant="success"
              title="Answers are worked out from your records by built-in rules. Nothing is sent to an outside service."
            >
              <ShieldCheck aria-hidden="true" className="size-3.5" />
              Built-in rules, nothing sent out
            </Badge>
          )}
        </div>
        <ChatThread
          status={status}
          activeId={activeId}
          onStarted={(id) => {
            setAdopted(id);
            url.replace({ c: id });
          }}
          onNew={() => open(undefined)}
        />
      </Card>
    </div>
  );
}
