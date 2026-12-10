'use client';

import type { AiRecommendationInfo, AiRecommendationKind } from '@rentflow/types';
import { Alert, Badge, Button, Card, EmptyState, Spinner, cn, useToast } from '@rentflow/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Check, Lightbulb, RefreshCw, X } from 'lucide-react';
import Link from 'next/link';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { relativeTime, useNow } from '@/components/notifications/relative-time';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { assistantErrorMessage, isAssistantOff } from './errors';
import { FactList, isAppPath } from './fact-list';
import { SUGGESTION_STATUSES, useAssistantUrl, type SuggestionStatus } from './use-assistant-url';

const REFRESH_LIMIT = 'Suggestions can be worked out again up to 10 times in 10 minutes.';

const STATUS_LABELS: Record<SuggestionStatus, string> = {
  OPEN: 'Open',
  DONE: 'Done',
  DISMISSED: 'Dismissed',
};

const KIND_LABELS: Record<AiRecommendationKind, string> = {
  pricing_raise: 'Pricing',
  pricing_lower: 'Pricing',
  underused_product: 'Little used',
  overdue_rentals: 'Overdue rentals',
  maintenance_repeat: 'Maintenance',
  maintenance_overdue: 'Maintenance',
  pending_bookings: 'Bookings',
};

/** Every list of suggestions, whatever the status. */
const allSuggestionsKey = queryKeys.ai.recommendations('').slice(0, -1);

const EMPTY: Record<SuggestionStatus, { title: string; description: string }> = {
  OPEN: {
    title: 'No open suggestions',
    description:
      'Nothing in the records your role covers calls for attention right now. Work them out again after things change.',
  },
  DONE: {
    title: 'Nothing marked as done',
    description: 'Suggestions someone has marked as done show here.',
  },
  DISMISSED: {
    title: 'Nothing dismissed',
    description: 'Suggestions someone has dismissed show here.',
  },
};

interface SuggestionCardProps {
  suggestion: AiRecommendationInfo;
  now: number;
  onResolve: (status: 'DONE' | 'DISMISSED') => void;
  /** The status this card is being moved to, while that is on its way. */
  resolving: 'DONE' | 'DISMISSED' | null;
  busy: boolean;
}

function SuggestionCard({ suggestion, now, onResolve, resolving, busy }: SuggestionCardProps) {
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <h3 className="min-w-0 text-base font-semibold leading-tight">{suggestion.title}</h3>
        <div className="flex items-center gap-2">
          <Badge variant="info">{KIND_LABELS[suggestion.kind] ?? 'Suggestion'}</Badge>
          {suggestion.status !== 'OPEN' && (
            <Badge variant={suggestion.status === 'DONE' ? 'success' : 'neutral'}>
              {STATUS_LABELS[suggestion.status]}
            </Badge>
          )}
        </div>
      </div>
      <p className="whitespace-pre-wrap break-words text-sm">{suggestion.detail}</p>
      <FactList facts={suggestion.facts} />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap gap-2">
          {isAppPath(suggestion.link) && (
            <Button asChild variant="outline" size="sm">
              <Link href={suggestion.link}>
                Open
                <span className="sr-only">: {suggestion.title}</span>
                <ArrowUpRight aria-hidden="true" />
              </Link>
            </Button>
          )}
          {suggestion.status === 'OPEN' && (
            <>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => onResolve('DONE')}>
                {resolving === 'DONE' ? <Spinner /> : <Check aria-hidden="true" />}
                Done
                <span className="sr-only">: {suggestion.title}</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => onResolve('DISMISSED')}
              >
                {resolving === 'DISMISSED' ? <Spinner /> : <X aria-hidden="true" />}
                Dismiss
                <span className="sr-only">: {suggestion.title}</span>
              </Button>
            </>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Worked out {relativeTime(suggestion.createdAt, now).toLowerCase()}
        </p>
      </div>
    </Card>
  );
}

