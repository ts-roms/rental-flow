'use client';

import { Button, Card, EmptyState } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { Lock, PowerOff } from 'lucide-react';
import Link from 'next/link';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { Tabs } from '@/components/notifications/tabs';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { api } from '@/lib/api';
import { useAuth, useSession } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import { Chat } from './chat';
import { isAssistantOff } from './errors';
import { SuggestionsPanel } from './suggestions-panel';
import { ASSISTANT_TABS, useAssistantUrl, type AssistantTab } from './use-assistant-url';

const TAB_LABELS: Record<AssistantTab, string> = {
  chat: 'Questions',
  suggestions: 'Suggestions',
};

function NotInPlan() {
  const { can } = useAuth();
  return (
    <Card>
      <EmptyState
        icon={<Lock />}
        title="The assistant is not included in your plan"
        description={
          can('billing.read')
            ? 'It is included in the Professional plan.'
            : 'It is included in the Professional plan. Ask an owner or administrator about changing the plan.'
        }
        action={
          can('billing.read') && (
            <Button asChild variant="outline">
              <Link href="/app/billing">View plans</Link>
            </Button>
          )
        }
      />
    </Card>
  );
}

function SwitchedOff() {
  return (
    <Card>
      <EmptyState
        icon={<PowerOff />}
        title="The assistant is switched off"
        description="It cannot answer questions or work out suggestions right now. Your earlier conversations are kept."
      />
    </Card>
  );
}

function AssistantView() {
  const url = useAssistantUrl();
  const status = useQuery({
    queryKey: queryKeys.ai.status,
    queryFn: ({ signal }) => api.ai.status({ signal }),
  });

  if (status.isPending) {
    return (
      <Card>
        <RowsSkeleton label="Loading the assistant" />
      </Card>
    );
  }
  if (status.isError) {
    if (isAssistantOff(status.error)) return <SwitchedOff />;
    return (
      <Card>
        <ErrorState
          error={status.error}
          onRetry={() => void status.refetch()}
          retrying={status.isFetching}
          subject="the assistant"
        />
      </Card>
    );
  }
  if (!status.data.enabled) return <SwitchedOff />;

  return (
    <>
      <Tabs
        label="Assistant"
        tabs={ASSISTANT_TABS}
        labels={TAB_LABELS}
        current={url.tab}
        onChange={(tab) => url.show({ tab })}
      />
      <div role="tabpanel" aria-label={TAB_LABELS[url.tab]} className="flex flex-col gap-6">
        {url.tab === 'chat' ? <Chat status={status.data} /> : <SuggestionsPanel />}
      </div>
    </>
  );
}

function PlanGate() {
  const session = useSession();
  // The assistant is a plan feature. Without it the endpoints refuse, so they are not called.
  if (!session.features.includes('ai_assistant')) return <NotInPlan />;
  return <AssistantView />;
}

export function Assistant() {
  return (
    <>
      <PageHeader
        title="Assistant"
        description="Ask about your own business records. The assistant only reads: it never changes a booking, payment, price or stock."
      />
      <RequirePermission permission="ai.use">
        <PlanGate />
      </RequirePermission>
    </>
  );
}
