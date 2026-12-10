'use client';

import { INVENTORY_MODEL_LABELS, type UtilizationRow } from '@rentflow/types';
import {
  CardContent,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { TextLink } from '@/components/text-link';
import { useAuth } from '@/lib/auth';
import { formatMoney, formatPercent } from '@/lib/format';
import { count, decimal, Nothing } from './parts';

/** Products with how much of their available time was booked. */
export function UtilizationTable({
  rows,
  currency,
  empty,
}: {
  rows: readonly UtilizationRow[];
  currency: string;
  empty: string;
}) {
  const { can } = useAuth();
  const linkProducts = can('catalog.read');
  if (rows.length === 0) {
    return (
      <CardContent>
        <Nothing>{empty}</Nothing>
      </CardContent>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Product</TableHead>
          <TableHead>Category</TableHead>
          <TableHead>Rental type</TableHead>
          <TableHead className="text-right">Units</TableHead>
          <TableHead className="text-right">Bookings</TableHead>
          <TableHead className="text-right">Hours booked</TableHead>
          <TableHead className="text-right">Hours available</TableHead>
          <TableHead className="text-right">In use</TableHead>
          <TableHead className="text-right">Booked value</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.productId}>
            <TableCell>
              {linkProducts ? (
                <TextLink href={`/app/products/${row.productId}`}>{row.productName}</TextLink>
              ) : (
                <span className="font-medium">{row.productName}</span>
              )}
            </TableCell>
            <TableCell>{row.categoryName}</TableCell>
            <TableCell>{INVENTORY_MODEL_LABELS[row.inventoryModel]}</TableCell>
            <TableCell className="text-right tabular-nums">{count(row.units)}</TableCell>
            <TableCell className="text-right tabular-nums">{count(row.bookings)}</TableCell>
            <TableCell className="text-right tabular-nums">{decimal(row.bookedHours)}</TableCell>
            <TableCell className="text-right tabular-nums">{decimal(row.availableHours)}</TableCell>
            <TableCell className="text-right font-semibold tabular-nums">
              {formatPercent(row.utilizationPercent)}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {formatMoney(row.bookedValue, currency)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
