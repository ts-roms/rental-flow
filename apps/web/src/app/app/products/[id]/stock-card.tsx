'use client';

import type { Paginated } from '@rentflow/sdk';
import type { ProductDetail } from '@rentflow/types';
import {
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  EmptyState,
} from '@rentflow/ui';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Boxes, CalendarClock, LayoutGrid, PackagePlus, Plus, ScanBarcode } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { CardIconTile } from '@/components/icon-card-header';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { AssetsTable } from '@/components/inventory/assets-table';
import { BalancesTable } from '@/components/inventory/balances-table';
import { ResourceForm } from '@/components/inventory/resource-form';
import { ResourcesTable } from '@/components/inventory/resources-table';
import { ReceiveStockForm } from '@/components/inventory/stock-forms';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';

/** How many rows a product's page shows before pointing to the full list. */
const PREVIEW = 50;

interface SectionProps {
  product: ProductDetail;
  canManage: boolean;
}

/** The loading, error, and empty states shared by the three kinds of stock. */
function StockRows<T>({
  query,
  subject,
  empty,
  moreHref,
  children,
}: {
  query: UseQueryResult<Paginated<T>>;
  subject: string;
  empty: ReactNode;
  /** The full list, linked when there are more rows than shown here. */
  moreHref: string;
  children: (items: T[]) => ReactNode;
}) {
  if (query.isPending) return <RowsSkeleton label={`Loading ${subject}`} rows={3} />;
  if (query.isError) {
    return (
      <ErrorState
        subject={subject}
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  if (query.data.items.length === 0) return empty;
  const { total } = query.data.pagination;
  return (
    <>
      {children(query.data.items)}
      {total > query.data.items.length && (
        <p className="border-t border-border p-4 text-sm text-muted-foreground">
          Showing {query.data.items.length} of {total.toLocaleString()}.{' '}
          <TextLink href={moreHref}>View all</TextLink>
        </p>
      )}
    </>
  );
}

function AssetsSection({ product, canManage }: SectionProps) {
  const query = { productId: product.id, pageSize: PREVIEW };
  const assets = useQuery({
    queryKey: queryKeys.catalog.assets(query),
    queryFn: ({ signal }) => api.assets.list(query, { signal }),
  });
  const listHref = `/app/assets?product=${product.id}`;

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start gap-3 space-y-0">
        <CardIconTile icon={ScanBarcode} />
        <div className="flex min-w-48 flex-1 flex-col gap-0.5">
          <CardTitle className="text-base leading-tight">Assets</CardTitle>
          <CardDescription>
            The individual items of this product.{' '}
            <TextLink href={listHref}>Open in the assets list</TextLink>
          </CardDescription>
        </div>
        {canManage && product.status !== 'ARCHIVED' && (
          <Button asChild variant="outline" size="sm">
            <Link href={`/app/assets/new?product=${product.id}`}>
              <Plus aria-hidden="true" />
              Register asset
            </Link>
          </Button>
        )}
      </CardHeader>
      <StockRows
        query={assets}
        subject="the assets"
        moreHref={listHref}
        empty={
          <EmptyState
            icon={<ScanBarcode />}
            title="No assets registered"
            description="Register each physical item to make this product rentable."
          />
        }
      >
        {(items) => <AssetsTable assets={items} hideProduct />}
      </StockRows>
    </Card>
  );
}

function BalancesSection({ product, canManage }: SectionProps) {
  const [receiving, setReceiving] = useState(false);
  const query = { productId: product.id, pageSize: PREVIEW };
  const balances = useQuery({
    queryKey: queryKeys.catalog.balances(query),
    queryFn: ({ signal }) => api.inventory.balances(query, { signal }),
  });

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start gap-3 space-y-0">
        <CardIconTile icon={Boxes} />
        <div className="flex min-w-48 flex-1 flex-col gap-0.5">
          <CardTitle className="text-base leading-tight">Stock</CardTitle>
          <CardDescription>Units held at each branch.</CardDescription>
        </div>
        {canManage && product.status !== 'ARCHIVED' && (
          <Button variant="outline" size="sm" onClick={() => setReceiving(true)}>
            <PackagePlus aria-hidden="true" />
            Receive stock
          </Button>
        )}
      </CardHeader>
      <StockRows
        query={balances}
        subject="the stock"
        moreHref="/app/inventory"
        empty={
          <EmptyState
            icon={<Boxes />}
            title="No stock yet"
            description="Receive units at a branch to make this product rentable."
          />
        }
      >
        {(items) => <BalancesTable balances={items} hideProduct />}
      </StockRows>
      <Dialog
        open={receiving}
        onClose={() => setReceiving(false)}
        title="Receive stock"
        description={product.name}
      >
        {receiving && <ReceiveStockForm product={product} onDone={() => setReceiving(false)} />}
      </Dialog>
    </Card>
  );
}

function ResourcesSection({ product, canManage }: SectionProps) {
  const [adding, setAdding] = useState(false);
  const query = { productId: product.id, pageSize: PREVIEW };
  const resources = useQuery({
    queryKey: queryKeys.catalog.resources(query),
    queryFn: ({ signal }) => api.resources.list(query, { signal }),
  });

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start gap-3 space-y-0">
        <CardIconTile icon={LayoutGrid} />
        <div className="flex min-w-48 flex-1 flex-col gap-0.5">
          <CardTitle className="text-base leading-tight">Resources</CardTitle>
          <CardDescription>The courts, rooms, or other units booked by time.</CardDescription>
        </div>
        {canManage && product.status !== 'ARCHIVED' && (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" />
            Add resource
          </Button>
        )}
      </CardHeader>
      <StockRows
        query={resources}
        subject="the resources"
        moreHref={`/app/resources?product=${product.id}`}
        empty={
          <EmptyState
            icon={<CalendarClock />}
            title="No resources yet"
            description="Add each court, room, or unit that customers book."
          />
        }
      >
        {(items) => <ResourcesTable resources={items} hideProduct />}
      </StockRows>
      <Dialog open={adding} onClose={() => setAdding(false)} size="lg" title="Add resource">
        {adding && <ResourceForm product={product} onDone={() => setAdding(false)} />}
      </Dialog>
    </Card>
  );
}

/** What the product has to rent, in the shape its inventory model gives it. */
export function StockCard({ product }: { product: ProductDetail }) {
  const { can } = useAuth();
  // Stock belongs to inventory, which has its own permissions.
  if (!can('inventory.read')) return null;
  const props = { product, canManage: can('inventory.manage') };
  switch (product.inventoryModel) {
    case 'SERIALIZED':
      return <AssetsSection {...props} />;
    case 'QUANTITY':
      return <BalancesSection {...props} />;
    case 'RESOURCE':
      return <ResourcesSection {...props} />;
  }
}
