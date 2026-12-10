'use client';

import type { AiConversationDetail } from '@rentflow/types';
import type { AiChatInput } from '@rentflow/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { conversationListKey } from './conversation-list';
import { isAssistantOff } from './errors';

/**
 * Sends a question to the assistant. The exchange is added to the conversation
 * it belongs to, so it is there wherever that conversation is opened next.
 */
export function useAsk() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AiChatInput) => api.ai.chat(input),
    onSuccess: (reply, input) => {
      const key = queryKeys.ai.conversation(reply.conversation.id);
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
    },
    onError: (error) => {
      if (isAssistantOff(error)) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.ai.status });
      }
    },
  });
}
