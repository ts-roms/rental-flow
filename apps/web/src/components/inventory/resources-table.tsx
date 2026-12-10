'use client';

import type { ResourceInfo } from '@rentflow/types';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@rentflow/ui';
import { RESOURCE_STATUS, StatusBadge } from '@/components/catalog/labels';
import { TextLink } from '@/components/text-link';
import { useAuth } from '@/lib/auth';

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
  const linkProducts = can('catalog.read');
  return (
    <Table aria-busy={stale}>
      <TableHeader>
        <TableRow>
          <TableHead>Code</TableHead>
          <TableHead>Name</TableHead>
          {!hideProduct && <TableHead>Product</TableHead>}
          <TableHead>Branch</TableHead>
          <TableHead className="text-right">Capacity</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className={stale ? 'opacity-60' : undefined}>
        {resources.map((resource) => (
          <TableRow key={resource.id}>
            <TableCell>
              <code className="text-xs">{resource.code}</code>
            </TableCell>
            <TableCell className="font-medium">
              <TextLink href={`/app/resources/${resource.id}`}>{resource.name}</TextLink>
            </TableCell>
            {!hideProduct && (
              <TableCell>
                {linkProducts ? (
                  <TextLink href={`/app/products/${resource.product.id}`}>
                    {resource.product.name}
                  </TextLink>
                ) : (
                  resource.product.name
                )}
              </TableCell>
            )}
            <TableCell>{resource.branch.name}</TableCell>
            <TableCell className="text-right tabular-nums">
              {resource.capacity.toLocaleString()}
            </TableCell>
            <TableCell>
              <StatusBadge map={RESOURCE_STATUS} status={resource.status} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
