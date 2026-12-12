'use client';

import type { AddOnInfo } from '@rentflow/types';
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { PackagePlus, Plus, PlusCircle, Receipt } from 'lucide-react';
import { useState } from 'react';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { AddOnForm } from '@/components/pricing/add-on-form';
import { addOnPrice, scopeLabel } from '@/components/pricing/labels';
import { ActiveBadge, ListSection, RowActions, RowTile } from '@/components/pricing/list-section';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';

type Panel = { mode: 'create' } | { mode: 'edit'; addOn: AddOnInfo };

/** Extras a customer can choose, and fees charged on every rental. */
export function AddOnsTab({ canManage }: { canManage: boolean }) {
  const currency = useSession().tenant?.currency ?? '';
  const [panel, setPanel] = useState<Panel | null>(null);
  const [deleting, setDeleting] = useState<AddOnInfo | null>(null);
  const addOns = useQuery({
    queryKey: queryKeys.pricing.addOns({}),
    queryFn: ({ signal }) => api.pricing.addOns.list({}, { signal }),
  });

  return (
    <>
      <ListSection
        query={addOns}
        subject="the add-ons and fees"
        description="Add-ons are extras a customer can choose, such as delivery or insurance. A fee is an add-on that is always charged."
        action={
          canManage && (
            <Button onClick={() => setPanel({ mode: 'create' })}>
              <Plus aria-hidden="true" />
              Add add-on or fee
            </Button>
          )
        }
        empty={
          <EmptyState
            icon={<PlusCircle />}
            title="No add-ons or fees yet"
            description="Extras and fees you add are offered or charged with the rentals they apply to."
          />
        }
      >
        {(items) => (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Price</TableHead>
                <TableHead>Applies to</TableHead>
                <TableHead>Status</TableHead>
                {canManage && <TableHead className="text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((addOn) => (
                <TableRow key={addOn.id} className={addOn.isActive ? undefined : 'opacity-60'}>
                  <TableCell>
                    <span className="flex items-center gap-3">
                      {addOn.isMandatory ? (
                        <RowTile tone="bg-chart-blue/15 text-chart-blue">
                          <Receipt />
                        </RowTile>
                      ) : (
                        <RowTile tone="bg-success/15 text-success">
                          <PackagePlus />
                        </RowTile>
                      )}
                      <span className="min-w-0">
                        <span className="font-medium">{addOn.name}</span>
                        {addOn.description && (
                          <span className="block max-w-xs text-xs text-muted-foreground">
                            {addOn.description}
                          </span>
                        )}
                      </span>
                    </span>
                  </TableCell>
                  <TableCell>
                    {addOn.isMandatory ? (
                      <Badge variant="info">Always charged</Badge>
                    ) : (
                      <Badge>Optional extra</Badge>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-semibold tabular-nums">
                    {addOnPrice(addOn, currency)}
                  </TableCell>
                  <TableCell>{scopeLabel(addOn, 'Every product')}</TableCell>
                  <TableCell>
                    <ActiveBadge active={addOn.isActive} />
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <RowActions
                        name={addOn.name}
                        onEdit={() => setPanel({ mode: 'edit', addOn })}
                        onDelete={() => setDeleting(addOn)}
                      />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </ListSection>

      <Dialog
        open={panel !== null}
        onClose={() => setPanel(null)}
        size="lg"
        title={panel?.mode === 'edit' ? `Edit ${panel.addOn.name}` : 'Add add-on or fee'}
      >
        {panel && (
          <AddOnForm
            addOn={panel.mode === 'edit' ? panel.addOn : undefined}
            onDone={() => setPanel(null)}
          />
        )}
      </Dialog>
      <ConfirmAction
        target={deleting}
        onClose={() => setDeleting(null)}
        title="Delete this add-on?"
        description={(addOn) =>
          `${addOn.name} will no longer be offered or charged. Bookings that were already confirmed keep the price they were given.`
        }
        confirmLabel="Delete add-on"
        action={(addOn) => api.pricing.addOns.remove(addOn.id)}
        success={(addOn) => ({ title: 'Add-on deleted', description: addOn.name })}
      />
    </>
  );
}
