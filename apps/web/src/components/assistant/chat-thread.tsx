'use client';

import { AI_VOICE_MAX_SECONDS, type AiStatus } from '@rentflow/types';
import { Alert, Button, cn } from '@rentflow/ui';
import { aiChatSchema } from '@rentflow/validation';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  Clock,
  MessageCircle,
  Package,
  Sunrise,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { useSession } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import {
  setVoicePreference,
  subscribeToVoicePreference,
  voicePreference,
} from '@/lib/voice-preference';
import { AssistantAvatar } from './assistant-avatar';
import { Composer } from './composer';
import { assistantErrorMessage } from './errors';
import { AnswerBubble, AnswerWaiting, QuestionBubble } from './message';
import { useAsk } from './use-ask';
import {
  useAudioRecorder,
  useSpeechRecognition,
  useSpeechSynthesis,
  type Recording,
  type VoiceGender,
} from '@rentflow/voice-react';

export const CHAT_LIMIT = 'You can ask up to 30 questions a minute.';

/** A picture for a ready-made question, by what it is about. */
function exampleIcon(question: string): LucideIcon {
  const text = question.toLowerCase();
  if (/overdue|late|due/.test(text)) return Clock;
  if (/revenue|money|paid|payment|deposit|collect|earn|balance/.test(text)) return Wallet;
  if (/stock|inventory|available|unit|asset/.test(text)) return Package;
  if (/maintenance|repair|damage/.test(text)) return Wrench;
  if (/book|reserv|today|week|schedule/.test(text)) return CalendarDays;
  return MessageCircle;
}

interface ChatThreadProps {
  status: AiStatus;
  /** The open conversation, or none for a new one. */
  activeId: string | undefined;
  /** A first question started this conversation. */
  onStarted: (id: string) => void;
  /** Leaves a conversation that could not be loaded for a new one. */
  onNew: () => void;
  /** The narrow form, for the floating panel. */
  compact?: boolean;
  className?: string;
}

