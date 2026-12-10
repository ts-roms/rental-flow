'use client';

import { AuditLogView } from '@/components/audit-log-view';
import { api } from '@/lib/api';
import { useTimezone } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';

export function AuditLog() {
  const timezone = useTimezone();
  return (
    <AuditLogView
      queryKey={queryKeys.audit}
      fetchPage={(query, init) => api.audit.list(query, init)}
      timezone={timezone}
    />
  );
}
