'use client';

import type { InventoryMovementType, MovementInfo } from '@rentflow/types';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, cn } from '@rentflow/ui';
import {
  ArchiveX,
  ArrowDownToLine,
  ArrowLeftFromLine,
  ArrowRightToLine,
  CirclePause,
  CirclePlay,
  PackagePlus,
  RefreshCcw,
  Scale,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { initialsOf } from '@/components/avatar';
import { MOVEMENT_LABELS } from '@/components/catalog/labels';
import { TextLink } from '@/components/text-link';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/format';

/** A change in a count, signed, with nothing shown for "no change". */
function delta(value: number): string {
  if (value === 0) return '—';
  return value > 0 ? `+${value.toLocaleString()}` : `−${Math.abs(value).toLocaleString()}`;
}

/** The icon and tile colour for each kind of change: green adds, red removes, blue moves. */
const MOVEMENT_ICONS: Record<InventoryMovementType, { icon: LucideIcon; tone: string }> = {
  RECEIPT: { icon: ArrowDownToLine, tone: 'bg-success/15 text-success' },
  ADJUSTMENT: { icon: Scale, tone: 'bg-primary/10 text-primary' },
  WRITE_OFF: { icon: Trash2, tone: 'bg-destructive/10 text-destructive' },
  TRANSFER_OUT: { icon: ArrowLeftFromLine, tone: 'bg-chart-blue/15 text-chart-blue' },
  TRANSFER_IN: { icon: ArrowRightToLine, tone: 'bg-chart-blue/15 text-chart-blue' },
  MARK_UNAVAILABLE: { icon: CirclePause, tone: 'bg-warning/15 text-warning' },
  MARK_AVAILABLE: { icon: CirclePlay, tone: 'bg-success/15 text-success' },
  ASSET_REGISTERED: { icon: PackagePlus, tone: 'bg-success/15 text-success' },
  ASSET_STATUS_CHANGED: { icon: RefreshCcw, tone: 'bg-muted text-muted-foreground' },
  ASSET_RETIRED: { icon: ArchiveX, tone: 'bg-destructive/10 text-destructive' },
};

/** A signed change, green when it adds and red when it takes away. */
function Delta({ value, inverse = false }: { value: number; inverse?: boolean }) {
  const up = inverse ? value < 0 : value > 0;
  return (
    <span
      className={cn(
        'tabular-nums',
        value === 0
          ? 'text-muted-foreground'
          : up
            ? 'font-semibold text-success'
            : 'font-semibold text-destructive',
      )}
    >
      {delta(value)}
    </span>
  );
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
        <TableRow className="bg-muted/40 hover:bg-muted/40">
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
        {movements.map((movement) => {
          const { icon: Icon, tone } = MOVEMENT_ICONS[movement.type];
          return (
            <TableRow key={movement.id}>
              <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                {formatDateTime(movement.createdAt, timezone)}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                <span className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'inline-flex size-8 shrink-0 items-center justify-center rounded-lg',
                      tone,
                    )}
                  >
                    <Icon className="size-4" />
                  </span>
                  <span className="font-medium">{MOVEMENT_LABELS[movement.type]}</span>
                </span>
              </TableCell>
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
                      <TextLink
                        href={`/app/assets/${movement.asset.id}`}
                        className="font-mono text-xs"
                      >
                        {movement.asset.assetTag}
                      </TextLink>
                    )}
                  </span>
                </TableCell>
              )}
              <TableCell className="whitespace-nowrap">{movement.branch.name}</TableCell>
              <TableCell className="text-right">
                <Delta value={movement.quantityDelta} />
              </TableCell>
              <TableCell className="text-right">
                {/* More held back means fewer to rent, so a rise reads as a loss. */}
                <Delta value={movement.unavailableDelta} inverse />
              </TableCell>
              <TableCell className="min-w-48 max-w-xs text-sm text-muted-foreground">
                {movement.reason || '—'}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {movement.performedBy ? (
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary"
                    >
                      {initialsOf(movement.performedBy)}
                    </span>
                    {movement.performedBy}
                  </span>
                ) : (
                  '—'
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
