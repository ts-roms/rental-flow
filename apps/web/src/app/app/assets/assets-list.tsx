'use client';

import {
  ASSET_CONDITIONS,
  ASSET_OPERATIONAL_STATUSES,
  type AssetCondition,
  type AssetOperationalStatus,
} from '@rentflow/types';
import { Button, Card, EmptyState } from '@rentflow/ui';
import { ASSET_SORT_FIELDS } from '@rentflow/validation';
import { keepPreviousData, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, ScanBarcode, Upload } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { CsvImportDialog } from '@/components/catalog/csv-import-dialog';
import { ExportCsvButton } from '@/components/catalog/export-csv-button';
import { ASSET_STATUS, CONDITION_LABELS } from '@/components/catalog/labels';
import { AssetsTable } from '@/components/inventory/assets-table';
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
import { parseChoice, parseId, parsePage, parseSortParam } from '@/lib/url-state';

const PAGE_SIZE = 20;
const IMPORT_COLUMNS = [
  'asset_tag',
  'product_sku',
  'variant',
  'branch_code',
  'serial_number',
  'barcode',
  'condition',
  'purchase_date',
  'purchase_cost',
  'replacement_value',
  'notes',
  'attr:<key>',
];

type StatusChoice = AssetOperationalStatus | 'all';
const STATUS_TABS: readonly { value: StatusChoice; label: string }[] = [
  { value: 'all', label: 'All' },
  ...ASSET_OPERATIONAL_STATUSES.map((status) => ({
    value: status,
    label: ASSET_STATUS[status].label,
  })),
];

interface View {
  page: number;
  q: string;
  product: string | undefined;
  branch: string | undefined;
  status: AssetOperationalStatus | undefined;
  condition: AssetCondition | undefined;
  sort: string | undefined;
}

function AssetsView({ canManage }: { canManage: boolean }) {
  const { can } = useAuth();
  const { params, show } = useUrlView();
  const branchOptions = useBranchFilterOptions();
  const products = useProductOptions('SERIALIZED', { enabled: can('catalog.read') });

  const view: View = {
    page: parsePage(params.get('page')),
    q: (params.get('q') ?? '').trim().slice(0, SEARCH_MAX_LENGTH),
    product: parseId(params.get('product')),
    branch: parseId(params.get('branch')),
    status: parseChoice(params.get('status'), ASSET_OPERATIONAL_STATUSES),
    condition: parseChoice(params.get('condition'), ASSET_CONDITIONS),
    sort: parseSortParam(params.get('sort'), ASSET_SORT_FIELDS),
  };
  const query = {
    page: view.page,
    pageSize: PAGE_SIZE,
    q: view.q || undefined,
    productId: view.product,
    branchId: view.branch,
    status: view.status,
    condition: view.condition,
    sort: view.sort,
  };
  const filtered = Boolean(view.q || view.product || view.branch || view.status || view.condition);

  const assets = useQuery({
    queryKey: queryKeys.catalog.assets(query),
    queryFn: ({ signal }) => api.assets.list(query, { signal }),
    placeholderData: keepPreviousData,
  });
  const counts = useQueries({
    queries: STATUS_TABS.map((tab) => {
      const countQuery = {
        ...query,
        page: 1,
        pageSize: 1,
        sort: undefined,
        status: tab.value === 'all' ? undefined : tab.value,
      };
      return {
        queryKey: queryKeys.catalog.assets(countQuery),
        queryFn: ({ signal }: { signal: AbortSignal }) => api.assets.list(countQuery, { signal }),
        placeholderData: keepPreviousData,
      };
    }),
  });

  return (
    <Card>
      <div className="px-5 pt-5">
        <StatusTabs
          label="Show assets by status"
          tabs={STATUS_TABS}
          selected={view.status ?? 'all'}
          counts={counts.map((count) => count.data?.pagination.total)}
          urgent={['DAMAGED', 'LOST']}
          onSelect={(value) =>
            show({ ...view, page: 1, status: value === 'all' ? undefined : value })
          }
        />
      </div>
      <FilterForm
        resetKey={[view.q, view.product, view.branch, view.condition].join('|')}
        filtered={filtered}
        onClear={() => show({ sort: view.sort })}
        onApply={(read) =>
          show({
            page: 1,
            q: read('q'),
            product: parseId(read('product')),
            branch: parseId(read('branch')),
            status: view.status,
            condition: parseChoice(read('condition'), ASSET_CONDITIONS),
            sort: view.sort,
          })
        }
      >
        <SearchInput defaultValue={view.q} placeholder="Tag, serial number, or barcode" />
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
        <FilterSelect
          name="condition"
          label="Condition"
          allLabel="Any condition"
          defaultValue={view.condition}
          options={ASSET_CONDITIONS.map((condition) => ({
            value: condition,
            label: CONDITION_LABELS[condition],
          }))}
        />
      </FilterForm>

      <PagedList
        query={assets}
        subject="the assets"
        onPageChange={(page) => show({ ...view, page })}
        empty={
          <EmptyState
            icon={<ScanBarcode />}
            title={filtered ? 'No assets match these filters' : 'No assets yet'}
            description={
              filtered
                ? 'Try different words or filters, or clear them.'
                : 'An asset is one physical item tracked on its own, with its own tag, condition, and history.'
            }
            action={
              view.page > 1 ? (
                <Button variant="outline" onClick={() => show({ ...view, page: 1 })}>
                  Back to the first page
                </Button>
              ) : (
                !filtered &&
                canManage && (
                  <Button asChild>
                    <Link href="/app/assets/new">
                      <Plus aria-hidden="true" />
                      Register asset
                    </Link>
                  </Button>
                )
              )
            }
          />
        }
      >
        {(items, stale) => (
          <AssetsTable
            assets={items}
            stale={stale}
            sort={view.sort}
            onSort={(sort) => show({ ...view, page: 1, sort })}
          />
        )}
      </PagedList>
    </Card>
  );
}

export function Assets() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [importing, setImporting] = useState(false);
  const canManage = can('inventory.manage');

  return (
    <>
      <PageHeader
        title="Assets"
        description="Every individually tracked item, with its condition and status."
        actions={
          can('inventory.read') && (
            <div className="flex flex-wrap gap-2">
              <ExportCsvButton exporter={() => api.assets.exportCsv()} />
              {canManage && (
                <>
                  <Button variant="outline" onClick={() => setImporting(true)}>
                    <Upload aria-hidden="true" />
                    Import CSV
                  </Button>
                  <Button asChild>
                    <Link href="/app/assets/new">
                      <Plus aria-hidden="true" />
                      Register asset
                    </Link>
                  </Button>
                </>
              )}
            </div>
          )
        }
      />
      <RequirePermission permission="inventory.read">
        <AssetsView canManage={canManage} />
        <CsvImportDialog
          open={importing}
          onClose={() => setImporting(false)}
          subject="assets"
          columns={IMPORT_COLUMNS}
          importer={(csv) => api.assets.importCsv({ csv })}
          onImported={() => queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all })}
        />
      </RequirePermission>
    </>
  );
}
