'use client';

import type { MyNotificationPreference, NotificationChannel } from '@rentflow/types';
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from '@rentflow/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellOff } from 'lucide-react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { asEventKey, CHANNEL_LABELS, CHANNEL_ORDER } from '@/components/notifications/labels';
import { Switch } from '@/components/storefront-admin/switch';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';

interface Change {
  event: string;
  channel: NotificationChannel;
  enabled: boolean;
}

function PreferencesTable({ preferences }: { preferences: MyNotificationPreference[] }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const save = useMutation({
    // Only the switch that was moved is sent.
    mutationFn: (change: Change) =>
      api.notifications.setMyPreferences({
        switches: [{ ...change, event: asEventKey(change.event) }],
      }),
    onSuccess: (saved) => queryClient.setQueryData(queryKeys.notifications.myPreferences, saved),
    onError: (error) => {
      toast({
        variant: 'error',
        title: 'Your preference was not saved',
        description: errorMessage(error),
      });
      // Show what is true now.
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.myPreferences });
    },
  });

  const channels = CHANNEL_ORDER.filter((channel) =>
    preferences.some((event) => event.channels.some((item) => item.channel === channel)),
  );
  const pending = save.isPending ? save.variables : undefined;

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Notification</TableHead>
          {channels.map((channel) => (
            <TableHead key={channel} className="w-40">
              {CHANNEL_LABELS[channel]}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {preferences.map((event) => (
          <TableRow key={event.key}>
            <TableCell>
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">{event.label}</span>
                <span className="text-muted-foreground">{event.description}</span>
              </span>
            </TableCell>
            {channels.map((channel) => {
              const setting = event.channels.find((item) => item.channel === channel);
              if (!setting) {
                return (
                  <TableCell key={channel} className="text-muted-foreground">
                    <span aria-hidden="true">—</span>
                    <span className="sr-only">Not available</span>
                  </TableCell>
                );
              }
              const moving = pending?.event === event.key && pending.channel === channel;
              const checked = moving ? pending.enabled : setting.enabled;
              return (
                <TableCell key={channel}>
                  <span className="flex flex-col items-start gap-1">
                    <Switch
                      label={`${event.label}: ${CHANNEL_LABELS[channel].toLowerCase()}`}
                      // A notification the business switched off is not sent, whatever is chosen here.
                      checked={setting.businessEnabled && checked}
                      disabled={!setting.businessEnabled || save.isPending}
                      onChange={(enabled) => save.mutate({ event: event.key, channel, enabled })}
                    />
                    {!setting.businessEnabled && (
                      <span className="text-xs text-muted-foreground">
                        Switched off for the whole business
                      </span>
                    )}
                  </span>
                </TableCell>
              );
            })}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Which notifications the signed-in person wants, and how. */
export function PreferencesTab() {
  const preferences = useQuery({
    queryKey: queryKeys.notifications.myPreferences,
    queryFn: ({ signal }) => api.notifications.myPreferences({ signal }),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>What you want to be told about</CardTitle>
        <CardDescription>
          These switches are yours alone and take effect at once. You only see the notifications
          your role can receive. &ldquo;In the app&rdquo; means the bell at the top of the page.
        </CardDescription>
      </CardHeader>
      {preferences.isPending ? (
        <RowsSkeleton label="Loading your preferences" rows={6} />
      ) : preferences.isError ? (
        <ErrorState
          subject="your preferences"
          error={preferences.error}
          onRetry={() => void preferences.refetch()}
          retrying={preferences.isFetching}
        />
      ) : preferences.data.length === 0 ? (
        <EmptyState
          icon={<BellOff />}
          title="There is nothing to choose"
          description="Your role does not receive any notifications at the moment."
        />
      ) : (
        <PreferencesTable preferences={preferences.data} />
      )}
    </Card>
  );
}
