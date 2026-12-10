'use client';

import type { Paginated } from '@rentflow/sdk';
import type { AuditLogEntry } from '@rentflow/types';
import {
  Button,
  Card,
  EmptyState,
  Input,
  Label,
  Pagination,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { keepPreviousData, useQuery, type QueryKey } from '@tanstack/react-query';
import { History, Search } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useId, type FormEvent, type ReactNode } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { formatDateTime } from '@/lib/format';
import { parsePage, withQuery } from '@/lib/url-state';

const PAGE_SIZE = 20;
const ACTION_MAX_LENGTH = 80;

export interface AuditLogQuery {
  page: number;
  pageSize: number;
  action: string | undefined;
}

interface AuditLogViewProps<T extends AuditLogEntry> {
  queryKey: (query: AuditLogQuery) => QueryKey;
  fetchPage: (query: AuditLogQuery, init: { signal: AbortSignal }) => Promise<Paginated<T>>;
  /** Time zone the entries are shown in. Undefined means the viewer's own. */
  timezone: string | undefined;
  /** Adds a Tenant column. Returns what to show for an entry. */
  tenantOf?: (entry: T) => ReactNode;
}

/** A paged, filterable audit log. The business and the platform each supply their own source. */
export function AuditLogView<T extends AuditLogEntry>({
  queryKey,
  fetchPage,
  timezone,
  tenantOf,
}: AuditLogViewProps<T>) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const filterId = useId();

  const page = parsePage(searchParams.get('page'));
  const action = (searchParams.get('action') ?? '').trim().slice(0, ACTION_MAX_LENGTH);
  const query: AuditLogQuery = { page, pageSize: PAGE_SIZE, action: action || undefined };

  const log = useQuery({
    queryKey: queryKey(query),
    queryFn: ({ signal }) => fetchPage(query, { signal }),
    placeholderData: keepPreviousData,
  });

  /** The URL is the single source of truth, so the view can be bookmarked and shared. */
  function show(next: { page: number; action: string }) {
    router.push(withQuery(pathname, { action: next.action, page: next.page }));
  }

  function onFilter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('action');
    show({ page: 1, action: typeof value === 'string' ? value.trim() : '' });
  }

  return (
    <Card>
      <form
        // Remounting on a new filter keeps the box in step with back/forward navigation.
        key={action}
        onSubmit={onFilter}
        role="search"
        className="flex flex-wrap items-end gap-3 border-b border-border p-5"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:max-w-xs">
          <Label htmlFor={filterId}>Action</Label>
          <Input
            id={filterId}
            name="action"
            defaultValue={action}
            maxLength={ACTION_MAX_LENGTH}
            placeholder="For example member.suspended"
            autoComplete="off"
          />
        </div>
        <Button type="submit" variant="outline">
          <Search aria-hidden="true" />
          Filter
        </Button>
        {action && (
          <Button variant="ghost" onClick={() => show({ page: 1, action: '' })}>
            Clear
          </Button>
        )}
      </form>

      {log.isPending ? (
        <RowsSkeleton label="Loading the audit log" rows={8} />
      ) : log.isError ? (
        <ErrorState
          subject="the audit log"
          error={log.error}
          onRetry={() => void log.refetch()}
          retrying={log.isFetching}
        />
      ) : log.data.items.length === 0 ? (
        <EmptyState
          icon={<History />}
          title={action ? 'No entries match this filter' : 'Nothing has been recorded yet'}
          description={
            action
              ? 'Try a different action, or clear the filter.'
              : 'Sign-ins and changes will appear here as they happen.'
          }
          action={
            page > 1 && (
              <Button variant="outline" onClick={() => show({ page: 1, action })}>
                Back to the first page
              </Button>
            )
          }
        />
      ) : (
        <>
          <Table aria-busy={log.isPlaceholderData}>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                {tenantOf && <TableHead>Tenant</TableHead>}
                <TableHead>Action</TableHead>
                <TableHead>Entity</TableHead>
                <TableHead>Actor</TableHead>
                <TableHead>IP address</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className={log.isPlaceholderData ? 'opacity-60' : undefined}>
              {log.data.items.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="whitespace-nowrap">
                    {formatDateTime(entry.createdAt, timezone)}
                  </TableCell>
                  {tenantOf && <TableCell>{tenantOf(entry)}</TableCell>}
                  <TableCell>
                    <code className="text-xs">{entry.action}</code>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {entry.entityType}
                    {entry.entityId && (
                      <code className="ml-2 text-xs text-muted-foreground" title={entry.entityId}>
                        {entry.entityId.slice(0, 8)}
                      </code>
                    )}
                  </TableCell>
                  <TableCell>
                    {entry.actor ? (
                      <span className="flex flex-col">
                        <span className="font-medium">{entry.actor.name}</span>
                        <span className="text-xs text-muted-foreground">{entry.actor.email}</span>
                      </span>
                    ) : (
                      <span className="text-muted-foreground">System</span>
                    )}
                  </TableCell>
                  <TableCell className="tabular-nums">{entry.ip ?? '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Pagination
            className="border-t border-border p-4"
            page={log.data.pagination.page}
            totalPages={log.data.pagination.totalPages}
            total={log.data.pagination.total}
            disabled={log.isPlaceholderData}
            onPageChange={(next) => show({ page: next, action })}
          />
        </>
      )}
    </Card>
  );
}
