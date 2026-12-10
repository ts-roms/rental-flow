'use client';

import { useUrlView } from '@/components/list/use-url-view';
import { Tabs } from '@/components/notifications/tabs';
import { PageHeader } from '@/components/page-header';
import { parseChoice } from '@/lib/url-state';
import { MessagesTab } from './messages-tab';
import { PreferencesTab } from './preferences-tab';

const TABS = ['messages', 'preferences'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABELS: Record<Tab, string> = {
  messages: 'Messages',
  preferences: 'My preferences',
};

export function Notifications() {
  const { params, show } = useUrlView();
  const tab = parseChoice(params.get('tab'), TABS) ?? 'messages';

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Messages for you about this business, and which of them you want to receive."
      />
      <Tabs
        label="Notifications"
        tabs={TABS}
        labels={TAB_LABELS}
        current={tab}
        onChange={(value) => show({ tab: value === 'messages' ? undefined : value })}
      />
      <div role="tabpanel" aria-label={TAB_LABELS[tab]} className="flex flex-col gap-6">
        {tab === 'messages' ? <MessagesTab /> : <PreferencesTab />}
      </div>
    </>
  );
}
