'use client';

import type { AssetInfo } from '@rentflow/types';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@rentflow/ui';
import { ASSET_STATUS, CONDITION_LABELS, StatusBadge } from '@/components/catalog/labels';
import { SortableHead } from '@/components/list/sortable-head';
import { TextLink } from '@/components/text-link';
import { useAuth } from '@/lib/auth';

interface AssetsTableProps {
  assets: readonly AssetInfo[];
  /** Dims the rows while a newer page loads. */
  stale?: boolean;
  /** Leaves out the product column, on a product's own page. */
  hideProduct?: boolean;
  /** Give both to make the tag, condition, and status columns sortable. */
  sort?: string;
  onSort?: (sort: string) => void;
}

/** Individually tracked items. Condition and status are separate facts and separate columns. */
export function AssetsTable({
  assets,
  stale = false,
  hideProduct = false,
  sort,
  onSort,
}: AssetsTableProps) {
  const { can } = useAuth();
  const linkProducts = can('catalog.read');
  const heading = (field: string, label: string) =>
    onSort ? (
      <SortableHead field={field} sort={sort} onSort={onSort}>
        {label}
      </SortableHead>
    ) : (
      <TableHead>{label}</TableHead>
    );

  return (
    <Table aria-busy={stale}>
      <TableHeader>
        <TableRow>
          {heading('assetTag', 'Tag')}
          {!hideProduct && <TableHead>Product</TableHead>}
          <TableHead>Variant</TableHead>
          <TableHead>Branch</TableHead>
          {heading('condition', 'Condition')}
          {heading('operationalStatus', 'Status')}
        </TableRow>
      </TableHeader>
      <TableBody className={stale ? 'opacity-60' : undefined}>
        {assets.map((asset) => (
          <TableRow key={asset.id}>
            <TableCell className="font-medium">
              <span className="flex flex-col">
                <TextLink href={`/app/assets/${asset.id}`}>{asset.assetTag}</TextLink>
                {asset.serialNumber && (
                  <span className="text-xs font-normal text-muted-foreground">
                    S/N {asset.serialNumber}
                  </span>
                )}
              </span>
            </TableCell>
            {!hideProduct && (
              <TableCell>
                {linkProducts ? (
                  <TextLink href={`/app/products/${asset.product.id}`}>
                    {asset.product.name}
                  </TextLink>
                ) : (
                  asset.product.name
                )}
              </TableCell>
            )}
            <TableCell>{asset.variant?.name ?? '—'}</TableCell>
            <TableCell>{asset.branch.name}</TableCell>
            <TableCell>{CONDITION_LABELS[asset.condition]}</TableCell>
            <TableCell>
              <StatusBadge map={ASSET_STATUS} status={asset.operationalStatus} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
