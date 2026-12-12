'use client';

import {
  INVENTORY_MODEL_LABELS,
  INVENTORY_MODELS,
  type InventoryModel,
  type ProductStatus,
  type ProductSummary,
} from '@rentflow/types';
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
  cn,
} from '@rentflow/ui';
import { PRODUCT_SORT_FIELDS } from '@rentflow/validation';
import { keepPreviousData, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Package, Plus, Upload } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CsvImportDialog } from '@/components/catalog/csv-import-dialog';
import { ExportCsvButton } from '@/components/catalog/export-csv-button';
import { INVENTORY_MODEL_ICONS, PRODUCT_STATUS, StatusBadge } from '@/components/catalog/labels';
import { StatusTabs } from '@/components/list/status-tabs';
import {
  FilterForm,
  FilterSelect,
  SEARCH_MAX_LENGTH,
  SearchInput,
} from '@/components/list/filter-form';
import { PagedList } from '@/components/list/paged-list';
import { SortableHead } from '@/components/list/sortable-head';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useCategories } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parseId, parsePage, parseSortParam } from '@/lib/url-state';
import { categoryOptions } from './category-options';

const PAGE_SIZE = 20;
const STATUSES: readonly ProductStatus[] = ['DRAFT', 'ACTIVE', 'ARCHIVED'];
const IMPORT_COLUMNS = [
  'name',
  'sku',
  'category',
  'inventory_model',
  'status',
  'replacement_value',
  'description',
  'attr:<key>',
];

type StatusChoice = ProductStatus | 'all';
const STATUS_TABS: readonly { value: StatusChoice; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'ACTIVE', label: PRODUCT_STATUS.ACTIVE.label },
  { value: 'DRAFT', label: PRODUCT_STATUS.DRAFT.label },
  { value: 'ARCHIVED', label: PRODUCT_STATUS.ARCHIVED.label },
];

/** How much of a product can be rented now, as a figure and a bar. */
function Availability({ available, total }: { available: number; total: number }) {
  const share = total > 0 ? available / total : 0;
  return (
    <span className="ml-auto flex w-32 flex-col items-end gap-1">
      <span className="text-sm tabular-nums">
        <span className={cn('font-semibold', total > 0 && available === 0 && 'text-destructive')}>
          {available.toLocaleString()}
        </span>
        <span className="text-muted-foreground"> / {total.toLocaleString()}</span>
      </span>
      {/* Repeats the figures above it, so it is hidden from screen readers. */}
      <span aria-hidden="true" className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        {available > 0 && (
          <span
            className={cn('block h-full rounded-full', share < 0.25 ? 'bg-warning' : 'bg-success')}
            style={{ width: `${share * 100}%` }}
          />
        )}
      </span>
    </span>
  );
}

interface View {
  page: number;
  q: string;
  category: string | undefined;
  status: ProductStatus | undefined;
  model: InventoryModel | undefined;
  sort: string | undefined;
}

const CLEARED: View = {
  page: 1,
  q: '',
  category: undefined,
  status: undefined,
  model: undefined,
  sort: undefined,
};

