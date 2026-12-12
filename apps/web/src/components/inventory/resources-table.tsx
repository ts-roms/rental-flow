'use client';

import type { ResourceInfo, ResourceStatus } from '@rentflow/types';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, cn } from '@rentflow/ui';
import { CalendarClock, ChevronRight, MapPin, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { RESOURCE_STATUS, StatusBadge } from '@/components/catalog/labels';
import { TextLink } from '@/components/text-link';
import { useAuth } from '@/lib/auth';

/** The tile colour for each status, matching its badge. */
const STATUS_TILES: Record<ResourceStatus, string> = {
  ACTIVE: 'bg-success/15 text-success',
  MAINTENANCE: 'bg-warning/15 text-warning',
  INACTIVE: 'bg-muted text-muted-foreground',
};

interface ResourcesTableProps {
  resources: readonly ResourceInfo[];
  /** Dims the rows while a newer page loads. */
  stale?: boolean;
  /** Leaves out the product column, on a product's own page. */
  hideProduct?: boolean;
}

/** Things booked by time: courts, rooms, halls. */
export function ResourcesTable({
  resources,
  stale = false,
  hideProduct = false,
}: ResourcesTableProps) {
  const { can } = useAuth();
  const router = useRouter();
  const linkProducts = can('catalog.read');
  return (
    <Table aria-busy={stale}>
      <TableHeader>
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <TableHead>Name</TableHead>
          <TableHead>Code</TableHead>
          {!hideProduct && <TableHead>Product</TableHead>}
          <TableHead>Branch</TableHead>
          <TableHead className="text-right">Capacity</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="relative w-8">
            <span className="sr-only">Open</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className={stale ? 'opacity-60' : undefined}>
        {resources.map((resource) => {
          const href = `/app/resources/${resource.id}`;
          return (
            <TableRow
              key={resource.id}
              className={cn('cursor-pointer', resource.status === 'INACTIVE' && 'opacity-70')}
              onClick={(event) => {
                if ((event.target as HTMLElement).closest('a, button')) return;
                if (window.getSelection()?.toString()) return;
                router.push(href);
              }}
            >
              <TableCell>
                <span className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'inline-flex size-9 shrink-0 items-center justify-center rounded-lg',
                      STATUS_TILES[resource.status],
                    )}
                  >
                    <CalendarClock className="size-4" />
                  </span>
                  <TextLink href={href} className="font-semibold">
                    {resource.name}
                  </TextLink>
                </span>
              </TableCell>
              <TableCell>
                <code className="rounded-md bg-muted px-1.5 py-0.5 text-xs">{resource.code}</code>
              </TableCell>
              {!hideProduct && (
                <TableCell>
                  {linkProducts ? (
                    <TextLink href={`/app/products/${resource.product.id}`} className="font-medium">
                      {resource.product.name}
                    </TextLink>
                  ) : (
                    resource.product.name
                  )}
                </TableCell>
              )}
              <TableCell>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <MapPin aria-hidden="true" className="size-3.5 text-muted-foreground" />
                  {resource.branch.name}
                </span>
              </TableCell>
              <TableCell className="text-right">
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Users aria-hidden="true" className="size-3.5 text-muted-foreground" />
                  {resource.capacity.toLocaleString()}
                </span>
              </TableCell>
              <TableCell>
                <StatusBadge map={RESOURCE_STATUS} status={resource.status} />
              </TableCell>
              <TableCell className="text-muted-foreground">
                <ChevronRight aria-hidden="true" className="size-4" />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