/** Suggestions worked out from the records. Shared within the business; the server leaves out what a role or branch does not cover. */
export function SuggestionsPanel() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const url = useAssistantUrl();
  const now = useNow();
  const status = url.status;

  const suggestions = useQuery({
    queryKey: queryKeys.ai.recommendations(status),
    queryFn: ({ signal }) => api.ai.recommendations.list({ status }, { signal }),
  });

  const onOff = (error: unknown) => {
    if (isAssistantOff(error))
      void queryClient.invalidateQueries({ queryKey: queryKeys.ai.status });
  };

  const refresh = useMutation({
    mutationFn: () => api.ai.recommendations.refresh(),
    onSuccess: async () => {
      toast({ title: 'Suggestions worked out again' });
      await queryClient.invalidateQueries({ queryKey: allSuggestionsKey });
    },
    onError: onOff,
  });

  const resolve = useMutation({
    mutationFn: (input: { suggestion: AiRecommendationInfo; status: 'DONE' | 'DISMISSED' }) =>
      api.ai.recommendations.resolve(input.suggestion.id, { status: input.status }),
    onSuccess: async (_saved, input) => {
      toast({
        title: input.status === 'DONE' ? 'Marked as done' : 'Suggestion dismissed',
        description: input.suggestion.title,
      });
      await queryClient.invalidateQueries({ queryKey: allSuggestionsKey });
    },
    onError: onOff,
  });

  const items = suggestions.data ?? [];

  return (
    <>
      <Alert variant="info">
        Suggestions are advice worked out from your records. Nothing changes until someone acts on
        the screen a suggestion links to. Marking one done or dismissing it only moves it off this
        list, for everyone in the business.
      </Alert>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Show suggestions that are" className="flex flex-wrap gap-1">
          {SUGGESTION_STATUSES.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={status === value}
              onClick={() => url.show({ status: value })}
              className={cn(
                'rounded-full border px-3 py-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                status === value
                  ? 'border-primary/30 bg-primary/10 text-primary'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {STATUS_LABELS[value]}
            </button>
          ))}
        </div>
        <Button variant="outline" onClick={() => refresh.mutate()} disabled={refresh.isPending}>
          {refresh.isPending ? <Spinner /> : <RefreshCw aria-hidden="true" />}
          Work out again
        </Button>
      </div>

      {refresh.isError && (
        <Alert variant="danger" title="The suggestions were not worked out again">
          {assistantErrorMessage(refresh.error, REFRESH_LIMIT)}
        </Alert>
      )}
      {resolve.isError && (
        <Alert variant="danger" title="The suggestion was not changed">
          {assistantErrorMessage(resolve.error, '').trim()}
        </Alert>
      )}

      {suggestions.isPending ? (
        <Card>
          <RowsSkeleton label="Loading suggestions" />
        </Card>
      ) : suggestions.isError && !suggestions.data ? (
        <Card>
          {isAssistantOff(suggestions.error) ? (
            <EmptyState
              icon={<Lightbulb />}
              title="The assistant is switched off"
              description="Suggestions cannot be shown right now."
            />
          ) : (
            <ErrorState
              error={suggestions.error}
              onRetry={() => void suggestions.refetch()}
              retrying={suggestions.isFetching}
              subject="the suggestions"
            />
          )}
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Lightbulb />}
            title={EMPTY[status].title}
            description={EMPTY[status].description}
            action={
              status !== 'OPEN' && (
                <Button variant="outline" onClick={() => url.show({ status: 'OPEN' })}>
                  Show open suggestions
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <ul
          aria-label={`${STATUS_LABELS[status]} suggestions`}
          className="grid gap-4 xl:grid-cols-2"
        >
          {items.map((suggestion) => (
            <li key={suggestion.id}>
              <SuggestionCard
                suggestion={suggestion}
                now={now}
                busy={resolve.isPending}
                resolving={
                  resolve.isPending && resolve.variables.suggestion.id === suggestion.id
                    ? resolve.variables.status
                    : null
                }
                onResolve={(next) => resolve.mutate({ suggestion, status: next })}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
