'use client';

import { Button, EmptyState } from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Boxes } from 'lucide-react';
import { BalancesTable } from '@/components/inventory/balances-table';
import { useBranchFilterOptions } from '@/components/inventory/use-active-branches';
import {
  FilterForm,
  FilterSelect,
  SEARCH_MAX_LENGTH,
  SearchInput,
} from '@/components/list/filter-form';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { parseId, parsePage } from '@/lib/url-state';

const PAGE_SIZE = 20;

/** Counted stock per product, variant, and branch. */
export function Stock() {
  const { params, show } = useUrlView();
  const branchOptions = useBranchFilterOptions();

  const view = {
    page: parsePage(params.get('page')),
    q: (params.get('q') ?? '').trim().slice(0, SEARCH_MAX_LENGTH),
    branch: parseId(params.get('branch')),
  };
  const query = {
    page: view.page,
    pageSize: PAGE_SIZE,
    q: view.q || undefined,
    branchId: view.branch,
  };
  const filtered = Boolean(view.q || view.branch);

  const balances = useQuery({
    queryKey: queryKeys.catalog.balances(query),
    queryFn: ({ signal }) => api.inventory.balances(query, { signal }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <FilterForm
        resetKey={`${view.q}|${view.branch ?? ''}`}
        filtered={filtered}
        onClear={() => show({})}
        onApply={(read) => show({ page: 1, q: read('q'), branch: parseId(read('branch')) })}
      >
        <SearchInput defaultValue={view.q} placeholder="Product name or SKU" />
        <FilterSelect
          name="branch"
          label="Branch"
          allLabel="All branches"
          defaultValue={view.branch}
          options={branchOptions}
        />
      </FilterForm>
      <PagedList
        query={balances}
        subject="the stock"
        onPageChange={(page) => show({ ...view, page })}
        empty={
          <EmptyState
            icon={<Boxes />}
            title={filtered ? 'No stock matches these filters' : 'No counted stock yet'}
            description={
              filtered
                ? 'Try different words or another branch, or clear the filters.'
                : 'Stock appears here once units of a counted product are received at a branch.'
            }
            action={
              view.page > 1 && (
                <Button variant="outline" onClick={() => show({ ...view, page: 1 })}>
                  Back to the first page
                </Button>
              )
            }
          />
        }
      >
        {(items, stale) => <BalancesTable balances={items} stale={stale} />}
      </PagedList>
    </>
  );
}
