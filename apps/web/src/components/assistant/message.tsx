'use client';

import { AI_INTENTS, type AiConversationDetail, type AiMessageInfo } from '@rentflow/types';
import { Button, Input, Spinner, cn } from '@rentflow/ui';
import type { AiFeedbackBody } from '@rentflow/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, ThumbsDown, ThumbsUp } from 'lucide-react';
import Link from 'next/link';
import { useId, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { AssistantAvatar } from './assistant-avatar';
import { FactList, isAppPath } from './fact-list';

const COMMENT_MAX_LENGTH = 500;

/** A question, shown on the right. `waiting` marks one that has been sent but not yet answered. */
export function QuestionBubble({
  content,
  waiting = false,
}: {
  content: string;
  waiting?: boolean;
}) {
  return (
    <li className="flex justify-end">
      <div
        className={cn(
          'max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground shadow-sm',
          waiting && 'opacity-70',
        )}
      >
        <span className="sr-only">You asked: </span>
        {content}
      </div>
    </li>
  );
}

/** Shown in the place of an answer while one is being worked out. */
export function AnswerWaiting() {
  return (
    <li className="flex items-start justify-start gap-2.5">
      <AssistantAvatar size="sm" />
      <div
        role="status"
        className="flex items-center gap-2 rounded-2xl rounded-tl-md border border-border bg-muted/50 px-4 py-2.5 text-sm text-muted-foreground"
      >
        <Spinner />
        Looking through your records…
      </div>
    </li>
  );
}

/** What kind of question the answer took it to be, and what worked the answer out. */
function caption(message: AiMessageInfo): string {
  const parts: string[] = [];
  if (message.intent) parts.push(AI_INTENTS[message.intent]);
  if (message.provider) {
    parts.push(message.provider === 'heuristic' ? 'built-in rules' : message.provider);
  }
  return parts.join(' · ');
}

function Feedback({ message, conversationId }: { message: AiMessageInfo; conversationId: string }) {
  const queryClient = useQueryClient();
  const commentId = useId();
  const [commenting, setCommenting] = useState(false);
  const [comment, setComment] = useState('');
  const [commentSaved, setCommentSaved] = useState(false);

  const rate = useMutation({
    mutationFn: (body: AiFeedbackBody) => api.ai.feedback(message.id, body),
    onSuccess: (saved, body) => {
      queryClient.setQueryData<AiConversationDetail>(
        queryKeys.ai.conversation(conversationId),
        (current) =>
          current && {
            ...current,
            messages: current.messages.map((item) => (item.id === saved.id ? saved : item)),
          },
      );
      if (body.comment) {
        setCommenting(false);
        setComment('');
        setCommentSaved(true);
      }
    },
  });

  function markHelpful() {
    setCommenting(false);
    setCommentSaved(false);
    if (message.feedback !== 'HELPFUL') rate.mutate({ rating: 'HELPFUL' });
  }

  function markNotHelpful() {
    setCommentSaved(false);
    if (message.feedback === 'NOT_HELPFUL') {
      // Already rated: the button opens and closes the comment field.
      setCommenting((open) => !open);
      return;
    }
    setCommenting(true);
    rate.mutate({ rating: 'NOT_HELPFUL' });
  }

  function saveComment(event: FormEvent) {
    event.preventDefault();
    const text = comment.trim();
    if (!text) {
      setCommenting(false);
      return;
    }
    rate.mutate({ rating: 'NOT_HELPFUL', comment: text });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          className={cn('px-2', message.feedback === 'HELPFUL' && 'bg-primary/10 text-primary')}
          aria-label="This answer helped"
          aria-pressed={message.feedback === 'HELPFUL'}
          disabled={rate.isPending}
          onClick={markHelpful}
        >
          <ThumbsUp aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            'px-2',
            message.feedback === 'NOT_HELPFUL' && 'bg-destructive/10 text-destructive',
          )}
          aria-label="This answer did not help"
          aria-pressed={message.feedback === 'NOT_HELPFUL'}
          aria-expanded={commenting}
          disabled={rate.isPending}
          onClick={markNotHelpful}
        >
          <ThumbsDown aria-hidden="true" />
        </Button>
        <span role="status" className="text-xs text-muted-foreground">
          {commentSaved && 'Comment saved. Thank you.'}
        </span>
      </div>
      {commenting && (
        <form onSubmit={saveComment} className="flex flex-wrap items-center gap-2">
          <label htmlFor={commentId} className="sr-only">
            What was wrong or missing (optional)
          </label>
          <Input
            id={commentId}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            maxLength={COMMENT_MAX_LENGTH}
            placeholder="What was wrong or missing (optional)"
            autoFocus
            className="h-8 min-w-0 flex-1 basis-48"
          />
          <Button type="submit" variant="outline" size="sm" disabled={rate.isPending}>
            Save comment
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setCommenting(false);
              setComment('');
            }}
          >
            Skip
          </Button>
        </form>
      )}
      {rate.isError && (
        <p role="alert" className="text-xs text-destructive">
          Your rating was not saved. {errorMessage(rate.error)}
        </p>
      )}
    </div>
  );
}

interface AnswerBubbleProps {
  message: AiMessageInfo;
  conversationId: string;
  /** Follow-up questions are offered under the newest answer only. */
  latest: boolean;
  onAsk: (question: string) => void;
  asking: boolean;
}

/** An answer, shown on the left: its text, the figures behind it, where to look, and a rating. */
export function AnswerBubble({
  message,
  conversationId,
  latest,
  onAsk,
  asking,
}: AnswerBubbleProps) {
  const links = message.links.filter((link) => isAppPath(link.href));
  const note = caption(message);
  return (
    <li className="flex items-start gap-2.5">
      <AssistantAvatar size="sm" />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        <div className="flex w-full max-w-[min(100%,40rem)] flex-col gap-3 rounded-2xl rounded-tl-md border border-border bg-muted/50 px-4 py-3 text-sm">
          <span className="sr-only">Answer: </span>
          {/* Plain text from the server: line breaks are kept, nothing is read as markup. */}
          <p className="whitespace-pre-wrap break-words leading-relaxed">{message.content}</p>
          <FactList facts={message.facts} />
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
        <div className="flex w-full max-w-[min(100%,40rem)] flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <Feedback message={message} conversationId={conversationId} />
          {note && <p className="py-1.5 text-xs text-muted-foreground">{note}</p>}
        </div>
        {latest && message.suggestions.length > 0 && (
          <QuestionChips
            label="Questions you could ask next"
            questions={message.suggestions}
            onAsk={onAsk}
            disabled={asking}
          />
        )}
      </div>
    </li>
  );
}

interface QuestionChipsProps {
  label: string;
  questions: string[];
  onAsk: (question: string) => void;
  disabled: boolean;
  className?: string;
}

/** Ready-made questions. Choosing one asks it. */
export function QuestionChips({
  label,
  questions,
  onAsk,
  disabled,
  className,
}: QuestionChipsProps) {
  return (
    <ul aria-label={label} className={cn('flex flex-wrap gap-2', className)}>
      {questions.map((question) => (
        <li key={question}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onAsk(question)}
            className="rounded-full border border-border bg-card px-3 py-1.5 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
          >
            {question}
          </button>
        </li>
      ))}
    </ul>
  );
}
