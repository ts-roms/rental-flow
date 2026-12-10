'use client';

import { Button, Card, Dialog } from '@rentflow/ui';
import { PackagePlus } from 'lucide-react';
import { useState } from 'react';
import { ReceiveStockForm } from '@/components/inventory/stock-forms';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { useAuth } from '@/lib/auth';
import { parseChoice } from '@/lib/url-state';
import { Movements } from './movements';
import { Stock } from './stock';

const TABS = ['stock', 'movements'] as const;
const TAB_LABELS = { stock: 'Stock', movements: 'Movements' } as const;

export function Inventory() {
  const { can } = useAuth();
  const { params, show } = useUrlView();
  const [receiving, setReceiving] = useState(false);
  const tab = parseChoice(params.get('tab'), TABS) ?? 'stock';

  return (
    <>
      <PageHeader
        title="Inventory"
        description="Counted stock by branch, and the history of every change to stock and assets."
        actions={
          can('inventory.read') &&
          can('inventory.manage') && (
            <Button onClick={() => setReceiving(true)}>
              <PackagePlus aria-hidden="true" />
              Receive stock
            </Button>
          )
        }
      />
      <RequirePermission permission="inventory.read">
        <Card>
          <div
            role="tablist"
            aria-label="Inventory views"
            className="flex gap-1 border-b border-border px-4 pt-3"
          >
            {TABS.map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                // Each tab starts from its own first page with no filters.
                onClick={() => show({ tab: value === 'stock' ? undefined : value })}
                className={`-mb-px rounded-t-md border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  tab === value
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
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
