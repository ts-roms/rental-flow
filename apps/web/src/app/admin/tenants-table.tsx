import type { PlatformTenantSummary } from '@rentflow/types';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@rentflow/ui';
import { SubscriptionStatusBadge, TenantStatusBadge } from '@/components/billing/status-badges';
import { TextLink } from '@/components/text-link';
import { formatDate } from '@/lib/format';

interface TenantsTableProps {
  tenants: readonly PlatformTenantSummary[];
  /** Dims the rows while a newer page loads. */
  stale?: boolean;
}

/** Businesses on the platform. Dates are in the administrator's own time zone. */
export function TenantsTable({ tenants, stale = false }: TenantsTableProps) {
  return (
    <Table aria-busy={stale}>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Public address</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Plan</TableHead>
          <TableHead>Subscription</TableHead>
          <TableHead className="text-right">Members</TableHead>
          <TableHead>Created</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className={stale ? 'opacity-60' : undefined}>
        {tenants.map((tenant) => (
          <TableRow key={tenant.id}>
            <TableCell className="font-medium">
              <TextLink href={`/admin/tenants/${tenant.id}`}>{tenant.name}</TextLink>
            </TableCell>
            <TableCell>
              <code className="text-xs">/{tenant.slug}</code>
            </TableCell>
            <TableCell>
              <TenantStatusBadge status={tenant.status} />
            </TableCell>
            <TableCell>{tenant.plan?.name ?? '—'}</TableCell>
            <TableCell>
              {tenant.subscriptionStatus ? (
                <SubscriptionStatusBadge status={tenant.subscriptionStatus} />
              ) : (
                '—'
              )}
            </TableCell>
            <TableCell className="text-right tabular-nums">{tenant.members}</TableCell>
            <TableCell className="whitespace-nowrap">
              {formatDate(tenant.createdAt, undefined)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
