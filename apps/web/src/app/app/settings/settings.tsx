'use client';

import { Card } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { AppearanceCard } from '@/components/appearance-card';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { PageHeader } from '@/components/page-header';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import { BusinessForm } from './business-form';
import { HolidaysCard } from './holidays-card';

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
  return (
    <>
      <PageHeader
        title="Settings"
        description={
          canRead
            ? 'How RentFlow looks for you, and your business profile, regional and tax settings, opening hours, and policies.'
            : 'How RentFlow looks for you on this device.'
        }
      />
      <AppearanceCard />
      {/* The business's own settings are for the roles that may see them. */}
      {canRead && (
        <>
          <BusinessSettings canManage={canManage} />
          <HolidaysCard canManage={canManage} />
        </>
      )}
    </>
  );
}
