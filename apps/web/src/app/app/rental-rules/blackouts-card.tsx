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
import { CalendarX, MapPin, Plus } from 'lucide-react';
import { useState } from 'react';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { BlackoutForm } from '@/components/pricing/blackout-form';
import { scopeLabel } from '@/components/pricing/labels';
import { ListSection, RowActions } from '@/components/pricing/list-section';
import { useTimezone } from '@/lib/auth';
import { api } from '@/lib/api';
import { formatCalendarDate } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

function dates(blackout: BlackoutInfo): string {
  return blackout.startDate === blackout.endDate
    ? formatCalendarDate(blackout.startDate)
    : `${formatCalendarDate(blackout.startDate)} to ${formatCalendarDate(blackout.endDate)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A small calendar leaf with the first day. Decorative: the dates are written beside it. */
function DateLeaf({ date, past }: { date: string; past: boolean }) {
  const [, month, day] = date.split('-');
  return (
    <span
      aria-hidden="true"
      className={`flex w-10 shrink-0 flex-col overflow-hidden rounded-lg border text-center leading-none ${past ? 'border-border' : 'border-destructive/30'}`}
    >
      <span
        className={`py-0.5 text-[10px] font-semibold uppercase ${past ? 'bg-muted text-muted-foreground' : 'bg-destructive/10 text-destructive'}`}
      >
        {MONTHS[Number(month) - 1]}
      </span>
      <span className="bg-card py-1 text-sm font-bold tabular-nums">{Number(day)}</span>
    </span>
  );
}

/** Today in the business's time zone, as "YYYY-MM-DD", which sorts and compares as text. */
function today(timezone: string | undefined): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
}

/** Dates on which nothing, or one category or product, can be rented. */
export function BlackoutsCard({ canManage }: { canManage: boolean }) {
  const [adding, setAdding] = useState(false);
  const now = today(useTimezone());
  const [deleting, setDeleting] = useState<BlackoutInfo | null>(null);
  const blackouts = useQuery({
    queryKey: queryKeys.pricing.blackouts,
    queryFn: ({ signal }) => api.rentalRules.blackouts.list({ signal }),
    // "YYYY-MM-DD" sorts correctly as text.
    select: (list) => [...list].sort((a, b) => a.startDate.localeCompare(b.startDate)),
  });

  return (
    <Card>
      <div className="flex items-center gap-3 px-5 pt-5">
        <span
          aria-hidden="true"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive"
        >
          <CalendarX className="size-5" />
        </span>
        <h2 className="text-base font-semibold leading-tight">Blackout dates</h2>
      </div>
      <ListSection
        query={blackouts}
        subject="the blackout dates"
        description="Dates on which rentals cannot take place, for everything or for one category, product, or branch. Holidays are set in Business settings."
        action={
          canManage && (
            <Button size="sm" onClick={() => setAdding(true)}>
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
              {items.map((blackout) => {
                const past = blackout.endDate < now;
                return (
                  <TableRow key={blackout.id} className={past ? 'opacity-60' : undefined}>
                    <TableCell className="whitespace-nowrap">
                      <span className="flex items-center gap-3">
                        <DateLeaf date={blackout.startDate} past={past} />
                        <span className="flex flex-col">
                          <span className="font-medium">{dates(blackout)}</span>
                          {past && <span className="text-xs text-muted-foreground">Past</span>}
                        </span>
                      </span>
                    </TableCell>
                    <TableCell className="max-w-xs">{blackout.reason || '—'}</TableCell>
                    <TableCell>{scopeLabel(blackout)}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin aria-hidden="true" className="size-3.5 text-muted-foreground" />
                        {blackout.branch ? blackout.branch.name : 'All branches'}
                      </span>
                    </TableCell>
                    {canManage && (
                      <TableCell>
                        <RowActions
                          name={`blackout ${dates(blackout)}`}
                          onDelete={() => setDeleting(blackout)}
                        />
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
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
