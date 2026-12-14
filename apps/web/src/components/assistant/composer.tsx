'use client';

import { AI_MESSAGE_MAX_LENGTH } from '@rentflow/types';
import { Button, RadioGroup, Spinner, cn } from '@rentflow/ui';
import type { VoiceGender } from '@rentflow/voice-react';
import { Mic, MicOff, SendHorizontal } from 'lucide-react';
import { VOICE_CHOICES } from '@/lib/voice-preference';
import { useId, type FormEvent, type KeyboardEvent, type Ref } from 'react';

/** The count is shown once the question is within this many characters of the limit. */
const COUNTER_FROM = AI_MESSAGE_MAX_LENGTH - 100;

/** Speaking a question instead of typing it. Left out where the browser cannot listen. */
export interface ComposerVoice {
  listening: boolean;
  /** What has been heard so far. */
  interim: string;
  /** The recording is being turned into text. */
  busy?: boolean;
  error: string | null;
  onToggle: () => void;
}

/** The voice answers are read in, shown where the browser can read aloud. */
export interface ComposerSpeech {
  gender: VoiceGender;
  onChange: (gender: VoiceGender) => void;
}

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  inputRef: Ref<HTMLTextAreaElement>;
  /** The narrow form, for the floating panel. */
  compact?: boolean;
  voice?: ComposerVoice;
  speech?: ComposerSpeech;
}

/** Where a question is written. Enter sends it; Shift and Enter starts a new line. */
export function Composer({
  value,
  onChange,
  onSend,
  sending,
  inputRef,
  compact = false,
  voice,
  speech,
}: ComposerProps) {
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
    <form
      onSubmit={submit}
      className={cn('flex flex-col gap-1.5', compact ? 'p-3' : 'p-4 sm:px-6')}
    >
      <label htmlFor={inputId} className="sr-only">
        Your question
      </label>
      <div className="flex items-end gap-2 rounded-2xl border border-foreground/15 bg-card p-1.5 pl-3 shadow-sm transition-[border-color,box-shadow] focus-within:border-primary/60 focus-within:ring-4 focus-within:ring-ring/15">
        <textarea
          id={inputId}
          ref={inputRef}
          rows={compact ? 1 : 2}
          value={voice?.listening && voice.interim ? voice.interim : value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          maxLength={AI_MESSAGE_MAX_LENGTH}
          disabled={sending}
          placeholder={
            voice?.busy
              ? 'Turning your voice into text…'
              : voice?.listening
                ? 'Listening…'
                : 'Ask about bookings, stock, overdue rentals, money…'
          }
          aria-describedby={hintId}
          className="max-h-40 min-h-9 flex-1 resize-none bg-transparent py-2 text-sm leading-normal outline-none [field-sizing:content] placeholder:text-muted-foreground disabled:opacity-60"
        />
        {voice && (
          <Button
            type="button"
            size="sm"
            variant={voice.listening ? 'primary' : 'ghost'}
            disabled={sending || voice.busy}
            onClick={voice.onToggle}
            aria-pressed={voice.listening}
            aria-label={voice.listening ? 'Stop listening' : 'Ask by voice'}
            className={cn('size-9 shrink-0 rounded-xl p-0', voice.listening && 'animate-pulse')}
          >
            {voice.listening ? <MicOff aria-hidden="true" /> : <Mic aria-hidden="true" />}
          </Button>
        )}
        <Button
          type="submit"
          size="sm"
          disabled={empty || sending}
          className="size-9 shrink-0 rounded-xl p-0"
          aria-label="Ask"
        >
          {sending ? <Spinner /> : <SendHorizontal aria-hidden="true" />}
        </Button>
      </div>
      <div
        id={hintId}
        className="flex flex-wrap justify-between gap-x-4 px-1 text-[0.6875rem] text-muted-foreground"
      >
        {voice?.error ? (
          <span role="alert" className="text-destructive">
            {voice.error}
          </span>
        ) : (
          <span>Enter to ask, Shift and Enter for a new line.</span>
        )}
        {speech && (
          <span className="flex items-center gap-2">
            <span aria-hidden="true">Voice</span>
            <RadioGroup
              legend="Voice for spoken answers"
              layout="segmented"
              options={VOICE_CHOICES}
              value={speech.gender}
              onChange={speech.onChange}
              className="[&_label]:px-2 [&_label]:py-0.5 [&_label]:text-xs"
            />
          </span>
        )}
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
