'use client';

import { Button, Card, EmptyState } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { MessageCircleQuestion } from 'lucide-react';
import { useState } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { api } from '@/lib/api';
import { portalKeys } from '@/lib/store-keys';
import { RequestDialog, RequestList } from './requests';
import { useStore } from './store-context';

export function AccountRequests() {
  const { slug, info } = useStore();
  const [asking, setAsking] = useState(false);
  const requests = useQuery({
    queryKey: portalKeys.requests(slug),
    queryFn: ({ signal }) => api.portal(slug).requests.list({ signal }),
  });
  const ask = <Button onClick={() => setAsking(true)}>Ask a question</Button>;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-xl font-semibold tracking-tight">Your requests</h1>
          <p className="text-sm text-muted-foreground">
            Questions and requests you sent to {info.name}, with their answers. To change or cancel
            a booking, open the booking.
          </p>
        </div>
        {ask}
      </div>

      <Card>
        {requests.isPending ? (
          <RowsSkeleton label="Loading your requests" />
        ) : requests.isError ? (
          <ErrorState
            subject="your requests"
            error={requests.error}
            onRetry={() => void requests.refetch()}
            retrying={requests.isFetching}
          />
        ) : requests.data.length === 0 ? (
          <EmptyState
            icon={<MessageCircleQuestion />}
            title="No requests yet"
            description={`Anything you ask ${info.name} shows here with their answer.`}
          />
        ) : (
          <RequestList requests={requests.data} timezone={info.timezone} />
        )}
      </Card>

      <RequestDialog
        type={asking ? 'SUPPORT' : null}
        booking={null}
        onClose={() => setAsking(false)}
      />
    </>
  );
}
