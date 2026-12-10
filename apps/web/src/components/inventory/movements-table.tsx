'use client';

import type { MovementInfo } from '@rentflow/types';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@rentflow/ui';
import { MOVEMENT_LABELS } from '@/components/catalog/labels';
import { TextLink } from '@/components/text-link';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/format';

/** A change in a count, signed, with nothing shown for "no change". */
function delta(value: number): string {
  if (value === 0) return '—';
  return value > 0 ? `+${value.toLocaleString()}` : `−${Math.abs(value).toLocaleString()}`;
}

interface MovementsTableProps {
  movements: readonly MovementInfo[];
  /** Dims the rows while a newer page loads. */
  stale?: boolean;
  /** Leaves out the item column, on a page that is about one asset. */
  hideItem?: boolean;
}

/** The inventory history: every change to stock and assets, newest first. */
export function MovementsTable({
  movements,
  stale = false,
  hideItem = false,
}: MovementsTableProps) {
  const { session, can } = useAuth();
  const timezone = session?.tenant?.timezone;
  const linkProducts = can('catalog.read');

  return (
    <Table aria-busy={stale}>
      <TableHeader>
        <TableRow>
          <TableHead>Date</TableHead>
          <TableHead>Type</TableHead>
          {!hideItem && <TableHead>Item</TableHead>}
          <TableHead>Branch</TableHead>
          <TableHead className="text-right">Total</TableHead>
          <TableHead className="text-right">Held back</TableHead>
          <TableHead>Reason</TableHead>
          <TableHead>By</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className={stale ? 'opacity-60' : undefined}>
        {movements.map((movement) => (
          <TableRow key={movement.id}>
            <TableCell className="whitespace-nowrap">
              {formatDateTime(movement.createdAt, timezone)}
            </TableCell>
            <TableCell className="whitespace-nowrap">{MOVEMENT_LABELS[movement.type]}</TableCell>
            {!hideItem && (
              <TableCell>
                <span className="flex flex-col">
                  {linkProducts ? (
                    <TextLink href={`/app/products/${movement.product.id}`}>
                      {movement.product.name}
                    </TextLink>
                  ) : (
                    <span className="font-medium">{movement.product.name}</span>
                  )}
                  {movement.variant && (
                    <span className="text-xs text-muted-foreground">{movement.variant.name}</span>
                  )}
                  {movement.asset && (
                    <TextLink href={`/app/assets/${movement.asset.id}`} className="text-xs">
                      {movement.asset.assetTag}
                    </TextLink>
                  )}
                </span>
              </TableCell>
            )}
            <TableCell>{movement.branch.name}</TableCell>
            <TableCell className="text-right tabular-nums">
              {delta(movement.quantityDelta)}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {delta(movement.unavailableDelta)}
            </TableCell>
            <TableCell className="max-w-xs">{movement.reason || '—'}</TableCell>
            <TableCell className="whitespace-nowrap">{movement.performedBy ?? '—'}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
