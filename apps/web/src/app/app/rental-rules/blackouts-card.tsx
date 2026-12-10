'use client';

import type { BlackoutInfo } from '@rentflow/types';
import {
  Button,
  Card,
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
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { BlackoutForm } from '@/components/pricing/blackout-form';
import { scopeLabel } from '@/components/pricing/labels';
import { ListSection, RowActions } from '@/components/pricing/list-section';
import { api } from '@/lib/api';
import { formatCalendarDate } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

function dates(blackout: BlackoutInfo): string {
  return blackout.startDate === blackout.endDate
    ? formatCalendarDate(blackout.startDate)
    : `${formatCalendarDate(blackout.startDate)} to ${formatCalendarDate(blackout.endDate)}`;
}

/** Dates on which nothing, or one category or product, can be rented. */
export function BlackoutsCard({ canManage }: { canManage: boolean }) {
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<BlackoutInfo | null>(null);
  const blackouts = useQuery({
    queryKey: queryKeys.pricing.blackouts,
    queryFn: ({ signal }) => api.rentalRules.blackouts.list({ signal }),
    // "YYYY-MM-DD" sorts correctly as text.
    select: (list) => [...list].sort((a, b) => a.startDate.localeCompare(b.startDate)),
  });

  return (
    <Card>
      <h2 className="px-5 pt-5 text-base font-semibold leading-tight">Blackout dates</h2>
      <ListSection
        query={blackouts}
        subject="the blackout dates"
        description="Dates on which rentals cannot take place, for everything or for one category, product, or branch. Holidays are set in Business settings."
        action={
          canManage && (
            <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              Add blackout dates
            </Button>
          )
        }
        empty={
          <EmptyState
            icon={<CalendarX />}
            title="No blackout dates"
            description="Dates you block are listed here."
          />
        }
      >
        {(items) => (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Dates</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Applies to</TableHead>
                <TableHead>Branch</TableHead>
                {canManage && <TableHead className="text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((blackout) => (
                <TableRow key={blackout.id}>
                  <TableCell className="whitespace-nowrap font-medium">{dates(blackout)}</TableCell>
                  <TableCell className="max-w-xs">{blackout.reason || '—'}</TableCell>
                  <TableCell>{scopeLabel(blackout)}</TableCell>
                  <TableCell>{blackout.branch ? blackout.branch.name : 'All branches'}</TableCell>
                  {canManage && (
                    <TableCell>
                      <RowActions
                        name={`blackout ${dates(blackout)}`}
                        onDelete={() => setDeleting(blackout)}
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
        open={adding}
        onClose={() => setAdding(false)}
        size="lg"
        title="Add blackout dates"
        description="Rentals cannot take place on these dates."
      >
        {adding && <BlackoutForm onDone={() => setAdding(false)} />}
      </Dialog>
      <ConfirmAction
        target={deleting}
        onClose={() => setDeleting(null)}
        title="Delete these blackout dates?"
        description={(blackout) =>
          `${dates(blackout)} will be open for rentals again${blackout.reason ? ` (${blackout.reason})` : ''}.`
        }
        confirmLabel="Delete blackout dates"
        action={(blackout) => api.rentalRules.blackouts.remove(blackout.id)}
        success={(blackout) => ({ title: 'Blackout dates deleted', description: dates(blackout) })}
      />
    </Card>
  );
}
