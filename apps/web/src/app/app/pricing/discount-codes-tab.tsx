'use client';

import type { DiscountCodeInfo } from '@rentflow/types';
import {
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
import { Plus, Ticket } from 'lucide-react';
import { useState } from 'react';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { DiscountCodeForm } from '@/components/pricing/discount-code-form';
import { ActiveBadge, ListSection, RowActions } from '@/components/pricing/list-section';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { formatDateTime, formatMoney, formatPercent } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

type Panel = { mode: 'create' } | { mode: 'edit'; discountCode: DiscountCodeInfo };

function validWindow(code: DiscountCodeInfo, timezone: string | undefined): string {
  if (code.validFrom && code.validTo) {
    return `${formatDateTime(code.validFrom, timezone)} to ${formatDateTime(code.validTo, timezone)}`;
  }
  if (code.validFrom) return `From ${formatDateTime(code.validFrom, timezone)}`;
  if (code.validTo) return `Until ${formatDateTime(code.validTo, timezone)}`;
  return 'Always';
}

/** Codes customers enter for a discount. Only rendered for people who manage prices. */
export function DiscountCodesTab({ canAdd }: { canAdd: boolean }) {
  const tenant = useSession().tenant;
  const currency = tenant?.currency ?? '';
  const [panel, setPanel] = useState<Panel | null>(null);
  const [deleting, setDeleting] = useState<DiscountCodeInfo | null>(null);
  const codes = useQuery({
    queryKey: queryKeys.pricing.discountCodes,
    queryFn: ({ signal }) => api.pricing.discountCodes.list({ signal }),
  });

  return (
    <>
      <ListSection
        query={codes}
        subject="the discount codes"
        description="A code takes a percentage or a fixed amount off the rental charge when it is entered on a quote or booking."
        action={
          canAdd && (
            <Button onClick={() => setPanel({ mode: 'create' })}>
              <Plus aria-hidden="true" />
              Add code
            </Button>
          )
        }
        empty={
          <EmptyState
            icon={<Ticket />}
            title="No discount codes yet"
            description="Codes you add can be entered when a rental is quoted or booked."
          />
        }
      >
        {(items) => (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Takes off</TableHead>
                <TableHead>Smallest rental charge</TableHead>
                <TableHead>Used</TableHead>
                <TableHead>Valid</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((code) => (
                <TableRow key={code.id}>
                  <TableCell>
                    <code className="font-medium">{code.code}</code>
                    {code.description && (
                      <span className="block max-w-xs text-xs text-muted-foreground">
                        {code.description}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {code.type === 'PERCENT'
                      ? formatPercent(code.value)
                      : formatMoney(code.value, currency)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {code.minSubtotal === null ? 'None' : formatMoney(code.minSubtotal, currency)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {code.maxUses === null
                      ? code.usedCount.toLocaleString()
                      : `${code.usedCount.toLocaleString()} / ${code.maxUses.toLocaleString()}`}
                  </TableCell>
                  <TableCell className="min-w-44 text-muted-foreground">
                    {validWindow(code, tenant?.timezone)}
                  </TableCell>
                  <TableCell>
                    <ActiveBadge active={code.isActive} />
                  </TableCell>
                  <TableCell>
                    <RowActions
                      name={code.code}
                      onEdit={() => setPanel({ mode: 'edit', discountCode: code })}
                      onDelete={() => setDeleting(code)}
                    />
                  </TableCell>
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
        title={panel?.mode === 'edit' ? `Edit ${panel.discountCode.code}` : 'Add discount code'}
      >
        {panel && (
          <DiscountCodeForm
            discountCode={panel.mode === 'edit' ? panel.discountCode : undefined}
            onDone={() => setPanel(null)}
          />
        )}
      </Dialog>
      <ConfirmAction
        target={deleting}
        onClose={() => setDeleting(null)}
        title="Delete this discount code?"
        description={(code) =>
          `${code.code} will stop working. A code that has already been used cannot be deleted; make it inactive instead.`
        }
        confirmLabel="Delete code"
        action={(code) => api.pricing.discountCodes.remove(code.id)}
        success={(code) => ({ title: 'Discount code deleted', description: code.code })}
      />
    </>
  );
}
