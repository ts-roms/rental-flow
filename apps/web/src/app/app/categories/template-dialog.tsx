'use client';

import { INVENTORY_MODEL_LABELS, type CategoryTemplateInfo } from '@rentflow/types';
import { Alert, Badge, Button, Dialog, EmptyState, Spinner, useToast } from '@rentflow/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LayoutTemplate } from 'lucide-react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';

function TemplateList() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const templates = useQuery({
    queryKey: queryKeys.catalog.templates,
    queryFn: ({ signal }) => api.categories.templates({ signal }),
    staleTime: 10 * 60_000,
  });

  const allowance = useQuery({
    queryKey: queryKeys.catalog.businessTypeAllowance,
    queryFn: ({ signal }) => api.categories.businessTypeAllowance({ signal }),
  });
  // Shown, not enforced: the API refuses an add past the plan's limit either way.
  const limit = allowance.data?.limit ?? null;
  const full = allowance.data !== undefined && limit !== null && allowance.data.used >= limit;

  const add = useMutation({
    mutationFn: (template: CategoryTemplateInfo) =>
      api.categories.createFromTemplate({ templateKey: template.key }),
    onSuccess: async (category) => {
      toast({ title: 'Category added', description: category.name });
      await queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
    },
  });

  if (templates.isPending) return <RowsSkeleton label="Loading templates" />;
  if (templates.isError) {
    return (
      <ErrorState
        subject="the templates"
        error={templates.error}
        onRetry={() => void templates.refetch()}
        retrying={templates.isFetching}
      />
    );
  }
  if (templates.data.length === 0) {
    return <EmptyState icon={<LayoutTemplate />} title="No templates available" />;
  }

  return (
    <div className="flex flex-col gap-3">
      {add.isError && <Alert variant="danger">{errorMessage(add.error)}</Alert>}
      {allowance.data && limit !== null && (
        <Alert variant={full ? 'warning' : 'info'}>
          {allowance.data.used} of {limit} {limit === 1 ? 'business type' : 'business types'} used
          on your plan.{' '}
          {full && (
            <>
              <TextLink href="/app/billing">Upgrade your plan</TextLink> to add another, or create
              your own category with New category.
            </>
          )}
        </Alert>
      )}
      <ul className="divide-y divide-border">
        {templates.data.map((template) => {
          const busy = add.isPending && add.variables.key === template.key;
          return (
            <li key={template.key} className="flex items-start justify-between gap-4 py-3">
              <div className="flex min-w-0 flex-col gap-1 text-sm">
                <span className="font-medium">{template.name}</span>
                {template.description && (
                  <span className="text-muted-foreground">{template.description}</span>
                )}
                <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge>{INVENTORY_MODEL_LABELS[template.inventoryModel]}</Badge>
                  {template.attributes.length}{' '}
                  {template.attributes.length === 1 ? 'attribute' : 'attributes'}
                </span>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={add.isPending || full}
                aria-label={`Add ${template.name}`}
                onClick={() => add.mutate(template)}
              >
                {busy && <Spinner />}
                Add
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function TemplateDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Add from template"
      description="Ready-made categories with their attributes. You can change everything afterwards."
    >
      {open && <TemplateList />}
    </Dialog>
  );
}
