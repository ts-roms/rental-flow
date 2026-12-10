'use client';

import type { PermissionKey } from '@rentflow/types';
import { Button, Card, EmptyState } from '@rentflow/ui';
import { ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { APP_HOME } from '@/lib/navigation';

/** Shows its children only to people holding the permission; everyone else sees why not. */
export function RequirePermission({
  permission,
  children,
}: {
  permission: PermissionKey;
  children: ReactNode;
}) {
  const { can } = useAuth();
  if (can(permission)) return children;
  return (
    <Card>
      <EmptyState
        icon={<ShieldAlert />}
        title="You do not have access to this page"
        description="Your role in this business does not include it. Ask an owner or administrator if you need access."
        action={
          <Button asChild variant="outline">
            <Link href={APP_HOME}>Back to overview</Link>
          </Button>
        }
      />
    </Card>
  );
}
