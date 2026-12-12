'use client';

import { Card, Dialog, tabClasses, tabListClasses } from '@rentflow/ui';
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
          <h2 className="px-5 pt-5 text-[1.0625rem] font-bold tracking-tight">
            Stock and movements
          </h2>
          <div
            role="tablist"
            aria-label="Inventory views"
            className={`${tabListClasses} px-4 pt-3`}
          >
            {TABS.map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                // Each tab starts from its own first page with no filters.
                onClick={() => show({ tab: value === 'stock' ? undefined : value })}
                className={tabClasses(tab === value)}
              >
                {TAB_LABELS[value]}
              </button>
            ))}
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
