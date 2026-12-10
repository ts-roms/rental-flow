'use client';

import type { BalanceInfo } from '@rentflow/types';
import {
  Button,
  Dialog,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { useState } from 'react';
import { TextLink } from '@/components/text-link';
import { useAuth } from '@/lib/auth';
import { STOCK_ACTION_TITLES, stockLabel, StockRowForm, type StockRowAction } from './stock-forms';

interface BalancesTableProps {
  balances: readonly BalanceInfo[];
  /** Dims the rows while a newer page loads. */
  stale?: boolean;
  /** Leaves out the product column, on a product's own page. */
  hideProduct?: boolean;
}

const ACTION_LABELS: Record<StockRowAction, string> = {
  adjust: 'Count',
  hold: 'Hold back',
  release: 'Return',
  writeOff: 'Write off',
  transfer: 'Transfer',
};

/** Which actions make sense for a line of stock right now. */
function actionsFor(balance: BalanceInfo): StockRowAction[] {
  return [
    'adjust',
    ...(balance.quantityRentable > 0 ? (['hold'] as const) : []),
    ...(balance.quantityUnavailable > 0 ? (['release'] as const) : []),
    ...(balance.quantityTotal > 0 ? (['writeOff'] as const) : []),
    ...(balance.quantityRentable > 0 ? (['transfer'] as const) : []),
  ];
}

/** Counted stock per product, variant, and branch, with the actions that change it. */
export function BalancesTable({
  balances,
  stale = false,
  hideProduct = false,
}: BalancesTableProps) {
  const { can } = useAuth();
  const canManage = can('inventory.manage');
  const linkProducts = can('catalog.read');
  const [open, setOpen] = useState<{ action: StockRowAction; balance: BalanceInfo } | null>(null);

  return (
    <>
      <Table aria-busy={stale}>
        <TableHeader>
          <TableRow>
            {!hideProduct && <TableHead>Product</TableHead>}
            <TableHead>Variant</TableHead>
            <TableHead>Branch</TableHead>
            <TableHead className="text-right">Total</TableHead>
            <TableHead className="text-right">Held back</TableHead>
            <TableHead className="text-right">Rentable</TableHead>
            {canManage && <TableHead className="text-right">Actions</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody className={stale ? 'opacity-60' : undefined}>
          {balances.map((balance) => (
            <TableRow key={balance.id}>
              {!hideProduct && (
                <TableCell className="font-medium">
                  <span className="flex flex-col">
                    {linkProducts ? (
                      <TextLink href={`/app/products/${balance.product.id}`}>
                        {balance.product.name}
                      </TextLink>
                    ) : (
                      balance.product.name
                    )}
                    {balance.product.sku && (
                      <code className="text-xs font-normal text-muted-foreground">
                        {balance.product.sku}
                      </code>
                    )}
                  </span>
                </TableCell>
              )}
              <TableCell>{balance.variant?.name ?? '—'}</TableCell>
              <TableCell>{balance.branch.name}</TableCell>
              <TableCell className="text-right tabular-nums">
                {balance.quantityTotal.toLocaleString()}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {balance.quantityUnavailable.toLocaleString()}
              </TableCell>
              <TableCell className="text-right font-medium tabular-nums">
                {balance.quantityRentable.toLocaleString()}
              </TableCell>
              {canManage && (
                <TableCell>
                  <span className="flex flex-wrap justify-end gap-2">
                    {actionsFor(balance).map((action) => (
                      <Button
                        key={action}
                        variant="outline"
                        size="sm"
                        aria-label={`${STOCK_ACTION_TITLES[action]}: ${stockLabel(balance)}`}
                        onClick={() => setOpen({ action, balance })}
                      >
                        {ACTION_LABELS[action]}
                      </Button>
                    ))}
                  </span>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Dialog
        open={open !== null}
        onClose={() => setOpen(null)}
        title={open ? STOCK_ACTION_TITLES[open.action] : ''}
        description={open ? stockLabel(open.balance) : undefined}
      >
        {open && (
          <StockRowForm action={open.action} balance={open.balance} onDone={() => setOpen(null)} />
        )}
      </Dialog>
    </>
  );
}
