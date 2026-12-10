'use client';

import type { TenantStatus } from '@rentflow/types';
import { Button, Card, EmptyState, Input, Label, Pagination, Select } from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Building2, Search } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useId, type FormEvent } from 'react';
import { TENANT_STATUS } from '@/components/billing/status-badges';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parsePage, withQuery } from '@/lib/url-state';
import { TenantsTable } from '../tenants-table';

const PAGE_SIZE = 20;
const SEARCH_MAX_LENGTH = 80;
const STATUSES: readonly TenantStatus[] = ['PENDING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED'];

interface View {
  page: number;
  q: string;
  status: TenantStatus | undefined;
}

export function TenantsList() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const baseId = useId();

  const view: View = {
    page: parsePage(searchParams.get('page')),
    q: (searchParams.get('q') ?? '').trim().slice(0, SEARCH_MAX_LENGTH),
    status: parseChoice(searchParams.get('status'), STATUSES),
  };
  const query = {
    page: view.page,
    pageSize: PAGE_SIZE,
    q: view.q || undefined,
    status: view.status,
  };
  const filtered = Boolean(view.q || view.status);

  const tenants = useQuery({
    queryKey: queryKeys.platform.tenants(query),
    queryFn: ({ signal }) => api.platform.tenants.list(query, { signal }),
    placeholderData: keepPreviousData,
  });

  /** The URL is the single source of truth, so the view can be bookmarked and shared. */
  function show(next: View) {
    router.push(withQuery(pathname, { ...next }));
  }

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const q = form.get('q');
    show({
      page: 1,
      q: typeof q === 'string' ? q.trim() : '',
      status: parseChoice(String(form.get('status') ?? ''), STATUSES),
    });
  }

  return (
    <Card>
      <form
        // Remounting on a new filter keeps the controls in step with back/forward navigation.
        key={`${view.q}|${view.status ?? ''}`}
        onSubmit={onSearch}
        role="search"
        className="flex flex-wrap items-end gap-3 border-b border-border p-5"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:max-w-xs">
          <Label htmlFor={`${baseId}-q`}>Search</Label>
          <Input
            id={`${baseId}-q`}
            name="q"
            type="search"
            defaultValue={view.q}
            maxLength={SEARCH_MAX_LENGTH}
            placeholder="Business name or address"
            autoComplete="off"
          />
        </div>
        <div className="flex w-44 flex-col gap-1.5">
          <Label htmlFor={`${baseId}-status`}>Status</Label>
          <Select
            id={`${baseId}-status`}
            name="status"
            defaultValue={view.status ?? ''}
            // Choosing a status applies it straight away, keeping the text typed so far.
            onChange={(event) => event.currentTarget.form?.requestSubmit()}
          >
            <option value="">All statuses</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {TENANT_STATUS[status].label}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="outline">
          <Search aria-hidden="true" />
          Search
        </Button>
        {filtered && (
          <Button variant="ghost" onClick={() => show({ page: 1, q: '', status: undefined })}>
            Clear
          </Button>
        )}
      </form>

      {tenants.isPending ? (
        <RowsSkeleton label="Loading tenants" rows={8} />
      ) : tenants.isError ? (
        <ErrorState
          subject="the tenants"
          error={tenants.error}
          onRetry={() => void tenants.refetch()}
          retrying={tenants.isFetching}
        />
      ) : tenants.data.items.length === 0 ? (
        <EmptyState
          icon={<Building2 />}
          title={filtered ? 'No tenants match this search' : 'No tenants yet'}
          description={
            filtered
              ? 'Try different words or another status, or clear the search.'
              : 'Businesses appear here when they register.'
          }
          action={
            view.page > 1 && (
              <Button variant="outline" onClick={() => show({ ...view, page: 1 })}>
                Back to the first page
              </Button>
            )
          }
        />
      ) : (
        <>
          <TenantsTable tenants={tenants.data.items} stale={tenants.isPlaceholderData} />
          <Pagination
            className="border-t border-border p-4"
            page={tenants.data.pagination.page}
            totalPages={tenants.data.pagination.totalPages}
            total={tenants.data.pagination.total}
            disabled={tenants.isPlaceholderData}
            onPageChange={(page) => show({ ...view, page })}
          />
        </>
      )}
    </Card>
  );
}
