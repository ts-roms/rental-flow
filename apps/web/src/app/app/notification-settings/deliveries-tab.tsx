'use client';

import type { NotificationAudience, NotificationDelivery } from '@rentflow/types';
import {
  Button,
  Card,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { MailSearch } from 'lucide-react';
import { FilterForm, FilterSelect, SearchInput } from '@/components/list/filter-form';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import {
  AUDIENCE_LABELS,
  CHANNEL_ICONS,
  CHANNEL_LABELS,
  CHANNEL_ORDER,
  DELIVERY_STATUS_LABELS,
  DELIVERY_STATUSES,
  DeliveryStatusBadge,
} from '@/components/notifications/labels';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatTime } from '@/components/bookings/time';
import { formatDate } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parseId, parsePage } from '@/lib/url-state';
import { DeliveryDialog } from './delivery-dialog';

const PAGE_SIZE = 20;
const AUDIENCES: readonly NotificationAudience[] = ['CUSTOMER', 'STAFF'];

function DeliveriesTable({
  deliveries,
  stale,
  timezone,
  onOpen,
}: {
  deliveries: NotificationDelivery[];
  stale: boolean;
  timezone: string | undefined;
  onOpen: (delivery: NotificationDelivery) => void;
}) {
  return (
    <Table className={stale ? 'opacity-60' : undefined}>
      <TableHeader>
        <TableRow>
          <TableHead>When</TableHead>
          <TableHead>Notification</TableHead>
          <TableHead>To</TableHead>
          <TableHead>Sent as</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Attempts</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {deliveries.map((delivery) => (
          <TableRow
            key={delivery.id}
            className="cursor-pointer hover:bg-muted"
            onClick={() => onOpen(delivery)}
          >
            <TableCell className="whitespace-nowrap">
              <span className="flex flex-col">
                <span>{formatDate(delivery.createdAt, timezone)}</span>
                <span className="text-xs text-muted-foreground">
                  {formatTime(delivery.createdAt, timezone)}
                </span>
              </span>
            </TableCell>
            <TableCell>
              <span className="flex flex-col">
                <span className="font-medium">{delivery.eventLabel}</span>
                <span className="text-xs text-muted-foreground">
                  {AUDIENCE_LABELS[delivery.audience]}
                </span>
              </span>
            </TableCell>
            <TableCell>
              <span className="flex flex-col">
                <span>{delivery.recipientName || '—'}</span>
                {delivery.recipient && (
                  <span className="break-all text-xs text-muted-foreground">
                    {delivery.recipient}
                  </span>
                )}
              </span>
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <span className="inline-flex items-center gap-1.5">
                {(() => {
                  const Icon = CHANNEL_ICONS[delivery.channel];
                  return <Icon aria-hidden="true" className="size-4 text-muted-foreground" />;
                })()}
                {CHANNEL_LABELS[delivery.channel]}
              </span>
            </TableCell>
            <TableCell>
              <DeliveryStatusBadge status={delivery.status} />
            </TableCell>
            <TableCell className="text-right tabular-nums">{delivery.attempts}</TableCell>
            <TableCell className="text-right">
              <Button
                variant="outline"
                size="sm"
                aria-label={`Open the message “${delivery.eventLabel}” to ${delivery.recipientName || delivery.recipient}`}
                onClick={(click) => {
                  // The row opens the message too; one click must not open it twice.
                  click.stopPropagation();
                  onOpen(delivery);
                }}
              >
                Open
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Every message the business sent or tried to send, newest first. */
export function DeliveriesTab({ canManage }: { canManage: boolean }) {
  const { session } = useAuth();
  const timezone = session?.tenant?.timezone;
  const { params, show } = useUrlView();

  const view = {
    page: parsePage(params.get('page')),
    q: params.get('q')?.trim() || undefined,
    status: parseChoice(params.get('status'), DELIVERY_STATUSES),
    channel: parseChoice(params.get('channel'), CHANNEL_ORDER),
    audience: parseChoice(params.get('audience'), AUDIENCES),
    open: parseId(params.get('open')),
  };
  /** The address for a view. The open message is dropped unless it is named. */
  const go = (next: Partial<typeof view>) => {
    const merged = { ...view, open: undefined, ...next };
    show({ tab: 'sent', ...merged });
  };
  const filtered = Boolean(view.q || view.status || view.channel || view.audience);

  const query = {
    page: view.page,
    pageSize: PAGE_SIZE,
    q: view.q,
    status: view.status,
    channel: view.channel,
    audience: view.audience,
  };
  const deliveries = useQuery({
    queryKey: queryKeys.notifications.deliveries(query),
    queryFn: ({ signal }) => api.notifications.deliveries.list(query, { signal }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <Card>
        <FilterForm
          resetKey={[view.q, view.status, view.channel, view.audience].join('|')}
          filtered={filtered}
          onClear={() => show({ tab: 'sent' })}
          onApply={(read) =>
            go({
              page: 1,
              q: read('q') || undefined,
              status: parseChoice(read('status'), DELIVERY_STATUSES),
              channel: parseChoice(read('channel'), CHANNEL_ORDER),
              audience: parseChoice(read('audience'), AUDIENCES),
            })
          }
        >
          <SearchInput defaultValue={view.q ?? ''} placeholder="Name, address or subject" />
          <FilterSelect
            name="status"
            label="Status"
            allLabel="All statuses"
            defaultValue={view.status}
            options={DELIVERY_STATUSES.map((status) => ({
              value: status,
              label: DELIVERY_STATUS_LABELS[status],
            }))}
          />
          <FilterSelect
            name="channel"
            label="Sent as"
            allLabel="Every kind"
            defaultValue={view.channel}
            options={CHANNEL_ORDER.map((channel) => ({
              value: channel,
              label: CHANNEL_LABELS[channel],
            }))}
          />
          <FilterSelect
            name="audience"
            label="Sent to"
            allLabel="Everyone"
            defaultValue={view.audience}
            options={AUDIENCES.map((audience) => ({
              value: audience,
              label: audience === 'CUSTOMER' ? 'Customers' : 'Your team',
            }))}
          />
        </FilterForm>
        <PagedList
          query={deliveries}
          subject="the sent messages"
          onPageChange={(page) => go({ page })}
          empty={
            <EmptyState
              icon={<MailSearch />}
              title={
                view.page > 1
                  ? 'Nothing on this page'
                  : filtered
                    ? 'No messages match these filters'
                    : 'Nothing has been sent yet'
              }
              description={
                view.page > 1
                  ? undefined
                  : filtered
                    ? 'Try other words or filters, or clear them.'
                    : 'Every email, text message and in-app message the business sends is listed here, with whether it arrived.'
              }
              action={
                view.page > 1 ? (
                  <Button variant="outline" onClick={() => go({ page: 1 })}>
                    Back to the first page
                  </Button>
                ) : (
                  filtered && (
                    <Button variant="outline" onClick={() => show({ tab: 'sent' })}>
                      Clear the filters
                    </Button>
                  )
                )
              }
            />
          }
        >
          {(items, stale) => (
            <>
              <DeliveriesTable
                deliveries={items}
                stale={stale}
                timezone={timezone}
                onOpen={(delivery) => go({ open: delivery.id })}
              />
              <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
                {timezone ? `Times are shown in ${timezone} time. ` : ''}
                &ldquo;Skipped&rdquo; means the message was not sent, for example because text
                messages are not set up or the person has no address for it.
              </p>
            </>
          )}
        </PagedList>
      </Card>

      <DeliveryDialog
        id={view.open ?? null}
        canManage={canManage}
        timezone={timezone}
        onClose={() => go({})}
      />
    </>
  );
}
