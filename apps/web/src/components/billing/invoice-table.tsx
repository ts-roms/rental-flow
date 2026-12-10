'use client';

import type { InvoiceInfo } from '@rentflow/types';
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
import { useState, type ReactNode } from 'react';
import { TextLink } from '@/components/text-link';
import { formatDate, formatMoney } from '@/lib/format';
import { InvoiceDetails } from './invoice-details';
import { InvoiceStatusBadge } from './status-badges';

interface InvoiceTableProps {
  invoices: readonly InvoiceInfo[];
  timezone: string | undefined;
  /** Adds a column linking to the business. For platform administrators. */
  showTenant?: boolean;
  /** Adds an Issued column. */
  showIssued?: boolean;
  /** Extra buttons for a row, next to "View". */
  rowActions?: (invoice: InvoiceInfo) => ReactNode;
  /** Dims the rows while a newer page loads. */
  stale?: boolean;
}

/** Invoices with a "View" dialog. Shared by business billing and platform administration. */
export function InvoiceTable({
  invoices,
  timezone,
  showTenant = false,
  showIssued = false,
  rowActions,
  stale = false,
}: InvoiceTableProps) {
  const [viewingId, setViewingId] = useState<string | null>(null);
  // Looked up by ID so the dialog shows the latest data after a refetch.
  const viewing = invoices.find((invoice) => invoice.id === viewingId) ?? null;

  return (
    <>
      <Table aria-busy={stale}>
        <TableHeader>
          <TableRow>
            <TableHead>Number</TableHead>
            {showTenant && <TableHead>Tenant</TableHead>}
            <TableHead>Period</TableHead>
            {showIssued && <TableHead>Issued</TableHead>}
            <TableHead>Due</TableHead>
            <TableHead className="text-right">Total</TableHead>
            <TableHead className="text-right">Balance</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className={stale ? 'opacity-60' : undefined}>
          {invoices.map((invoice) => (
            <TableRow key={invoice.id}>
              <TableCell className="whitespace-nowrap font-medium">{invoice.number}</TableCell>
              {showTenant && (
                <TableCell>
                  <TextLink href={`/admin/tenants/${invoice.tenant.id}`}>
                    {invoice.tenant.name}
                  </TextLink>
                </TableCell>
              )}
              <TableCell className="whitespace-nowrap">
                {formatDate(invoice.periodStart, timezone)} –{' '}
                {formatDate(invoice.periodEnd, timezone)}
              </TableCell>
              {showIssued && (
                <TableCell className="whitespace-nowrap">
                  {formatDate(invoice.issuedAt, timezone)}
                </TableCell>
              )}
              <TableCell className="whitespace-nowrap">
                {formatDate(invoice.dueAt, timezone)}
              </TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">
                {formatMoney(invoice.total, invoice.currency)}
              </TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">
                {formatMoney(invoice.balance, invoice.currency)}
              </TableCell>
              <TableCell>
                <InvoiceStatusBadge invoice={invoice} />
              </TableCell>
              <TableCell>
                <span className="flex justify-end gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`View invoice ${invoice.number}`}
                    onClick={() => setViewingId(invoice.id)}
                  >
                    View
                  </Button>
                  {rowActions?.(invoice)}
                </span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Dialog
        open={viewing !== null}
        onClose={() => setViewingId(null)}
        size="lg"
        title={viewing ? `Invoice ${viewing.number}` : 'Invoice'}
      >
        {viewing && (
          <InvoiceDetails invoice={viewing} timezone={timezone} showTenant={showTenant} />
        )}
      </Dialog>
    </>
  );
}