/** One conversation: the questions and answers, and where the next question is written. */
export function ChatThread({
  status,
  activeId,
  onStarted,
  onNew,
  compact = false,
  className,
}: ChatThreadProps) {
  const session = useSession();
  const [draft, setDraft] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);
  const [shownId, setShownId] = useState(activeId);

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

  const chat = useAsk();

  // Another conversation was opened: what was wrong with the last one no longer applies.
  if (shownId !== activeId) {
    setShownId(activeId);
    setInvalid(null);
    if (!chat.isPending && chat.isError) chat.reset();
  }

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

  // A new conversation is ready to be written in.
  useEffect(() => {
    if (activeId === undefined) inputRef.current?.focus({ preventScroll: true });
  }, [activeId]);

  // The box is switched off while a question is on its way, which drops focus: give it back.
  const wasSending = useRef(false);
  useEffect(() => {
    if (wasSending.current && !chat.isPending) inputRef.current?.focus({ preventScroll: true });
    wasSending.current = chat.isPending;
  }, [chat.isPending]);

  const gender = useSyncExternalStore(subscribeToVoicePreference, voicePreference, (): VoiceGender => 'female');
  const synthesis = useSpeechSynthesis('en-PH', gender);
  const recognition = useSpeechRecognition({ onFinal: (heard) => ask(heard, 'voice') });
  // When the server is set up to transcribe recordings, it hears better than the browser does.
  const transcribe = useMutation({
    mutationFn: (recording: Recording) =>
      api.ai.transcribe({ audio: recording.audio, mimeType: recording.mimeType }),
    onSuccess: ({ text }) => {
      if (text) ask(text, 'voice');
      else setInvalid('Nothing was heard. Try again.');
    },
  });
  const recorder = useAudioRecorder({
    maxSeconds: AI_VOICE_MAX_SECONDS,
    onRecorded: (recording) => transcribe.mutate(recording),
  });
  const serverVoice = status.voice === 'whisper' && recorder.supported;

  /** `speak`: read the answer aloud as well. Spoken questions are always answered aloud. */
  function ask(text: string, source: 'typed' | 'voice' = 'typed', speak = source === 'voice') {
    if (chat.isPending) return;
    synthesis.cancel();
    const parsed = aiChatSchema.safeParse({ message: text, conversationId: activeId, source });
    if (!parsed.success) {
      setInvalid(parsed.error.issues[0]?.message ?? 'Write a question');
      return;
    }
    setInvalid(null);
    setDraft('');
    chat.mutate(parsed.data, {
      onSuccess: (reply, input) => {
        // A spoken question, or a brief, is answered aloud as well as on screen.
        if (speak) synthesis.speak(reply.answer.content);
        // A first question starts a conversation, unless the person has moved on meanwhile.
        if (!input.conversationId && activeRef.current === undefined) {
          onStarted(reply.conversation.id);
        }
      },
      // The question goes back in the box so it is not lost.
      onError: (_, input) => setDraft((current) => current || input.message),
    });
  }

  const examples = compact ? status.examples.slice(0, 4) : status.examples;

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col', className)}>
      <div
        ref={threadRef}
        tabIndex={0}
        role="log"
        aria-live="polite"
        aria-label="Questions and answers"
        className="min-h-0 flex-1 overflow-y-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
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
              <Button variant="outline" size="sm" onClick={onNew}>
                Start a new conversation
              </Button>
            </div>
          </div>
        ) : messages.length === 0 && !waiting ? (
          <div
            className={cn(
              'mx-auto flex w-full max-w-2xl flex-col items-center gap-5 text-center',
              compact ? 'px-4 py-6' : 'px-5 py-10 sm:py-14',
            )}
          >
            <AssistantAvatar size={compact ? 'md' : 'lg'} />
            <div className="flex flex-col gap-1.5">
              <h3
                className={cn('font-semibold tracking-tight', compact ? 'text-base' : 'text-2xl')}
              >
                Hi {session.user.firstName}, what would you like to know?
              </h3>
              <p className="text-sm text-muted-foreground">
                Ask about bookings, rentals, stock or money. Answers come from your own records.
              </p>
            </div>
            <button
              type="button"
              disabled={chat.isPending}
              onClick={() => ask('Brief me on today', 'typed', synthesis.supported)}
              className="flex w-full items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-left transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
            >
              <span
                aria-hidden="true"
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground [&_svg]:size-4"
              >
                <Sunrise />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-semibold">Brief me on today</span>
                <span className="text-xs text-muted-foreground">
                  {synthesis.supported
                    ? 'What is late, due and coming up, read out to you.'
                    : 'What is late, due and coming up.'}
                </span>
              </span>
            </button>
            {examples.length > 0 && (
              <ul
                aria-label="Questions to try"
                className={cn('grid w-full gap-2 text-left', !compact && 'sm:grid-cols-2')}
              >
                {examples.map((question) => {
                  const Icon = exampleIcon(question);
                  return (
                    <li key={question}>
                      <button
                        type="button"
                        disabled={chat.isPending}
                        onClick={() => ask(question)}
                        className="group flex h-full w-full items-center gap-3 rounded-xl text-left border border-border bg-card px-3 py-2.5 text-sm transition-colors hover:border-primary/40 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
                      >
                        <span
                          aria-hidden="true"
                          className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary [&_svg]:size-4"
                        >
                          <Icon />
                        </span>
                        <span className="min-w-0">{question}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : (
          <ul className={cn('flex flex-col gap-5', compact ? 'p-4' : 'p-5 sm:px-6')}>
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
          className="mx-4 mb-1 mt-3"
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
        compact={compact}
        speech={
          synthesis.supported
            ? {
                gender,
                // A sample is spoken, because voices differ from one device to the next.
                onChange: (next) => {
                  setVoicePreference(next);
                  synthesis.speak('Hello, this is how I will sound.', next);
                },
              }
            : undefined
        }
        voice={
          serverVoice
            ? {
                listening: recorder.recording,
                interim: '',
                busy: transcribe.isPending,
                error:
                  recorder.error ?? (transcribe.isError ? errorMessage(transcribe.error) : null),
                onToggle: () => {
                  synthesis.cancel();
                  transcribe.reset();
                  if (recorder.recording) recorder.stop();
                  else recorder.start();
                },
              }
            : recognition.supported
              ? {
                  listening: recognition.listening,
                  interim: recognition.interim,
                  error: recognition.error,
                  onToggle: () => {
                    synthesis.cancel();
                    if (recognition.listening) recognition.stop();
                    else recognition.start();
                  },
                }
              : undefined
        }
      />
    </div>
  );
}