function ProductsTable({
  products,
  stale,
  sort,
  onSort,
}: {
  products: readonly ProductSummary[];
  stale: boolean;
  sort: string | undefined;
  onSort: (sort: string) => void;
}) {
  const { session } = useAuth();
  const router = useRouter();
  const timezone = session?.tenant?.timezone;
  return (
    <Table aria-busy={stale}>
      <TableHeader>
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <SortableHead field="name" sort={sort} onSort={onSort}>
            Name
          </SortableHead>
          <SortableHead field="sku" sort={sort} onSort={onSort}>
            SKU
          </SortableHead>
          <TableHead>Category</TableHead>
          <TableHead>Tracked as</TableHead>
          <SortableHead field="status" sort={sort} onSort={onSort}>
            Status
          </SortableHead>
          <TableHead className="text-right">Available / total</TableHead>
          <SortableHead field="updatedAt" sort={sort} onSort={onSort}>
            Updated
          </SortableHead>
          <TableHead className="relative w-8">
            <span className="sr-only">Open</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className={stale ? 'opacity-60' : undefined}>
        {products.map((product) => {
          const ModelIcon = INVENTORY_MODEL_ICONS[product.inventoryModel];
          const href = `/app/products/${product.id}`;
          return (
            <TableRow
              key={product.id}
              className={cn('cursor-pointer', product.status === 'ARCHIVED' && 'opacity-70')}
              onClick={(event) => {
                if ((event.target as HTMLElement).closest('a, button')) return;
                if (window.getSelection()?.toString()) return;
                router.push(href);
              }}
            >
              <TableCell>
                <span className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
                  >
                    <Package className="size-5" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <TextLink href={href} className="font-semibold">
                      {product.name}
                    </TextLink>
                    {product.variantCount > 0 && (
                      <span className="text-xs text-muted-foreground">
                        {product.variantCount.toLocaleString()}{' '}
                        {product.variantCount === 1 ? 'variant' : 'variants'}
                      </span>
                    )}
                  </span>
                </span>
              </TableCell>
              <TableCell>
                {product.sku ? (
                  <code className="rounded-md bg-muted px-1.5 py-0.5 text-xs">{product.sku}</code>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </TableCell>
              <TableCell>
                <span className="whitespace-nowrap rounded-full border border-border px-2.5 py-0.5 text-xs font-medium">
                  {product.category.name}
                </span>
              </TableCell>
              <TableCell>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm">
                  <ModelIcon aria-hidden="true" className="size-4 text-muted-foreground" />
                  {INVENTORY_MODEL_LABELS[product.inventoryModel]}
                </span>
              </TableCell>
              <TableCell>
                <StatusBadge map={PRODUCT_STATUS} status={product.status} />
              </TableCell>
              <TableCell className="text-right">
                <Availability available={product.stock.available} total={product.stock.total} />
              </TableCell>
              <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                {formatDate(product.updatedAt, timezone)}
              </TableCell>
              <TableCell className="text-muted-foreground">
                <ChevronRight aria-hidden="true" className="size-4" />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function ProductsView({ canManage }: { canManage: boolean }) {
  const { params, show } = useUrlView();
  const categories = useCategories();

  const view: View = {
    page: parsePage(params.get('page')),
    q: (params.get('q') ?? '').trim().slice(0, SEARCH_MAX_LENGTH),
    category: parseId(params.get('category')),
    status: parseChoice(params.get('status'), STATUSES),
    model: parseChoice(params.get('model'), INVENTORY_MODELS),
    sort: parseSortParam(params.get('sort'), PRODUCT_SORT_FIELDS),
  };
  const query = {
    page: view.page,
    pageSize: PAGE_SIZE,
    q: view.q || undefined,
    categoryId: view.category,
    status: view.status,
    inventoryModel: view.model,
    sort: view.sort,
  };
  const filtered = Boolean(view.q || view.category || view.status || view.model);

  const products = useQuery({
    queryKey: queryKeys.catalog.products(query),
    queryFn: ({ signal }) => api.products.list(query, { signal }),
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
        queryKey: queryKeys.catalog.products(countQuery),
        queryFn: ({ signal }: { signal: AbortSignal }) => api.products.list(countQuery, { signal }),
        placeholderData: keepPreviousData,
      };
    }),
  });

  return (
    <Card>
      <div className="px-5 pt-5">
        <StatusTabs
          label="Show products by status"
          tabs={STATUS_TABS}
          selected={view.status ?? 'all'}
          counts={counts.map((count) => count.data?.pagination.total)}
          onSelect={(value) =>
            show({ ...view, page: 1, status: value === 'all' ? undefined : value })
          }
        />
      </div>
      <FilterForm
        resetKey={[view.q, view.category, view.model].join('|')}
        filtered={filtered}
        onClear={() => show({ ...CLEARED, sort: view.sort })}
        onApply={(read) =>
          show({
            page: 1,
            q: read('q'),
            category: parseId(read('category')),
            status: view.status,
            model: parseChoice(read('model'), INVENTORY_MODELS),
            sort: view.sort,
          })
        }
      >
        <SearchInput defaultValue={view.q} placeholder="Name or SKU" />
        <FilterSelect
          name="category"
          label="Category"
          allLabel="All categories"
          defaultValue={view.category}
          options={categoryOptions(categories.data ?? [])}
        />
        <FilterSelect
          name="model"
          label="Tracked as"
          allLabel="Any"
          defaultValue={view.model}
          options={INVENTORY_MODELS.map((model) => ({
            value: model,
            label: INVENTORY_MODEL_LABELS[model],
          }))}
        />
      </FilterForm>

      <PagedList
        query={products}
        subject="the products"
        onPageChange={(page) => show({ ...view, page })}
        empty={
          <EmptyState
            icon={<Package />}
            title={filtered ? 'No products match these filters' : 'No products yet'}
            description={
              filtered
                ? 'Try different words or filters, or clear them.'
                : 'A product is something customers can rent: a dress style, a car model, a court.'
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
                    <Link href="/app/products/new">
                      <Plus aria-hidden="true" />
                      New product
                    </Link>
                  </Button>
                )
              )
            }
          />
        }
      >
        {(items, stale) => (
          <ProductsTable
            products={items}
            stale={stale}
            sort={view.sort}
            onSort={(sort) => show({ ...view, page: 1, sort })}
          />
        )}
      </PagedList>
    </Card>
  );
}

export function Products() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [importing, setImporting] = useState(false);
  const canRead = can('catalog.read');
  const canManage = can('catalog.manage');

  return (
    <>
      <PageHeader
        title="Products"
        description="Everything your business rents out."
        actions={
          canRead && (
            <div className="flex flex-wrap gap-2">
              <ExportCsvButton exporter={() => api.products.exportCsv()} />
              {canManage && (
                <>
                  <Button variant="outline" onClick={() => setImporting(true)}>
                    <Upload aria-hidden="true" />
                    Import CSV
                  </Button>
                  <Button asChild>
                    <Link href="/app/products/new">
                      <Plus aria-hidden="true" />
                      New product
                    </Link>
                  </Button>
                </>
              )}
            </div>
          )
        }
      />
      <RequirePermission permission="catalog.read">
        <ProductsView canManage={canManage} />
        <CsvImportDialog
          open={importing}
          onClose={() => setImporting(false)}
          subject="products"
          columns={IMPORT_COLUMNS}
          importer={(csv) => api.products.importCsv({ csv })}
          onImported={() => queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all })}
        />
      </RequirePermission>
    </>
  );
}
