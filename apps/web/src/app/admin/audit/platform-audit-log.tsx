'use client';

import { AuditLogView } from '@/components/audit-log-view';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

export function PlatformAuditLog() {
  return (
    <AuditLogView
      queryKey={queryKeys.platform.audit}
      fetchPage={(query, init) => api.platform.audit.list(query, init)}
      // Platform screens show dates in the administrator's own time zone.
      timezone={undefined}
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
