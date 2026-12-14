'use client';

import { Alert, Card } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { History, PenLine, ToggleRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { useUrlView } from '@/components/list/use-url-view';
import { Tabs } from '@/components/notifications/tabs';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { api } from '@/lib/api';
import { PlanNotice, useFeature } from '@/components/plan-feature';
import { useAuth } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice } from '@/lib/url-state';
import { DeliveriesTab } from './deliveries-tab';
import { EventsTab } from './events-tab';
import { WordingTab } from './wording-tab';

const TABS = ['events', 'wording', 'sent'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABELS: Record<Tab, string> = {
  events: 'What is sent',
  wording: 'Wording',
  sent: 'Sent messages',
};
const TAB_ICONS = { events: ToggleRight, wording: PenLine, sent: History };

function SettingsView() {
  const { can } = useAuth();
  const { params, show } = useUrlView();
  const canManage = can('notifications.manage');
  const wordingInPlan = useFeature('notification_templates');
  const tab = parseChoice(params.get('tab'), TABS) ?? 'events';

  const settings = useQuery({
    queryKey: queryKeys.notifications.settings,
    queryFn: ({ signal }) => api.notifications.settings({ signal }),
    // The log does not depend on the settings.
    enabled: tab !== 'sent',
  });

  let panel: ReactNode;
  if (tab === 'sent') {
    panel = <DeliveriesTab canManage={canManage} />;
  } else if (settings.data) {
    panel =
      tab === 'events' ? (
        <EventsTab settings={settings.data} canManage={canManage} />
      ) : (
        <div className="flex flex-col gap-4">
          {!wordingInPlan && (
            <PlanNotice feature="notification_templates">
              Notifications go out with the built-in wording. Wording you wrote earlier is kept, but
              not used.
            </PlanNotice>
          )}
          <WordingTab settings={settings.data} canManage={canManage && wordingInPlan} />
        </div>
      );
  } else {
    panel = (
      <Card>
        {settings.isPending ? (
          <RowsSkeleton label="Loading the notification settings" rows={6} />
        ) : (
          <ErrorState
            subject="the notification settings"
            error={settings.error}
            onRetry={() => void settings.refetch()}
            retrying={settings.isFetching}
          />
        )}
      </Card>
    );
  }

  return (
    <>
      <Tabs
        label="Notification settings"
        tabs={TABS}
        labels={TAB_LABELS}
        icons={TAB_ICONS}
        current={tab}
        onChange={(value) => show({ tab: value === 'events' ? undefined : value })}
      />
      <div role="tabpanel" aria-label={TAB_LABELS[tab]} className="flex flex-col gap-6">
        {!canManage && (
          <Alert variant="info">You can view the notification settings but not change them.</Alert>
        )}
        {panel}
      </div>
    </>
  );
}

export function NotificationSettingsScreen() {
  return (
    <>
      <PageHeader
        title="Notification settings"
        description="Which emails, text messages and in-app messages the business sends to customers and to your team, what they say, and what was sent."
      />
      <RequirePermission permission="notifications.manage">
        <SettingsView />
      </RequirePermission>
    </>
  );
}
