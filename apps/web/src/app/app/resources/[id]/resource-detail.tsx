'use client';

import type { ResourceDetail, ResourceStatus } from '@rentflow/types';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Spinner,
  useToast,
} from '@rentflow/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { RESOURCE_STATUS, StatusBadge } from '@/components/catalog/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { ResourceForm } from '@/components/inventory/resource-form';
import { UnitMaintenanceCard } from '@/components/maintenance/unit-history-card';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { ScheduleEditor } from './schedule-editor';

const PARENTS = [{ href: '/app/resources', label: 'Resources' }];

const STATUS_ACTIONS: Record<ResourceStatus, { label: string; done: string }> = {
  ACTIVE: { label: 'Make active', done: 'Resource is active' },
  MAINTENANCE: { label: 'Put in maintenance', done: 'Resource is in maintenance' },
  INACTIVE: { label: 'Make inactive', done: 'Resource is inactive' },
};

function ResourceView({ resource }: { resource: ResourceDetail }) {
  const { can } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canManage = can('inventory.manage');
  const [deleting, setDeleting] = useState<ResourceDetail | null>(null);

  const status = useMutation({
    mutationFn: (next: ResourceStatus) => api.resources.updateStatus(resource.id, { status: next }),
    onSuccess: async (saved, next) => {
      toast({ title: STATUS_ACTIONS[next].done, description: saved.name });
      queryClient.setQueryData(queryKeys.catalog.resource(saved.id), saved);
      await queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
    },
    onError: (error) =>
      toast({
        variant: 'error',
        title: 'Could not change the status',
        description: errorMessage(error),
      }),
  });

  return (
    <>
      <PageHeader
        parents={PARENTS}
        title={resource.name}
        description={`${resource.code} · ${resource.branch.name}`}
        badge={<StatusBadge map={RESOURCE_STATUS} status={resource.status} />}
        actions={
          canManage && (
            <div className="flex flex-wrap gap-2">
              {(Object.keys(STATUS_ACTIONS) as ResourceStatus[])
                .filter((next) => next !== resource.status)
                .map((next) => (
                  <Button
                    key={next}
                    variant="outline"
                    disabled={status.isPending}
                    onClick={() => status.mutate(next)}
                  >
                    {status.isPending && status.variables === next && <Spinner />}
                    {STATUS_ACTIONS[next].label}
                  </Button>
                ))}
              <Button
                variant="outline"
                className="text-destructive"
                onClick={() => setDeleting(resource)}
              >
                Delete
              </Button>
            </div>
          )
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
          <CardDescription>
            A resource of{' '}
            {can('catalog.read') ? (
              <TextLink href={`/app/products/${resource.product.id}`}>
                {resource.product.name}
              </TextLink>
            ) : (
              resource.product.name
            )}
            .
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ResourceForm resource={resource} readOnly={!canManage} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Weekly schedule</CardTitle>
          <CardDescription>
            When this resource can be booked, and how long each slot is.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ScheduleEditor resource={resource} canManage={canManage} />
        </CardContent>
      </Card>

      <UnitMaintenanceCard
        unit={{
          kind: 'RESOURCE',
          id: resource.id,
          label: resource.name,
          productName: resource.product.name,
          branchId: resource.branch.id,
          branchName: resource.branch.name,
        }}
      />

      <ConfirmAction
        target={deleting}
        onClose={() => setDeleting(null)}
        title="Delete this resource?"
        description={(target) =>
          `${target.name} (${target.code}) and its schedule will be deleted. To stop bookings without deleting it, make it inactive instead.`
        }
        confirmLabel="Delete resource"
        action={(target) => api.resources.remove(target.id)}
        success={(target) => ({ title: 'Resource deleted', description: target.name })}
        onSuccess={() => router.push('/app/resources')}
      />
    </>
  );
}

function ResourceLoader({ id }: { id: string }) {
  const resource = useQuery({
    queryKey: queryKeys.catalog.resource(id),
    queryFn: ({ signal }) => api.resources.get(id, { signal }),
  });
  // Data from an earlier load stays on screen if a background refresh fails.
  if (resource.data) return <ResourceView key={resource.data.id} resource={resource.data} />;
  return (
    <>
      <PageHeader parents={PARENTS} title="Resource" />
      <Card>
        {resource.isPending ? (
          <RowsSkeleton label="Loading the resource" rows={8} />
        ) : (
          <ErrorState
            subject="this resource"
            error={resource.error}
            onRetry={() => void resource.refetch()}
            retrying={resource.isFetching}
          />
        )}
      </Card>
    </>
  );
}

export function ResourceDetailPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="inventory.read">
      <ResourceLoader id={id} />
    </RequirePermission>
  );
}
