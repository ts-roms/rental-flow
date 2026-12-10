'use client';

import { AI_MESSAGE_MAX_LENGTH } from '@rentflow/types';
import { Button, Spinner, Textarea, cn } from '@rentflow/ui';
import { SendHorizontal } from 'lucide-react';
import { useId, type FormEvent, type KeyboardEvent, type Ref } from 'react';

/** The count is shown once the question is within this many characters of the limit. */
const COUNTER_FROM = AI_MESSAGE_MAX_LENGTH - 100;

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  inputRef: Ref<HTMLTextAreaElement>;
}

/** Where a question is written. Enter sends it; Shift and Enter starts a new line. */
export function Composer({ value, onChange, onSend, sending, inputRef }: ComposerProps) {
  const inputId = useId();
  const hintId = useId();
  const empty = value.trim().length === 0;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!empty && !sending) onSend();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter while choosing a character in an input method belongs to that choice.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (!empty && !sending) onSend();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 border-t border-border p-4">
      <label htmlFor={inputId} className="sr-only">
        Your question
      </label>
      <div className="flex items-end gap-2">
        <Textarea
          id={inputId}
          ref={inputRef}
          rows={2}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          maxLength={AI_MESSAGE_MAX_LENGTH}
          disabled={sending}
          placeholder="Ask about bookings, stock, overdue rentals, money…"
          aria-describedby={hintId}
          className="min-h-[3.25rem] flex-1 resize-none"
        />
        <Button type="submit" disabled={empty || sending} className="shrink-0">
          {sending ? <Spinner /> : <SendHorizontal aria-hidden="true" />}
          <span className="sr-only sm:not-sr-only">Ask</span>
        </Button>
      </div>
      <div
        id={hintId}
        className="flex flex-wrap justify-between gap-x-4 text-xs text-muted-foreground"
      >
        <span>Enter to ask, Shift and Enter for a new line.</span>
        {value.length >= COUNTER_FROM && (
          <span
            aria-live="polite"
            className={cn(
              'tabular-nums',
              value.length >= AI_MESSAGE_MAX_LENGTH && 'font-medium text-destructive',
            )}
          >
            {value.length} of {AI_MESSAGE_MAX_LENGTH} characters
          </span>
        )}
      </div>
    </form>
  );
}
