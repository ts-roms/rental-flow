'use client';

import { INVENTORY_MOVEMENT_TYPES } from '@rentflow/types';
import { Button, EmptyState } from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { MOVEMENT_LABELS } from '@/components/catalog/labels';
import { MovementsTable } from '@/components/inventory/movements-table';
import { useBranchFilterOptions } from '@/components/inventory/use-active-branches';
import { FilterForm, FilterSelect } from '@/components/list/filter-form';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parseId, parsePage } from '@/lib/url-state';

const PAGE_SIZE = 20;
const TAB = 'movements';

/** The history of every change to stock and assets, newest first. */
export function Movements() {
  const { params, show } = useUrlView();
  const branchOptions = useBranchFilterOptions();

  const view = {
    page: parsePage(params.get('page')),
    type: parseChoice(params.get('type'), INVENTORY_MOVEMENT_TYPES),
    branch: parseId(params.get('branch')),
  };
  const query = { page: view.page, pageSize: PAGE_SIZE, type: view.type, branchId: view.branch };
  const filtered = Boolean(view.type || view.branch);

  const movements = useQuery({
    queryKey: queryKeys.catalog.movements(query),
    queryFn: ({ signal }) => api.inventory.movements(query, { signal }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <FilterForm
        resetKey={`${view.type ?? ''}|${view.branch ?? ''}`}
        filtered={filtered}
        searchable={false}
        onClear={() => show({ tab: TAB })}
        onApply={(read) =>
          show({
            tab: TAB,
            page: 1,
            type: parseChoice(read('type'), INVENTORY_MOVEMENT_TYPES),
            branch: parseId(read('branch')),
          })
        }
      >
        <FilterSelect
          name="type"
          label="Type"
          allLabel="All types"
          defaultValue={view.type}
          options={INVENTORY_MOVEMENT_TYPES.map((type) => ({
            value: type,
            label: MOVEMENT_LABELS[type],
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
        query={movements}
        subject="the movements"
        onPageChange={(page) => show({ tab: TAB, ...view, page })}
        empty={
          <EmptyState
            icon={<History />}
            title={filtered ? 'No movements match these filters' : 'No movements yet'}
            description={
              filtered
                ? 'Try another type or branch, or clear the filters.'
                : 'Every receipt, adjustment, transfer, and asset change is recorded here.'
            }
            action={
              view.page > 1 && (
                <Button variant="outline" onClick={() => show({ tab: TAB, ...view, page: 1 })}>
                  Back to the first page
                </Button>
              )
            }
          />
        }
      >
        {(items, stale) => <MovementsTable movements={items} stale={stale} />}
      </PagedList>
    </>
  );
}
