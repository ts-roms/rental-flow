'use client';

import type { AssetCondition, AssetInfo, AssetOperationalStatus } from '@rentflow/types';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, cn } from '@rentflow/ui';
import { ChevronRight, MapPin, ScanBarcode } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { ASSET_STATUS, CONDITION_LABELS, StatusBadge } from '@/components/catalog/labels';
import { SortableHead } from '@/components/list/sortable-head';
import { TextLink } from '@/components/text-link';
import { useAuth } from '@/lib/auth';

/** The tile colour for each status, matching its badge. */
const STATUS_TILES: Record<AssetOperationalStatus, string> = {
  AVAILABLE: 'bg-success/15 text-success',
  MAINTENANCE: 'bg-warning/15 text-warning',
  DAMAGED: 'bg-destructive/10 text-destructive',
  LOST: 'bg-destructive/10 text-destructive',
  RETIRED: 'bg-muted text-muted-foreground',
};

/** How many of five marks a condition fills, best first. */
export const CONDITION_LEVELS: Record<AssetCondition, number> = {
  NEW: 5,
  EXCELLENT: 5,
  GOOD: 4,
  FAIR: 3,
  POOR: 2,
  DAMAGED: 1,
};

/** The condition's name beside a five-mark meter. The meter only repeats the name. */
export function Condition({ condition }: { condition: AssetCondition }) {
  const level = CONDITION_LEVELS[condition];
  const tone = level >= 4 ? 'bg-success' : level === 3 ? 'bg-warning' : 'bg-destructive';
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <span aria-hidden="true" className="flex gap-0.5">
        {[1, 2, 3, 4, 5].map((mark) => (
          <span
            key={mark}
            className={cn('h-3 w-1.5 rounded-sm', mark <= level ? tone : 'bg-muted')}
          />
        ))}
      </span>
      <span className="text-sm">{CONDITION_LABELS[condition]}</span>
    </span>
  );
}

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
  const router = useRouter();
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
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          {heading('assetTag', 'Tag')}
          {!hideProduct && <TableHead>Product</TableHead>}
          <TableHead>Variant</TableHead>
          <TableHead>Branch</TableHead>
          {heading('condition', 'Condition')}
          {heading('operationalStatus', 'Status')}
          <TableHead className="relative w-8">
            <span className="sr-only">Open</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className={stale ? 'opacity-60' : undefined}>
        {assets.map((asset) => {
          const href = `/app/assets/${asset.id}`;
          return (
            <TableRow
              key={asset.id}
              className={cn(
                'cursor-pointer',
                asset.operationalStatus === 'RETIRED' && 'opacity-70',
              )}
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
                    className={cn(
                      'inline-flex size-9 shrink-0 items-center justify-center rounded-lg',
                      STATUS_TILES[asset.operationalStatus],
                    )}
                  >
                    <ScanBarcode className="size-4" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <TextLink href={href} className="font-mono font-semibold">
                      {asset.assetTag}
                    </TextLink>
                    {asset.serialNumber && (
                      <span className="text-xs text-muted-foreground">
                        S/N {asset.serialNumber}
                      </span>
                    )}
                  </span>
                </span>
              </TableCell>
              {!hideProduct && (
                <TableCell>
                  {linkProducts ? (
                    <TextLink href={`/app/products/${asset.product.id}`} className="font-medium">
                      {asset.product.name}
                    </TextLink>
                  ) : (
                    <span className="font-medium">{asset.product.name}</span>
                  )}
                </TableCell>
              )}
              <TableCell>
                {asset.variant ? (
                  <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium">
                    {asset.variant.name}
                  </span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </TableCell>
              <TableCell>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <MapPin aria-hidden="true" className="size-3.5 text-muted-foreground" />
                  {asset.branch.name}
                </span>
              </TableCell>
              <TableCell>
                <Condition condition={asset.condition} />
              </TableCell>
              <TableCell>
                <StatusBadge map={ASSET_STATUS} status={asset.operationalStatus} />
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
