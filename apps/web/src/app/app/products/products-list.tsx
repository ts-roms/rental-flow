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
} from '@rentflow/ui';
import { PRODUCT_SORT_FIELDS } from '@rentflow/validation';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Package, Plus, Upload } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { CsvImportDialog } from '@/components/catalog/csv-import-dialog';
import { ExportCsvButton } from '@/components/catalog/export-csv-button';
import { PRODUCT_STATUS, StatusBadge } from '@/components/catalog/labels';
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
  const timezone = session?.tenant?.timezone;
  return (
    <Table aria-busy={stale}>
      <TableHeader>
        <TableRow>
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
        </TableRow>
      </TableHeader>
      <TableBody className={stale ? 'opacity-60' : undefined}>
        {products.map((product) => (
          <TableRow key={product.id}>
            <TableCell className="font-medium">
              <TextLink href={`/app/products/${product.id}`}>{product.name}</TextLink>
            </TableCell>
            <TableCell>
              {product.sku ? <code className="text-xs">{product.sku}</code> : '—'}
            </TableCell>
            <TableCell>{product.category.name}</TableCell>
            <TableCell className="whitespace-nowrap">
              {INVENTORY_MODEL_LABELS[product.inventoryModel]}
            </TableCell>
            <TableCell>
              <StatusBadge map={PRODUCT_STATUS} status={product.status} />
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {product.stock.available.toLocaleString()} / {product.stock.total.toLocaleString()}
            </TableCell>
            <TableCell className="whitespace-nowrap">
              {formatDate(product.updatedAt, timezone)}
            </TableCell>
          </TableRow>
        ))}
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

  return (
    <Card>
      <FilterForm
        resetKey={[view.q, view.category, view.status, view.model].join('|')}
        filtered={filtered}
        onClear={() => show({ ...CLEARED, sort: view.sort })}
        onApply={(read) =>
          show({
            page: 1,
            q: read('q'),
            category: parseId(read('category')),
            status: parseChoice(read('status'), STATUSES),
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
          name="status"
          label="Status"
          allLabel="All statuses"
          defaultValue={view.status}
          options={STATUSES.map((status) => ({
            value: status,
            label: PRODUCT_STATUS[status].label,
          }))}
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
