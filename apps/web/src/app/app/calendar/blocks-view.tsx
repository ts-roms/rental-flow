'use client';

import type { BlockInfo, BranchInfo } from '@rentflow/types';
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
import { CalendarX, Plus } from 'lucide-react';
import { useState } from 'react';
import { BlockForm } from '@/components/bookings/block-form';
import { TimezoneNote, formatPeriod } from '@/components/bookings/labels';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { ListSection, RowActions } from '@/components/pricing/list-section';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

interface BlocksViewProps {
  branch: BranchInfo;
  timezone: string | undefined;
  canManage: boolean;
}

/** Time during which an asset or resource of the branch cannot be booked. */
export function BlocksView({ branch, timezone, canManage }: BlocksViewProps) {
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<BlockInfo | null>(null);
  const blocks = useQuery({
    queryKey: queryKeys.bookings.blocks(branch.id),
    queryFn: ({ signal }) => api.availability.blocks.list({ branchId: branch.id }, { signal }),
  });

  return (
    <>
      <ListSection
        query={blocks}
        subject="the blocked time"
        description="Blocked time takes one asset or resource out of booking, for repairs, cleaning, or a private event. Blocks that have ended are not listed."
        action={
          canManage && (
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              Block time
            </Button>
          )
        }
        empty={
          <EmptyState
            icon={<CalendarX />}
            title="No blocked time"
            description={`Nothing at ${branch.name} is blocked now or later.`}
          />
        }
      >
        {(items) => (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>What</TableHead>
                  <TableHead>From</TableHead>
                  <TableHead>Until</TableHead>
                  <TableHead>Reason</TableHead>
                  {canManage && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((block) => (
                  <TableRow key={block.id}>
                    <TableCell>
                      <span className="font-medium">{block.target.label}</span>
                      <span className="block text-xs text-muted-foreground">
                        {block.target.kind === 'ASSET' ? 'Asset' : 'Resource'}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatDateTime(block.startsAt, timezone)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatDateTime(block.endsAt, timezone)}
                    </TableCell>
                    <TableCell className="max-w-xs">{block.reason || '—'}</TableCell>
                    {canManage && (
                      <TableCell>
                        <RowActions
                          name={`the block on ${block.target.label}`}
                          deleteLabel="Remove"
                          onDelete={() => setRemoving(block)}
                        />
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <TimezoneNote timezone={timezone} className="border-t border-border px-5 py-3" />
          </>
        )}
      </ListSection>

      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        size="lg"
        title="Block time"
        description={`Nothing can be booked on the asset or resource during this time. Branch: ${branch.name}.`}
      >
        {adding && <BlockForm branch={branch} onDone={() => setAdding(false)} />}
      </Dialog>
      <ConfirmAction
        target={removing}
        onClose={() => setRemoving(null)}
        title="Remove this block?"
        description={(block) =>
          `${block.target.label} can be booked again for ${formatPeriod(block.startsAt, block.endsAt, timezone)}.`
        }
        confirmLabel="Remove block"
        action={(block) => api.availability.blocks.remove(block.id)}
        success={(block) => ({ title: 'Block removed', description: block.target.label })}
        invalidate={queryKeys.bookings.all}
      />
    </>
  );
}
