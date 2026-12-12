'use client';

import { RESOURCE_STATUSES, type ResourceStatus } from '@rentflow/types';
import { Button, Card, Dialog, EmptyState } from '@rentflow/ui';
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { CalendarClock, Plus } from 'lucide-react';
import { useState } from 'react';
import { RESOURCE_STATUS } from '@/components/catalog/labels';
import { ResourceForm } from '@/components/inventory/resource-form';
import { ResourcesTable } from '@/components/inventory/resources-table';
import { useBranchFilterOptions } from '@/components/inventory/use-active-branches';
import {
  FilterForm,
  FilterSelect,
  SEARCH_MAX_LENGTH,
  SearchInput,
} from '@/components/list/filter-form';
import { PagedList } from '@/components/list/paged-list';
import { StatusTabs } from '@/components/list/status-tabs';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useProductOptions } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parseId, parsePage } from '@/lib/url-state';

const PAGE_SIZE = 20;

type StatusChoice = ResourceStatus | 'all';
const STATUS_TABS: readonly { value: StatusChoice; label: string }[] = [
  { value: 'all', label: 'All' },
  ...RESOURCE_STATUSES.map((status) => ({ value: status, label: RESOURCE_STATUS[status].label })),
];

function ResourcesView({ canManage, onAdd }: { canManage: boolean; onAdd: () => void }) {
  const { can } = useAuth();
  const { params, show } = useUrlView();
  const branchOptions = useBranchFilterOptions();
  const products = useProductOptions('RESOURCE', { enabled: can('catalog.read') });

  const view = {
    page: parsePage(params.get('page')),
    q: (params.get('q') ?? '').trim().slice(0, SEARCH_MAX_LENGTH),
    product: parseId(params.get('product')),
    branch: parseId(params.get('branch')),
    status: parseChoice<ResourceStatus>(params.get('status'), RESOURCE_STATUSES),
  };
  const query = {
    page: view.page,
    pageSize: PAGE_SIZE,
    q: view.q || undefined,
    productId: view.product,
    branchId: view.branch,
    status: view.status,
  };
  const filtered = Boolean(view.q || view.product || view.branch || view.status);

  const resources = useQuery({
    queryKey: queryKeys.catalog.resources(query),
    queryFn: ({ signal }) => api.resources.list(query, { signal }),
    placeholderData: keepPreviousData,
  });
  const counts = useQueries({
    queries: STATUS_TABS.map((tab) => {
      const countQuery = {
        ...query,
        page: 1,
        pageSize: 1,
        status: tab.value === 'all' ? undefined : tab.value,
      };
      return {
        queryKey: queryKeys.catalog.resources(countQuery),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          api.resources.list(countQuery, { signal }),
        placeholderData: keepPreviousData,
      };
    }),
  });

  return (
    <Card>
      <div className="px-5 pt-5">
        <StatusTabs
          label="Show resources by status"
          tabs={STATUS_TABS}
          selected={view.status ?? 'all'}
          counts={counts.map((count) => count.data?.pagination.total)}
          urgent={['MAINTENANCE']}
          onSelect={(value) =>
            show({ ...view, page: 1, status: value === 'all' ? undefined : value })
          }
        />
      </div>
      <FilterForm
        resetKey={[view.q, view.product, view.branch].join('|')}
        filtered={filtered}
        onClear={() => show({})}
        onApply={(read) =>
          show({
            page: 1,
            q: read('q'),
            product: parseId(read('product')),
            branch: parseId(read('branch')),
            status: view.status,
          })
        }
      >
        <SearchInput defaultValue={view.q} placeholder="Code or name" />
        <FilterSelect
          name="product"
          label="Product"
          allLabel="All products"
          defaultValue={view.product}
          options={(products.data?.items ?? []).map((product) => ({
            value: product.id,
            label: product.name,
          }))}
        />
        <FilterSelect
          name="branch"
          label="Branch"
          allLabel="All branches"
          defaultValue={view.branch}
          options={branchOptions}
        />
      </FilterForm>
      <PagedList
        query={resources}
        subject="the resources"
        onPageChange={(page) => show({ ...view, page })}
        empty={
          <EmptyState
            icon={<CalendarClock />}
            title={filtered ? 'No resources match these filters' : 'No resources yet'}
            description={
              filtered
                ? 'Try different words or filters, or clear them.'
                : 'A resource is something booked by time, such as a court, a room, or a hall.'
            }
            action={
              view.page > 1 ? (
                <Button variant="outline" onClick={() => show({ ...view, page: 1 })}>
                  Back to the first page
                </Button>
              ) : (
                !filtered &&
                canManage && (
                  <Button onClick={onAdd}>
                    <Plus aria-hidden="true" />
                    Add resource
                  </Button>
                )
              )
            }
          />
        }
      >
        {(items, stale) => <ResourcesTable resources={items} stale={stale} />}
      </PagedList>
    </Card>
  );
}

export function Resources() {
  const { can } = useAuth();
  const [adding, setAdding] = useState(false);
  const canManage = can('inventory.manage');

  return (
    <>
      <PageHeader
        title="Resources"
        description="Courts, rooms, and other things that are booked by time."
        actions={
          canManage &&
          can('inventory.read') && (
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              Add resource
            </Button>
          )
        }
      />
      <RequirePermission permission="inventory.read">
        <ResourcesView canManage={canManage} onAdd={() => setAdding(true)} />
        <Dialog open={adding} onClose={() => setAdding(false)} size="lg" title="Add resource">
          {adding && <ResourceForm onDone={() => setAdding(false)} />}
        </Dialog>
      </RequirePermission>
    </>
  );
}
