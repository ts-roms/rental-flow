'use client';

import { Alert, Card, cn, tabClasses, tabListClasses } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { Globe, Image, Power, Type, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { RequireFeature } from '@/components/plan-feature';
import { RequirePermission } from '@/components/require-permission';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice } from '@/lib/url-state';
import { DomainsTab } from './domains-tab';
import { PicturesTab } from './pictures-tab';
import { StatusTab } from './status-tab';
import { WordingForm } from './wording-form';

const TABS = ['status', 'wording', 'pictures', 'domains'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABELS: Record<Tab, string> = {
  status: 'Status',
  wording: 'Wording and booking',
  pictures: 'Logo and banner',
  domains: 'Domains',
};
const TAB_ICONS: Record<Tab, LucideIcon> = {
  status: Power,
  wording: Type,
  pictures: Image,
  domains: Globe,
};

function StorefrontView() {
  const { can } = useAuth();
  const { params, show } = useUrlView();
  const canManage = can('settings.manage');
  const tab = parseChoice(params.get('tab'), TABS) ?? 'status';

  const settings = useQuery({
    queryKey: queryKeys.storefront.settings,
    queryFn: ({ signal }) => api.storefront.settings({ signal }),
  });

  let panel: ReactNode;
  if (tab === 'domains') {
    // Domains do not depend on the site's settings.
    panel = <DomainsTab canManage={canManage} />;
  } else if (settings.data) {
    panel =
      tab === 'status' ? (
        <StatusTab settings={settings.data} canManage={canManage} />
      ) : tab === 'wording' ? (
        <WordingForm settings={settings.data} canManage={canManage} />
      ) : (
        <PicturesTab settings={settings.data} canManage={canManage} />
      );
  } else {
    panel = (
      <Card>
        {settings.isPending ? (
          <RowsSkeleton label="Loading the public site's settings" rows={6} />
        ) : (
          <ErrorState
            subject="the public site's settings"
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
      <div role="tablist" aria-label="Public site settings" className={tabListClasses}>
        {TABS.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => show({ tab: value === 'status' ? undefined : value })}
            className={cn(tabClasses(tab === value), 'inline-flex items-center gap-1.5')}
          >
            {(() => {
              const Icon = TAB_ICONS[value];
              return <Icon aria-hidden="true" className="size-4 shrink-0" />;
            })()}
            {TAB_LABELS[value]}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={TAB_LABELS[tab]} className="flex flex-col gap-6">
        {!canManage && (
          <Alert variant="info">
            You can view the public site&rsquo;s settings but not change them.
          </Alert>
        )}
        {panel}
      </div>
    </>
  );
}

export function Storefront() {
  return (
    <>
      <PageHeader
        title="Public site"
        description="The website where customers see what you rent out, book, and follow their bookings."
      />
      <RequirePermission permission="settings.manage">
        <RequireFeature feature="public_site">
          <StorefrontView />
        </RequireFeature>
      </RequirePermission>
    </>
  );
}
