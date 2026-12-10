'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { parseChoice, parseId, withQuery } from '@/lib/url-state';

export const ASSISTANT_TABS = ['chat', 'suggestions'] as const;
export type AssistantTab = (typeof ASSISTANT_TABS)[number];

export const SUGGESTION_STATUSES = ['OPEN', 'DONE', 'DISMISSED'] as const;
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

interface AssistantView {
  tab: AssistantTab;
  /** The open conversation. */
  c: string | undefined;
  status: SuggestionStatus;
}

/**
 * Keeps the open tab, the open conversation and the suggestion filter in the
 * query string. Changing one keeps the others, so the conversation is still
 * open after a look at the suggestions.
 */
export function useAssistantUrl() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view: AssistantView = {
    tab: parseChoice(params.get('tab'), ASSISTANT_TABS) ?? 'chat',
    c: parseId(params.get('c')),
    status: parseChoice(params.get('status'), SUGGESTION_STATUSES) ?? 'OPEN',
  };

  function href(next: Partial<AssistantView>): string {
    const merged = { ...view, ...next };
    return withQuery(pathname, {
      tab: merged.tab === 'chat' ? undefined : merged.tab,
      c: merged.c,
      status: merged.status === 'OPEN' ? undefined : merged.status,
    });
  }

  return {
    ...view,
    show: (next: Partial<AssistantView>) => router.push(href(next)),
    /** Changes the address without adding a step to go back through. */
    replace: (next: Partial<AssistantView>) => router.replace(href(next), { scroll: false }),
  };
}
