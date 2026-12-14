'use client';

import { AuditLogView, type AuditArea } from '@/components/audit-log-view';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

const AREAS: readonly AuditArea[] = [
  { label: 'Tenants', prefix: 'tenant.' },
  { label: 'Subscriptions', prefix: 'subscription.' },
  { label: 'Invoices', prefix: 'invoice.' },
  { label: 'Plans', prefix: 'plan.' },
  { label: 'Platform', prefix: 'platform.' },
];

export function PlatformAuditLog() {
  return (
    <AuditLogView
      queryKey={queryKeys.platform.audit}
      fetchPage={(query, init) => api.platform.audit.list(query, init)}
      // Platform screens show dates in the administrator's own time zone.
      timezone={undefined}
      areas={AREAS}
      tenantOf={(entry) =>
        entry.tenant ? (
          <TextLink href={`/admin/tenants/${entry.tenant.id}`}>{entry.tenant.name}</TextLink>
        ) : (
          <span className="text-muted-foreground">Platform</span>
        )
      }
    />
  );
}
