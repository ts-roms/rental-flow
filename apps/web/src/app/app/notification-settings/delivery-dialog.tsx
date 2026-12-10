'use client';

import type { NotificationDeliveryDetail } from '@rentflow/types';
import { Alert, Badge, Button, Dialog, Spinner, useToast } from '@rentflow/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCw } from 'lucide-react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { Detail, DetailList } from '@/components/detail-list';
import {
  AUDIENCE_LABELS,
  CHANNEL_LABELS,
  DeliveryStatusBadge,
} from '@/components/notifications/labels';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

function DeliveryBody({
  delivery,
  canManage,
  timezone,
}: {
  delivery: NotificationDeliveryDetail;
  canManage: boolean;
  timezone: string | undefined;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const retry = useMutation({
    mutationFn: () => api.notifications.deliveries.retry(delivery.id),
    onSuccess: (next) => {
      queryClient.setQueryData(queryKeys.notifications.delivery(next.id), next);
      // The list shows the message's status and attempts too.
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.deliveriesAll });
      toast({
        title: next.status === 'SENT' ? 'The message was sent' : 'The message is being sent again',
        description: `${next.eventLabel}, to ${next.recipientName || next.recipient}`,
      });
    },
    // Someone else may have sent it again already: show what is true now.
    onError: () =>
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.deliveriesAll }),
  });

  // In-app messages are never "sent again": they are already in the person's list.
  const retryable =
    (delivery.status === 'FAILED' || delivery.status === 'SKIPPED') &&
    delivery.channel !== 'IN_APP';

  return (
    <div className="flex flex-col gap-5">
      <DetailList>
        <Detail label="Status">
          <DeliveryStatusBadge status={delivery.status} />
        </Detail>
        <Detail label="Notification">{delivery.eventLabel}</Detail>
        <Detail label="Sent to">
          {delivery.recipientName || '—'}
          {delivery.recipient && (
            <span className="block break-all font-normal text-muted-foreground">
              {delivery.recipient}
            </span>
          )}
        </Detail>
        <Detail label="Group">{AUDIENCE_LABELS[delivery.audience]}</Detail>
        <Detail label="Sent as">{CHANNEL_LABELS[delivery.channel]}</Detail>
        <Detail label="Created">{formatDateTime(delivery.createdAt, timezone)}</Detail>
        <Detail label="Sent">
          {delivery.sentAt ? formatDateTime(delivery.sentAt, timezone) : 'Not sent'}
        </Detail>
        <Detail label="Attempts">{delivery.attempts}</Detail>
      </DetailList>

      {delivery.lastError && (
        <Alert
          variant={delivery.status === 'FAILED' ? 'danger' : 'warning'}
          title={delivery.status === 'SKIPPED' ? 'Why it was skipped' : 'Last problem'}
        >
          <p className="break-words">{delivery.lastError}</p>
        </Alert>
      )}

      <div className="flex flex-col gap-1.5">
        <h3 className="text-sm font-semibold">
          {delivery.channel === 'EMAIL' ? 'Subject' : 'Title'}
        </h3>
        <p className="break-words rounded-md border border-border bg-muted px-3 py-2 text-sm">
          {delivery.subject || '—'}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <h3 className="text-sm font-semibold">Message</h3>
        <p className="whitespace-pre-wrap break-words rounded-md border border-border px-3 py-2 text-sm">
          {delivery.body}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="text-sm font-semibold">Attempts to send it</h3>
        {delivery.attemptLog.length === 0 ? (
          <p className="text-sm text-muted-foreground">No attempt has been made yet.</p>
        ) : (
          <ol className="flex flex-col divide-y divide-border rounded-md border border-border">
            {delivery.attemptLog.map((attempt) => (
              <li
                key={`${attempt.attempt}-${attempt.createdAt}`}
                className="flex flex-col gap-1 px-3 py-2 text-sm"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">Attempt {attempt.attempt}</span>
                  {attempt.ok ? (
                    <Badge variant="success">Worked</Badge>
                  ) : (
                    <Badge variant="danger">Did not work</Badge>
                  )}
                  <span className="text-xs text-muted-foreground">
                    {formatDateTime(attempt.createdAt, timezone)}
                  </span>
                </span>
                {attempt.detail && (
                  <span className="break-words text-muted-foreground">{attempt.detail}</span>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>

      {retryable &&
        (canManage ? (
          <div className="flex flex-col gap-3 border-t border-border pt-4">
            {retry.isError && <Alert variant="danger">{errorMessage(retry.error)}</Alert>}
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={() => retry.mutate()} disabled={retry.isPending}>
                {retry.isPending ? <Spinner /> : <RotateCw aria-hidden="true" />}
                Send again
              </Button>
              <span className="text-sm text-muted-foreground">
                Sends this same message to the same person once more.
              </span>
            </div>
          </div>
        ) : (
          <Alert variant="info">
            Your role can read sent messages but not send them again. Someone who manages
            notifications can.
          </Alert>
        ))}
    </div>
  );
}

/** One message from the log in full: what it said, and every attempt to send it. */
export function DeliveryDialog({
  id,
  canManage,
  timezone,
  onClose,
}: {
  /** Null while the dialog is closed. */
  id: string | null;
  canManage: boolean;
  timezone: string | undefined;
  onClose: () => void;
}) {
  const delivery = useQuery({
    queryKey: queryKeys.notifications.delivery(id ?? ''),
    queryFn: ({ signal }) => api.notifications.deliveries.get(id ?? '', { signal }),
    enabled: id !== null,
  });

  return (
    <Dialog
      open={id !== null}
      onClose={onClose}
      size="lg"
      title="Sent message"
      description={
        delivery.data &&
        `${delivery.data.eventLabel}, ${formatDateTime(delivery.data.createdAt, timezone)}`
      }
    >
      {id !== null &&
        (delivery.isPending ? (
          <RowsSkeleton label="Loading the message" rows={6} />
        ) : delivery.isError ? (
          <ErrorState
            subject="the message"
            error={delivery.error}
            onRetry={() => void delivery.refetch()}
            retrying={delivery.isFetching}
          />
        ) : (
          // A new body for each message, so one failed "send again" never shows on the next.
          <DeliveryBody
            key={delivery.data.id}
            delivery={delivery.data}
            canManage={canManage}
            timezone={timezone}
          />
        ))}
    </Dialog>
  );
}
