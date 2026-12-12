'use client';

import { INVENTORY_MODEL_LABELS, type CategoryInfo } from '@rentflow/types';
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { CornerDownRight, FolderTree, LayoutTemplate, Plus } from 'lucide-react';
import { useState } from 'react';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { CATALOG_STATUS, StatusBadge } from '@/components/catalog/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { CategoryAllowanceNotice } from '@/components/billing/category-allowance';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useCategories } from '@/lib/queries';
import { CategoryForm } from './category-form';
import { TemplateDialog } from './template-dialog';
import { useCategoryStatus } from './use-category-status';

type Panel = 'create' | 'template';

/** Top-level categories in the API's order, each followed by its subcategories. */
function grouped(categories: readonly CategoryInfo[]): CategoryInfo[] {
  const ids = new Set(categories.map((category) => category.id));
  return categories
    .filter((category) => category.parentId === null || !ids.has(category.parentId))
    .flatMap((parent) => [
      parent,
      ...categories.filter((category) => category.parentId === parent.id),
    ]);
}

function CategoriesTable({
  categories,
  canManage,
  onDelete,
}: {
  categories: readonly CategoryInfo[];
  canManage: boolean;
  onDelete: (category: CategoryInfo) => void;
}) {
  const status = useCategoryStatus();

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Tracked as</TableHead>
          <TableHead className="text-right">Products</TableHead>
          <TableHead className="text-right">Attributes</TableHead>
          <TableHead>Status</TableHead>
          {canManage && <TableHead className="text-right">Actions</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {grouped(categories).map((category) => {
          const busy = status.isPending && status.variables.category.id === category.id;
          const archived = category.status === 'ARCHIVED';
          return (
            <TableRow key={category.id}>
              <TableCell className="font-medium">
                <span className={category.parentId ? 'flex items-center gap-2 pl-5' : undefined}>
                  {category.parentId && (
                    <CornerDownRight
                      aria-label="Subcategory"
                      className="size-3.5 shrink-0 text-muted-foreground"
                    />
                  )}
                  <TextLink href={`/app/categories/${category.id}`}>{category.name}</TextLink>
                </span>
              </TableCell>
              <TableCell>{INVENTORY_MODEL_LABELS[category.inventoryModel]}</TableCell>
              <TableCell className="text-right tabular-nums">{category.productCount}</TableCell>
              <TableCell className="text-right tabular-nums">{category.attributeCount}</TableCell>
              <TableCell>
                <StatusBadge map={CATALOG_STATUS} status={category.status} />
              </TableCell>
              {canManage && (
                <TableCell>
                  <span className="flex justify-end gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      aria-label={`${archived ? 'Restore' : 'Archive'} ${category.name}`}
                      onClick={() =>
                        status.mutate({ category, status: archived ? 'ACTIVE' : 'ARCHIVED' })
                      }
                    >
                      {busy && <Spinner />}
                      {archived ? 'Restore' : 'Archive'}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-destructive"
                      aria-label={`Delete ${category.name}`}
                      onClick={() => onDelete(category)}
                    >
                      Delete
                    </Button>
                  </span>
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function CategoriesView({
  canManage,
  panel,
  onPanel,
}: {
  canManage: boolean;
  panel: Panel | null;
  onPanel: (panel: Panel | null) => void;
}) {
  const categories = useCategories();
  const [deleting, setDeleting] = useState<CategoryInfo | null>(null);

  return (
    <>
      {canManage && <CategoryAllowanceNotice />}
      <Card>
        {categories.isPending ? (
          <RowsSkeleton label="Loading categories" />
        ) : categories.isError ? (
          <ErrorState
            subject="the categories"
            error={categories.error}
            onRetry={() => void categories.refetch()}
            retrying={categories.isFetching}
          />
        ) : categories.data.length === 0 ? (
          <EmptyState
            icon={<FolderTree />}
            title="No categories yet"
            description="Categories group what you rent out and decide which details each product and item records. Start from a template or create your own."
            action={
              canManage && (
                <Button variant="outline" onClick={() => onPanel('template')}>
                  <LayoutTemplate aria-hidden="true" />
                  Add from template
                </Button>
              )
            }
          />
        ) : (
          <CategoriesTable
            categories={categories.data}
            canManage={canManage}
            onDelete={setDeleting}
          />
        )}
      </Card>

      <Dialog
        open={panel === 'create'}
        onClose={() => onPanel(null)}
        size="lg"
        title="New category"
      >
        {panel === 'create' && (
          <CategoryForm
            categories={categories.data ?? []}
            onCancel={() => onPanel(null)}
            onSaved={() => onPanel(null)}
          />
        )}
      </Dialog>
      <TemplateDialog open={panel === 'template'} onClose={() => onPanel(null)} />
      <ConfirmAction
        target={deleting}
        onClose={() => setDeleting(null)}
        title="Delete this category?"
        description={(category) =>
          `${category.name} and its attributes will be deleted. A category that still has products or subcategories cannot be deleted; archive it instead.`
        }
        confirmLabel="Delete category"
        action={(category) => api.categories.remove(category.id)}
        success={(category) => ({ title: 'Category deleted', description: category.name })}
      />
    </>
  );
}

export function Categories() {
  const { can } = useAuth();
  const [panel, setPanel] = useState<Panel | null>(null);
  const canManage = can('catalog.manage');
  return (
    <>
      <PageHeader
        title="Categories"
        description="The kinds of things you rent out, and the details recorded for each."
        actions={
          canManage &&
          can('catalog.read') && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setPanel('template')}>
                <LayoutTemplate aria-hidden="true" />
                Add from template
              </Button>
              <Button onClick={() => setPanel('create')}>
                <Plus aria-hidden="true" />
                New category
              </Button>
            </div>
          )
        }
      />
      <RequirePermission permission="catalog.read">
        <CategoriesView canManage={canManage} panel={panel} onPanel={setPanel} />
      </RequirePermission>
    </>
  );
}
