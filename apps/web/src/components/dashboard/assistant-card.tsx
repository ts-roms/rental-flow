'use client';

import { AI_MESSAGE_MAX_LENGTH, type AiChatReply } from '@rentflow/types';
import { Badge, Button, Spinner } from '@rentflow/ui';
import { aiChatSchema } from '@rentflow/validation';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Bot, SendHorizontal, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { Fragment, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { CHAT_LIMIT } from '@/components/assistant/chat';
import { assistantErrorMessage } from '@/components/assistant/errors';
import { FactList, isAppPath } from '@/components/assistant/fact-list';
import { AnswerWaiting, QuestionBubble, QuestionChips } from '@/components/assistant/message';
import { useAsk } from '@/components/assistant/use-ask';
import { api } from '@/lib/api';
import { useAuth, useSession } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import { withQuery } from '@/lib/url-state';
import { CardLink, DashboardCard } from './dashboard-card';

const ASSISTANT_HREF = '/app/assistant';
/** Ready-made questions offered at a time, so the panel stays short. */
const CHIPS = 3;

/** An answer in brief: its text, the figures behind it, and where to look. */
function Answer({ reply }: { reply: AiChatReply }) {
  const { answer } = reply;
  const links = answer.links.filter((link) => isAppPath(link.href));
  return (
    <li className="flex items-start gap-2.5">
      <span
        aria-hidden="true"
        className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
      >
        <Bot className="size-4" />
      </span>
      <div className="flex min-w-0 max-w-full flex-col gap-2.5 rounded-2xl rounded-tl-md border border-border bg-card px-3.5 py-2.5 text-sm shadow-xs">
        <span className="sr-only">Answer: </span>
        {/* Plain text from the server: line breaks are kept, nothing is read as markup. */}
        <p className="whitespace-pre-wrap break-words leading-relaxed">{answer.content}</p>
        <FactList facts={answer.facts} />
        {links.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {links.map((link) => (
              <Button key={`${link.href}:${link.label}`} asChild variant="outline" size="sm">
                <Link href={link.href}>
                  {link.label}
                  <ArrowUpRight aria-hidden="true" />
                </Link>
              </Button>
            ))}
          </div>
        )}
      </div>
    </li>
  );
}

function Panel({ examples, builtIn }: { examples: string[]; builtIn: boolean }) {
  const ask = useAsk();
  const inputId = useId();
  const threadRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);
  // The questions asked from this panel, which together make one conversation.
  const [replies, setReplies] = useState<AiChatReply[]>([]);
  const last = replies[replies.length - 1];
  const conversationId = last?.conversation.id;

  useEffect(() => {
    const thread = threadRef.current;
    if (thread) thread.scrollTop = thread.scrollHeight;
  }, [replies.length, ask.isPending]);

  function send(text: string) {
    if (ask.isPending) return;
    const parsed = aiChatSchema.safeParse({ message: text, conversationId });
    if (!parsed.success) {
      setInvalid(parsed.error.issues[0]?.message ?? 'Write a question');
      return;
    }
    setInvalid(null);
    setDraft('');
    ask.mutate(parsed.data, {
      onSuccess: (reply) => setReplies((current) => [...current, reply]),
      // The question goes back in the box so it is not lost.
      onError: (_, input) => setDraft((current) => current || input.message),
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft.trim()) send(draft);
  }

  const chips = (last ? last.answer.suggestions : examples).slice(0, CHIPS);
  const started = replies.length > 0 || ask.isPending;

  return (
    <DashboardCard
      className="bg-linear-to-br from-primary/[0.07] to-accent/[0.05]"
      title="AI Assistant"
      icon={<Sparkles />}
      action={
        <div className="flex items-center gap-3">
          {builtIn && (
            <Badge
              variant="info"
              title="Answers are worked out from your records by built-in rules"
            >
              Built-in
            </Badge>
          )}
          <CardLink
            href={
              conversationId ? withQuery(ASSISTANT_HREF, { c: conversationId }) : ASSISTANT_HREF
            }
          >
            Open
          </CardLink>
        </div>
      }
    >
      <div className="flex flex-1 flex-col gap-3 px-5 pb-5">
        <div
          ref={threadRef}
          tabIndex={started ? 0 : undefined}
          role="log"
          aria-live="polite"
          aria-label="Questions and answers"
          className="max-h-80 overflow-y-auto rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {started ? (
            <ul className="flex flex-col gap-3 py-1">
              {replies.map((reply) => (
                <Fragment key={reply.answer.id}>
                  <QuestionBubble content={reply.question.content} />
                  <Answer reply={reply} />
                </Fragment>
              ))}
              {ask.isPending && ask.variables && (
                <>
                  <QuestionBubble content={ask.variables.message} waiting />
                  <AnswerWaiting />
                </>
              )}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              Ask about your own records. The assistant only reads: it never changes a booking,
              payment, price or stock.
            </p>
          )}
        </div>

        {chips.length > 0 && (
          <QuestionChips
            label={last ? 'Questions you could ask next' : 'Questions to try'}
            questions={chips}
            onAsk={send}
            disabled={ask.isPending}
            className="[&_button]:py-1 [&_button]:text-xs"
          />
        )}

        {(ask.isError || invalid) && (
          <p role="alert" className="text-sm text-destructive">
            {ask.isError ? assistantErrorMessage(ask.error, CHAT_LIMIT) : invalid}
          </p>
        )}

        <form onSubmit={submit} className="relative mt-auto">
          <label htmlFor={inputId} className="sr-only">
            Ask the assistant
          </label>
          <input
            id={inputId}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              if (invalid) setInvalid(null);
            }}
            maxLength={AI_MESSAGE_MAX_LENGTH}
            placeholder="Ask anything…"
            autoComplete="off"
            className="h-11 w-full rounded-xl border border-border bg-card pl-4 pr-13 text-sm shadow-xs placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
          />
          <Button
            type="submit"
            size="icon"
            aria-label="Ask"
            disabled={draft.trim().length === 0 || ask.isPending}
            className="absolute right-1.5 top-1/2 size-8 -translate-y-1/2"
          >
            {ask.isPending ? <Spinner /> : <SendHorizontal aria-hidden="true" />}
          </Button>
        </form>
      </div>
    </DashboardCard>
  );
}

/** Whether the plan and this person's roles include the assistant at all. */
export function useMayAskAssistant(): boolean {
  const { can } = useAuth();
  const { features } = useSession();
  return features.includes('ai_assistant') && can('ai.use');
}

/**
 * A short way into the assistant from the dashboard. Drawn only once the
 * assistant says it is switched on for this person; nothing stands in for it
 * otherwise.
 */
export function AssistantCard() {
  const allowed = useMayAskAssistant();
  const status = useQuery({
    queryKey: queryKeys.ai.status,
    queryFn: ({ signal }) => api.ai.status({ signal }),
    enabled: allowed,
  });
  if (!status.data?.enabled) return null;
  return <Panel examples={status.data.examples} builtIn={status.data.builtIn} />;
}
