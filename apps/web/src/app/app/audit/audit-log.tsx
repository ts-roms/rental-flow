'use client';

import type { AuditLogEntry } from '@rentflow/types';
import { AuditLogView, type AuditArea } from '@/components/audit-log-view';
import { api } from '@/lib/api';
import { useTimezone } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';

const AREAS: readonly AuditArea[] = [
  { label: 'Bookings', prefix: 'booking.' },
  { label: 'Rentals', prefix: 'rental.' },
  { label: 'Payments', prefix: 'payment.' },
  { label: 'Customers', prefix: 'customer.' },
  { label: 'Products', prefix: 'product.' },
  { label: 'Assets', prefix: 'asset.' },
  { label: 'Pricing', prefix: 'pricing.' },
  { label: 'Maintenance', prefix: 'maintenance.' },
  { label: 'Team', prefix: 'member.' },
  { label: 'Roles', prefix: 'role.' },
];

/** Pages that open one record, by the entity type the log names it with. */
const PAGES: Record<string, string> = {
  asset: '/app/assets',
  bookable_resource: '/app/resources',
  booking: '/app/bookings',
  category: '/app/categories',
  customer: '/app/customers',
  maintenance_work_order: '/app/maintenance/work-orders',
  product: '/app/products',
  rental: '/app/rentals',
  rental_product: '/app/products',
  resource: '/app/resources',
};

/** A deleted record has no page left to open. */
function entityHref(entry: AuditLogEntry) {
  const base = PAGES[entry.entityType];
  if (!base || !entry.entityId || entry.action.endsWith('.deleted')) return undefined;
  return `${base}/${entry.entityId}`;
}

export function AuditLog() {
  const timezone = useTimezone();
  return (
    <AuditLogView
      queryKey={queryKeys.audit}
      fetchPage={(query, init) => api.audit.list(query, init)}
      timezone={timezone}
      areas={AREAS}
      entityHref={entityHref}
    />
  );
}
