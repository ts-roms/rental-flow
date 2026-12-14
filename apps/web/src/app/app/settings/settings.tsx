'use client';

import { Card, cn } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AppearanceCard } from '@/components/appearance-card';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { PageHeader } from '@/components/page-header';
import { VoiceCard } from '@/components/voice-card';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import { BusinessForm } from './business-form';
import { HolidaysCard } from './holidays-card';
import { SignInRulesCard } from './sign-in-rules-card';
import { SECTIONS, type SettingsSection } from './sections';

/**
 * Links to each section, marking the one in view. On narrow screens it is a
 * row that scrolls sideways; on wide ones it stays beside the cards.
 */
function SectionMenu({ sections }: { sections: readonly SettingsSection[] }) {
  const [current, setCurrent] = useState(sections[0]?.id);
  useEffect(() => {
    const seen = new Map<string, boolean>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) seen.set(entry.target.id, entry.isIntersecting);
        const first = sections.find((section) => seen.get(section.id));
        if (first) setCurrent(first.id);
      },
      { rootMargin: '-80px 0px -55% 0px' },
    );
    for (const section of sections) {
      const element = document.getElementById(section.id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [sections]);

  return (
    <nav aria-label="Settings sections" className="xl:sticky xl:top-24">
      <ul className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1.5 shadow-sm xl:flex-col xl:overflow-visible">
        {sections.map((section) => {
          const Icon = section.icon;
          const active = current === section.id;
          return (
            <li key={section.id}>
              <a
                href={`#${section.id}`}
                aria-current={active ? 'true' : undefined}
                onClick={() => setCurrent(section.id)}
                className={cn(
                  'flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                {section.title}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The sections a business owner sees; Voice is there only on a plan with the assistant. */
const businessSections = (withVoice: boolean) => [
  SECTIONS.appearance,
  ...(withVoice ? [SECTIONS.voice] : []),
  SECTIONS.profile,
  SECTIONS.regional,
  SECTIONS.tax,
  SECTIONS.hours,
  SECTIONS.policies,
  SECTIONS.payments,
  SECTIONS.signIn,
  SECTIONS.holidays,
];

function BusinessSettings({ canManage }: { canManage: boolean }) {
  const business = useQuery({
    queryKey: queryKeys.business,
    queryFn: ({ signal }) => api.business.get({ signal }),
  });

  if (business.isPending) {
    return (
      <Card>
        <RowsSkeleton label="Loading business settings" rows={8} />
      </Card>
    );
  }
  if (business.isError) {
    return (
      <Card>
        <ErrorState
          subject="the business settings"
          error={business.error}
          onRetry={() => void business.refetch()}
          retrying={business.isFetching}
        />
      </Card>
    );
  }
  return <BusinessForm profile={business.data} canManage={canManage} />;
}

export function Settings() {
  const { can, session } = useAuth();
  // Business settings are for whoever runs the business; everyone else sees only their own.
  const canRead = Boolean(session?.tenant) && can('settings.manage');
  const canManage = can('settings.manage');
  // Reading answers aloud belongs to the assistant, so it is offered with it.
  const withVoice = Boolean(session?.features.includes('ai_assistant'));
  return (
    <>
      <PageHeader
        title="Settings"
        description={
          canRead
            ? 'How RentFlow looks for you, and your business profile, regional and tax settings, opening hours, policies, and how your team stays signed in.'
            : 'How RentFlow looks for you on this device.'
        }
      />
      {canRead ? (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[13rem_minmax(0,1fr)]">
          <SectionMenu sections={businessSections(withVoice)} />
          <div className="flex min-w-0 flex-col gap-6">
            <div id={SECTIONS.appearance.id} className="scroll-mt-24">
              <AppearanceCard />
            </div>
            {withVoice && (
              <div id={SECTIONS.voice.id} className="scroll-mt-24">
                <VoiceCard />
              </div>
            )}
            {/* The business's own settings are for the roles that may see them. */}
            <BusinessSettings canManage={canManage} />
            <SignInRulesCard canManage={canManage} />
            <HolidaysCard canManage={canManage} />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <AppearanceCard />
          {withVoice && <VoiceCard />}
        </div>
      )}
    </>
  );
}
