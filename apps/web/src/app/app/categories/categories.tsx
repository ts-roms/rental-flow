'use client';

import { INVENTORY_MODEL_LABELS, type CategoryInfo } from '@rentflow/types';
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  Spinner,
  StatCard,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
} from '@rentflow/ui';
import {
  Archive,
  ArchiveRestore,
  CornerDownRight,
  FolderOpen,
  FolderTree,
  LayoutTemplate,
  Package,
  Plus,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { CATALOG_STATUS, INVENTORY_MODEL_ICONS, StatusBadge } from '@/components/catalog/labels';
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

/** The figures above the list, counted from the categories already loaded. */
function CategoryFigures({ categories }: { categories: readonly CategoryInfo[] }) {
  const main = categories.filter((category) => category.parentId === null);
  const active = categories.filter((category) => category.status === 'ACTIVE');
  const products = categories.reduce((sum, category) => sum + category.productCount, 0);
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard
        label="Main categories"
        icon={<FolderTree />}
        value={main.length.toLocaleString()}
      />
      <StatCard
        label="Subcategories"
        icon={<CornerDownRight />}
        tone="accent"
        value={(categories.length - main.length).toLocaleString()}
      />
      <StatCard
        label="Products in them"
        icon={<Package />}
        tone="success"
        value={products.toLocaleString()}
      />
      <StatCard
        label="Archived"
        icon={<Archive />}
        tone="neutral"
        value={(categories.length - active.length).toLocaleString()}
        detail="Kept, but not offered for new products"
      />
    </div>
  );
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
  const { can } = useAuth();
  const linkProducts = can('catalog.read');

  return (
    <Table>
      <TableHeader>
        <TableRow className="bg-muted/40 hover:bg-muted/40">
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
          const sub = category.parentId !== null;
          const ModelIcon = INVENTORY_MODEL_ICONS[category.inventoryModel];
          return (
            <TableRow
              key={category.id}
              className={cn(!sub && 'bg-muted/15', archived && 'opacity-70')}
            >
              <TableCell>
                <span className={cn('flex items-center gap-3', sub && 'pl-6')}>
                  {sub && (
                    <CornerDownRight
                      aria-label="Subcategory"
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className={cn(
                      'inline-flex shrink-0 items-center justify-center rounded-lg',
                      sub
                        ? 'size-8 bg-muted text-muted-foreground'
                        : 'size-10 bg-primary/10 text-primary',
                    )}
                  >
                    {sub ? <FolderOpen className="size-4" /> : <FolderTree className="size-5" />}
                  </span>
                  <TextLink
                    href={`/app/categories/${category.id}`}
                    className={sub ? 'font-medium' : 'font-semibold'}
                  >
                    {category.name}
                  </TextLink>
                </span>
              </TableCell>
              <TableCell>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm">
                  <ModelIcon aria-hidden="true" className="size-4 text-muted-foreground" />
                  {INVENTORY_MODEL_LABELS[category.inventoryModel]}
                </span>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {linkProducts && category.productCount > 0 ? (
                  <TextLink
                    href={`/app/products?category=${category.id}`}
                    aria-label={`${category.productCount} products in ${category.name}`}
                    className="font-semibold"
                  >
                    {category.productCount}
                  </TextLink>
                ) : (
                  <span className="text-muted-foreground">{category.productCount}</span>
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                <span
                  className={category.attributeCount === 0 ? 'text-muted-foreground' : undefined}
                >
                  {category.attributeCount}
                </span>
              </TableCell>
              <TableCell>
                <StatusBadge map={CATALOG_STATUS} status={category.status} />
              </TableCell>
              {canManage && (
                <TableCell>
                  <span className="flex justify-end gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      aria-label={`${archived ? 'Restore' : 'Archive'} ${category.name}`}
                      onClick={() =>
                        status.mutate({ category, status: archived ? 'ACTIVE' : 'ARCHIVED' })
                      }
                    >
                      {busy ? (
                        <Spinner />
                      ) : archived ? (
                        <ArchiveRestore aria-hidden="true" />
                      ) : (
                        <Archive aria-hidden="true" />
                      )}
                      {archived ? 'Restore' : 'Archive'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      aria-label={`Delete ${category.name}`}
                      title="Delete"
                      onClick={() => onDelete(category)}
                    >
                      <Trash2 aria-hidden="true" />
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
      {categories.data && categories.data.length > 0 && (
        <CategoryFigures categories={categories.data} />
      )}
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
