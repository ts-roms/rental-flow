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
import { CalendarClock, CalendarX, Plus, ScanBarcode } from 'lucide-react';
import { useState } from 'react';
import { BlockForm } from '@/components/bookings/block-form';
import { defaultStartOn } from '@/components/bookings/day-actions';
import { TimezoneNote, formatPeriod } from '@/components/bookings/labels';
import { dateKeyOf } from '@/components/bookings/time';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { formatDuration } from '@/components/pricing/labels';
import { ListSection, RowActions, RowTile } from '@/components/pricing/list-section';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

interface BlocksViewProps {
  branch: BranchInfo;
  timezone: string | undefined;
  canManage: boolean;
  /** A day to block straight away, when the link asked for one. */
  addOn?: string | undefined;
  /** Called when the form opened for that day closes. */
  onAddClosed?: () => void;
}

/** Time during which an asset or resource of the branch cannot be booked. */
export function BlocksView({ branch, timezone, canManage, addOn, onAddClosed }: BlocksViewProps) {
  const [adding, setAdding] = useState(canManage && addOn !== undefined);
  const start = addOn
    ? defaultStartOn(addOn, dateKeyOf(new Date(), timezone), timezone)
    : undefined;
  const closeForm = () => {
    setAdding(false);
    if (addOn !== undefined) onAddClosed?.();
  };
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
                  <TableHead>Length</TableHead>
                  <TableHead>Reason</TableHead>
                  {canManage && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((block) => {
                  const active = Date.parse(block.startsAt) <= Date.now();
                  return (
                    <TableRow key={block.id}>
                      <TableCell>
                        <span className="flex items-center gap-3">
                          {block.target.kind === 'ASSET' ? (
                            <RowTile tone="bg-primary/10 text-primary">
                              <ScanBarcode />
                            </RowTile>
                          ) : (
                            <RowTile tone="bg-chart-blue/15 text-chart-blue">
                              <CalendarClock />
                            </RowTile>
                          )}
                          <span>
                            <span className="whitespace-nowrap font-medium">
                              {block.target.label}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {block.target.kind === 'ASSET' ? 'Asset' : 'Resource'}
                            </span>
                          </span>
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatDateTime(block.startsAt, timezone)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatDateTime(block.endsAt, timezone)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <span className="flex flex-col items-start gap-1">
                          {/* Blocks that have ended are not listed, so each is now or later. */}
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${active ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground'}`}
                          >
                            {active ? 'Blocked now' : 'Upcoming'}
                          </span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {formatDuration(
                              Math.round(
                                (Date.parse(block.endsAt) - Date.parse(block.startsAt)) / 60000,
                              ),
                            )}
                          </span>
                        </span>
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
                  );
                })}
              </TableBody>
            </Table>
            <TimezoneNote timezone={timezone} className="border-t border-border px-5 py-3" />
          </>
        )}
      </ListSection>

      <Dialog
        open={adding}
        onClose={closeForm}
        size="lg"
        title="Block time"
        description={`Nothing can be booked on the asset or resource during this time. Branch: ${branch.name}.`}
      >
        {adding && <BlockForm branch={branch} start={start} onDone={closeForm} />}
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
