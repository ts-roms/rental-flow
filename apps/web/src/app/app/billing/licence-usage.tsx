'use client';

import { Alert, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { LICENCE_HREF, licenceNoticeText } from '@/components/licence/licence-banner';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth, useTimezone } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { UsageCard } from './usage-card';

function LicenceCard() {
  const { session } = useAuth();
  const timezone = useTimezone();
  const notice = session?.deployment.licence;
  if (!session || !notice) return null;
  const attention = licenceNoticeText(notice, timezone);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Licence</CardTitle>
        <CardDescription>
          This installation of RentFlow runs under a licence instead of a subscription. Its
          administrator installs and renews it.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {attention ? (
          <Alert variant={attention.variant}>{attention.title}</Alert>
        ) : (
          <Alert variant="success">
            The licence is valid
            {notice.expiresAt ? ` until ${formatDate(notice.expiresAt, timezone)}` : ''}.
          </Alert>
        )}
        {session.user.isPlatformAdmin && (
          <p>
            <TextLink href={LICENCE_HREF}>Open the licence</TextLink>
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function Usage() {
  const overview = useQuery({
    queryKey: queryKeys.billing.overview,
    queryFn: ({ signal }) => api.billing.overview({ signal }),
  });
  if (overview.isPending) {
    return (
      <Card>
        <RowsSkeleton label="Loading usage" rows={4} />
      </Card>
    );
  }
  if (overview.isError) {
    return (
      <Card>
        <ErrorState
          subject="the usage"
          error={overview.error}
          onRetry={() => void overview.refetch()}
          retrying={overview.isFetching}
        />
      </Card>
    );
  }
  return <UsageCard overview={overview.data} allowance="the licence" />;
}

/** The Billing page of a self-hosted installation: no plans or invoices, only the licence and usage. */
export function LicenceUsage() {
  return (
    <>
      <PageHeader
        title="Licence & usage"
        description="What this installation is licensed for, and how much of it is used."
      />
      <RequirePermission permission="billing.read">
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <LicenceCard />
          <Usage />
        </div>
      </RequirePermission>
    </>
  );
}
