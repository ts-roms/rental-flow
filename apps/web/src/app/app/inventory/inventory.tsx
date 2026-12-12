'use client';

import { Card, Dialog, cn } from '@rentflow/ui';
import { Boxes, History } from 'lucide-react';
import { useState } from 'react';
import {
  InventoryDashboard,
  STOCK_ANCHOR,
} from '@/components/inventory/dashboard/inventory-dashboard';
import { ReceiveStockForm } from '@/components/inventory/stock-forms';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { parseChoice } from '@/lib/url-state';
import { Movements } from './movements';
import { Stock } from './stock';

const TABS = ['stock', 'movements'] as const;
const TAB_LABELS = { stock: 'Stock', movements: 'Movements' } as const;
const TAB_ICONS = { stock: Boxes, movements: History } as const;
const TAB_HINTS = {
  stock: 'Counted stock by product and branch, and what can be rented now.',
  movements: 'Every receipt, count, transfer, and asset change, newest first.',
} as const;

export function Inventory() {
  const { params, show } = useUrlView();
  const [receiving, setReceiving] = useState(false);
  const tab = parseChoice(params.get('tab'), TABS) ?? 'stock';

  return (
    <>
      <PageHeader
        title="Inventory"
        description="What you have, what is free to rent, and every change to stock and assets."
      />
      <RequirePermission permission="inventory.read">
        <InventoryDashboard onReceive={() => setReceiving(true)} />

        <Card id={STOCK_ANCHOR} className="mt-5 scroll-mt-20">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
            <div className="flex flex-col gap-0.5">
              <h2 className="text-[1.0625rem] font-bold tracking-tight">Stock and movements</h2>
              <p className="text-sm text-muted-foreground">{TAB_HINTS[tab]}</p>
            </div>
            <div
              role="tablist"
              aria-label="Inventory views"
              className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-muted p-1"
            >
              {TABS.map((value) => {
                const Icon = TAB_ICONS[value];
                const selected = tab === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    // Each tab starts from its own first page with no filters.
                    onClick={() => show({ tab: value === 'stock' ? undefined : value })}
                    className={cn(
                      'inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      selected
                        ? 'bg-card text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon aria-hidden="true" className="size-4" />
                    {TAB_LABELS[value]}
                  </button>
                );
              })}
            </div>
          </div>
          <div role="tabpanel" aria-label={TAB_LABELS[tab]}>
            {tab === 'stock' ? <Stock /> : <Movements />}
          </div>
        </Card>

        <Dialog
          open={receiving}
          onClose={() => setReceiving(false)}
          title="Receive stock"
          description="Adds units of a counted product to a branch."
        >
          {receiving && <ReceiveStockForm onDone={() => setReceiving(false)} />}
        </Dialog>
      </RequirePermission>
    </>
  );
}
